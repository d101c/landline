// SPDX-License-Identifier: GPL-2.0-or-later
// The services whose notifications Landline can hand over (#49, #67): for
// each, the iPhone app it is recognised by, and where its official client is
// on this computer. This file is data: adding a service is adding an entry,
// and docs/services.md says how to fill and check one.
//
// Only official apps and official web clients, never a third-party client or
// wrapper of a service (an account can be banned for those). Nothing here is
// fetched at run time: the list ships with the extension.
//
//   name     the name shown on the card
//   bundles  the iOS bundle identifiers of the service's iPhone apps
//   desktop  the desktop file ids of its official desktop app (system
//            package, Flatpak, Snap); [] when it makes none for Linux
//   scheme   the link scheme that app opens (optional)
//   web      {name, home, conversation?}: its official web client, or null.
//            name: how the card calls it when it differs from the service's
//            name (null otherwise); home: the address opened
//   get      {name, url}: where its official desktop app is found, for a
//            suggestion when it is missing; null when there is none

export const SERVICES = {
    whatsapp: {
        name: 'WhatsApp',
        bundles: ['net.whatsapp.WhatsApp', 'net.whatsapp.WhatsAppSMB'],
        // There is no official WhatsApp app for Linux: its web client is
        // the way, never a third-party wrapper (#54).
        desktop: [],
        web: {name: 'WhatsApp Web', home: 'https://web.whatsapp.com/', conversation: true},
        get: null,
    },
    signal: {
        name: 'Signal',
        bundles: ['org.whispersystems.signal'],
        desktop: ['signal-desktop.desktop', 'org.signal.Signal.desktop', 'signal-desktop_signal-desktop.desktop',
            'signal.desktop'],
        scheme: 'sgnl',
        web: null,
        get: {name: 'Signal Desktop', url: 'https://signal.org/download/'},
    },
    telegram: {
        name: 'Telegram',
        bundles: ['ph.telegra.Telegraph'],
        desktop: ['org.telegram.desktop.desktop', 'telegramdesktop.desktop', 'telegram-desktop.desktop',
            'telegram-desktop_telegram-desktop.desktop'],
        scheme: 'tg',
        web: {name: 'Telegram Web', home: 'https://web.telegram.org/'},
        get: {name: 'Telegram Desktop', url: 'https://desktop.telegram.org/'},
    },
    teams: {
        name: 'Teams',
        bundles: ['com.microsoft.skype.teams'],
        desktop: ['com.microsoft.Teams.desktop', 'teams.desktop', 'teams-insiders.desktop'],
        scheme: 'msteams',
        web: {name: null, home: 'https://teams.microsoft.com/'},
        // Microsoft no longer makes a Teams app for Linux: the web client is the way.
        get: null,
    },
    discord: {
        name: 'Discord',
        bundles: ['com.hammerandchisel.discord'],
        desktop: ['com.discordapp.Discord.desktop', 'discord.desktop', 'discord_discord.desktop'],
        scheme: 'discord',
        web: {name: null, home: 'https://discord.com/app'},
        get: {name: 'Discord', url: 'https://discord.com/download'},
    },
    slack: {
        name: 'Slack',
        bundles: ['com.tinyspeck.chatlyio'],
        desktop: ['com.slack.Slack.desktop', 'slack.desktop', 'slack_slack.desktop'],
        scheme: 'slack',
        web: {name: null, home: 'https://app.slack.com/client'},
        get: {name: 'Slack', url: 'https://slack.com/downloads/linux'},
    },
    messenger: {
        name: 'Messenger',
        bundles: ['com.facebook.Messenger'],
        // Meta no longer makes a desktop app: messenger.com is the way.
        desktop: [],
        web: {name: 'Messenger', home: 'https://www.messenger.com/'},
        get: null,
    },
    // --- added with #67: each bundle identifier was read from Apple's App
    // Store lookup, each address opened, each desktop app is one its maker
    // publishes and verifies itself (27 November 2026).
    instagram: {
        name: 'Instagram',
        bundles: ['com.burbn.instagram'],
        desktop: [],
        web: {name: null, home: 'https://www.instagram.com/direct/inbox/'},
        get: null,
    },
    facebook: {
        name: 'Facebook',
        bundles: ['com.facebook.Facebook'],
        desktop: [],
        web: {name: null, home: 'https://www.facebook.com/notifications'},
        get: null,
    },
    x: {
        name: 'X',
        bundles: ['com.atebits.Tweetie2'],
        desktop: [],
        web: {name: null, home: 'https://x.com/messages'},
        get: null,
    },
    linkedin: {
        name: 'LinkedIn',
        bundles: ['com.linkedin.LinkedIn'],
        desktop: [],
        web: {name: null, home: 'https://www.linkedin.com/messaging/'},
        get: null,
    },
    reddit: {
        name: 'Reddit',
        bundles: ['com.reddit.Reddit'],
        desktop: [],
        web: {name: null, home: 'https://www.reddit.com/notifications/'},
        get: null,
    },
    bluesky: {
        name: 'Bluesky',
        bundles: ['xyz.blueskyweb.app'],
        desktop: [],
        web: {name: null, home: 'https://bsky.app/notifications'},
        get: null,
    },
    snapchat: {
        name: 'Snapchat',
        bundles: ['com.toyopagroup.picaboo'],
        desktop: [],
        web: {name: 'Snapchat for Web', home: 'https://www.snapchat.com/web/'},
        get: null,
    },
    gmail: {
        name: 'Gmail',
        bundles: ['com.google.Gmail'],
        desktop: [],
        web: {name: null, home: 'https://mail.google.com/'},
        get: null,
    },
    outlook: {
        name: 'Outlook',
        bundles: ['com.microsoft.Office.Outlook'],
        desktop: [],
        web: {name: null, home: 'https://outlook.office.com/mail/'},
        get: null,
    },
    protonmail: {
        name: 'Proton Mail',
        bundles: ['ch.protonmail.protonmail'],
        desktop: [],
        web: {name: null, home: 'https://mail.proton.me/'},
        get: null,
    },
    googlechat: {
        name: 'Google Chat',
        bundles: ['com.google.Dynamite'],
        desktop: [],
        web: {name: null, home: 'https://chat.google.com/'},
        get: null,
    },
    googlemeet: {
        name: 'Google Meet',
        bundles: ['com.google.Tachyon'],
        desktop: [],
        web: {name: null, home: 'https://meet.google.com/'},
        get: null,
    },
    zoom: {
        name: 'Zoom',
        bundles: ['us.zoom.videomeetings'],
        desktop: [],
        web: {name: null, home: 'https://app.zoom.us/wc'},
        get: null,
    },
    element: {
        name: 'Element',
        bundles: ['im.vector.app', 'io.element.elementx'],
        desktop: [],
        web: {name: 'Element Web', home: 'https://app.element.io/'},
        get: null,
    },
    threema: {
        name: 'Threema',
        bundles: ['ch.threema.iapp', 'ch.threema.work.iapp'],
        desktop: ['ch.threema.threema-desktop.desktop'],
        web: {name: 'Threema Web', home: 'https://web.threema.com/'},
        get: null,
    },
    viber: {
        name: 'Viber',
        bundles: ['com.viber'],
        // Viber has no web client: its desktop app, or nothing.
        desktop: ['com.viber.Viber.desktop'],
        web: null,
        get: {name: 'Viber for Desktop', url: 'https://www.viber.com/download/'},
    },
};
