# Changelog

All notable changes to Scene Margin are listed here. Versions follow [semantic versioning](https://semver.org/).

## Unreleased

- **Path checks for game scripts.** A condition that can never hold, because of the values its variables can take, gets a dashed underline that says why, such as "has_key is always false". Its choice is taken out of the paths, so the outline marks the scenes no path reaches and the scenes where no choice can ever show. Before an export, the check lists these along with choices whose scene is gone.
- **Playtest for game scripts.** **View → Playtest** plays a game narrative tab from the start or from the scene at the cursor. It shows each scene's lines and the choices that are open, applies changes, follows links, and keeps the story so far. Change any variable's value to try another path, show hidden choices with the reason they're hidden, step back, or restart. Edits to the script show straight away.
- **Conditions and variables in game scripts.** A choice can show only when a condition holds, such as `[if gold >= 5]`, and choices and outcomes can change a variable, such as `[gold += 5]`. **Format → Variables…** lists each variable's type, starting value and how often it's used, and adds the ones the script uses but hasn't defined. Conditions and changes are highlighted, a problem such as an unknown variable or a type that doesn't fit is underlined with the reason, the outline counts them, and typing in a bracket offers the variable names.
- **Branching game scripts.** In a game narrative, **Format → Choice leads to…** points a choice to a scene in the same tab, and typing `->` at the end of a choice offers the scenes. The scene's name shows after the choice and jumps there when clicked. Links survive renaming, moving, and cutting and pasting a scene. The outline marks scenes nothing leads to and choices whose scene is gone. Plain text, Word and Final Draft exports write the scene's name after the choice, and the export check says so first.
- **Production revisions.** A new **Revisions** menu and panel. **Revision mode** marks new and changed lines with an asterisk in the right margin, in the current revision set. Sets follow the usual color order (Blue, Pink, Yellow, Green, Goldenrod and on), and each one has a name, a date and a paper color you can change. A page with changes is tinted on screen and prints on the color of its latest revision, with the revision's name and date in the header. **Print Pink Revision pages** (or whichever is current) prints only the pages changed in that revision. **Clear revision marks** starts clean.
- **Locked scenes.** **Lock scene numbers** fixes every scene's number. New scenes then take letters, after the last scene too (40A), and a deleted scene stays in place as OMITTED under its number. **Omit scene** does that in one step. Unlocking keeps the numbers until **Renumber scenes**.
- **Locked pages.** **Lock pages** fixes where every page starts. A page that grows runs onto A pages (12A, 12B), one that shrinks stays short, and a page whose opening lines are deleted joins the page before it (12-13). The page labels show on screen, in print and in the status bar.
- **Color palette.** Text color and highlight color now open a grid of 80 colors: a row of grays, a row of bright colors, and three lighter and three darker shades of each. The current color is ticked, and the arrow keys move around the grid.
- **A format per tab.** Right-click a tab and choose **Format…** to write that tab alone in another format. Its elements convert to their nearest match, and it's laid out, printed and exported in that format.
- **Tab menu fix.** A tab's options menu is no longer cut off by the narrow tabs panel, and right-clicking a tab opens it.
- **Custom dictionary.** Spell check no longer marks character names, and **Spelling and grammar** has a list of other words to accept, saved with each script. In the desktop app, **Add to dictionary** in the right-click menu adds to that list.
- **Typewriter scrolling.** **View → Typewriter scrolling** keeps the line being typed at the same height on screen.
- **Opens offline, and installable.** The site keeps a copy of itself in the browser, so it opens while the server is down, and browsers can install it as an app over HTTPS.
- **Direct PDF export.** The desktop app's **Export → PDF** saves a PDF without the print dialog.
- **Backup checks.** The server confirms at start and every 7 days that each snapshot and backup copy can be restored, and logs any that can't. Set the interval with `--check-backups-days`.
- **Word export.** **Export → Word (.docx)** writes the script laid out as it looks in Scene Margin, with a Word style for each element, the page setup and page numbers, the title page, scene numbers, dual dialogue, tables, lists, images and links. Exported files import back as the same script, tabs included.
- **Better Word import.** Links and pictures in Word files now come in too.
- **Scene synopsis and status.** Headings can carry a synopsis and a status, shown in the outline and kept when a scene moves. Final Draft import and export keep scene synopses as scene summaries, and the export check says when statuses or other synopses will be left out.
- **Drag-and-drop scene reordering.** Drag a scene in the outline to move it, with its action and dialogue. An act moves with all its scenes. **Alt+Up** and **Alt+Down** do the same from the keyboard, and Undo reverses a move.
- **Desktop app.** Scene Margin runs as an Electron app for Windows, macOS and Linux. **Offline** mode, recommended for writing on your own, needs no server. **Local server** mode runs the server privately inside the app for version history, the trash and snapshots. In both modes every script is a file in a folder you choose, on this computer or an external drive. Not released yet, and so far tested on Windows only.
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
