# Changelog

All notable changes to Scene Margin are listed here. Versions follow [semantic versioning](https://semver.org/).

## Unreleased

- **Project-wide search and replace.** The find bar's new **All tabs** option searches every tab in a project. It counts matches across tabs, steps from one tab into the next, lists the tabs that have matches, and replaces in all of them after a confirmation.
- **Rename character.** **Edit → Rename character…** renames a character's cues in every tab, keeping extensions such as (V.O.), and optionally the name wherever else it's written, matching the capitals used there.
- **Replace keeps comments.** Replaced text now keeps any comment it was anchored to, as well as its formatting.

## 1.0.0 (2026-12-15)

The first public release. It is Windows-focused: built and tested on Windows in Edge and Chromium, with the server also tested on Linux. A desktop app built with Electron is planned for other platforms.

- **Writing:** formatted drafts for film, television, stage, podcasts, video, games and freeform writing, with real pages, screenplay pagination, (MORE) and (CONT'D), element flow with Enter and Tab, and autocomplete.
- **Scene numbers:** automatic numbering, fixed numbers such as 12A, and renumbering.
- **Dual dialogue**, side by side on screen, in print, and in Final Draft and Fountain files.
- **Import and export:** Final Draft both ways, including script notes as comments. Fountain both ways through the included plugin. Word import, plain text and print. Scene Margin backups. Exports warn before dropping anything.
- **Projects:** nested tabs, two tabs side by side, comments, tables, images, find and replace, and proofreading.
- **Saving:** browser-first saving with server sync, version history, a 30-day trash and conflict copies.
- **Self-hosting:** a single Node 24 server with SQLite, passphrase sign-in, HTTPS with certificate reloading or behind a proxy, DNS rebinding protection, daily snapshots and copies to external backup folders.
- **Plugins:** sandboxed, permission-based plugins with plugin API 1.0, plus Script statistics, Script checker and Fountain included.
- **Licensing:** source-available under the Scene Margin License 1.0, with the plugin API materials under MIT. See [LICENSE](LICENSE).
