## 2026-12-21 -- A tab on another machine carries on by its own conversation, and one CLI (2.1.3-beta.42, #806, #829, PARI42 PR 4)

A session on another machine now carries on a conversation by its id, or the user picks it; never by being the newest in the
folder. `--continue` (Claude Code) and `resume --last` (Codex) are gone from every launch there. A Restart on a tab whose terminal
is not running ends the CLI its machine still keeps for the tab first, as a live tab's does, so one CLI runs at the end. The
parity list (`tests/wp1/remote-parity.json`) moves D4, D5, D29 and D40 to `same` and keeps D28 `missing` (it is `missing`, not
`different`: the new-start pick does not exist on a machine), closer `later`, with its reason. It also gains three entries found
while closing the review of this PR and its recheck: N3 (`missing`: a Connection SSH tab restored after the app starts again begins a new
conversation with no word), N4 (`different`: a Codex start on this computer says nothing when it has nothing to carry on with) and
N5 (`missing`: a start with an id the tab knows whose transcript is gone on the machine says no word, where a local start looks for the
transcript first and says Conversation not found with Pick one; a start on a machine would need a look at the machine before it, and the
way out is Restart and pick a conversation), all closer `later`, covered by K9. Counts: this PR's own change is four entries
moved to same (two from different, two from missing), three added (N3 and N5 missing, N4 different) and two places added. On the
merged list, the aggregate with PR 5, 6 and 7 in it (21 Dec): same 43, different 45, missing 31, 119 entries in all; 268 places.
(On the list this PR was cut from, the same change read same 37 to 41, different 49 to 48, missing 30 to 30, 116 to 119, places 264 to 266.)

**One rule for the id (D4).** `claudeRemoteResume` and `codexRemoteResume` give a resume argument only for the id of the tab's own
conversation, or the CLI's own list when the user picked. No id gives nothing. The id is untrusted text, so each package checks it
against its CLI's own form first (a UUID for Claude Code, the rollout id for Codex), and the record of a restored tab checks the
same form where it takes the id (`SAVED_CONVERSATION_RE`, index.ts). An id learned on another machine (`did` on the record) is
dropped and never put on this machine's launch line.

**The second source of the id.** The tab's status line names its conversation too (`claudeRemoteStatusConversation`, wired as the
descriptor's `conversationOfStatus`): an id of the CLI's own form AND input or output tokens above 0, which Claude Code reports only
after a turn, so a status of a conversation with no transcript names nothing. `claudeRemoteEmptyConversation` (descriptor
`emptyConversationOf`) names the conversation a SessionStart at a start or a /clear has just begun; it is kept on the tab's own
record as `empty` (the plan's separate map was folded into the one `conversations` record, so the store list stays eleven and
`notHeld` stays 120), and a status that names it with a stale figure is refused while `empty` stands. A Restart keeps it; a turn,
a new conversation on purpose, or a close ends it.

**One function says the word (D4, D28).** `src/main/start-notes.ts` `sendStartNote` is the one sender on the tab's start-note
channel, used by the local start (`providers/claude/local-launch.ts`) and the start on a machine. `remote-helper/conversation-word.ts`
`conversationWord` is the one pure decision: Conversation not found only for a start meant to carry on, with nothing to carry on
with, that launched; not for a new tab, a new conversation on purpose, a pick, an attach to a kept session or under tmux, a
partner terminal, or a tab whose conversation just began (read at the start's own attach: the empty mark the tab had BEFORE the start,
not one its own CLI's SessionStart wrote while the start ran, so a start that carries nothing still says the word). The package says what its launch carries through a new descriptor member
(`resumeArgs`), so core names no assistant. TerminalView reads the word first on a tab on a machine too (it was read only for a
local tab). "Conversation resumed" is said only for a start that carried an id. The word offers Pick one only where the package's own
launch can open a list for a pick (its `resumeArgs({ pickConversation: true, reconnect: true })` is not empty, asked by the start as the launch asks it):
for a package that names its tabs' conversations but opens no list, the start sends the word without the action
(`RESUME_NOT_FOUND_NO_LIST_NOTE`, `conversationWord`'s input `canPick`), since a press would only restart into another new conversation.
Claude Code and Codex both list, so for them nothing changes; a unit start with a fake third package pins it.

**Pick one on a machine (D4).** For a tab on a machine the toast's Pick one runs the Restart menu's own restart (`runRestart`,
kind remote, with the pick): main is asked to end the CLI there first, the tab restarts only on its ok, with its list open and
its partner kept, and a refusal says Not restarted. A tab here is unchanged.

**Restart and pick on a machine (D28, D40).** The warning's choice is offered on a tab on a machine for an assistant whose renderer
descriptor says its launch lists conversations there (`remoteConversationList`, set by Claude Code and Codex; it is pinned equal
to the package's own `resumeArgs({ pickConversation: true, reconnect: true })` in `provider-conformance.test.ts`, so `RestartControl`
names no assistant), kept there or not; on a tab on a machine that descriptor word alone decides (the name check that decides it on
this computer, `restartPicksConversation`, lets no harness through there); a plain Restart carries no pick and resumes by id. CHECKED FIRST for a new start from a
config (the plan's rule): whether `--resume` alone opens the CLI's list in a folder with no conversation could not be checked here
(no real machine), so a new start on a machine carries no pick; D28 stays `missing` for that, closer `later`.

**Restart with no link (D5, issues 806 and 829).** `restartRemoteProgram(sessionId, mark = true)`: a tab main has started or
restored, with no open link, takes the mark (`programRestarts`); its next start ends a CLI still kept for it first (the start's own
`replaceKept`), then launches one on its conversation, and a holder that cannot be ended starts nothing and says so (unchanged).
A tab main knows nothing of, a sign-in tab, and a tab being ended are refused. How it differs from the plan's sentence that an attach-only
start refuses a marked tab: it does not refuse; the start takes the mark first and then attaches to the kept session (an attach-only
start never launches or replaces anything), ends nothing and uses the mark up. That is safe, since nothing is ended, and a unit test
pins it. End now marks the session ending from the ask
(`waitBeforeNextStart` in `endRemoteTab`), so a Restart asked meanwhile finds it going. The tab's own refusal (`refuseRestart`,
now exported) is asked BEFORE main, so a refused Restart leaves no mark for Reconnect to run into; a Restart that fails after main's
ok takes the mark back through the same door with a second argument that is only the literal `false`
(`RemoteHelperPty.keepAtRestart` clears a live tab's end at its kill). The plain branch in `remoteProgramRestart.ts` and the
`plain` answer in `restartRun.ts` are gone, so an update is applied there too. For that reason the Feature Guide's known issue of
beta.40 (Restart to Update on a tab on another machine that had ended attached to the program still running there and kept the old
version) is deleted from `app-knowledge.ts`, and two pins say it is gone (`app-knowledge.test.ts`, `disconnected-reconnect-copy.test.ts`);
the beta.40 changelog line stays as that release said it. The issues this PR closes are 806 and 829: the lane's merge commit subject
names 829 and another number that belongs to a later PR of this lane, so the squash title and the issue labels credit this PR to 806 and
829, and `in-beta` goes on 806 when it reaches beta.

**The dialogs (D29).** `closeDialogText.ts` has a new kind, `sshResumes`: an SSH Persistent tab through the helper that its machine
does not keep says it restarts and picks up its conversation, in both dialogs. It is read from what the window holds for such a tab:
the hold its start reported (`remoteNotKept`, the away clock, or `remoteAnchored`) and no `remoteVia`, which only a tab its machine
keeps has (the first version keyed on `remoteVia`, so it never fired for the tab it was written for; the dialogs table now holds
the shapes the window really has). A tab under tmux (`sshTmuxPersistent`) keeps the tmux line, since tmux holds that session. A
Connection SSH tab begins a new conversation at its next launch (its start carries on only within a run), and a tab on the usual path
promises none, so both keep the plain line; a tab not opened in this run is the Not started kind, as before.

**A restored Connection SSH tab (N3), a local Codex start (N4), and a known id with no transcript (N5).** All three are listed as parity gaps, not changed here. A Connection
SSH tab restored after the app starts again launches new and says no word (its start carries on only within a run); the known issues
in the Feature Guide and the user guide say so, with the workaround (Restart and pick a conversation). A Codex start on this
computer with nothing to carry on with says nothing, where a Claude Code one says the word; what's new now says the word is said for
a Claude Code tab on this computer. A start with an id the tab knows, whose transcript is gone on the machine, launches the CLI with
`--resume` and that id, so it counts as carrying on and says no word (and for Claude Code that CLI finds no conversation and ends); a
local start looks for the transcript first and says the word. That is N5: the way out is Restart and pick a conversation, and the
look at the machine before a start is left to a later change.

**Moved since the plan.** Line numbers in the plan were stale; every change was found by name. The plan's two-step "second source,
also across a restart": a restored tab on the away clock does not carry on at the next launch (its start resumes only on a marked or
no-reattach route), so the test of that step pins the save target written and kept, and the argument by id on the restored routes
is in `kept-sessions` and `no-reattach-anchor`. `SessionHeader`'s title for the usual path no longer names `--continue`. The
Feature Guide, the user guide, the Codex tip and What's New say it.

**ADR-009 note (boundaries touched; what an attacker should try).** Touches: (1) the arguments of a CLI on a machine: the package
resume members and the id that reaches them; (2) the IPC door `machines:remote:restartProgram`, its handler (a second argument,
only the literal `false`), the preload (passes `false` on, nothing else) and the window type; (3) the start path: `replaceKept`,
the mark and its take-back, and a tab with no link; (4) ids read back from stores a machine wrote (hook events, the status line)
and from the saved tab record. Attack list, each with a test red under its mutant: an id not of the CLI's own form (a leading dash,
`--continue`, `--last`, a space and a second word, a trailing newline, a quote, a quote and a command, a path, a path of the
machine, an over-long string, the empty string), at the package, at the launch and at the saved record
(`conversation-never-newest.test.ts`, `claude-remote-resume.test.ts`); an id belonging to another tab (a /clear names the new one
before any transcript, kept as `empty`) and to another machine (`did`); an id read back from a status with no tokens or of another
form (`conversation-from-status.test.ts`); a pick that returns nothing (the CLI's own list is the whole launch, the newest is never
chosen); a Restart while the kept CLI is still alive (`restart-program.test.ts`: the old holder is ended first, one CLI at the end;
cannot be ended, nothing launched); a Reconnect after a refused Restart (the kept session is attached, not ended); a second
argument that is `"false"`, `0`, `null`, an object or an array (the handler and the bridge pass on only the literal); a Restart
asked of a tab being ended, of a sign-in tab and of a tab never started (refused). No adversarial pass is run here; it is held to
the RC round.

**Mutation probes (fsModuleCache off; each source put back).** Red under: the claude and codex resume sinks taking any id; a status
with no tokens naming a conversation; a status id of another form; an id learned on another machine put on this one's line; a status
naming the conversation just begun; the saved-id pattern widened (alive until this PR added the saved-record test, then red); the
word said for a conversation just begun, for an attach, for a launch that carries an id, and for a start not meant to carry on; a
no-link Restart of a tab being ended or of a tab main never saw; the take-back leaving a live tab ended or the mark in place;
a second argument other than `false` honoured, in the handler and in the preload; the refusal asked after main; a failed restart
leaving the mark; the pick withheld for a kept tab; the dialogs losing the new kind or promising a Connection SSH tab its
conversation; Pick one using the plain restart on a machine. Added when the review of this PR was closed, each red before its fix: the dialogs
keyed on `remoteVia` (a tab not kept has none); the word reading an empty mark its own CLI's SessionStart wrote during the start; the
Restart menu's pick gated on `kind === 'remote'` alone, with no descriptor; the teardown ledger's store list reading only an id held
in the conversations record. Alive, and reasoned: the `signInTabs.has` clause of the no-link
refusal (a sign-in tab sets neither the path nor a transport part, so the "main knows nothing of it" clause already refuses it;
kept as defence in depth).

**Files other lanes may touch.** `src/main/remote-helper/index.ts` (the conversations record, `keepingConversation`, the word in
`onRunning`, `restartRemoteProgram`, `endRemoteTab`), `src/main/remote-helper/session.ts` (`keepAtRestart`, `remoteSessionEnding`),
`src/renderer/utils/closeDialogText.ts`, `src/renderer/hooks/useRestartSession.ts` (`refuseRestart` exported), `src/renderer/changelog.ts`,
`src/renderer/components/RestartControl.tsx` and `src/renderer/providers/core/descriptor.ts` (the `remoteConversationList` member),
`src/shared/app-knowledge.ts`, `tests/wp1/remote-parity.json`.

**Not built from the plan: a tab open in another window.** The plan said a Restart on a tab open in another window is refused as End
refuses it. Main keeps one transport record per tab id (`transportOf`), so a tab shown in another window is the same open record
there, and no-link Restart finds it open and takes the ordinary live path; the no-link branch (`restartRemoteProgram`) refuses only a
tab main knows nothing of, a sign-in tab and one being ended. What another computer holds for the tab is ended only by this tab's own
Restart (the session id is a hash of the tab's own id, `remoteSessionId`), never by id from outside. Nothing here asks a window.

**The live legs.** `tests/live/remote-restart.live.ts` gains leg 4b (two tabs in one folder, each restarted on its own conversation
by its id, never the other's, never `--continue`, one holder each, each first turn carrying its own earlier turn) and leg 4 now also
asserts one holder of the tab's session after the replaced start. A restored start with no id that says the word once is not a live
leg: the word is sent by the start path (`startThroughHelper`), which that file does not drive; the unit tests pin it. The legs run
only through the `remote_helper_e2e` dispatch on the GitHub runners.

**Left for PR 8 and PR 9.** The machine's own saved figure (PR 8) and the rest of the lane (PR 9) are untouched. Open, not for them:
N3, N4 and N5 above; D28's new-start pick waits for a check on a real machine.
