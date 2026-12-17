<p align="center">
  <img src="public/icon.svg" width="88" height="88" alt="Scene Margin icon">
</p>

<h1 align="center">Scene Margin</h1>

<p align="center">
  <strong>A screenwriting editor you host yourself.</strong><br>
  Film · Television · Stage · Podcasts · Video · Games
</p>

<p align="center">
  <a href="FEATURES.md">Features</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#desktop-app">Desktop app</a> ·
  <a href="#self-hosting">Self-hosting</a> ·
  <a href="#plugins">Plugins</a> ·
  <a href="ROADMAP.md">Roadmap</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img alt="Version 1.1.0" src="https://img.shields.io/badge/version-1.1.0-1f6b52">
  <img alt="Windows-focused" src="https://img.shields.io/badge/platform-Windows--focused-1f6b52">
  <img alt="Node 24 or later" src="https://img.shields.io/badge/node-%E2%89%A524-1f6b52">
  <img alt="License: source-available" src="https://img.shields.io/badge/license-source--available-8fd3b4">
</p>

---

Pick a project type and Scene Margin sets up a formatted draft, with real pages that print the way they look on screen. Scripts save in your browser first and then on your own server, so they follow you between devices. It's free for any writing, including paid work, and **your scripts are always yours**.

> **Windows-focused for now.** Scene Margin 1.0 is built and tested on Windows, in Edge and Chromium. The server runs anywhere Node 24 does and is also tested on Linux, but the writing app hasn't been tested in browsers on macOS or Linux yet, and some things, such as fonts and spellcheck, may behave differently there. A desktop app built with Electron is on the way, to give every platform the same experience: see [Desktop app](#desktop-app).

- **Industry formatting.** 12-point Courier pages, (MORE) and (CONT'D), scene numbers like 12A, dual dialogue.
- **Fast typing.** Enter and Tab move between elements, with autocomplete for characters and places.
- **Final Draft, Fountain and Word.** Import and export Final Draft, Fountain and Word, with a warning before an export drops anything.
- **Projects with tabs.** Nested tabs, side-by-side editing, comments, tables and images.
- **Hard to lose work.** Version history, a 30-day trash, conflict copies, daily backups to other drives that are checked regularly, and an app that opens even when the server is down.
- **Plugins.** Sandboxed, permission-based, and yours to write or sell.

See **[FEATURES.md](FEATURES.md)** for the full list.

## Run it

You need Node 24 and npm.

```sh
npm ci
npm run build
SCENEMARGIN_SITE=dist npm start
```

In Windows PowerShell, run `$env:SCENEMARGIN_SITE = 'dist'; npm start` for the last step. Scripts are stored in `server/data/`.

Open the site straight away and choose a passphrase. Whoever visits first sets it, so don't leave a new server reachable by others before you do. If you forget it, run `node server/server.mjs reset-passphrase` and choose a new one. Scripts aren't touched.

**Or skip the build:** download `scene-margin-1.1.0.zip` from [Releases](https://github.com/Silverfox0338/scene-margin/releases), unzip it, and run `node server.mjs` in that folder. Scripts are stored in its `data` folder.

For development, `npm run dev` starts Vite without script storage, so drafts stay in that browser.

## Desktop app

The desktop app runs Scene Margin in its own window, with no browser and no setup. Download the Windows installer, `scene-margin-1.1.0-win-x64.exe`, from [Releases](https://github.com/Silverfox0338/scene-margin/releases). To run it from the source instead:

```sh
npm ci
npm run desktop
```

On first launch it asks two things:

- **How to run it.** **Offline** is recommended when you write on your own: nothing runs in the background. **Local server** also runs the Scene Margin server privately inside the app, for version history, a 30-day trash and daily snapshots. There's no passphrase, because only the app can reach that server.
- **Where to save your scripts.** Any folder, on this computer or an external drive. The default is `Documents/Scene Margin`.

Either way, each script is saved as its own `.scenemargin.json` file in that folder, in the same format as a downloaded backup, so you can copy one to another computer and import it. A deleted script goes to the computer's own trash. In local server mode, the server keeps its data in a `Scene Margin server` folder beside the scripts.

**Export → PDF** saves a PDF straight to a file, at the script's paper size and margins, without the print dialog.

**Storage**, at the top of the scripts page, switches between the two and shows where your scripts are. **Change folder…** there copies your scripts to another folder or switches to one you used before. On macOS the same settings are also in the File menu. Plugins and preferences are kept by the app itself, not in the scripts folder.

`npm run desktop:package` builds an installer for the platform you run it on into `release/desktop/`: an NSIS installer on Windows, a DMG on macOS, and an AppImage and .deb on Linux. The desktop app has only been tested on Windows so far.

## Self-hosting

### HTTPS

Without HTTPS, anyone who can see the network traffic can read the passphrase and scripts. Either give the server a certificate:

```sh
node server/server.mjs --host 0.0.0.0 --port 8443 --tls-cert cert.pem --tls-key key.pem --redirect-port 8787
```

or put Caddy, nginx or another proxy in front and start the server with `--behind-proxy`:

```sh
node server/server.mjs --behind-proxy --allow-host scripts.example.com
```

- A renewed certificate is picked up within a minute, without a restart. `--redirect-port` is optional and sends plain HTTP visitors to HTTPS. On a home network, [mkcert](https://github.com/FiloSottile/mkcert) makes certificates your own devices trust.
- With `--behind-proxy`, the proxy must pass on the `Host` header and set `X-Forwarded-Proto` (Caddy does both). Only use it when the server can be reached through the proxy alone.
- To block DNS rebinding, the server only answers IP addresses, single-word names and names ending in `.local` or `.home.arpa`. Add other domains with `--allow-host`, once per name.

### Backups

Every day the server snapshots all scripts to `data/snapshots/` and keeps 14. To also copy them to another drive, such as a USB drive or NAS share, add `--backup-dir` once per folder:

```sh
node server/server.mjs --backup-dir /mnt/usb/scenemargin --backup-keep 30
```

- Copies are checked after writing, and a drive that was away catches up when it returns.
- At start and then every 7 days, the server opens every snapshot and copy and reads each script in it, as a restore would, and logs any that can't be restored. `--check-backups-days` changes how often, and 0 turns the checks off.
- The server never creates a missing backup folder, so an unmounted drive can't fill the system disk. It logs the problem and retries hourly.
- To restore, stop the server and put a copy in place of `data/scripts.db`.

### Settings as environment variables

| Option | Variable |
|---|---|
| `--tls-cert`, `--tls-key` | `SCENEMARGIN_TLS_CERT`, `SCENEMARGIN_TLS_KEY` |
| `--redirect-port` | `SCENEMARGIN_REDIRECT_PORT` |
| `--behind-proxy` | `SCENEMARGIN_BEHIND_PROXY=1` |
| `--allow-host` | `SCENEMARGIN_ALLOWED_HOSTS` (comma-separated) |
| `--backup-dir` | `SCENEMARGIN_BACKUP_DIR` (comma-separated) |
| `--backup-keep` | `SCENEMARGIN_BACKUP_KEEP` |
| `--check-backups-days` | `SCENEMARGIN_CHECK_BACKUPS_DAYS` |

## Plugins

Plugins add commands, panels, checks, importers, exporters, templates, themes and autocomplete words. They run in a sandbox with no network access and stay in the browser that installed them. Script statistics, Script checker and Fountain come included.

To write one, start with the [author guide](public/plugin-guide.txt) and the [API types](public/plugin-api.d.ts). The plugins in `plugins/` are working examples. To pack a folder with `plugin.json` and `main.js` into one importable file:

```sh
npm run pack-plugin -- path/to/folder path/to/output
```

After changing an included plugin, run `npm run pack-plugin -- --included`.

The plugin API files are MIT licensed. A plugin that uses only the API, runs in the sandbox and contains no other Scene Margin code is an independent plugin. Scene Margin claims no rights in it, and its owner can license or sell it however they like. See [LICENSE-PLUGIN-API](LICENSE-PLUGIN-API) and [CONTRIBUTING.md](CONTRIBUTING.md#plugins).

## Build and test

```sh
npm run build
npx playwright install chromium
npm test
npm run test:server
npm run test:desktop
```

`npm run test:desktop` drives the Electron app itself, so it needs a display. On Linux, run it under `xvfb-run`.

Set `SCENEMARGIN_TEST_CHANNEL=msedge` to test with an installed Edge instead of downloading Chromium.

## License

Copyright © 2026 Silverfox0338. Scene Margin is source-available under the [Scene Margin License](LICENSE). This summary isn't the license. Read the license itself before relying on it.

- **Use it for your work.** Run it at home, at work, at school or on your own server, including for paid writing. Scene Margin claims no rights in what you write. Nobody may charge anyone, even within their own household or organization, for access to Scene Margin itself.
- **Change it for yourself.** You can modify it for yourself, your household or your organization, or to host it as described below. You can't hand modified copies to anyone else.
- **Forks.** A public fork can hold your changes or send them back. It must say at the top of its README that it's modified and unofficial, and it can't be released as its own project. It can keep the Scene Margin name and icon for testing if anything others see is marked unofficial.
- **Share it unchanged, for free.** Share only complete copies, not individual files. Keep the license files and the credit, and don't charge for it.
- **Host it for others for free.** No fees, ads, sponsorships or selling of data. A modified hosted copy must say it's unofficial. Hosts are responsible for their own instance, its security and the data it holds.
- **Scripts on hosted sites stay their writers'.** This also applies to companies and schools running it for their staff or students. Hosts can't sell or monetize anyone's scripts. They can publish, share or train AI on a writer's scripts only with that writer's separate, freely given permission, which can't be a condition of using the site.
- **Paid plugins and services are fine.** Hosted sites can offer optional paid plugins, including better alternatives to built-in features, but can't remove or charge for any feature Scene Margin already has. You can charge for support, installation, administration, training and private customizations for an organization. You can't charge for Scene Margin itself, its downloads or updates, or access to it, and paid support can't be a condition of using it.
- **AI.** Scene Margin's code may not be used to train AI or to test or benchmark it. Using AI tools to help write, debug, review or document it is fine, with any training setting turned off.
- **Keep the credit.** Copies and hosted sites must show "Scene Margin by Silverfox0338", or "Based on Scene Margin by Silverfox0338" for a modified copy, and link to the license files. The About screen covers unmodified copies, and a modified copy must change its credit to the "Based on" form.
- **Permissions.** For a commercial license or an exception, open an issue on this repository, or ask privately through the contact details on [Silverfox0338's GitHub profile](https://github.com/Silverfox0338). Only a written yes counts.
- **No warranty or support.** Keep your own backups.

Scene Margin includes fonts and libraries by others under their own licenses, listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt). Builds include all three license files, and the app links to them from **About Scene Margin**. **Before you contribute:** sending a pull request gives Silverfox0338 the right to relicense your contribution under any terms, including commercial and proprietary ones, plus a patent license. See [CONTRIBUTING.md](CONTRIBUTING.md) and section 13 of the license.
