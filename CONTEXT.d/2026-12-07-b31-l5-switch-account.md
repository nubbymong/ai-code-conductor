## 2026-12-07 -- beta.31 lane L5: Switch Account asks to carry the conversation or start a new one (planning #533)

Premise: Claude Code now stops a conversation resumed on another account at its own prompt,
"This session belongs to another account", with Exit selected. A Switch Account resumes the
tab's conversation on the other account, so the switch landed on that prompt with no word from
the app, and Exit (the default) ended the session. Built from plan v4, section 3.3, steps L5.1
to L5.5, with the main side of open PR #651 (plan D32), then one review round.

### What changed

- L5.1: before anything is killed, a Switch Account of a Claude Code tab that is on a
  conversation asks: "Carry this conversation" (Claude Code then asks to copy it; copying shares
  its history, including the files Claude read, with that account) or "Start a new
  conversation". Cancel has the focus and changes nothing; no choice is remembered (D23). The
  question claims no owner for the conversation ("This tab is on Work, with a conversation
  open"). A local tab is on a conversation when main names the one it would resume
  (`logsdb.getResumeTarget`), or it is a restored tab not started yet. A helper tab that started
  asks when the switch goes to its restart or to the not-signed-in notice (`helperSwitchAsks`);
  the notice keeps the answer (`HostNotice.newConversation`) for its two ways on, the switch
  after a sign-in there and "Use this account". The "Check first" message switches nothing, so
  it asks nothing; the switch made after the Check asks then.
  `src/renderer/hooks/useSwitchAccount.ts`, `src/renderer/components/SwitchAccountChoice.tsx`,
  one host line in `src/renderer/App.tsx`.
- L5.2: "Start a new conversation" restarts with a one-shot mark
  (`src/renderer/utils/freshConversation.ts`, set by `useRestartSession.ts`), and opens no
  resume picker. The terminal view's launch spends the mark beside the picker's: the spawn
  carries `freshConversation` and no `resume`; a restored tab's target goes for good (a refusal
  puts nothing back), and the launch confirm no longer says it resumes. In main,
  `resumeUnlessFresh` (`src/main/fresh-conversation.ts`) wraps every resume pick: the launch
  gate's folder check and Claude Code's pick (`pty-manager.ts`), the other local CLI's pick in
  its `local-launch.ts`, and the session helper's launch (`remote-helper/index.ts`: the tab's
  kept conversation is dropped, so it is neither resumed nor saved, a restored one is not taken,
  and `resumes` is false). It can only remove a resume, and only `true` counts. The IPC door
  accepts a boolean only, and a fresh spawn carries nothing into the other account first. A
  helper tab's switch passes carry off with `newConversation` (`helperSwitch.ts`), which lets go
  of the reconnect latch and asks for the fresh start.
- L5.3: `src/shared/claude-account-prompt.ts` reads the prompt from the tab's screen rows. It is
  anchored so conversation text that quotes the prompt is not taken for it: the key hint must be
  the last thing on screen, the title and every answer must be whole rows, and the answers must
  start with Exit and follow each other. While the prompt is up the tab says what each answer
  does (Copy and "Continue, and don't ask again" both say they share the history) and advises
  against Change login. The app never types into the prompt and never edits Claude Code's
  record of the account a conversation started under.
- L5.4: when Claude Code ended at that prompt, the end note says why and offers Switch back and
  Start a new conversation. An end counts as one at the prompt when the prompt is on the screen
  as the end arrives, or was seen within 5 s with no read since showing Claude Code going on
  (its prompt box, or a turn running). Switch back is offered only when it could go: not to an
  account removed or marked inactive since, and not, on a helper tab, to the machine's own
  sign-in. On an SSH tab "Start a new conversation" also lets go of the reconnect latch, so the
  usual SSH path starts its CLI with no `--continue` (`buildSshClaudeFlags` and the tmux line's
  fresh pane both key on `ssh.reconnect`) and a helper tab resumes none.
- L5.5: the pending usage meter no longer says it waits for the status line; it says there is
  no reading yet. The minimal mode's pending dot (`usage-dots.tsx`) and the account pill's
  tooltip (`MultiAccountStatusline.tsx`) use the same words.

### Files outside the lane's first list

The review found that "Start a new conversation" reached main from neither a local tab nor a
helper tab, because the plan's file list left out the two lines that carry it. Fixed here, each
in its own commit, at the lines the review named: `src/renderer/components/TerminalView.tsx`
(in no lane's list), `src/main/remote-helper/index.ts` (L10, merged; L4, moved to beta.32),
`src/renderer/stores/hostAccountsStore.ts` and `src/renderer/components/HostSignInNotice.tsx`
(L4), `src/renderer/components/usage-dots.tsx` and `MultiAccountStatusline.tsx` (L14, merged).

### PR #651

Taken here: its main side only (the spawn option, `resumeUnlessFresh`, re-applied at today's
resume picks, and the door's field). Not taken: its per-config "Always start a new
conversation" tick and its renderer wiring for that tick. After beta.31 the PR holds only its
renderer half; its TerminalView line for the tick would now sit beside L5's one-shot mark.

### Not confirmed

- F8 (whether a conversation copied at Claude Code's prompt gets a new id, what the transcript
  binder then holds, and where "Continue, and don't ask again" is kept) and F9 (the first
  Claude Code version that shows this prompt) are NOT confirmed. The 2.1.337 build's strings
  show the prompt, its answers and the sharing sentence; no cited source says since when, or
  what a copy or the remembered pair writes.
- No live screen of the prompt has been recorded; the reader's row shapes are those of the
  folder-trust dialog recorded on a test VM.

### ADR-009 (for #320, the pre-stable round)

Betas skip the adversarial pass (owner rule, 2026-11-15); these are for #320's round:
PTY argv construction: `freshConversation` may only drop `--resume` (locally) or the resume of a
helper tab's launch on its machine (`resumes`, the kept conversation), never add an argument or
a target, and the door refuses anything but a boolean. IPC: one optional boolean on the spawn
schema, no new channel. The prompt reader reads screen text only and never writes to the PTY;
the names it shows are stripped of direction and control characters.
