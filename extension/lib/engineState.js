// SPDX-License-Identifier: GPL-2.0-or-later
// What is known of the installed engine, and how to install it, with no
// import at all. lib/engineFiles.js finds the engine; lib/enginePage.js
// shows this. Unit-tested in tests/engineState.test.js.

// '0.2.0' < '0.10.0'. Anything that is not digits and dots is null.
export function parseVersion(text) {
    const clean = String(text ?? '').trim();
    if (!/^\d+(\.\d+)*$/.test(clean))
        return null;
    return clean.split('.').map(Number);
}

export function compareVersions(a, b) {
    const x = parseVersion(a), y = parseVersion(b);
    if (!x || !y)
        return null;
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0)
            return d < 0 ? -1 : 1;
    }
    return 0;
}

// found: what findEngine() of lib/engineFiles.js resolves to, {where,
// version} or null. wanted: the version this extension was made for.
//
// state:
//   absent    no engine on this computer
//   system    the engine of a distribution package: updated with the system,
//             never "outdated" from here
//   manual    an engine in the home folder with no VERSION, built from source
//   outdated  older than `wanted`
//   current   `wanted`
//   newer     newer than this extension knows
//   unknown   a VERSION that cannot be read
export function engineState(found, wanted) {
    if (!found)
        return {state: 'absent', installed: false, outdated: false, version: null};
    const version = typeof found.version === 'string' && found.version.trim() ? found.version.trim() : null;
    let state;
    if (found.where === 'system') {
        state = 'system';
    } else if (version === null) {
        state = 'manual';
    } else {
        const c = compareVersions(version, wanted);
        state = c === null ? 'unknown' : c < 0 ? 'outdated' : c === 0 ? 'current' : 'newer';
    }
    return {state, installed: true, outdated: state === 'outdated', version};
}

const SCRIPT = 'curl -fsSL https://raw.githubusercontent.com/d101c/landline/main/installer/install-engine.sh | bash';

// The ways to install or update the engine, each a list of commands for a
// terminal. Phone Settings › Engine shows them as text; nothing in the
// extension runs them.
//   ubuntu, fedora  the distribution package: the engine, its Bluetooth
//                   settings and its updates come with the system's
//   script          installer/install-engine.sh of the repository: the
//                   engine in the home folder, on any x86_64 system; run
//                   again, it updates
export const INSTALL_COMMANDS = Object.freeze({
    ubuntu: Object.freeze([
        'sudo add-apt-repository ppa:d101c101d/landline',
        'sudo apt install landline',
    ]),
    fedora: Object.freeze([
        'sudo dnf copr enable d101c/landline',
        'sudo dnf install landline',
    ]),
    script: Object.freeze([SCRIPT]),
});

// How an engine installed by the script is removed.
export const UNINSTALL_COMMANDS = Object.freeze([`${SCRIPT} -s -- uninstall`]);
