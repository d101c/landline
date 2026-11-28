// SPDX-License-Identifier: GPL-2.0-or-later
// Where the engine is on this computer, read without blocking. No Shell
// import: used by the Shell process and by the preferences window.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {ENGINE_DAEMON, ENGINE_VERSION_FILE, LOCAL_ENGINE_DIR, SYSTEM_ENGINE_DIRS} from './names.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.File.prototype, 'query_info_async');

async function present(file, cancellable) {
    try {
        await file.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
        return true;
    } catch (e) {
        return false;
    }
}

// The text of the engine's VERSION file, or null when there is none.
async function version(dir, cancellable) {
    try {
        const [bytes] = await dir.get_child(ENGINE_VERSION_FILE).load_contents_async(cancellable);
        return new TextDecoder().decode(bytes).trim();
    } catch (e) {
        return null;
    }
}

// Resolves to {where, version}, or to null when no engine is installed.
// where: 'home' (below the home folder) or 'system' (a distribution
// package). The one in the home folder comes first: its user unit hides the
// one of the package.
export async function findEngine(cancellable = null, {
    home = GLib.get_home_dir(),
    systemDirs = SYSTEM_ENGINE_DIRS,
} = {}) {
    const dirs = [
        ['home', GLib.build_filenamev([home, ...LOCAL_ENGINE_DIR])],
        ...systemDirs.map(dir => ['system', dir]),
    ];
    for (const [where, path] of dirs) {
        const dir = Gio.File.new_for_path(path);
        if (await present(dir.get_child(ENGINE_DAEMON), cancellable))
            return {where, version: await version(dir, cancellable)};
    }
    return null;
}
