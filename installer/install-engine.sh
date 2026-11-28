#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Installs the Landline engine in your home folder, on any x86_64 desktop
# with systemd. The GNOME Shell extension does not install it: this script
# does, or a distribution package (packaging/).
#
#   install-engine.sh [install] [--no-system] [--replace] [--reinstall]
#   install-engine.sh status
#   install-engine.sh rollback
#   install-engine.sh uninstall [--system]
#
# install    downloads the engine release pinned below from GitHub, checks its
#            SHA-256, unpacks it into ~/.local/lib/landline/engine (the engine
#            you had is kept beside it, as engine.old), writes the user
#            service and starts it. Then, only if a Bluetooth setting iPhones
#            need is missing, asks for your password (sudo) and runs the
#            engine's setup helper, after checking its SHA-256 as root.
#              --no-system   never asks for the password
#              --replace     replaces an engine built from source, or one
#                            whose version cannot be read
#              --reinstall   installs the pinned version again
# status     prints one line, "<state> <version>": absent, current, outdated,
#            newer, manual (built from source, no version), unknown,
#            interrupted (an update stopped half-way), or system (installed by
#            a distribution package: nothing to do here).
# rollback   goes back to engine.old, the engine before the last update.
# uninstall  stops the service and removes the engine and the files written
#            for it. Your pairing and settings stay.
#              --system      also undoes the Bluetooth settings (sudo)
#
# Exit status: 0 done; 1 failed, and the message says what was changed, if
# anything; 3 the engine is installed and running but the Bluetooth settings
# were not changed; 64 usage.
#
# LANDLINE_ENGINE_URL: another place to download the archive from (a mirror);
# its SHA-256 must still be the one pinned here.
#
# Tests: when HOME is not the real home folder of the user, systemd and sudo
# are never reached. Stand-ins named systemctl and sudo are run instead when
# $LANDLINE_STUBS holds them; without them nothing is started.
set -euo pipefail

# The one engine release this script installs.
VERSION=0.3.0
ARCH=x86_64
URL="https://github.com/d101c/landline/releases/download/engine-v$VERSION/landline-engine-$VERSION-$ARCH.tar.zst"
# sha256sum of the published archive, and of the two files of it that the
# system step runs as root (system/landline-setup, engine/landline-le-params).
SHA256=d1b0b997b979a5218559cd8f34ea211f084d79e9cf8e694c43168129478d02d7
SETUP_SHA256=4a65e24b2ebd4e59bd2c84a27164ab6b6aed480f18c19553bbd1ce7c5911e27e
LE_PARAMS_SHA256=0a09cb0f97c734ad0d1a151fc0aafd1abd93836d091c913ccf8c9cc8519d3719

ARCHIVE="landline-engine-$VERSION-$ARCH.tar.zst"
ARCHIVE_ROOT="landline-engine-$VERSION"
UNIT=landline-engine.service
BASE="$HOME/.local/lib/landline"
ENGINE="$BASE/engine"
PREVIOUS="$BASE/engine.old"
INCOMING="$BASE/engine.new"
STAGING="$BASE/.staging"
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
OBEX_DROPIN="$UNITS/obex.service.d/landline.conf"
DOWNLOADS="${XDG_CACHE_HOME:-$HOME/.cache}/landline"
SOCKET="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/landline/landlined.sock"
SYSTEM_DIRS=(/usr/libexec/landline /usr/lib/landline)
ROOT_HELPER=/usr/local/libexec/landline/landline-setup
# How long the new engine has to open its socket.
START_TIMEOUT=20

say() { printf '%s\n' "$*"; }
step() { printf '==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
# The top of this file; one line when the script is read from a pipe.
usage() {
    if [ -f "${BASH_SOURCE[0]:-}" ]; then
        awk 'NR > 2 && /^#/ { sub(/^# ?/, ""); print; next } NR > 2 { exit }' "${BASH_SOURCE[0]}"
    else
        say "usage: install-engine.sh [install [--no-system] [--replace] [--reinstall] | status | rollback | uninstall [--system]]"
    fi
}

# -- systemd and sudo, or their stand-ins ----------------------------------------

real_home="$(getent passwd "$(id -u)" | cut -d: -f6 || true)"
if [ "$(readlink -f "$HOME")" = "$(readlink -f "${real_home:-/nonexistent}")" ]; then
    SYSTEMCTL=systemctl
    SUDO=sudo
else
    SYSTEMCTL="${LANDLINE_STUBS:+$LANDLINE_STUBS/systemctl}"
    SUDO="${LANDLINE_STUBS:+$LANDLINE_STUBS/sudo}"
    [ -x "$SYSTEMCTL" ] || SYSTEMCTL=
    [ -x "$SUDO" ] || SUDO=
fi

user_systemd() { "$SYSTEMCTL" --user "$@"; }

# -- what is installed --------------------------------------------------------------

# compare_versions a b: prints -1, 0 or 1; fails when one is not digits and dots.
compare_versions() {
    local a b i x y
    [[ "$1" =~ ^[0-9]+(\.[0-9]+)*$ && "$2" =~ ^[0-9]+(\.[0-9]+)*$ ]] || return 1
    IFS=. read -r -a a <<< "$1"
    IFS=. read -r -a b <<< "$2"
    for ((i = 0; i < ${#a[@]} || i < ${#b[@]}; i++)); do
        x=$((10#${a[i]:-0})); y=$((10#${b[i]:-0}))
        if [ "$x" -lt "$y" ]; then echo -1; return 0; fi
        if [ "$x" -gt "$y" ]; then echo 1; return 0; fi
    done
    echo 0
}

version_in() { [ -f "$1/VERSION" ] && tr -d '[:space:]' < "$1/VERSION" || true; }

# Prints "<state> <version>" (see the top of this file).
engine_state() {
    local dir version order
    if [ ! -x "$ENGINE/landlined" ]; then
        if [ -x "$PREVIOUS/landlined" ]; then
            echo "interrupted"
            return
        fi
        # An engine or leftovers in the home folder come first: the user unit
        # written for them hides the one of the package.
        if [ ! -e "$INCOMING" ]; then
            for dir in "${SYSTEM_DIRS[@]}"; do
                if [ -x "$dir/landlined" ]; then
                    echo "system $(version_in "$dir")"
                    return
                fi
            done
        fi
        echo "absent"
        return
    fi
    if [ ! -f "$ENGINE/VERSION" ]; then
        echo "manual"
        return
    fi
    version="$(version_in "$ENGINE")"
    if ! order="$(compare_versions "$version" "$VERSION")"; then
        echo "unknown"
        return
    fi
    case "$order" in
        -1) echo "outdated $version" ;;
        0)  echo "current $version" ;;
        *)  echo "newer $version" ;;
    esac
}

# -- download, check, unpack ----------------------------------------------------------

sum_is() { echo "$1  $2" | sha256sum -c --status - 2>/dev/null; }

download() {
    local url="${LANDLINE_ENGINE_URL:-$URL}" quiet=-sS
    mkdir -p "$DOWNLOADS"
    # A complete copy from an earlier try is used again.
    if [ -f "$DOWNLOADS/$ARCHIVE" ] && sum_is "$SHA256" "$DOWNLOADS/$ARCHIVE"; then
        say "already downloaded"
        return
    fi
    [ -t 2 ] && quiet=--progress-bar
    curl -fL "$quiet" -o "$DOWNLOADS/$ARCHIVE.part" "$url" ||
        die "the download did not work. Check that this computer is online, then try again. Nothing was changed."
    mv -f "$DOWNLOADS/$ARCHIVE.part" "$DOWNLOADS/$ARCHIVE"
}

verify() {
    if ! sum_is "$SHA256" "$DOWNLOADS/$ARCHIVE"; then
        # Never used again: the next try downloads it afresh.
        rm -f "$DOWNLOADS/$ARCHIVE"
        die "this download is not the file this installer expects, so it was thrown away. Nothing was changed."
    fi
}

# Puts the new engine together as engine.new, checks it, then switches:
# engine -> engine.old, engine.new -> engine.
unpack_and_switch() {
    local root="$STAGING/$ARCHIVE_ROOT"
    rm -rf "$STAGING" "$INCOMING"
    mkdir -p "$STAGING"
    if ! tar --zstd -xf "$DOWNLOADS/$ARCHIVE" -C "$STAGING"; then
        rm -rf "$STAGING"
        die "the engine could not be unpacked. Nothing was changed."
    fi
    if [ ! -x "$root/engine/landlined" ] || [ ! -f "$root/system/landline-setup" ] ||
       [ ! -f "$root/engine/landline-le-params" ] || [ "$(version_in "$root/engine")" != "$VERSION" ]; then
        rm -rf "$STAGING"
        die "the download does not hold the expected engine. Nothing was changed."
    fi
    # The two files the system step runs as root must be the pinned ones.
    if ! sum_is "$SETUP_SHA256" "$root/system/landline-setup" ||
       ! sum_is "$LE_PARAMS_SHA256" "$root/engine/landline-le-params"; then
        rm -rf "$STAGING"
        die "landline-setup or landline-le-params is not the pinned file. Nothing was changed."
    fi
    mv "$root/engine" "$INCOMING"
    mv "$root/system" "$INCOMING/system"
    rm -rf "$STAGING"
    # Asked for its status without privilege: it must be executable, whatever
    # mode the archive gave it.
    chmod 0755 "$INCOMING/system/landline-setup"

    # engine.old becomes the engine that ran until now, unless that one is
    # already this very version: then it is replaced and engine.old, the real
    # previous engine, stays.
    if [ -e "$ENGINE" ] && [ "$(version_in "$ENGINE")" != "$VERSION" ]; then
        rm -rf "$PREVIOUS"
        mv "$ENGINE" "$PREVIOUS"
    elif [ -e "$ENGINE" ]; then
        mv "$ENGINE" "$STAGING"
        rm -rf "$STAGING"
    fi
    mv "$INCOMING" "$ENGINE"
    write_units
}

# The user service and the drop-in that restarts BlueZ's obexd, as the
# installed engine ships them.
write_units() {
    install -D -m 0644 "$ENGINE/system/$UNIT" "$UNITS/$UNIT"
    install -D -m 0644 "$ENGINE/system/obex-landline.conf" "$OBEX_DROPIN"
}

# -- the service ------------------------------------------------------------------------

main_pid() { user_systemd show -p MainPID --value "$UNIT" 2>/dev/null || echo 0; }

# Enables and restarts the service, then waits for the process that restart
# started to open the engine's socket: during an update the old engine still
# holds it for a moment. With "keep", an engine that already runs is left
# running.
start_engine() {
    local before now waited=0
    if [ -z "$SYSTEMCTL" ]; then
        say "HOME is not your real home folder: the service is not started."
        return 0
    fi
    user_systemd daemon-reload
    user_systemd enable "$UNIT" >/dev/null 2>&1 || die "the session's service manager did not take the service."
    if [ "${1:-}" = keep ] && user_systemd is-active --quiet "$UNIT" && [ -S "$SOCKET" ]; then
        say "already running"
        return 0
    fi
    user_systemd reset-failed "$UNIT" 2>/dev/null || true
    before="$(main_pid)"
    user_systemd restart "$UNIT" || die "the engine could not be started.$(rollback_hint)"
    while [ "$waited" -lt "$START_TIMEOUT" ]; do
        now="$(main_pid)"
        if user_systemd is-active --quiet "$UNIT" && [ "${now:-0}" != 0 ] && [ "$now" != "$before" ] && [ -S "$SOCKET" ]; then
            return 0
        fi
        sleep 1
        waited=$((waited + 1))
    done
    die "the new engine does not answer.$(rollback_hint)"
}

rollback_hint() {
    [ -x "$PREVIOUS/landlined" ] && printf ' The engine you had is kept: run this script with "rollback" to go back to it.'
    return 0
}

# -- the Bluetooth settings, as root ---------------------------------------------------

# Given to "sudo /bin/sh -c". Its only arguments are the paths of the two
# files of the installed engine; whatever they point to, nothing runs unless
# the copy root made of it has the pinned sum.
#   1. copies both files into a new directory of root (mktemp, mode 0700): the
#      user can no longer change what is checked and run;
#   2. checks the SHA-256 of the copies;
#   3. runs the copy of landline-setup with bash (the directory may be on a
#      filesystem mounted noexec): "apply" installs itself and the helper from
#      that directory into /usr/local/libexec/landline, root:root 0755, then
#      changes the Bluetooth settings;
#   4. removes the directory, whatever happened.
# Exit status: the helper's own (0, 1, 2), or 64 usage, 65 a file is missing,
# 66 a file is not the pinned one.
bootstrap_script() {
    cat <<SCRIPT
set -eu
umask 022
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH
setup_sum=$SETUP_SHA256
helper_sum=$LE_PARAMS_SHA256
[ "\$#" -eq 2 ] || exit 64
for f in "\$1" "\$2"; do
    case "\$f" in /*) ;; *) exit 64 ;; esac
    [ -f "\$f" ] && [ ! -L "\$f" ] || { echo "missing: \$f" >&2; exit 65; }
done
work=
trap '[ -z "\$work" ] || rm -rf "\$work"' EXIT
work=\$(mktemp -d /run/landline-setup.XXXXXX)
chmod 0700 "\$work"
cat -- "\$1" > "\$work/landline-setup"
cat -- "\$2" > "\$work/landline-le-params"
echo "\$setup_sum  \$work/landline-setup" | sha256sum -c --status - ||
    { echo "landline-setup is not the expected file" >&2; exit 66; }
echo "\$helper_sum  \$work/landline-le-params" | sha256sum -c --status - ||
    { echo "landline-le-params is not the expected file" >&2; exit 66; }
chmod 0755 "\$work/landline-setup" "\$work/landline-le-params"
status=0
bash "\$work/landline-setup" apply || status=\$?
exit "\$status"
SCRIPT
}

# Whether the helper says the settings iPhones need, and the steadier link,
# are in place.
settings_ready() {
    local status
    status="$("$ENGINE/system/landline-setup" status 2>/dev/null)" || return 1
    [[ "$status" == *'"ready":true'* && "$status" == *'"le_params":true'* ]]
}

# Returns 0 when the settings are right, 3 when they were left as they were.
system_step() {
    local status=0
    if settings_ready; then
        say "already right on this computer"
        return 0
    fi
    if [ -z "$SUDO" ]; then
        say "HOME is not your real home folder: the Bluetooth settings are left alone."
        return 3
    fi
    if ! command -v "$SUDO" >/dev/null; then
        say "sudo was not found: the Bluetooth settings are left alone."
        return 3
    fi
    say "A Bluetooth setting iPhones need is missing on this computer."
    say "Your administrator password is asked once."
    "$SUDO" /bin/sh -c "$(bootstrap_script)" landline-bootstrap \
        "$ENGINE/system/landline-setup" "$ENGINE/landline-le-params" || status=$?
    case "$status" in
        0) return 0 ;;
        2) say "The settings are written, but one could not be turned on now. Restart this computer."
           return 0 ;;
        *) say "The Bluetooth settings were not changed. Landline runs without them, but some iPhones may not link."
           say "Run this script again to retry."
           return 3 ;;
    esac
}

# -- commands ---------------------------------------------------------------------------

do_install() {
    local system=1 replace=0 reinstall=0 arg tool state version result=0 running=
    for arg in "$@"; do
        case "$arg" in
            --no-system) system=0 ;;
            --replace)   replace=1 ;;
            --reinstall) reinstall=1 ;;
            *) usage >&2; exit 64 ;;
        esac
    done
    read -r state version <<< "$(engine_state)"
    case "$state" in
        system)
            say "The engine${version:+ $version} is installed with your system's packages. It is updated with them: nothing to do."
            return 0 ;;
        newer)
            say "The engine $version is newer than the one this installer knows ($VERSION). Nothing to do."
            return 0 ;;
        manual|unknown)
            [ "$replace" = 1 ] || die "an engine installed by hand is already here. Run again with --replace: it is kept as engine.old, and \"rollback\" brings it back." ;;
    esac

    if [ "$state" != current ] || [ "$reinstall" = 1 ]; then
        [ "$(uname -m)" = "$ARCH" ] || die "this engine release is built for $ARCH only. On $(uname -m), use a distribution package or build from source (README)."
        for tool in curl sha256sum tar zstd; do
            command -v "$tool" >/dev/null || die "\"$tool\" is needed and was not found. Install it, then run this again."
        done
        step "Download (engine $VERSION, from GitHub)"
        download
        step "Check"
        verify
        step "Install (into $ENGINE)"
        unpack_and_switch
    else
        say "The engine $VERSION is already installed."
        write_units
        running=keep
    fi
    step "Start"
    start_engine "$running"
    rm -f "$DOWNLOADS/$ARCHIVE"
    if [ "$system" = 1 ]; then
        step "Bluetooth settings"
        system_step || result=$?
    fi
    say
    say "The engine is installed. Click the phone in the top bar to link your iPhone."
    return "$result"
}

do_rollback() {
    [ "$#" = 0 ] || { usage >&2; exit 64; }
    [ -x "$PREVIOUS/landlined" ] || die "there is no previous engine to go back to."
    [ -z "$SYSTEMCTL" ] || user_systemd stop "$UNIT" 2>/dev/null || true
    rm -rf "$INCOMING"
    [ ! -e "$ENGINE" ] || mv "$ENGINE" "$INCOMING"
    mv "$PREVIOUS" "$ENGINE"
    rm -rf "$INCOMING"
    [ -f "$UNITS/$UNIT" ] || [ ! -f "$ENGINE/system/$UNIT" ] || write_units
    if [ -n "$SYSTEMCTL" ]; then
        user_systemd daemon-reload
        user_systemd reset-failed "$UNIT" 2>/dev/null || true
        user_systemd restart "$UNIT" || die "the previous engine is back in place but could not be started."
    fi
    say "Back to the engine you had$(v="$(version_in "$ENGINE")"; [ -z "$v" ] || printf ' (%s)' "$v")."
}

do_uninstall() {
    local system=0 arg state
    for arg in "$@"; do
        case "$arg" in
            --system) system=1 ;;
            *) usage >&2; exit 64 ;;
        esac
    done
    read -r state _ <<< "$(engine_state)"
    [ "$state" != system ] || die "the engine was installed by a distribution package: remove that package instead."
    # The system part first, while its helper is still there.
    if [ "$system" = 1 ] && [ -n "$SUDO" ] && [ -x "$ROOT_HELPER" ] && [ "$(stat -c %u "$ROOT_HELPER")" = 0 ]; then
        "$SUDO" "$ROOT_HELPER" revert || say "The Bluetooth settings could not be put back."
    fi
    if [ -n "$SYSTEMCTL" ]; then
        user_systemd stop "$UNIT" 2>/dev/null || true
        user_systemd disable "$UNIT" >/dev/null 2>&1 || true
    fi
    rm -rf "$ENGINE" "$PREVIOUS" "$INCOMING" "$STAGING" "$UNITS/$UNIT" "$OBEX_DROPIN" "$DOWNLOADS/$ARCHIVE"
    rmdir "$(dirname "$OBEX_DROPIN")" "$BASE" 2>/dev/null || true
    [ -z "$SYSTEMCTL" ] || user_systemd daemon-reload || true
    say "The engine is removed. Your pairing and settings are kept."
}

main() {
    local command="${1:-install}"
    case "$command" in
        -h|--help|help) usage ;;
        install)   shift || true; do_install "$@" ;;
        --*)       do_install "$@" ;;
        status)    engine_state ;;
        rollback)  shift; do_rollback "$@" ;;
        uninstall) shift; do_uninstall "$@" ;;
        *)         usage >&2; exit 64 ;;
    esac
}

# Piped into bash, nothing runs before the whole script has arrived.
main "$@"
