# Scene Margin roadmap

This page shows what shipped in Scene Margin 1.0.0 and what is proposed after it.

**Everything after 1.0.0 is a proposal, not a promise.** Items may change, move, merge or be dropped, and none has a release date. Scene Margin is built by one person in their own time (see section 19 of the [license](LICENSE)). To suggest something, open an issue.

Scene Margin is built for one writer or a small trusted group on a self-hosted server. If it is ever offered as a shared server for many separate users, the plan changes: see [If Scene Margin goes multi-user](#if-scene-margin-goes-multi-user).

- [Shipped in 1.0.0](#shipped-in-100)
- [Proposed: next up](#proposed-next-up)
- [Proposed: production revisions](#proposed-production-revisions)
- [Proposed: later](#proposed-later)
- [If Scene Margin goes multi-user](#if-scene-margin-goes-multi-user)

## Shipped in 1.0.0

These had to be in the first release, because leaving any of them out could lose data, break trust, or lock in something that can't change later. For everything else 1.0.0 does, see [FEATURES.md](FEATURES.md).

- **Dual dialogue.** **Format → Dual dialogue** puts the speech at the cursor beside its neighbor, and the same command splits a pair again. **Insert → Dual dialogue** starts an empty pair. Pairs print side by side and never divide across pages. Final Draft and Fountain keep them both ways, and plain text export warns that they become one speech after the other.
- **Better Final Draft compatibility.** Script notes import as comments on the text they mark, and comments export as script notes, so scene numbers, dual dialogue and notes all survive a round trip. Resolved comments export as open notes, and the export check says so.
- **Custom scene numbers.** **Format → Scene number…** fixes a heading's number, such as 12A or A12. **Keep current scene numbers** fixes them all, and **Renumber scenes** frees them. Scenes added between fixed numbers take letters (12A, 12B), and Final Draft and Fountain imports keep their numbers.
- **HTTPS.** The server serves HTTPS from a certificate and key, picks up a renewed certificate without a restart, and can keep a plain HTTP port that redirects to HTTPS. Behind Caddy or nginx, `--behind-proxy` trusts `X-Forwarded-Proto`. Either way the sign-in cookie is Secure. `--allow-host` lets a real domain name past the DNS rebinding check.
- **External backups.** `--backup-dir` copies each daily snapshot to other storage, such as a USB drive or NAS share, checks every copy, and keeps the newest 14 (`--backup-keep` changes that). A folder that was away catches up when it returns. The server never creates a missing folder, so an unmounted drive can't quietly move backups onto the system disk, and it warns about a folder on the same drive as the scripts.
- **Plugin API versions.** Plugins name the API version they need in `apiVersion` (currently 1.0). Minor versions only add things, and a new major version will arrive in a release that still runs the previous one. A plugin that needs a newer or different API is refused at install with the reason.
- **Export check.** Final Draft and plain text exports list what they will drop, such as tables, images, comments, links, unsupported element types, the page header and the title page, and wait for **Export anyway**. Final Draft export also keeps the left and right margins.

## Proposed: next up

The strongest candidates for the next releases, roughly in priority order.

| Proposal | Why |
|---|---|
| **Desktop app (Electron)** | One app for Windows, macOS and Linux, with the same fonts and spellcheck everywhere. Until it ships, Scene Margin is Windows-focused. |
| **Docker deployment** | The easiest way for most people to try and run a self-hosted server. |
| **Installable app and offline use** | Scripts already save in the browser first, but the app can't open while the server is down. |
| **Project-wide search and replace** | Find and Replace currently works one tab at a time. |
| **Global character renaming** | Rename a character everywhere in a project, cues included. |
| **Drag-and-drop scene reordering** | Move scenes from the outline instead of cutting and pasting. |
| **Scene synopsis and status** | Per-scene notes that later scene cards can build on. |
| **Direct PDF export** | A PDF file without going through the browser's print dialog. |
| **Word export (.docx)** | To match the existing Word import. |
| **Scheduled backup checks** | Regularly confirm that stored backups can still be restored. |
| **Custom dictionaries** | So proofreading stops flagging invented names. |
| **Typewriter scrolling** | Keep the line being typed at a fixed height on screen. |

## Proposed: production revisions

These build on each other, so they would ship together, probably as the next feature release:

- Locked pages and scenes, with omitted scenes kept in place
- Revision mode, with revision marks in the margin
- Colored revision pages
- Revision information in Final Draft import and export

## Proposed: later

Ideas worth exploring. Nothing here is scheduled.

### Story planning

- Beat board and scene cards
- Narrative timeline
- Story structure templates
- Plot thread tracking
- Scene bookmarks
- A scrapbook for research and references

### Characters and worldbuilding

- Character and location databases, with custom fields
- Character aliases and a relationship map
- A story bible, with continuity tracking
- Links between documents, with backlinks

### Writing and editing

- Customizable keyboard shortcuts
- Dialogue isolation, to read one character's lines alone
- Text-to-speech read-through
- Writing goals and session statistics
- Reusable text snippets
- Undo history that survives a reload
- Formatting presets per document
- Alternative takes on a line of dialogue

### Revisions and collaboration

- Visual comparison between drafts
- Restoring part of an older version
- Draft branches
- Track changes
- Threaded comment replies
- Offline version history
- Multiple user accounts and project permissions
- Real-time collaboration, with a way to resolve conflicts

### Production tools

- Script breakdowns and production tagging
- Cast, location and props reports
- Scene lengths in eighths of a page
- Shooting schedule and stripboard
- Shot lists and storyboard links
- Actor sides
- Watermarked copies

### Specialized formats

| Format | Proposed additions |
|---|---|
| Film | Shooting scripts, using production revisions |
| Television | Season planner, episode tracking and a shared story bible |
| Stage play | Cast lists, stage layouts and lighting cues |
| Podcast | Audio timestamps and recording notes |
| Video | Two-column audio and visual scripts, and a teleprompter mode |
| Game narrative | Branching dialogue, conditions, variables and a node editor |
| Freeform | Long-form manuscript and chapter organization |
| Comics (new type) | Page, panel, caption and speech balloon elements |
| Visual novels (new type) | Character expressions, backgrounds and branching dialogue |
| Audio drama (new type) | Sound effects, music cues and voice direction |

### Plugins

- A plugin marketplace
- Automatic plugin updates
- Dependencies between plugins
- A development mode for plugin authors
- Plugin lifecycle events
- Custom document types and editor views
- Persistent custom data for plugins
- Installed plugins that sync between devices
- Signed plugin packages
- Optional local AI through a plugin, for example with Ollama

### Self-hosting and data protection

- A storage health dashboard
- Configurable retention for history, trash and backups
- A portable mode that runs from a single folder
- Optional encryption at rest
- A server administration panel

### Import and export

- Highland import and export
- Production reports as CSV
- Narrative export as JSON
- Ren'Py, Ink and Yarn Spinner export for games
- Exporting many projects at once
- Custom export templates

## If Scene Margin goes multi-user

If strangers ever share one server, these would have to come first, before any other proposal:

- Multiple user accounts
- Project permissions
- A server administration panel
