// SPDX-License-Identifier: GPL-2.0-or-later
// The names this extension shares with the engine and its installers, in one
// place. The uuid, settings schema and gettext domain live in metadata.json.

// Prefix of what the extension writes to the journal.
export const LOG_PREFIX = 'landline';

// The systemd user unit of the engine.
export const ENGINE_UNIT = 'landline-engine.service';

// The socket of the engine, below $XDG_RUNTIME_DIR.
export const SOCKET_PATH = ['landline', 'landlined.sock'];

// The system setup helper. Only the copy owned by root is ever run through
// pkexec; the ones below the home directory are only asked for their status:
// first the one installer/install-engine.sh leaves, then the one of
// scripts/install-local.sh.
export const ROOT_HELPER = '/usr/local/libexec/landline/landline-setup';

// The engine's daemon and the file that holds its version, in the directory
// of the engine.
export const ENGINE_DAEMON = 'landlined';
export const ENGINE_VERSION_FILE = 'VERSION';

// The engine in the home folder, where installer/install-engine.sh and
// scripts/install-local.sh put it.
export const LOCAL_ENGINE_DIR = ['.local', 'lib', 'landline', 'engine'];

// Where a distribution package (deb, rpm, Arch) puts the engine, its VERSION
// file and the setup helper: /usr/libexec on Debian, Ubuntu and Fedora,
// /usr/lib on Arch. An engine found there belongs to the package manager.
export const SYSTEM_ENGINE_DIRS = ['/usr/libexec/landline', '/usr/lib/landline'];
export const SYSTEM_HELPER = 'landline-setup';
export const LOCAL_HELPERS = [
    ['.local', 'lib', 'landline', 'engine', 'system', 'landline-setup'],
    ['.local', 'lib', 'landline', 'landline-setup'],
];
