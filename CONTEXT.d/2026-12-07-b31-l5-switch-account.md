## 2026-12-07 -- beta.31 lane L5: Switch Account asks to carry the conversation or start a new one (planning #533)

Premise: Claude Code now stops a conversation resumed on another account at its own prompt,
"This session belongs to another account", with Exit selected. A Switch Account resumes the
tab's conversation on the other account, so the switch landed on that prompt with no word from
the app, and Exit (the default) ended the session. Built from plan v4, section 3.3, steps L5.1
to L5.5, with the main side of open PR #651 (plan D32).

### What changed

- L5.1: before anything is killed, a Switch Account of a Claude Code tab that is on a
  conversation asks: "Carry this conversation" (Claude Code then asks to copy it; copying shares
  its history, including the files Claude read, with that account) or "Start a new
  conversation". Cancel has the focus and changes nothing; no choice is remembered (D23).
  A local tab is on a conversation when main names the one it would resume
  (`logsdb.getResumeTarget`), or it is a restored tab not started yet. A helper tab asks when it
  started and the switch goes straight to its restart (`helperSwitchMoves`); the not-signed-in
  notice and the "Check first" message switch nothing, so they ask nothing.
  `src/renderer/hooks/useSwitchAccount.ts`, `src/renderer/components/SwitchAccountChoice.tsx`,
  one host line in `src/renderer/App.tsx`.
- L5.2: "Start a new conversation" restarts with a one-shot mark (`takeFreshConversation`,
  `useRestartSession.ts`) for the spawn option `freshConversation`, and opens no resume picker.
  In main, `resumeUnlessFresh` (`src/main/fresh-conversation.ts`) wraps every resume pick of a
  local launch: the launch gate's folder check, Claude Code's pick, and the other local CLI's
  pick in its `local-launch.ts`. It can only remove a resume, and only `true` counts. The IPC
  door accepts a boolean only, and a fresh spawn carries nothing into the other account first.
  A helper tab's switch passes carry off with `newConversation` (`helperSwitch.ts`), which lets
  go of the reconnect latch and asks for the fresh start.
- L5.3: `src/shared/claude-account-prompt.ts` reads the prompt from the tab's screen rows. It is
  anchored so conversation text that quotes the prompt is not taken for it: the key hint must be
  the last thing on screen, the title and every answer must be whole rows, and the answers must
  start with Exit and follow each other. While the prompt is up the tab says what each answer
  does and advises against Change login. The app never types into the prompt and never edits
  Claude Code's record of the account a conversation started under.
- L5.4: when Claude Code ended at that prompt, the end note says why and offers Switch back
  (when the app switched the tab, to the account it came from) and Start a new conversation.
- L5.5: the pending usage meter no longer says it waits for the status line; it says there is
  no reading yet.

### PR #651

Taken here: its main side only (the spawn option, `resumeUnlessFresh`, re-applied at today's
three resume picks, and the door's field). Not taken: its per-config "Always start a new
conversation" tick and its renderer wiring. After beta.31 the PR holds only its renderer half.

### Open (outside this lane's files)

- The terminal view's spawn does not read the mark yet: `takeFreshConversation(sessionId)` is
  to be read at the spawn in `TerminalView.tsx` and passed as `freshConversation`, with the
  field on the preload's spawn type. Until then a local tab's "Start a new conversation"
  restarts on the account and resumes as before (Claude Code then asks, and the tab's note says
  what each answer does).
- Main's helper launch (`src/main/remote-helper/index.ts`) does not read the option yet: a
  helper tab that showed its session this run resumes it there after a fresh switch too.

### Not confirmed

- F8 (the first Claude Code version that shows this prompt) and F9 (what "Copy to ... and
  continue" does to the conversation's id, and where "Continue, and don't ask again" is kept)
  are NOT confirmed. The 2.1.337 build's strings show the prompt and its answers there; no cited
  source says since when, or what a copy or the remembered pair writes.
- No live screen of the prompt has been recorded; the reader's row shapes are those of the
  folder-trust dialog recorded on a test VM.

### ADR-009 (for #320, the pre-stable round)

Betas skip the adversarial pass (owner rule, 2026-11-15); these are for #320's round:
PTY argv construction: `freshConversation` may only drop `--resume`, never add an argument or a
target, and the door refuses anything but a boolean. IPC: one optional boolean on the spawn
schema, no new channel. The prompt reader reads screen text only and never writes to the PTY;
the names it shows are stripped of direction and control characters.
