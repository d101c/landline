// SPDX-License-Identifier: GPL-2.0-or-later
// Phone Settings › Engine: says which engine is installed and whether it
// answers, and, when it is missing or older than the one this extension was
// made for, shows how to install it: commands for a terminal, as text that
// can be selected. The page installs, updates and removes nothing, and
// starts no program.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {findEngine} from './engineFiles.js';
import {engineSocket, phoneLinked, probeEngine} from './engineProbe.js';
import {ENGINE_VERSION} from './engineRelease.js';
import {INSTALL_COMMANDS, UNINSTALL_COMMANDS, engineState} from './engineState.js';
import {LOG_PREFIX} from './names.js';

// The drawing shown for each situation (illustrations/engine-<name>.svg).
const DRAWINGS = {missing: 'download', installed: 'start', phone: 'phone'};

// Commands as text: selectable, never run from here.
function commandBlock(lines) {
    const label = new Gtk.Label({
        label: lines.join('\n'),
        selectable: true,
        xalign: 0,
        wrap: true,
        wrap_mode: Pango.WrapMode.WORD_CHAR,
        margin_top: 10, margin_bottom: 10, margin_start: 12, margin_end: 12,
    });
    label.add_css_class('monospace');
    const box = new Gtk.Box();
    box.add_css_class('card');
    box.append(label);
    return box;
}

function commandGroup(title, description, lines) {
    const group = new Adw.PreferencesGroup({title, description, visible: false});
    group.add(commandBlock(lines));
    return group;
}

// find, probe and linked: stand-ins, for tools/shell-test/engine-page.js.
// onLook({state, answers}) is called after each look at this computer.
export function buildEnginePage({window, settings, dir, gettext: _, wanted = ENGINE_VERSION,
    find = findEngine, probe = probeEngine, linked = phoneLinked, socket = engineSocket(), onLook = null}) {
    const page = new Adw.PreferencesPage({
        title: _('Engine'),
        icon_name: 'system-software-install-symbolic',
        name: 'engine',
    });
    const cancellable = new Gio.Cancellable();
    let engine = null;
    let answers = false;
    let hasPhone = false;
    let looking = false;

    // -- the top: a drawing, a sentence, one button ----------------------------------
    const hero = new Adw.PreferencesGroup();
    const top = new Gtk.Box({spacing: 18, margin_top: 6, margin_bottom: 6});
    const picture = new Gtk.Picture({
        can_shrink: true,
        content_fit: Gtk.ContentFit.CONTAIN,
        width_request: 168,
        height_request: 112,
        valign: Gtk.Align.CENTER,
    });
    picture.add_css_class('card');
    top.append(picture);
    const words = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6, valign: Gtk.Align.CENTER, hexpand: true});
    const title = new Gtk.Label({xalign: 0, wrap: true});
    title.add_css_class('title-2');
    const body = new Gtk.Label({xalign: 0, wrap: true});
    body.add_css_class('body');
    words.append(title);
    words.append(body);
    // Asks the Shell to open the setup in the top bar; runs nothing here.
    const link = new Gtk.Button({
        label: _('Link My iPhone…'),
        halign: Gtk.Align.START,
        margin_top: 8,
        visible: false,
    });
    link.add_css_class('suggested-action');
    link.add_css_class('pill');
    link.connect('clicked', () => {
        settings.set_boolean('tour-request', true);
        window.close();
    });
    words.append(link);
    top.append(words);
    hero.add(top);
    page.add(hero);

    // -- how to install: text only ----------------------------------------------------
    const how = new Adw.PreferencesGroup({visible: false});
    page.add(how);
    const packages = [
        commandGroup(_('Ubuntu'),
            _('The package holds the engine and sets the Bluetooth settings iPhones need. Updates come with the system’s.'),
            INSTALL_COMMANDS.ubuntu),
        commandGroup(_('Fedora'),
            _('The package holds the engine and sets the Bluetooth settings iPhones need. Updates come with the system’s.'),
            INSTALL_COMMANDS.fedora),
    ];
    const script = commandGroup('',
        _('The installer script downloads the engine (x86_64), checks it and puts it in your home folder. It asks for your password once if a Bluetooth setting is missing. Run it again to update.'),
        INSTALL_COMMANDS.script);
    for (const group of [...packages, script])
        page.add(group);
    const removal = commandGroup(_('Remove'),
        _('Stops the engine and removes it from your home folder. Your pairing and settings stay.'),
        UNINSTALL_COMMANDS);
    page.add(removal);

    const drawing = name => {
        picture.set_file(dir.get_child('illustrations').get_child(`engine-${DRAWINGS[name]}.svg`));
    };

    // The sentence for an engine that is installed and answers.
    const installedWords = () => {
        const v = engine.version;
        switch (engine.state) {
        case 'system':
            return v ? // Translators: %s is a version number, like 0.3.0.
                _('Version %s, installed with your system’s packages. It is updated with them.').replace('%s', v)
                : _('Installed with your system’s packages. It is updated with them.');
        case 'manual':
            return _('Built from source and installed by hand.');
        case 'outdated':
            // Translators: the first %s is the version installed, the second the newer one.
            return _('Version %s. Version %s is ready: the installer script below updates it.').replace('%s', v).replace('%s', wanted);
        case 'newer':
            // Translators: %s is a version number.
            return _('Version %s, newer than this extension knows. Nothing to do.').replace('%s', v);
        case 'unknown':
            return _('Its version cannot be read. The installer script below replaces it.');
        default:
            // Translators: %s is a version number.
            return _('Version %s, up to date.').replace('%s', v);
        }
    };

    const render = () => {
        const state = engine.state;
        const missing = state === 'absent';
        const fromScript = ['outdated', 'current', 'newer', 'unknown'].includes(state);
        how.visible = missing || state === 'outdated' || state === 'unknown';
        how.title = missing ? _('How to install') : _('How to update');
        how.description = missing
            ? _('The engine is a separate program. Open a terminal and use the way that fits this computer; nothing is run from this window. This page looks again when you come back to it.')
            : _('Run the installer script again in a terminal; nothing is run from this window. This page looks again when you come back to it.');
        script.title = missing ? _('Any other system') : _('Installer script');
        for (const group of packages)
            group.visible = missing;
        script.visible = how.visible;
        removal.visible = fromScript;
        link.visible = answers && !hasPhone;
        if (missing) {
            drawing('missing');
            title.label = _('Landline needs its engine');
            body.label = _('A small background service that talks to your iPhone. It is not part of the extension and is installed separately.');
        } else if (!answers) {
            drawing(state === 'outdated' ? 'missing' : 'installed');
            title.label = _('The engine does not answer');
            body.label = `${installedWords()} ${_('Landline starts it by itself; “Try Again” in the top bar menu asks once more.')}`;
        } else if (hasPhone) {
            drawing(state === 'outdated' ? 'missing' : 'phone');
            title.label = state === 'outdated' ? _('An update is ready') : _('Your iPhone is linked');
            body.label = installedWords();
        } else {
            drawing(state === 'outdated' ? 'missing' : 'phone');
            title.label = state === 'outdated' ? _('An update is ready') : _('The engine is running');
            body.label = `${installedWords()} ${_('Now link your iPhone: the pictures in the top bar show you where to tap.')}`;
        }
    };

    // Reads what is installed and asks the engine whether it answers and
    // whether an iPhone is linked. One look at a time.
    async function look() {
        if (looking || cancellable.is_cancelled())
            return;
        looking = true;
        try {
            const state = engineState(await find(cancellable), wanted);
            const up = state.installed && await probe(socket);
            const phone = up && await linked(socket);
            if (cancellable.is_cancelled())
                return;
            engine = state;
            answers = up;
            hasPhone = phone;
            render();
            onLook?.({state: state.state, answers});
        } finally {
            looking = false;
        }
    }
    const warn = e => console.warn(`${LOG_PREFIX}: engine page: ${e?.message ?? e}`);

    // Back from the terminal: what was installed there shows here.
    window.connect('notify::is-active', () => {
        if (window.is_active)
            look().catch(warn);
    });
    window.connect('close-request', () => {
        cancellable.cancel();
        return false;
    });

    drawing('installed');
    look().catch(warn);
    return page;
}
