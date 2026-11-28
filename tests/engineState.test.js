// SPDX-License-Identifier: GPL-2.0-or-later
// What the extension knows of the installed engine, in a temporary folder,
// and the unit it asks systemd for, against a stand-in bus:
//   gjs -m tests/engineState.test.js
// Nothing is installed or started; the real home folder and the real
// systemd are never reached.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {findEngine} from '../extension/lib/engineFiles.js';
import {ENGINE_VERSION} from '../extension/lib/engineRelease.js';
import {INSTALL_COMMANDS, UNINSTALL_COMMANDS, compareVersions, engineState, parseVersion} from '../extension/lib/engineState.js';
import {restartUnit, startUnit} from '../extension/lib/systemd.js';

const loop = new GLib.MainLoop(null, false);
let failed = 0;
let count = 0;
function check(label, got, want) {
    count++;
    const a = JSON.stringify(got);
    const b = JSON.stringify(want);
    if (a === b) {
        print(`ok   ${label}`);
    } else {
        failed++;
        print(`FAIL ${label}\n     got  ${a}\n     want ${b}`);
    }
}

const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const read = path => new TextDecoder().decode(GLib.file_get_contents(`${here}/../${path}`)[1]);
const dir = GLib.dir_make_tmp('ll-engine-XXXXXX');
const write = (path, content, mode = 0o644) => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, content);
    GLib.chmod(path, mode);
};

// --- versions
check('versions: numbers, not letters', compareVersions('0.2.0', '0.10.0'), -1);
check('versions: equal with a missing zero', compareVersions('0.2', '0.2.0'), 0);
check('versions: newer', compareVersions('1.0.0', '0.9.9'), 1);
check('versions: a line end does not count', compareVersions('0.2.0\n', '0.2.0'), 0);
check('versions: not a version', [parseVersion('v0.2'), compareVersions('dev', '0.2.0')], [null, null]);

// --- what is installed
const kind = found => {
    const s = engineState(found, '0.2.0');
    return [s.state, s.installed, s.outdated, s.version];
};
check('no engine', kind(null), ['absent', false, false, null]);
check('built from source (no VERSION): never "outdated"', kind({where: 'home', version: null}), ['manual', true, false, null]);
check('older: outdated', kind({where: 'home', version: '0.1.9'}), ['outdated', true, true, '0.1.9']);
check('the version this extension was made for', kind({where: 'home', version: '0.2.0\n'}), ['current', true, false, '0.2.0']);
check('newer than the extension knows', kind({where: 'home', version: '0.3.0'}), ['newer', true, false, '0.3.0']);
check('a VERSION that makes no sense', kind({where: 'home', version: 'garbage'}), ['unknown', true, false, 'garbage']);
check('the engine of a package: never "outdated" from here', kind({where: 'system', version: '0.1.0'}), ['system', true, false, '0.1.0']);
check('the engine of a package, version unknown', kind({where: 'system', version: null}), ['system', true, false, null]);

// --- the instructions shown
const installer = read('installer/install-engine.sh');
check('the extension and the installer script name the same engine version',
    installer.match(/^VERSION=(.*)$/m)?.[1], ENGINE_VERSION);
check('every way to install is commands for a terminal',
    Object.values(INSTALL_COMMANDS).every(lines => lines.length > 0 && lines.every(l => typeof l === 'string' && l.length > 0)), true);
check('the script is the one of this repository, read over HTTPS',
    INSTALL_COMMANDS.script[0].startsWith('curl -fsSL https://raw.githubusercontent.com/d101c/landline/main/installer/install-engine.sh |'), true);
check('the script exists where the command says', GLib.file_test(`${here}/../installer/install-engine.sh`, GLib.FileTest.IS_REGULAR), true);
check('removing uses the same script', UNINSTALL_COMMANDS[0].endsWith('| bash -s -- uninstall'), true);
check('the packages are the ones of packaging/',
    [read('packaging/debian/postinst').includes('d101c101d/landline'), read('packaging/rpm/landline.spec').includes('d101c:landline'),
        INSTALL_COMMANDS.ubuntu[0].endsWith('ppa:d101c101d/landline'), INSTALL_COMMANDS.fedora[0].endsWith('copr enable d101c/landline')],
    [true, true, true, true]);

// --- systemd, against a stand-in for the session bus
function fakeBus({fail = null, result = 'done', silent = false} = {}) {
    const bus = {calls: [], handler: null, subscribed: 0};
    bus.signal_subscribe = (_name, _iface, signal, _path, _arg0, _flags, handler) => {
        bus.handler = handler;
        bus.subscribed++;
        return 7;
    };
    bus.signal_unsubscribe = id => {
        if (id === 7)
            bus.subscribed--;
    };
    bus.call = async (name, path, iface, method, params) => {
        bus.calls.push([name, path, iface, method, ...params.deepUnpack()]);
        if (fail)
            throw new Error(fail);
        const job = '/org/freedesktop/systemd1/job/42';
        if (!silent) {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                // Another job ends first: not ours.
                bus.handler(null, null, null, null, 'JobRemoved', new GLib.Variant('(uoss)', [41, `${job}0`, 'other.service', 'failed']));
                bus.handler(null, null, null, null, 'JobRemoved', new GLib.Variant('(uoss)', [42, job, 'u.service', result]));
                return GLib.SOURCE_REMOVE;
            });
        }
        return new GLib.Variant('(o)', [job]);
    };
    return bus;
}

async function main() {
    // --- where the engine is
    const home = `${dir}/home`;
    const system = `${dir}/usr/libexec/landline`;
    const find = () => findEngine(null, {home, systemDirs: [`${dir}/nowhere`, system]});
    check('nothing anywhere', await find(), null);
    write(`${system}/landlined`, '#!/bin/sh\n', 0o755);
    write(`${system}/VERSION`, '0.3.0\n');
    check('the engine of a package', await find(), {where: 'system', version: '0.3.0'});
    write(`${home}/.local/lib/landline/engine/landlined`, '#!/bin/sh\n', 0o755);
    check('the one of the home folder comes first; no VERSION', await find(), {where: 'home', version: null});
    write(`${home}/.local/lib/landline/engine/VERSION`, '0.2.1\n');
    check('its version', await find(), {where: 'home', version: '0.2.1'});
    const cancelled = new Gio.Cancellable();
    cancelled.cancel();
    check('cancelled: nothing found, nothing thrown', await findEngine(cancelled, {home, systemDirs: [system]}), null);

    // --- the unit
    let bus = fakeBus();
    check('start: the job is done', await startUnit('u.service', null, bus), true);
    check('start: StartUnit on the user manager, mode replace', bus.calls,
        [['org.freedesktop.systemd1', '/org/freedesktop/systemd1', 'org.freedesktop.systemd1.Manager', 'StartUnit', 'u.service', 'replace']]);
    check('the signal is no longer listened to', bus.subscribed, 0);
    bus = fakeBus();
    check('restart: the job is done', await restartUnit('u.service', null, bus), true);
    check('restart: RestartUnit', bus.calls[0][3], 'RestartUnit');
    bus = fakeBus({result: 'failed'});
    check('a job that fails', await restartUnit('u.service', null, bus), false);
    bus = fakeBus({fail: 'org.freedesktop.systemd1.NoSuchUnit'});
    check('no such unit (the engine is not installed): false, nothing thrown', await startUnit('u.service', null, bus), false);
    check('and nothing is left listening', bus.subscribed, 0);
    bus = fakeBus({silent: true});
    const cancellable = new Gio.Cancellable();
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        cancellable.cancel();
        return GLib.SOURCE_REMOVE;
    });
    check('cancelled while the job runs: false, at once', await startUnit('u.service', cancellable, bus), false);
    check('and nothing is left listening', bus.subscribed, 0);
}

main().catch(e => {
    failed++;
    printerr(`${e}\n${e.stack}`);
}).finally(() => {
    GLib.spawn_command_line_sync(`rm -rf ${dir}`);
    print(`\n${count - failed}/${count} checks passed`);
    loop.quit();
});
loop.run();
if (failed > 0)
    imports.system.exit(1);
