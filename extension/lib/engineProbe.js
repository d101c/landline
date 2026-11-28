// SPDX-License-Identifier: GPL-2.0-or-later
// One question to the engine on its socket, from the preferences window:
// does it answer, is an iPhone linked. No Shell import.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {SOCKET_PATH} from './names.js';

Gio._promisify(Gio.SocketClient.prototype, 'connect_async');
Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');
Gio._promisify(Gio.OutputStream.prototype, 'write_bytes_async');

const PROBE_TIMEOUT_MS = 2000;
// The engine may send other lines before the answer: no more than this many
// are read.
const MAX_LINES = 50;

export function engineSocket(runtimeDir = GLib.get_user_runtime_dir()) {
    return GLib.build_filenamev([runtimeDir, ...SOCKET_PATH]);
}

// Resolves to true when the engine answers protocol_info within timeoutMs.
export async function probeEngine(socketPath, timeoutMs = PROBE_TIMEOUT_MS) {
    return await askEngine(socketPath, 'protocol_info', timeoutMs) !== null;
}

// Resolves to true when the engine says an iPhone is paired and its bond is
// whole.
export async function phoneLinked(socketPath, timeoutMs = PROBE_TIMEOUT_MS) {
    const status = await askEngine(socketPath, 'bt_status', timeoutMs);
    return Boolean(status?.device_address) && status?.bond_state === 'ok';
}

// One command on the engine's socket; resolves to its answer, or null.
export async function askEngine(socketPath, command, timeoutMs = PROBE_TIMEOUT_MS) {
    const cancellable = new Gio.Cancellable();
    let timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
        timerId = 0;
        cancellable.cancel();
        return GLib.SOURCE_REMOVE;
    });
    let connection = null;
    try {
        const client = new Gio.SocketClient();
        connection = await client.connect_async(Gio.UnixSocketAddress.new(socketPath), cancellable);
        await connection.get_output_stream().write_bytes_async(
            new GLib.Bytes(new TextEncoder().encode(`${JSON.stringify({command})}\n`)),
            GLib.PRIORITY_DEFAULT, cancellable);
        const input = new Gio.DataInputStream({base_stream: connection.get_input_stream()});
        for (let i = 0; i < MAX_LINES; i++) {
            const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, cancellable);
            if (line === null)
                return null;
            try {
                const answer = JSON.parse(new TextDecoder().decode(line));
                if (answer?.command === command)
                    return answer;
            } catch (e) {
                // A bare OK or another line: read on.
            }
        }
        return null;
    } catch (e) {
        return null;
    } finally {
        if (timerId)
            GLib.source_remove(timerId);
        connection?.close(null);
    }
}
