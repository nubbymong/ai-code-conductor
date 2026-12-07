## 2026-12-07 -- beta.31 lane L8n: the recheck's fixes to lane L8 (planning #538, part 1)

Premise: the independent recheck of lane L8 (branch tip 0a3bea211) found one MINOR (the scope
matrix), three NITs and one CI-red item the orchestrator had already reconciled. Authority as
for lane L8: the owner approved the beta.31 scope on 2026-12-07, and plan v4 the same day, and
approved the command row mockup on 2026-12-06. The owner's standing rule for bugs that were
already there (2026-11-01): fix them, do not leave them as issues. This round changes no
screen and adds no setting.

### What changed

- The take-back of a paste (composer-submit.ts, step 6) left two things behind after a failed
  confirm. Both are fixed.
  - A paste that began with blank lines: once its last visible line was cleared, the composer
    read empty (a reading drops blank rows), so the loop stopped and the leading line breaks
    stayed in the composer. Now, when the composer reads empty while lines above remain and
    every one of them is blank, their rounds go: a Backspace and a Ctrl+U each, as a round
    does. Both keys do nothing in an empty composer. With a line above that shows something,
    nothing more is sent (as before).
  - On Windows a line of emoji alone counts as visible when judged from the text, but the
    composer dropped it, so its Ctrl+U showed no change and the round waited out its 2 s and
    then stopped, with every line above it still in the composer. A line now counts as
    visible by what the composer keeps of it (codexPromptKeeps). Keys are taken in order, so
    passing such a line after one read is safe whether or not the composer kept its emoji.
- announcementText (commandBroadcast.ts) drops leading blank lines too, as it already dropped
  trailing ones (the first line's own indent stays). An announcement can then never begin
  with the empty lines the first fix covers. A saved prompt button is not filtered, so the
  take-back fix stands on its own.
- The ADR-009 note below no longer says that no paste-end marker reaches a session: it says
  that none can close the app's own bracketed paste early.
- The comment on PROMPT_TYPED_REFUSED (CommandBar.tsx) now says who deletes it, see the last
  section.

### Mutants (each restored after its run; every pin red without its change)

- Lines judged from the text, not from what the composer keeps: red (both emoji-line cases).
- The first fix off (and the empty-composer stop restored, as before this round): red (both
  blank-line cases that read empty, and both emoji-line cases).
- Only the empty-and-ready case off: red (the blank-line case that reads ready).
- The Ctrl+U left out of the extra rounds: red (the blank-line cases whose lines hold white
  space: a Backspace alone leaves the spaces in the composer).
- The guard "every line left is blank" removed: red (a composer read empty with a visible line
  above gets no further key).
- Leading blank lines kept by announcementText: red.

### F5, the scope matrix for the message with line breaks and emoji (plan section 13)

The runs. A = CI run 47841325035 (dispatch at 2da16e413). B = CI run 47856165202 (dispatch at
58ed67861; windows_tests, snap_e2e, paste_e2e=readings, remote_helper_e2e, codex_rc_version
0.157.1). In both, every job was green except "Test part 4 of 4" on the two Windows images,
which failed on the WP1 legacy gate file alone; commit 0a3bea211 reconciled that, and the
dispatch after this round shows it. C = CI run 47868013875 (dispatch at 58416c482, the same inputs
as B): every job green, Test part 4 included. A and B predate the take-back change in
composer-submit.ts (1b7b0c265); only C ran the nine legs on it. Nothing below is claimed beyond what those runs, the unit
tests and the runs on this PC did.

Table 1. The submit primitive against the REAL Codex CLI, in a bare terminal (no app):

    host system                | minimum        | pinned         | rc (0.157.1)
    windows-x64 (windows-2025) | TESTED A, B, C | TESTED A, B, C | TESTED A, B, C
    macos-arm64 (macos-latest) | TESTED A, B, C | TESTED A, B, C | TESTED A, B, C
    linux-x64 (ubuntu-latest)  | TESTED A, B, C | TESTED A, B, C | TESTED A, B, C
    windows-arm64              | NOT TESTED (no real-CLI leg runs on that runner)
    macos-x64                  | NOT TESTED (macos-latest is arm64)
    linux-arm64                | NOT TESTED

What each leg checks: raw readings (a) a line feed in one plain write, (b) a bracketed paste
with a line feed, (c) an emoji in a bracketed paste; the door with a two-line text under 64
and over 256 characters; a two-line text over 1,000 code points; a short two-line text with an
emoji (kept where the composer keeps it, left out and counted on Windows); the take-back's keys
on three plain lines. The legs use a stand-in model server.

Table 2. A message sent through the app (Announce, a prompt button), by harness and tab kind:

    tab kind                         | Claude Code               | Codex
    this PC directly                 | NOT TESTED (real CLI, app) | NOT TESTED (app); the primitive
                                     |                           | is table 1; unit: simulated composer
    held by the helper on this PC    | NOT TESTED                | NOT TESTED
    through the helper, other machine| NOT TESTED                | NOT TESTED
    the usual SSH path               | NOT TESTED                | NOT TESTED

For every cell of Table 2 the only coverage is unit tests against fakes: the main prompt door
with fake ports (plain text, one write and an Enter) for this PC, the helper, SSH Persistent
and plain SSH on the Claude Code path, and tests with a fake primitive on the Codex path; the
renderer's Announce, chooser and note tests in jsdom. The six remote helper e2e legs (A, B:
linux-x64, linux-arm64, macos-arm64, macos-x64, windows-x64, windows-arm64) run a fake CLI and
send no message. The Claude Code legs were skipped in A and B (claude_rc_version empty), and
the lane does not change the Claude Code door, which types the text as written and then Enter:
a message with line breaks into the real Claude Code is NOT TESTED anywhere.

Table 3. The app itself, Announce, the pills moved to the status strip and the new notes:

    OS      | in the real app                       | unit suite
    Windows | NOT TESTED                            | TESTED: windows-2025 and windows-11-arm,
            | (Snap e2e launches the built app and  | in four parts, A and B (the one red
            | never touches these)                  | file is the gate above); also this PC
    macOS   | NOT TESTED (Paste e2e launches the    | NOT RUN in A or B (the Test job is
            | app, the clipboard route only)        | pull-request only)
    Linux   | NOT TESTED (same)                     | NOT RUN in A or B (same)

session-strip-1280.spec.ts holds the lane's two pill cases (1024 px with the note, and with
room); no CI leg runs that spec, so they are NOT TESTED on any OS.

Row: a folded paste (over 1,000 code points) holding an emoji, on Windows. TESTED by the unit
simulation only (codex-composer-submit.test.ts, "a folded text"); NOT TESTED against the real
CLI on any host system. D24 assumes the placeholder names the code points less the dropped
ones. If Codex counts them before dropping, the first branch of the confirm takes the paste,
it is sent with no count, and the bar says nothing.

Row: the take-back of a paste that begins with blank lines, and of an emoji-only line on Windows
(1b7b0c265). TESTED by the unit simulation only (codex-composer-submit.test.ts, the fix round 2
block, under both ctrlUJoins variants); NOT TESTED against the real CLI on any host system: the
real-CLI legs take back three plain lines only.

The words "nine real-CLI Codex legs" mean Table 1's nine cells (3 host systems by 3 CLI
versions), the primitive in a bare terminal. They do not say that a Codex tab in the app on
this PC, or on any other, was tested.

### ADR-009 note for #320 (the pre-stable pass)

What this round adds to the attack surface, for that pass to attack:

- The take-back sends more keys in one case: after the composer reads empty with only blank
  lines of the paste left, it sends a Backspace and a Ctrl+U for each, without a read between.
  The keys go only after a read that found the composer empty (nothing of anyone's typing in
  it) and every line left is blank by what the composer keeps. A composer that read empty
  and then received the user's typing in the next 100 ms would lose one character per left
  line (a Backspace), and a Ctrl+U would clear the line the cursor is on. The window is one
  poll (100 ms) per line, and a message of N leading blank lines is bounded by the 8,000
  code point cap.
- announcementText now drops leading blank lines: less is sent, never more.

### Left for lane L11 (the user-facing surfaces)

PROMPT_TYPED_REFUSED and the typed/refused-text branch of promptButtonNote (CommandBar.tsx)
are dead: no door returns a typed answer with that reason any more (a bare typed answer only,
from "Type it only"). The constant stays only because the Feature Guide's beta.10 sweep pins
its words (tests/unit/shared/app-knowledge.test.ts, the sessions section's test). When lane
L11 rewrites that guide sentence and its pin, it also deletes the constant and the branch
(and may narrow the shared answer type's optional reason), or hands that deletion to the lead.
