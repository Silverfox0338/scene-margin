# Scene Margin features

Everything Scene Margin 1.0 can do. For setup, see the [README](README.md). For what's proposed next, see the [roadmap](ROADMAP.md).

> **Windows-focused for now.** Scene Margin 1.0 is built and tested on Windows, in Edge and Chromium. The server runs anywhere Node 24 does and is also tested on Linux, but the writing app hasn't been tested in browsers on macOS or Linux yet, and some things, such as fonts and spellcheck, may behave differently there. A desktop app built with Electron is planned, to give every platform the same experience.

- [Project types](#project-types)
- [Pages and layout](#pages-and-layout)
- [Writing](#writing)
- [Formatting and editing](#formatting-and-editing)
- [Projects and tabs](#projects-and-tabs)
- [Import and export](#import-and-export)
- [Saving, history and sync](#saving-history-and-sync)
- [Appearance](#appearance)
- [Plugins](#plugins)
- [Self-hosting](#self-hosting)

## Project types

A new script starts from a formatted draft for its type:

| Type | What it's set up for |
|---|---|
| Film | Screenplay scenes, action and dialogue |
| Television | A teaser and act structure for an episode |
| Stage play | Acts, scenes and stage directions |
| Podcast | Segments, speakers and production cues |
| Video | Shots, voiceover and on-screen copy |
| Game narrative | Interactive dialogue, and player choices that lead to scenes |
| Freeform | Action, same-line dialogue, headings and notes mixed on one page |

## Pages and layout

- **Real pages.** Film and television scripts use 12-point Courier, and the page breaks on screen are the ones that print.
- **Screenplay pagination.** Headings and character names stay with what follows, and dialogue split across pages gets (MORE) and (CONT'D).
- **Continuous view.** **View → Continuous** shows one long sheet. Phones use it by default.
- **Typewriter scrolling.** **View → Typewriter scrolling** keeps the line you're typing at the same height on screen, and moves the page instead. Clicking somewhere leaves the page where it is.
- **Page setup.** Set paper, margins, header, page numbers, scene numbers and the title page in the **Page** panel, or drag the margin handles on the rulers. The handles also move with the arrow keys.
- **Production revisions.** The **Revisions** menu and panel. **Revision mode** puts an asterisk in the right margin beside each new or changed line, marked with the current revision set. Sets follow the usual paper colors (Blue, Pink, Yellow, Green, Goldenrod, Buff, Salmon, Cherry, Tan, then Double Blue), and each has a name, a date and a color you can change. A page with changes is tinted on screen and prints on its latest revision's color, with that revision's name and date in the header. You can print only the pages changed in the current revision, and clear all marks to start clean. Word and plain text exports leave revision marks out, and the export check says so.
- **Locked scenes and pages.** **Lock scene numbers** fixes every number: new scenes take letters, even after the last scene, and a deleted scene stays in place as OMITTED. **Omit scene** removes a scene the same way. **Lock pages** fixes where each page starts: a page that grows runs onto A pages (12A), one that shrinks stays short, and a page whose opening lines are deleted joins the page before it (12-13). Locks belong to a tab.
- **Scene numbers.** Scenes number themselves. To fix one, such as 12A, use **Format → Scene number…**. **Keep current scene numbers** fixes them all, so scenes added between fixed ones take letters (12A, 12B) and a scene before scene 1 becomes A1. **Renumber scenes** frees them again. The outline, print, Final Draft and Fountain all use the same numbers.

## Writing

- **Element flow.** Enter starts the next element, and Enter on an empty line changes its type. Tab and Shift+Tab step through the types, or indent in a list. Escape, then Tab, leaves the script from the keyboard.
- **Scene headings.** Typing `int.` or `ext.` starts one.
- **Autocomplete.** Known characters, places, times and transitions are suggested as you type. Arrow keys choose, Enter or Tab accepts, Escape dismisses.
- **Dual dialogue.** **Format → Dual dialogue** sets the speech at the cursor beside the next one, or the one before if nothing follows, and the same command splits them again. **Insert → Dual dialogue** starts an empty pair. A pair always stays on one page.
- **Tables.** **Insert → Table** or the **Table** button. Cells hold ordinary script text, so formatting, lists, comments and Find work inside them. Tab moves to the next cell and adds a row at the end. Drag column lines to resize, and drag across cells to format or merge them. Long tables divide between rows.
- **Comments.** Comment on any text, and resolve comments when they're dealt with.
- **Proofreading.** The browser's dictionary, plus checks for repeated words and spacing.
- **Custom dictionary.** Character names are never marked as misspelled. Add other words, such as invented places, under **Words to accept** in **Spelling and grammar**, or with **Add to dictionary** in the desktop app's right-click menu. The list is saved with the script, so it goes into backups and to your other devices.
- **Find and Replace**, in the open tab or across the whole project. Tick **All tabs** to count matches in every tab, step from one tab's matches into the next, jump to a tab from the list of tabs with matches, and replace everywhere at once. Replaced text keeps its formatting and comments. Undo reverses a replacement in the tabs open on screen.
- **Rename character.** **Edit → Rename character…** renames someone in every tab. Their cues change and keep extensions such as (V.O.) and (CONT'D), and the name can change in action, dialogue and headings too, in capitals or with a capital first letter to match each place it was written. The dialog counts the changes first, warns before joining two characters, and starts from the cue at the cursor.

Freeform scripts skip the element rules, apart from Tab.

## Formatting and editing

- Bold, italic, underline, strikethrough, highlights and text color, picked from a grid of 80 colors (ten hues in grays, bright, and three light and three dark shades) or a custom hex color.
- Paragraph alignment, styles, spacing and indentation.
- Font family and size, zoom, and a format painter.
- Bulleted and numbered lists and checklists.
- Links, and PNG, JPEG, WebP or GIF images up to 2 MB.
- Menu search, so you can find any command by name.
- On phones, **More formatting tools** opens the extra controls.

## Projects and tabs

- **Tabs.** A project can hold many document tabs. Create, rename, duplicate, reorder or nest them under **Tabs**. Each tab has its own text, outline, Find results and undo history. Right-click a tab, or use its **...** button, for its options.
- **A format per tab.** **Format…** in a tab's options writes that tab alone in another format, such as a podcast episode inside a film project. Each element becomes its nearest match, such as Character to Speaker or Scene heading to Segment, and the tab is laid out, printed and exported in its own format. Choosing the project's format again puts it back.
- **Side by side.** Open two tabs at once with the split button, **View → Two tabs side by side**, or **Open side by side** in a tab's options. Both sides can be edited, and the toolbar, menus and panels follow the side you're writing in. Drag the border to resize. On small screens the two sides stack.
- **Outline.** Jump between scenes from the outline, and drag a scene to move it with everything in it. Dragging an act moves all its scenes, and an act always lands between acts. With an outline item focused, **Alt+Up** and **Alt+Down** move it one place. Undo reverses a move.
- **Synopsis and status.** Give any heading a short synopsis and a status (Outlined, Drafted, Needs work or Done) with the note button beside it in the outline, or **Format → Synopsis and status…**. Both show in the outline and are never printed. Final Draft keeps scene synopses as scene summaries, both ways.
- **Branching (game narrative).** A choice can lead to any scene in its tab: use **Format → Choice leads to…**, or type `->` at the end of the choice and pick a scene. The scene's name shows after the choice, and clicking it, or **Format → Go to linked scene**, jumps there. Renaming, moving, or cutting and pasting the scene keeps the link, and a pasted copy doesn't take it. A scene reads on into the next one unless every choice in it leads somewhere else, and the outline marks scenes that nothing leads to and choices whose scene was deleted. Print shows the link after the choice, and plain text, Word and Final Draft write it as text.
- **Conditions and variables (game narrative).** Put a condition in square brackets on a choice to show it only when the condition holds, such as `[if has_key]` or `[if gold >= 5 and not met_guard]`. A choice or an outcome changes a variable with `[gold += 5]`, `[gold -= 1]` or `[has_key = true]`. Variables are numbers, true or false, or text, and **Format → Variables…** sets each one's starting value and note, shows how often it's used, and adds any the script uses but hasn't defined. Conditions and changes are tinted in the editor and underlined when something's wrong, with the reason on hover, and the outline counts them by scene. Typing inside a bracket offers the variable names. Other bracketed text, such as [sighs], stays ordinary script, and all of it prints and exports as written.
- **Playtest (game narrative).** **View → Playtest** plays the tab as a player meets it, from the start or from the scene at the cursor. Each scene shows its lines and the choices whose conditions hold, without the brackets. Picking a choice shows its result, makes its changes and goes to the scene it leads to, or on to the next one. The story so far, including each change such as gold: 3 → 7, stays above the scene. Set any variable to try another path, show hidden choices with the reason each is hidden, go back a step or restart. The panel follows edits to the script, and a scene's heading takes you to it.
- **Dialog graph (game narrative).** **View → Dialog graph** shows the tab's scenes as cards beside the script, with an arrow for each choice that leads somewhere. Dashed arrows show where a scene carries on into the next. A choice with a condition is tinted, and one whose condition can never hold is red and dashed. Each card shows who speaks, how many lines and choices the scene has, and which variables it changes. Scenes no path reaches, scenes where a player would be stuck, and choices whose scene is gone are marked, as in the path checks. Click a scene to go to it in the script; the scene with the cursor is outlined. Drag to pan, use the wheel to zoom, and use the arrow keys to move between scenes. The character menu fades every scene but one character's. Opening the graph takes the place of a second tab, and **Two tabs side by side** puts the tab back.
- **Editing in the dialog graph.** Drag from the dot on a scene's right edge onto another scene to add a choice that leads there, then name it. Drop it on empty space instead to make a new scene there, linked from the first, with its heading ready to type. Double-click a scene, or press E, to edit it in a panel: its heading, who says what, its actions and outcomes, and its choices, with where each leads and the same condition checks as the script. Click an arrow to point its choice at another scene, edit it, or unlink it (Delete). Drag a scene to move it; scenes moved by hand stay put, and **Tidy layout** puts them back in columns. Each change is one step in the script's own history, so Undo works in the graph and the script alike.
- **NPC profiles (game narrative).** **Format → NPCs…** lists everyone who speaks in the project, matched by the name in their cues so extensions such as (V.O.) don't count, with how many scenes each speaks in. Any of them can have a profile: a color, a portrait and a note. Profiles color their names and stripe their scenes in the dialog graph, and in playtest their lines show their color and, in the current scene, their portrait. **Rename character** renames the profile with the script. A profile whose character no longer speaks is kept and marked as not in the script. The script itself never changes.
- **Path checks (game narrative).** Scene Margin works out the values each variable can take, from its starting value and every change in the project's tabs. A condition that none of those values can make true, such as `[if has_key]` when nothing ever sets has_key, gets a dashed underline with the reason. Its choice counts as never showing, so the outline marks scenes no path reaches and scenes where no choice can ever show. The check is cautious: when a variable could take many values, such as gold after `[gold += 4]`, it only reports what's certain. Plain text, Word and Final Draft exports list these path problems, and choices whose scene is gone, before writing the file.

## Import and export

| Format | Import | Export | Notes |
|---|---|---|---|
| Final Draft (`.fdx`) | Yes | Yes | Elements, text styles, title page, scene numbers (including 12A), dual dialogue, paper size and margins both ways. Script notes become comments, and comments go back out as script notes. Revision marks, colored pages and locked page numbers are left out, and the export check says so. |
| Word (`.docx`) | Yes | Yes | Export lays the script out as it looks in Scene Margin: one Word style per element (Scene heading, Character, Dialogue and so on), the page size, margins and page numbers, the title page, scene numbers in the margin, dual dialogue side by side, tables, lists, images and links. Several tabs each start a new page under their name. Comments, synopses and statuses are left out. A Word file Scene Margin exported imports back as the same script. Other Word files import as an editable Freeform script with headings, emphasis, colors, highlights, lists, alignment, indents, tables, links and pictures. |
| Fountain | Yes | Yes | With the included Fountain plugin. Keeps scene numbers and dual dialogue. |
| Plain text | No | Yes | Script text only. Dual dialogue is written one speech after the other. |
| Print / PDF | No | Yes | Through the browser's print dialog, with formatting kept. The desktop app also has **Export → PDF**, which saves the file straight away. |
| Scene Margin backup | Yes | Yes | The whole project, with comments and images. Older single-script backups still restore. |

Exports can cover the active tab or all tabs. Before a Final Draft or plain text export drops anything, such as tables, images, links or a comment's resolved state, Scene Margin lists what will be lost and waits for **Export anyway**.

## Saving, history and sync

- **Saved twice.** Scripts are saved in the browser first, then on your Scene Margin server, so they follow you between devices.
- **History.** The **History** panel keeps a version about every ten minutes while you write, plus any you name. Restoring one saves the current text first.
- **Trash.** Deleted scripts stay in the library's Trash for 30 days.
- **Conflicts.** If two devices change the same script while apart, both versions are kept and one is marked as a conflict copy.
- **Backups.** **Export → Download backup** keeps your own copy, and **Restore backup** in the library opens one.

## Appearance

- Light, dark, or match the system.
- **Keep page white**, so the page stays white in dark mode.
- Rulers on or off, in inches or centimeters.

Plugins and display settings stay in each browser.

## Plugins

Plugins can add commands, panels, checks, importers, exporters, templates, themes and autocomplete words. They run in a sandbox with no network access, list the permissions they want before you install them, and can have permissions turned off later. One Undo reverses each plugin edit to the script.

Included plugins:

- **Script statistics.** Estimated running time in the status bar, with dialogue shares, scenes and locations in the Plugins panel.
- **Script checker.** Underlines incomplete scene headings, character names that look misspelled, and characters with no dialogue.
- **Fountain.** Opens `.fountain` scripts and exports the current tab as Fountain.

Anyone can write and sell their own plugins. See the [author guide](public/plugin-guide.txt).

## Self-hosting

- **One server, your scripts.** A single Node server with a SQLite database. No outside services.
- **Passphrase sign-in.** One passphrase protects the server, and signed-in browsers stay signed in.
- **HTTPS.** Use your own certificate, which is reloaded when renewed, or run behind Caddy or nginx.
- **Daily snapshots**, plus copies to external folders such as a USB drive or NAS, checked after every copy.
- **Backup checks.** At start and then weekly, the server opens every snapshot and copy and reads each script in it, as a restore would, and logs any that couldn't be restored.
- **Opens offline.** Once a browser has opened the site, it keeps a copy of the app, so Scene Margin still opens while the server is down or the device is offline. Scripts saved meanwhile reach the server when it's back. Over HTTPS, or on the same computer, browsers can also install it as an app.
- **DNS rebinding protection**, with `--allow-host` for your own domain names.

Setup for all of these is in the [README](README.md#self-hosting).
