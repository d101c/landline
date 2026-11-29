// SPDX-License-Identifier: GPL-2.0-or-later
// A stand-in for the systemd user manager on the private bus of the test
// Shell: gjs -m tools/shell-test/faux-systemd.js
// It owns org.freedesktop.systemd1, writes each call down in
// $FAUX_SYSTEMD_LOG ("<method> <unit>") and starts nothing.
//   StartUnit    fails, as if the unit did not exist.
//   RestartUnit  asks the fake engine to come back (scenario "relance",
//                written to the scenario pipe of inner.sh) and its job ends
//                "done"; while the file $FAUX_SYSTEMD_REFUSE exists the job
//                ends "failed" and nothing is asked.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const XML = `<node>
  <interface name="org.freedesktop.systemd1.Manager">
    <method name="StartUnit">
      <arg type="s" direction="in" name="name"/>
      <arg type="s" direction="in" name="mode"/>
      <arg type="o" direction="out" name="job"/>
    </method>
    <method name="RestartUnit">
      <arg type="s" direction="in" name="name"/>
      <arg type="s" direction="in" name="mode"/>
      <arg type="o" direction="out" name="job"/>
    </method>
    <signal name="JobRemoved">
      <arg type="u" name="id"/>
      <arg type="o" name="job"/>
      <arg type="s" name="unit"/>
      <arg type="s" name="result"/>
    </signal>
  </interface>
</node>`;

const log = GLib.getenv('FAUX_SYSTEMD_LOG');
const refuse = GLib.getenv('FAUX_SYSTEMD_REFUSE');
const pipe = `${GLib.get_user_runtime_dir()}/scenario`;

function note(line) {
    if (!log)
        return;
    const stream = Gio.File.new_for_path(log).append_to(Gio.FileCreateFlags.NONE, null);
    stream.write_all(new TextEncoder().encode(`${line}\n`), null);
    stream.close(null);
}

let jobs = 0;
const manager = {
    StartUnitAsync([unit], invocation) {
        note(`StartUnit ${unit}`);
        invocation.return_dbus_error('org.freedesktop.systemd1.NoSuchUnit', `Unit ${unit} not found.`);
    },

    RestartUnitAsync([unit], invocation) {
        note(`RestartUnit ${unit}`);
        const id = ++jobs;
        const job = `/org/freedesktop/systemd1/job/${id}`;
        const refused = refuse !== null && GLib.file_test(refuse, GLib.FileTest.EXISTS);
        if (!refused && GLib.file_test(pipe, GLib.FileTest.EXISTS)) {
            Gio.Subprocess.new(['timeout', '2', 'bash', '-c', 'echo relance > "$0"', pipe],
                Gio.SubprocessFlags.NONE);
        }
        invocation.return_value(new GLib.Variant('(o)', [job]));
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            exported.emit_signal('JobRemoved',
                new GLib.Variant('(uoss)', [id, job, unit, refused ? 'failed' : 'done']));
            return GLib.SOURCE_REMOVE;
        });
    },
};

const exported = Gio.DBusExportedObject.wrapJSObject(XML, manager);
const loop = new GLib.MainLoop(null, false);
Gio.bus_own_name(Gio.BusType.SESSION, 'org.freedesktop.systemd1', Gio.BusNameOwnerFlags.NONE,
    connection => exported.export(connection, '/org/freedesktop/systemd1'), null, () => loop.quit());
loop.run();
