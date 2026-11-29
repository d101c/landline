// SPDX-License-Identifier: GPL-2.0-or-later
// Starts and restarts a unit of the session through the D-Bus interface of
// the systemd user manager (org.freedesktop.systemd1 on the session bus).
// No process is started. No Shell import.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.DBusConnection.prototype, 'call');

const NAME = 'org.freedesktop.systemd1';
const PATH = '/org/freedesktop/systemd1';
const MANAGER = 'org.freedesktop.systemd1.Manager';
const CALL_TIMEOUT_MS = 25000;
// How long a queued job may take before it is counted as failed.
const JOB_TIMEOUT_MS = 30000;

// Resolves once `job` is in `ended`, the time is up or `cancellable` is
// cancelled. `watch` is given the function to call when a job ends.
function jobEnded(job, ended, watch, cancellable) {
    if (ended.has(job) || cancellable?.is_cancelled())
        return Promise.resolve();
    let timerId = 0;
    let cancelId = 0;
    return new Promise(resolve => {
        timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, JOB_TIMEOUT_MS, () => {
            timerId = 0;
            resolve();
            return GLib.SOURCE_REMOVE;
        });
        cancelId = cancellable?.connect(() => resolve()) ?? 0;
        watch(path => {
            if (path === job)
                resolve();
        });
    }).finally(() => {
        if (timerId)
            GLib.source_remove(timerId);
        if (cancelId)
            cancellable.disconnect(cancelId);
        watch(null);
    });
}

// Queues `method` (StartUnit, RestartUnit) for `unit` and waits for the job
// to end: systemd sends JobRemoved to the caller that queued it. Resolves to
// true when the job is done; to false when it failed, when the unit does
// not exist, when systemd is not on the bus, or when cancelled. Never
// throws and writes nothing to the journal: a missing engine is not an
// error here.
async function unitJob(method, unit, cancellable, bus) {
    const ended = new Map();
    let onEnded = null;
    const signalId = bus.signal_subscribe(NAME, MANAGER, 'JobRemoved', PATH, null, Gio.DBusSignalFlags.NONE,
        (_bus, _sender, _path, _iface, _signal, parameters) => {
            const [, job, , result] = parameters.deepUnpack();
            ended.set(job, result);
            onEnded?.(job);
        });
    try {
        const reply = await bus.call(NAME, PATH, MANAGER, method, new GLib.Variant('(ss)', [unit, 'replace']),
            new GLib.VariantType('(o)'), Gio.DBusCallFlags.NONE, CALL_TIMEOUT_MS, cancellable);
        const [job] = reply.deepUnpack();
        await jobEnded(job, ended, callback => (onEnded = callback), cancellable);
        return ended.get(job) === 'done';
    } catch (e) {
        return false;
    } finally {
        bus.signal_unsubscribe(signalId);
    }
}

export function startUnit(unit, cancellable = null, bus = Gio.DBus.session) {
    return unitJob('StartUnit', unit, cancellable, bus);
}

export function restartUnit(unit, cancellable = null, bus = Gio.DBus.session) {
    return unitJob('RestartUnit', unit, cancellable, bus);
}
