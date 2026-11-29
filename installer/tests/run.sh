#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Tests of installer/install-engine.sh in a temporary home folder:
#
#   installer/tests/run.sh
#
# A made-up engine release (tar --zstd) is read through a file:// address;
# the script under test is a copy with that release pinned in place of the
# real one, and with the directory of root's work moved from /run to the
# temporary folder. systemd and sudo are stand-ins that write down what they
# were asked: the real ones are never reached, nothing is started and no
# password is asked. The real home folder is not touched.
#
# With the real archive in dist/ (or $LANDLINE_DIST), the script installs it
# the same way with the sums it really pins; only the directories where it
# looks for the engine of a distribution package are moved.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
SCRIPT="$REPO/installer/install-engine.sh"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

pass=0
fail=0
ok() { pass=$((pass + 1)); printf '  ok   %s\n' "$1"; }
ko() { fail=$((fail + 1)); printf '  FAIL %s\n' "$1"; }
check()     { local label="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$label"; else ko "$label"; fi; }
check_not() { local label="$1"; shift; if "$@" >/dev/null 2>&1; then ko "$label"; else ok "$label"; fi; }
is() { if [ "$2" = "$3" ]; then ok "$1"; else ko "$1 (got \"$2\", want \"$3\")"; fi; }

echo "== Syntax"
check "bash -n install-engine.sh" bash -n "$SCRIPT"
if command -v shellcheck >/dev/null 2>&1; then
    check "shellcheck install-engine.sh" shellcheck "$SCRIPT"
    check "shellcheck tests/run.sh" shellcheck "${BASH_SOURCE[0]}"
else
    echo "  --   shellcheck not found: static analysis NOT done"
fi

# -- stand-ins --------------------------------------------------------------------

STUBS="$WORK/stubs"
STATE="$WORK/state"
LOG="$WORK/calls.log"
mkdir -p "$STUBS" "$STATE"

# systemctl: writes the call down. "restart" gives the unit a new main
# process and opens the engine's socket, unless $STATE/silent exists.
cat > "$STUBS/systemctl" <<'STUB'
#!/usr/bin/env bash
echo "systemctl $*" >> "$STUB_LOG"
shift
case "$1" in
    show) cat "$STUB_STATE/pid" 2>/dev/null || echo 0 ;;
    restart)
        echo $(( $(cat "$STUB_STATE/pid" 2>/dev/null || echo 0) + 1 )) > "$STUB_STATE/pid"
        rm -f "$STUB_SOCKET"
        [ -e "$STUB_STATE/silent" ] ||
            python3 -I -c 'import socket, sys; socket.socket(socket.AF_UNIX).bind(sys.argv[1])' "$STUB_SOCKET" ;;
    is-active) [ -s "$STUB_STATE/pid" ] ;;
    stop) rm -f "$STUB_STATE/pid" "$STUB_SOCKET" ;;
esac
STUB
# sudo: no privilege, no password; writes the call down and runs the command.
cat > "$STUBS/sudo" <<'STUB'
#!/usr/bin/env bash
echo "sudo $1 $2" >> "$STUB_LOG"
exec "$@"
STUB
chmod +x "$STUBS/systemctl" "$STUBS/sudo"

# -- a made-up release ------------------------------------------------------------

# make_release <dir> <version>: an archive laid out like the real one. Its
# landline-setup answers "status" from $STUB_STATE/settings and, on "apply",
# writes down where it ran from and puts the settings right.
make_release() {
    local out="$1" version="$2" root="$1/tree/landline-engine-$2"
    rm -rf "$out"
    mkdir -p "$root/engine/lib" "$root/system"
    printf '#!/bin/sh\nsleep 1\n' > "$root/engine/landlined"
    printf '#!/bin/sh\necho ctl\n' > "$root/engine/landlinectl"
    printf '#!/bin/sh\necho le %s\n' "$version" > "$root/engine/landline-le-params"
    chmod 0755 "$root/engine/landlined" "$root/engine/landlinectl" "$root/engine/landline-le-params"
    echo "$version" > "$root/engine/VERSION"
    cat > "$root/system/landline-setup" <<'SETUP'
#!/usr/bin/env bash
case "$1" in
    status) cat "$STUB_STATE/settings" 2>/dev/null || echo '{"ready":false,"le_params":false}' ;;
    apply)
        echo "apply from $(dirname "$0")" >> "$STUB_LOG"
        [ -f "$(dirname "$0")/landline-le-params" ] || exit 1
        echo '{"ready":true,"le_params":true}' > "$STUB_STATE/settings" ;;
    version) echo 4 ;;
esac
SETUP
    chmod 0644 "$root/system/landline-setup"
    cp "$REPO/system/landline-engine.service" "$REPO/system/obex-landline.conf" "$root/system/"
    tar --zstd -cf "$out/landline-engine-$version-x86_64.tar.zst" -C "$out/tree" "landline-engine-$version"
}

sum() { sha256sum "$1" | cut -d' ' -f1; }

# pinned_script <release dir> <version> <out>: the script with that release
# pinned, root's work directory and the package directories under $WORK.
pinned_script() {
    local dir="$1" version="$2" out="$3" root="$1/tree/landline-engine-$2"
    mkdir -p "$WORK/root-run" "$WORK/system-dir"
    sed -e "s|^VERSION=.*|VERSION=$version|" \
        -e "s|^URL=.*|URL=file://$dir/landline-engine-$version-x86_64.tar.zst|" \
        -e "s|^SHA256=.*|SHA256=$(sum "$dir/landline-engine-$version-x86_64.tar.zst")|" \
        -e "s|^SETUP_SHA256=.*|SETUP_SHA256=$(sum "$root/system/landline-setup")|" \
        -e "s|^LE_PARAMS_SHA256=.*|LE_PARAMS_SHA256=$(sum "$root/engine/landline-le-params")|" \
        -e "s|/run/landline-setup\.XXXXXX|$WORK/root-run/landline-setup.XXXXXX|" \
        -e "s|^SYSTEM_DIRS=.*|SYSTEM_DIRS=($WORK/system-dir)|" \
        -e "s|^START_TIMEOUT=.*|START_TIMEOUT=2|" \
        "$SCRIPT" > "$out"
    grep -q "^VERSION=$version\$" "$out" && grep -q "^SYSTEM_DIRS=($WORK/system-dir)\$" "$out" &&
        grep -q "$WORK/root-run/landline-setup" "$out"
}

# run_in <home> <script> [arguments…]: the script in that home folder, with
# the stand-ins. Prints its output; the exit status is the script's.
run_in() {
    local home="$1" script="$2"
    shift 2
    env -u LANDLINE_ENGINE_URL HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_CACHE_HOME="$home/.cache" \
        XDG_RUNTIME_DIR="$home/run" LANDLINE_STUBS="$STUBS" \
        STUB_LOG="$LOG" STUB_STATE="$STATE" STUB_SOCKET="$home/run/landline/landlined.sock" \
        bash "$script" "$@" 2>&1
}
status_of() { local code=0; run_in "$@" >/dev/null || code=$?; echo "$code"; }
# The same, downloading from $LANDLINE_ENGINE_URL.
status_of_real() {
    local code=0 home="$1" script="$2"
    shift 2
    env HOME="$home" XDG_CONFIG_HOME="$home/.config" XDG_CACHE_HOME="$home/.cache" \
        XDG_RUNTIME_DIR="$home/run" LANDLINE_STUBS="$STUBS" \
        STUB_LOG="$LOG" STUB_STATE="$STATE" STUB_SOCKET="$home/run/landline/landlined.sock" \
        bash "$script" "$@" >/dev/null 2>&1 || code=$?
    echo "$code"
}
fresh_home() {
    rm -rf "$1" "$STATE" "$LOG"
    mkdir -p "$1/run/landline" "$STATE"
    : > "$LOG"
}
calls() { grep -c -- "$1" "$LOG" || true; }

R="$WORK/release"
make_release "$R" 9.9.9
T="$WORK/installer.sh"
check "the test copy pins the made-up release" pinned_script "$R" 9.9.9 "$T"
H="$WORK/home"
E="$H/.local/lib/landline"

echo "== Install"
fresh_home "$H"
is "nothing installed: absent" "$(run_in "$H" "$T" status)" "absent"
is "install: done" "$(status_of "$H" "$T" install)" 0
is "status: the pinned version" "$(run_in "$H" "$T" status)" "current 9.9.9"
check "daemon, CLI and helper executable" test -x "$E/engine/landlined" -a -x "$E/engine/landlinectl" -a -x "$E/engine/landline-le-params"
check "the setup helper is kept inside the engine, executable" test -x "$E/engine/system/landline-setup"
check "the user service is the one of the release" cmp "$REPO/system/landline-engine.service" "$H/.config/systemd/user/landline-engine.service"
check "the obex drop-in is written" cmp "$REPO/system/obex-landline.conf" "$H/.config/systemd/user/obex.service.d/landline.conf"
is "systemd: reload, enable, restart, in that order" \
    "$(grep -E 'daemon-reload|enable|restart' "$LOG" | sed 's/systemctl --user //' | tr '\n' ' ')" \
    "daemon-reload enable landline-engine.service restart landline-engine.service "
is "the password is asked once, for /bin/sh" "$(calls '^sudo /bin/sh -c$')" 1
is "root runs the copy it made, not the file of the home folder" "$(calls "^apply from $WORK/root-run/landline-setup\.")" 1
check_not "root's work directory is removed" compgen -G "$WORK/root-run/landline-setup.*"
check_not "nothing is left of the unpacking" test -e "$E/.staging" -o -e "$E/engine.new"
check_not "the archive is not kept" test -e "$H/.cache/landline/landline-engine-9.9.9-x86_64.tar.zst"

echo "== Again, with everything in place"
: > "$LOG"
is "install again: done" "$(status_of "$H" "$T" install)" 0
is "the running engine is not restarted" "$(calls ' restart ')" 0
is "settings already right: no password" "$(calls '^sudo ')" 0
: > "$LOG"
is "--reinstall: done" "$(status_of "$H" "$T" install --reinstall)" 0
is "--reinstall restarts the engine" "$(calls ' restart ')" 1
check_not "the same version leaves no engine.old" test -e "$E/engine.old"

echo "== The password step"
fresh_home "$H"
is "--no-system: done" "$(status_of "$H" "$T" install --no-system)" 0
is "--no-system: sudo is never run" "$(calls '^sudo ')" 0
echo "# changed after the install" >> "$E/engine/system/landline-setup"
: > "$LOG"
is "a helper changed after the install: status 3" "$(status_of "$H" "$T" install)" 3
is "root refuses to run it" "$(calls '^apply from ')" 0
check_not "and leaves nothing behind" compgen -G "$WORK/root-run/landline-setup.*"

echo "== Downloads that cannot be trusted"
fresh_home "$H"
B="$WORK/bad"
make_release "$B" 9.9.9
pinned_script "$B" 9.9.9 "$WORK/bad.sh"
echo "more" >> "$B/landline-engine-9.9.9-x86_64.tar.zst"
is "another archive than the pinned one: failed" "$(status_of "$H" "$WORK/bad.sh" install)" 1
check_not "nothing is installed" test -e "$E/engine"
check_not "the download is thrown away" test -e "$H/.cache/landline/landline-engine-9.9.9-x86_64.tar.zst"
is "nothing was started" "$(calls 'systemctl')" 0
# The right archive, but another landline-setup than the pinned one in it.
make_release "$B" 9.9.9
pinned_script "$B" 9.9.9 "$WORK/bad.sh"
sed -i "s|^SETUP_SHA256=.*|SETUP_SHA256=$(printf 'a%.0s' $(seq 64))|" "$WORK/bad.sh"
is "a setup helper that is not the pinned one: failed" "$(status_of "$H" "$WORK/bad.sh" install)" 1
check_not "nothing is installed" test -e "$E/engine" -o -e "$E/engine.new" -o -e "$E/.staging"
is "a release for another version than the pinned one: failed" \
    "$(sed -i 's|^VERSION=.*|VERSION=9.9.8|' "$WORK/bad.sh"; status_of "$H" "$WORK/bad.sh" install)" 1

echo "== Update, and the way back"
fresh_home "$H"
run_in "$H" "$T" install --no-system >/dev/null
echo 0.1.0 > "$E/engine/VERSION"
is "an older engine: outdated" "$(run_in "$H" "$T" status)" "outdated 0.1.0"
is "update: done" "$(status_of "$H" "$T" install --no-system)" 0
is "status after the update" "$(run_in "$H" "$T" status)" "current 9.9.9"
is "the engine before the update is kept" "$(cat "$E/engine.old/VERSION")" "0.1.0"
is "rollback: done" "$(status_of "$H" "$T" rollback)" 0
is "back to the previous engine" "$(run_in "$H" "$T" status)" "outdated 0.1.0"
check_not "the newer one is removed" test -e "$E/engine.old" -o -e "$E/engine.new"
is "rollback with nothing to go back to: failed" "$(status_of "$H" "$T" rollback)" 1
echo 10.0.0 > "$E/engine/VERSION"
is "0.10 is newer than 0.9: versions compare as numbers" "$(run_in "$H" "$T" status)" "newer 10.0.0"
is "a newer engine is left alone" "$(status_of "$H" "$T" install)" 0
is "still the newer one" "$(cat "$E/engine/VERSION")" "10.0.0"

echo "== An engine that does not answer"
fresh_home "$H"
run_in "$H" "$T" install --no-system >/dev/null
echo 0.1.0 > "$E/engine/VERSION"
touch "$STATE/silent"
out="$(run_in "$H" "$T" install --no-system || true)"
is "the new engine stays silent: failed" "$(status_of "$H" "$T" install --reinstall --no-system)" 1
check "and the way back is said" grep -q '"rollback"' <<< "$out"
rm -f "$STATE/silent"

echo "== An engine installed by hand"
fresh_home "$H"
mkdir -p "$E/engine"
printf '#!/bin/sh\n' > "$E/engine/landlined"
chmod +x "$E/engine/landlined"
is "no VERSION: manual" "$(run_in "$H" "$T" status)" "manual"
is "never replaced without --replace" "$(status_of "$H" "$T" install --no-system)" 1
check_not "it is still the one installed by hand" test -e "$E/engine/VERSION"
is "--replace: done" "$(status_of "$H" "$T" install --replace --no-system)" 0
check "the one installed by hand is kept as engine.old" test -x "$E/engine.old/landlined"
echo garbage > "$E/engine/VERSION"
is "a VERSION that makes no sense: unknown" "$(run_in "$H" "$T" status)" "unknown"

echo "== The engine of a distribution package"
fresh_home "$H"
printf '#!/bin/sh\n' > "$WORK/system-dir/landlined"
chmod +x "$WORK/system-dir/landlined"
echo 1.2.3 > "$WORK/system-dir/VERSION"
is "status: system" "$(run_in "$H" "$T" status)" "system 1.2.3"
is "install: nothing to do" "$(status_of "$H" "$T" install)" 0
check_not "nothing in the home folder" test -e "$E"
is "uninstall: refused, the package manager owns it" "$(status_of "$H" "$T" uninstall)" 1
rm -f "$WORK/system-dir/landlined" "$WORK/system-dir/VERSION"

echo "== Uninstall"
fresh_home "$H"
run_in "$H" "$T" install --no-system >/dev/null
mkdir -p "$H/.config/landline"
echo kept > "$H/.config/landline/pairing"
: > "$LOG"
is "uninstall: done" "$(status_of "$H" "$T" uninstall)" 0
is "the service is stopped and disabled" "$(grep -cE ' (stop|disable) landline-engine.service' "$LOG")" 2
check_not "engine, unit and drop-in are gone" test -e "$E" -o -e "$H/.config/systemd/user/landline-engine.service" \
    -o -e "$H/.config/systemd/user/obex.service.d"
check "the pairing and settings stay" test -f "$H/.config/landline/pairing"
is "status: absent again" "$(run_in "$H" "$T" status)" "absent"

echo "== Without the stand-ins"
fresh_home "$H"
out="$(env HOME="$H" XDG_CONFIG_HOME="$H/.config" XDG_CACHE_HOME="$H/.cache" XDG_RUNTIME_DIR="$H/run" \
    STUB_LOG="$LOG" STUB_STATE="$STATE" bash "$T" install 2>&1 || true)"
check "a home folder that is not the real one: said" grep -q "not your real home folder" <<< "$out"
check "the files are installed" test -x "$E/engine/landlined"
is "systemd and sudo are not reached" "$(wc -l < "$LOG")" 0

echo "== Usage"
is "an unknown command: usage" "$(status_of "$H" "$T" frobnicate)" 64
is "an unknown option: usage" "$(status_of "$H" "$T" install --frobnicate)" 64
check "read from a pipe, the script still runs" bash -c "HOME='$H' bash -s -- status < '$T' | grep -q '^current 9.9.9\$'"

echo "== The real release"
pinned_version="$(sed -n 's/^VERSION=//p' "$SCRIPT")"
extension_version="$(sed -n "s/^export const ENGINE_VERSION = '\(.*\)';\$/\1/p" "$REPO/extension/lib/engineRelease.js")"
is "the installer and the extension name the same engine version" "$pinned_version" "$extension_version"
DIST="${LANDLINE_DIST:-$REPO/dist}"
archive="$DIST/landline-engine-$pinned_version-x86_64.tar.zst"
if [ -f "$archive" ]; then
    fresh_home "$H"
    REAL="$WORK/real.sh"
    sed -e "s|^SYSTEM_DIRS=.*|SYSTEM_DIRS=($WORK/system-dir)|" "$SCRIPT" > "$REAL"
    is "the real archive installs with the pinned sums" \
        "$(LANDLINE_ENGINE_URL="file://$archive" status_of_real "$H" "$REAL" install --no-system)" 0
    is "its engine is the pinned version" "$(run_in "$H" "$REAL" status)" "current $pinned_version"
    check "daemon, CLI and helper executable" test -x "$E/engine/landlined" -a -x "$E/engine/landlinectl" -a -x "$E/engine/landline-le-params"
    is "its setup helper answers \"version\" without privilege" \
        "$("$E/engine/system/landline-setup" version | grep -c '^[0-9][0-9]*$')" 1
else
    echo "  --   no archive ($archive): the real release is NOT tried"
fi

echo
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
