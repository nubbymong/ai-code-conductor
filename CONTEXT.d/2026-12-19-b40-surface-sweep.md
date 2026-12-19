## 2026-12-19 -- The user-facing surface sweep before beta.40 is cut

The sweep AGENTS.md asks for before a release, over everything the beta.40 lanes changed since
beta.39. An independent read of the surfaces came first; each of its texts was checked against the
code at the merged tree before it went in, and adapted where a later change had moved it.

### What changed

- Changelog: the beta.40 entry was written lane by lane and is one text now, 28 changes where there
  were 51. The Logs page is eight lines where it was sixteen, the reads and writes taken off the
  window's thread are one line with what is left, and what only a log file shows has no line. The
  picture paste on a Mac is told once, as the warning. Pins of the dropped words are gone with them.
- Speed: one line, against beta.39 only, for tabs at work. The builds behind its figures were from
  before the move back to Electron 44, and the line says so. Nothing was measured against 2.1.2, and
  no text says a word about it.
- Feature Guide (what Ask Conductor knows): what Conversation not found means, with and without Pick
  one; what Delete all and Keep for delete; Logging after a start with it off; Files of a Codex
  conversation; the text Start from this sends.
- Tips, Feature Guide cards, the tour, README and the user guide: the same facts, the chips on the
  Accounts page, the list before a close, and the Logs button where a text still said Conversation.
- What's New: four lines for someone who updates (One Statuses button, One page tab, Logs by
  conversation, A list before you close). 2.1.3-beta.40 is the newest curated release now.

### Known issues added, each with a workaround

Logging turned on after a start with it off; a Reconnect that starts the assistant again where the
session is no longer kept; Files of a Codex conversation; a browser that was still starting when the
app closed, on Windows. The window that takes no click after a start was there already.

### Records put right

- ADR-063 and the Logs settings fragment said that a clock that was wrong for one start costs no
  conversation. There is one exception, now in both: a clock up to 60 days fast at the very start
  that ends a wait.
- No beta.40 fragment cites a line of a file this sweep changed, so no citation moved.

### Pictures

- The Logs card showed the page before the conversations list. Its picture and the macOS copy are
  removed and the shell shot stands in, as on the Machines card. The newest pictures of the new page
  (CI run 50508506714, the Snap check) show an example account's email, an assistant's mark on every
  row and the label of 2.1.3-beta.39, so none of them went in.
- The README has no new picture, for the same marks in the Statuses list and the sidebar.
- Owed for beta.41, as no CI artifact holds a clean current shot: Logs, the GitHub panel, the
  partner, Snap, the sketchpad, Insights, Tokenomics, the Statuses list and the sidebar. The Snap
  check's samples would have to leave out the email, the marks and the version.

### Open, for beta.41

- The Logging switch reads on after a start with it off, though nothing is indexed until a restart.
- Delete all works on runs, not on conversations: of a live conversation it keeps only what was
  written since its tab, or the app, last started, so one that was resumed loses its earlier part from
  the index. The single Delete refuses a live conversation and Keep for skips it. Delete all should
  skip every span of a live conversation too. The texts say what it does now.
- The Delete all dialog counts the live conversations with the rest, though that part of them stays.
- The Files chip reads 0 for a Codex conversation, as if it had touched no file.
- The index switch has several names: Logging, Index conversation logs, Index logs.
