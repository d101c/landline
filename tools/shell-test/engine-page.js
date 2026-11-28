// SPDX-License-Identifier: GPL-2.0-or-later
// Phone Settings › Engine, drawn in each of its states, without installing
// anything: gjs -m tools/shell-test/engine-page.js <folder for the pictures>
// Run by tools/shell-test/engine-page.sh (temporary HOME, a mutter with no
// screen). What is installed, whether the engine answers and whether an
// iPhone is linked are stand-ins given to the page.
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import Graphene from 'gi://Graphene';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import {buildEnginePage} from '../../extension/lib/enginePage.js';
import {INSTALL_COMMANDS, UNINSTALL_COMMANDS} from '../../extension/lib/engineState.js';

const [shots] = ARGV;
const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const extension = Gio.File.new_for_path(`${here}/../../extension`);
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    r();
    return GLib.SOURCE_REMOVE;
}));

const requests = [];
const settings = {set_boolean: (key, value) => requests.push(`${key}=${value}`)};

const app = new Adw.Application({application_id: 'io.github.d101c.landline.EnginePage'});
let n = 0;

async function shot(window, name) {
    let w = 0, h = 0;
    for (let i = 0; i < 40 && !(w > 0 && h > 0); i++) {
        await sleep(100);
        [w, h] = [window.get_width(), window.get_height()];
    }
    await sleep(300);
    const paintable = new Gtk.WidgetPaintable({widget: window.get_content()});
    const snapshot = new Gtk.Snapshot();
    // The window's own background is not part of its content.
    const background = new Gdk.RGBA();
    background.parse(Adw.StyleManager.get_default().dark ? '#222226' : '#fafafb');
    snapshot.append_color(background, new Graphene.Rect({origin: new Graphene.Point({x: 0, y: 0}), size: new Graphene.Size({width: w, height: h})}));
    paintable.snapshot(snapshot, w, h);
    const node = snapshot.to_node();
    if (!node)
        throw new Error(`nothing drawn (${w}×${h})`);
    const texture = window.get_native().get_renderer().render_texture(node, null);
    texture.save_to_png(`${shots}/engine-${String(++n).padStart(2, '0')}-${name}.png`);
}

// A few checks besides the pictures: the exit status says whether they held.
let failures = 0;
function expect(label, got, want) {
    const a = JSON.stringify(got), b = JSON.stringify(want);
    if (a === b) {
        print(`ok   ${label}`);
    } else {
        failures++;
        printerr(`FAIL ${label}: ${a} instead of ${b}`);
    }
}

function widgets(widget, type, found = []) {
    if (widget instanceof type)
        found.push(widget);
    for (let c = widget.get_first_child(); c; c = c.get_next_sibling())
        widgets(c, type, found);
    return found;
}

// The buttons of the page that can be clicked, by their label.
const buttons = window => widgets(window.get_content(), Gtk.Button)
    .filter(b => b.get_mapped() && b.label).map(b => b.label);
// The commands shown: selectable text, in the order of the page.
const commands = window => widgets(window.get_content(), Gtk.Label)
    .filter(l => l.get_mapped() && l.has_css_class('monospace')).map(l => [l.label, l.selectable]);
const says = (window, text) => widgets(window.get_content(), Gtk.Label).some(l => l.get_mapped() && l.label.includes(text));

// A window with the page. found: what is installed; answers, phone: what
// the engine says.
function open({found = null, answers = false, phone = false}, scheme = Adw.ColorScheme.FORCE_DARK) {
    Adw.StyleManager.get_default().color_scheme = scheme;
    const window = new Adw.PreferencesWindow({application: app, default_width: 720, default_height: 900});
    const looks = [];
    const page = buildEnginePage({
        window, settings, dir: extension, gettext: s => s, wanted: '0.2.0',
        find: async () => found, probe: async () => answers, linked: async () => phone,
        socket: '/nonexistent', onLook: look => looks.push(look),
    });
    window.add(page);
    window.present();
    return {window, looks};
}

const script = [INSTALL_COMMANDS.script.join('\n'), true];

async function main() {
    let {window, looks} = open({});
    await shot(window, 'absent');
    expect('no engine: said', says(window, 'Landline needs its engine'), true);
    expect('no engine: every way to install, as selectable text',
        commands(window), [[INSTALL_COMMANDS.ubuntu.join('\n'), true], [INSTALL_COMMANDS.fedora.join('\n'), true], script]);
    expect('no engine: no button at all', buttons(window), []);
    expect('the window is told what was found', looks, [{state: 'absent', answers: false}]);
    window.destroy();

    ({window, looks} = open({found: {where: 'home', version: '0.1.0'}, answers: true, phone: true}));
    await shot(window, 'update');
    expect('older engine: an update is ready', says(window, 'An update is ready'), true);
    expect('older engine: the script, and how to remove', commands(window), [script, [UNINSTALL_COMMANDS.join('\n'), true]]);
    expect('older engine, iPhone linked: no button', buttons(window), []);
    window.destroy();

    ({window, looks} = open({found: {where: 'home', version: '0.2.0'}, answers: true}));
    await shot(window, 'running');
    expect('current engine, no iPhone: Link My iPhone…, and nothing else', buttons(window), ['Link My iPhone…']);
    expect('current engine: only how to remove', commands(window), [[UNINSTALL_COMMANDS.join('\n'), true]]);
    widgets(window.get_content(), Gtk.Button).find(b => b.label === 'Link My iPhone…').emit('clicked');
    expect('Link My iPhone…: asks the Shell, runs nothing', requests, ['tour-request=true']);
    window.destroy();

    ({window, looks} = open({found: {where: 'home', version: '0.2.0'}}));
    await shot(window, 'silent');
    expect('installed but silent: said', says(window, 'The engine does not answer'), true);
    expect('installed but silent: the window is told', looks, [{state: 'current', answers: false}]);
    expect('installed but silent: no button', buttons(window), []);
    window.destroy();

    ({window, looks} = open({found: {where: 'system', version: '0.3.0'}, answers: true, phone: true}, Adw.ColorScheme.FORCE_LIGHT));
    await shot(window, 'package-light');
    expect('engine of a package: said', says(window, 'installed with your system’s packages'), true);
    expect('engine of a package: no command, no button', [commands(window), buttons(window)], [[], []]);
    window.destroy();

    ({window, looks} = open({found: {where: 'home', version: null}, answers: true, phone: true}, Adw.ColorScheme.FORCE_LIGHT));
    await shot(window, 'manual-light');
    expect('built from source: no command, no button', [commands(window), buttons(window)], [[], []]);
    window.destroy();
    app.quit();
}

app.connect('activate', () => {
    app.hold();
    main().catch(e => {
        failures++;
        printerr(`${e}\n${e.stack}`);
        app.quit();
    });
});
app.run([]);
if (failures > 0)
    imports.system.exit(1);
