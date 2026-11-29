// SPDX-License-Identifier: GPL-2.0-or-later
// The one engine release this version of the extension installs, pinned
// here and nowhere else: no remote manifest is read. A new engine release
// means a new version of the extension with these lines changed.
//
// The archive holds landline-engine-<version>/engine/ (landlined,
// landlinectl, landline-le-params, lib/, locale/, LICENSE, VERSION) and
// landline-engine-<version>/system/ (landline-setup, the polkit policy, the
// user unit and the obex drop-in).
//
// setupSha256 and leParamsSha256 are the sums of system/landline-setup and
// engine/landline-le-params inside that archive. They are written into the
// script that runs as root (lib/engineInstall.js, bootstrapScript()): it
// copies those two files out of the home folder and runs them only if the
// copies have these very sums.

export const ENGINE_RELEASE = Object.freeze({
    version: '0.3.1',
    arch: 'x86_64',
    url: 'https://github.com/d101c/landline/releases/download/engine-v0.3.1/landline-engine-0.3.1-x86_64.tar.zst',
    // sha256sum of the published archive (6643082 bytes) and of the two
    // files of it that the system step runs as root.
    sha256: '394de17f2a4814575509450d00c03cfdc914f871ab65850c265c669753002f83',
    setupSha256: 'ddbaf07a39da535b8a8ee53b1f426cfff85303cca70ab404a01f0313589d9b01',
    leParamsSha256: '0a09cb0f97c734ad0d1a151fc0aafd1abd93836d091c913ccf8c9cc8519d3719',
});
