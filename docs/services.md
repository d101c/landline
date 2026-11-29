# Adding a service

When a notification of another iPhone app arrives, Landline can hand it over to that service's
official client on the computer: its desktop app when it is installed, its web client otherwise.
The services it knows are listed in `extension/lib/services.js`. That file is data: adding a
service is adding one entry.

## The rule

Only official apps and official web clients. Never a third-party client or a wrapper of a
service, even a popular one: an account can be banned for using those, and Landline would be the
one that sent the user there.

## An entry

```js
threema: {
    name: 'Threema',
    bundles: ['ch.threema.iapp', 'ch.threema.work.iapp'],
    desktop: ['ch.threema.threema-desktop.desktop'],
    web: {name: 'Threema Web', home: 'https://web.threema.com/'},
    get: null,
},
```

| Field | What it is | How to check it |
|---|---|---|
| `name` | the name shown on the card | the name of the app in the App Store |
| `bundles` | the iOS bundle identifiers of the service's iPhone apps | `curl 'https://itunes.apple.com/search?term=<name>&entity=software&limit=3'` and read `bundleId` of the app whose `sellerName` is the service's own company |
| `desktop` | the desktop file ids of its official desktop app; `[]` when it makes none for Linux | the package the maker publishes itself. On Flathub, only an app marked as verified by its maker counts |
| `scheme` | the link scheme that app opens (optional) | the maker's documentation |
| `web` | `{name, home}`: its official web client, or `null` | open `home` in a browser: it must be the service's own domain. `name` only when the web client has a name of its own ("WhatsApp Web"), `null` otherwise |
| `get` | `{name, url}`: where its official desktop app is downloaded, or `null` | the maker's own download page |

An entry needs at least one way to open the service: a desktop app or a web client.

## Before sending the change

```sh
gjs -m tests/apps.test.js
```

The test reads every entry: fields, https addresses, no bundle identifier listed twice. In the
pull request, say where each identifier and address was checked.

Opening a conversation directly (rather than the client's home) is a separate matter, in
`extension/lib/replyLinks.js`: it is only done where the link is reliable.
