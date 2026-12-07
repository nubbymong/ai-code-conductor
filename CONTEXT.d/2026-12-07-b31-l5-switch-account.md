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
  fresh pane both key on `ssh.reconnect`) and a helper tab resumes none. Where the tab came from
  is noted by every route that switches a Claude Code tab with its conversation, not only the
  direct one: the not-signed-in notice's two ways on (the switch after a sign-in there, and "Use
  this account") go through the same recorder, `switchHelperTabNoted` in `useSwitchAccount.ts`
  (a Claude Code tab, the conversation carried, the switch under way), so Switch back is offered
  on either route.
- L5.5: the pending usage meter no longer says it waits for the status line; it says there is
  no reading yet. The minimal mode's pending dot (`usage-dots.tsx`) and the account pill's
  tooltip (`MultiAccountStatusline.tsx`) use the same words.

### A start that asks for a new conversation and is refused

The terminal view spends the one-shot mark before the launch is answered, so a start that main
then refuses (its provider is off, another copy of its config runs, its account is not signed in
on its machine) used the ask up without starting anything. Closed, by one rule: the user asked
not to carry that conversation on, so nothing main or the app keeps may carry it on later. It
can only remove a resume, never add one.

- The spawn door's first step (`dropResumeAtFreshStart`, `src/main/fresh-conversation.ts`,
  called in `pty-handlers.ts` once the options passed their schema and BEFORE the provider rule,
  the one-at-a-time rule or any other refusal) tells each keeper of a conversation to let go of
  the tab's. Each keeper registers its own drop (`onFreshStart`), so the registry imports none of
  them: the terminal manager's self-captured target (`pty-manager.ts`), the target a Restart's
  kill kept (`restart-resume-target.ts`), and the session helper's kept conversation
  (`remote-helper/index.ts`). Only `freshConversation === true` counts.
- A tab through the session helper also remembers that it asked (`freshAsked`) until a hook event
  of the tab names a conversation (the new one) or the tab is closed. Its starts in between
  begin a new conversation, as the asked one would have: otherwise a plain Restart after a
  refused ask launches `--continue`, the newest conversation in its folder, which is the one the
  user chose not to carry on. Only a tab on another machine keeps the mark.
- A refused start that asked for it opens the not-signed-in notice with `carry` off and
  `newConversation` on (`hostAccountsStore.ts`: TerminalView notes each SSH start as fresh or
  not), where a kept tab's notice used to carry the conversation again. Its ways on (the
  sign-in there, "Use this account") start a new conversation, with no reconnect latch
  (`HostSignInNotice.tsx`), and note no Switch back.
- A local Claude Code tab needed little: its next Restart's kill already drops what the last
  one kept and the binder's bind ended with the old run, so a plain Restart after a refused ask
  already started a new conversation (pinned in `pty-held-restart-resume.test.ts`). The door's
  step covers a start that follows with no kill between.
- A cancelled launch confirm cannot spend the mark: the only confirm before a spawn is the
  launch question of a local tab on the other CLI, and a new conversation is asked for only by
  a Claude Code tab (the Switch Account question and the account prompt's end note). Nothing was changed
  there.
- Known edge, left as built: on a tab on another machine the ask stays until that tab has a
  conversation of its own. So if a new-conversation start is refused, the notice is dismissed and
  the user then switches with Carry, the switch still asks Carry or New, but Carry starts a new
  conversation too (before this lane it carried on with --continue). A local tab in the same state
  is not asked, because it is on no conversation. Nothing is lost: the conversation the user chose
  not to carry on stays on that machine and can be resumed by id.

### Files outside the lane's first list

The review found that "Start a new conversation" reached main from neither a local tab nor a
helper tab, because the plan's file list left out the two lines that carry it. Fixed here, each
in its own commit, at the lines the review named: `src/renderer/components/TerminalView.tsx`
(in no lane's list), `src/main/remote-helper/index.ts` (L10, merged; L4, moved to beta.32),
`src/renderer/stores/hostAccountsStore.ts` and `src/renderer/components/HostSignInNotice.tsx`
(L4), `src/renderer/components/usage-dots.tsx` and `MultiAccountStatusline.tsx` (L14, merged).
The recheck's two findings (Switch back on the notice's route; the refused ask) touch the same
files, and `src/main/restart-resume-target.ts` (in no lane's list) for its one registration.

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
schema, no new channel; the door's first step (`dropResumeAtFreshStart`) runs only after the
schema check, only for `true`, and only deletes what main keeps for that session id (the
captured target, the Restart's kept target, the helper's kept conversation and its mark), so a
caller can make a tab forget its own conversation and nothing else; a keeper that throws is
swallowed and the start goes on as before. The prompt reader reads screen text only and never writes to the PTY;
the names it shows are stripped of direction and control characters.
