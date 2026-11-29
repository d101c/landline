# Landline

Your iPhone's calls, messages and notifications on the GNOME desktop.

Landline links an iPhone to a GNOME computer over Bluetooth. A dot in the top bar says the phone is
linked. When a message or a call arrives the dot grows into a pill, and a card under it lets you answer:
type a reply to an SMS or iMessage, answer or decline a call, choose where the call sound plays.
Notifications of the other iPhone apps appear in the GNOME notification list.

Nothing is installed on the iPhone. No account, no cloud service: calls, messages and notifications
only travel over Bluetooth, and the computer presents itself to the iPhone as a Bluetooth accessory,
the way a car or a watch does.

| | |
|---|---|
| ![The menu, iPhone linked](docs/ego/captures/1-menu.png) | ![A message and its reply card](docs/ego/captures/2-reply.png) |
| ![An incoming call](docs/ego/captures/3-call.png) | ![Setting up: finding the iPhone](docs/ego/captures/4-setup.png) |

The screenshots use made-up data.

## Two parts

- **The extension** (`extension/`) is the interface: the indicator, the cards, the setup dialog, the
  settings window. It is written in GJS and published on extensions.gnome.org.
- **The engine** (`engine/`) does the Bluetooth work. It is a small C++ service (`landlined`) that runs
  in your session and talks to BlueZ; the extension talks to it through a Unix socket. It is a separate
  program, installed separately: the extension never downloads, installs, updates or removes it. A
  command-line tool, `landlinectl`, comes with it for diagnostics.

## Requirements

- GNOME Shell 51 (Wayland or X11)
- BlueZ 5.7x or later with `obexd` (packages `bluez` and `bluez-obexd`), and a Bluetooth adapter that
  supports both Bluetooth Classic and Low Energy
- PipeWire with WirePlumber (for the call sound)
- systemd (the engine runs as a user service)
- for the installer script: an x86_64 computer, with `curl` and `zstd`
- an iPhone; development was done with iOS 26

## Install

There are two ways. Both are run in a terminal, by you; when the engine is missing, Phone Settings ›
Engine shows the same commands as text and runs nothing itself.

### With your system's packages

The package holds the engine and the extension together, sets the Bluetooth settings an iPhone needs
(below), and is updated with the rest of the system.

Ubuntu:

```sh
sudo add-apt-repository ppa:d101c101d/landline
sudo apt install landline
```

Fedora:

```sh
sudo dnf copr enable d101c/landline
sudo dnf install landline
```

Arch: `packaging/arch/PKGBUILD` builds the same package.

Then restart the computer: the extension is turned on at your next login.

### On any other system: the installer script, then the extension

1. **Install the engine** (x86_64):

   ```sh
   curl -fsSL https://raw.githubusercontent.com/d101c/landline/main/installer/install-engine.sh | bash
   ```

   or, from a copy of this repository, `installer/install-engine.sh`. It says what it does, step by
   step:

   | Step | What happens |
   |---|---|
   | Download | the engine release pinned in the script, from GitHub |
   | Check | its SHA-256 must match the one written in the script; otherwise it is thrown away |
   | Install | unpacked into `~/.local/lib/landline/engine`; the engine you had stays beside it |
   | Start | the user service is written, enabled and started; the script waits for the engine's socket |
   | Bluetooth settings | only if this computer needs them: your administrator password (sudo), once |

   No root for the engine itself: it lives in your home folder and runs as a user service. Run the
   same command again to update. Other commands of the script: `status`, `rollback` (back to the
   engine you had before the last update), `uninstall`; `--no-system` never asks for the password.
   Piped from `curl`, they go after `bash -s --`, as in `… | bash -s -- status`.

2. **Install the extension**, from extensions.gnome.org once it is published there, or from this
   repository:

   ```sh
   scripts/pack-extension.sh
   gnome-extensions install --force dist/landline@d101c.github.io.shell-extension.zip
   ```

   Log out and back in (on Wayland the Shell only discovers a new extension at startup), then turn it
   on in the Extensions app, or with `gnome-extensions enable landline@d101c.github.io`.

When a later version of the extension is made for a newer engine, the menu says so with **Update the
Engine…**, which opens the same page of Phone Settings: update the package, or run the installer
script again.

What the installer script puts where:

| Where | What |
|---|---|
| `~/.local/lib/landline/engine/` | `landlined`, `landlinectl`, the `landline-le-params` helper, libraries, translations, the engine's licence, `VERSION`, and `system/` (the setup helper and its polkit action) |
| `~/.local/lib/landline/engine.old/` | the engine you had before the last update, if any |
| `~/.config/systemd/user/landline-engine.service` | the user service |
| `~/.config/systemd/user/obex.service.d/landline.conf` | restarts BlueZ's `obexd` if it stops in error at login |

A distribution package puts the engine in `/usr/libexec/landline` (`/usr/lib/landline` on Arch) and
the user service in `/usr/lib/systemd/user`.

### Bluetooth settings an iPhone needs

Two system settings must be in place before pairing. Many systems already have them, and then
nothing is asked.

- **BlueZ experimental mode**, only with BlueZ older than 5.88: without it there is no Bluetooth LE
  link to the iPhone, so no notifications.
- **L2CAP ERTM enabled**: some systems turn it off (an old workaround for Xbox controllers). Without it
  messages and contacts cannot be read.

A distribution package sets them when it is installed. The installer script does it in its last step:
as root, it copies the setup helper and the `landline-le-params` helper out of your home folder,
checks the SHA-256 of the copies against the values written in the script, and only then runs that
copy, which installs itself in `/usr/local/libexec/landline/`. The helper writes a systemd drop-in for
`bluetooth.service` (only if experimental mode is needed), a small unit that keeps ERTM enabled and a
polkit action, and restarts Bluetooth only if experimental mode has to be turned on (Bluetooth
keyboards, mice and headsets drop for a few seconds). By hand, without changing anything first:

```sh
~/.local/lib/landline/engine/system/landline-setup status
~/.local/lib/landline/engine/system/landline-setup apply --dry-run
sudo ~/.local/lib/landline/engine/system/landline-setup apply
```

`revert` removes everything `apply` wrote.

### Build the engine from source

For development, or on a machine the release does not cover. Build dependencies, on Debian and Ubuntu:

```sh
sudo apt install build-essential cmake ninja-build pkg-config gettext git \
    libglib2.0-dev libsecret-1-dev libssl-dev libavahi-client-dev \
    libnotify-dev
sudo apt install bluez bluez-obexd
```

Then:

```sh
git clone https://github.com/d101c/landline.git
cd landline
scripts/build-engine.sh        # configures, builds, runs the unit tests
scripts/install-local.sh       # installs engine and extension for your user, no root needed
```

The first configuration downloads nlohmann/json and GoogleTest. `install-local.sh --dry-run` prints
what would be done without doing it; it puts the setup helper in `~/.local/lib/landline/landline-setup`
(run `sudo ~/.local/lib/landline/landline-setup apply` once). The installer script recognizes an
engine installed this way and never replaces it unless asked to (`--replace`). These scripts print
their messages in French.

## Link your iPhone

1. Click the phone glyph in the top bar. The setup dialog opens.
2. If a Bluetooth setting is missing, the first step says which one and offers to change it.
3. On the iPhone, open Settings › Bluetooth and keep that page open. The computer appears in the list;
   tap it.
4. Both devices show a six-digit code. Check that they match, confirm on the computer, tap Pair on the
   iPhone.
5. On the iPhone, tap the ⓘ next to the computer's name and turn on **Show Message Notifications**,
   **Sync Contacts** and **Share System Notifications**. The dialog ticks each one as it comes on.
6. Send yourself a message to see it arrive.

After that the iPhone links by itself whenever it is in range.

## Uninstall

Installed with a package: remove the package (`sudo apt remove landline`, `sudo dnf remove landline`);
it puts the Bluetooth settings back.

Installed with the installer script:

```sh
curl -fsSL https://raw.githubusercontent.com/d101c/landline/main/installer/install-engine.sh | bash -s -- uninstall --system
```

stops the service and removes the engine and the files written for it; `--system` also undoes the
Bluetooth settings (password). Your pairing and settings are kept. Then remove the extension in the
Extensions app.

From a source install:

```sh
sudo /usr/local/libexec/landline/landline-setup revert   # only if you ran "apply"
scripts/uninstall-local.sh            # add --purge to remove kept messages and settings too
```

On the iPhone: Settings › Bluetooth › ⓘ next to the computer › Forget This Device.

## Known limits

- iPhone only.
- Replies can be typed for SMS and iMessage. For WhatsApp, Telegram and Signal the notification is
  shown and "Open in …" opens the official app or web client; nothing is sent from Landline itself.
- Photos, voice messages and other attachments are not shown. A group conversation cannot be started
  from the computer.
- The extension is inactive on the lock screen.
- One iPhone at a time.
- The call sound depends on the Bluetooth adapter and on PipeWire's hands-free support; on some
  machines it is better left on the iPhone (there is a button for that on the call card).
- Interface in English only for now.

## Development

```sh
tests/run.sh                # state model, engine client and the installer script, against stand-ins
installer/tests/run.sh      # the installer script alone, in a temporary home folder
system/tests/run.sh         # the system setup helper, in fake roots
system/tests/install.sh     # install and uninstall scripts, in a fake home
scripts/build-engine.sh     # engine build and unit tests
tools/shell-test/run.sh     # the extension in a headless GNOME Shell, with a fake engine
```

Design notes are in `docs/` (in French).

## Licence

- The extension (`extension/`), the system helper (`system/`), the installer (`installer/`) and the
  scripts are under GPL-2.0-or-later: see `extension/LICENSE`.
- The engine (`engine/`) is derived from [Tether](https://github.com/zackb/tether) by Zack Bartel and
  stays under the MIT licence: see `engine/LICENSE` and `NOTICE.md`.

## Thanks

To Zack Bartel for Tether, whose Bluetooth work and field notes (`engine/docs/BLUETOOTH.md`) made this
possible, and to the projects Tether itself credits: BlueFerry, ancs4linux and BlueZ.

iPhone is a trademark of Apple Inc. This project is not affiliated with or endorsed by Apple.
