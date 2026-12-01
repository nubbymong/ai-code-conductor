## 2026-12-01 -- 2.1.3-beta.24: one conversation, one tab (aicc_planning#235)

**Problem.** The saved tab list could hold one Claude Code conversation on two
tabs, and after a restart both tabs ran `claude --resume` on it and wrote one
transcript, with nothing on screen to say so. Two ways in, both confirmed on
this branch before the change:

- Way 1: tab A's Claude Code exits on conversation X (the tab stays open), and
  tab B opens X with /resume. The binder kept A's last exact bind (X), the
  save stamped A from it and B from its live bind, and the save never compares
  tabs. Since #466 the pair reached disk at once, on B's move.
- Way 2: a restored tab A not opened yet still has X on the renderer's record.
  Tab B opens X with /resume. Clicking A ran `--resume X` while B was live on
  X; the one-owner rule only refused A's bind after its CLI had started.

The restore step (#466) only compared moves, never two equal saved targets, and
its header said two tabs never end up on one conversation.

**Fix, four parts (the ticket's fix direction 1 to 4).**

- Binder (`transcript-binder.ts`): when a tab's exact bind of a conversation is
  committed, every other tab's kept last exact bind of it is dropped. New
  `liveOwnerOf(uuid)`: the tab whose live run owns a conversation, or null.
- Save (`session-resume-enrich.ts`): after stamping, a conversation two Claude
  tabs name stays on one: a live run's bind, then any other bind this run, then
  a target a tab carries, then a bound mark alone; the first in the list on a
  tie. Every other tab is saved with no conversation (the resume picker at the
  next start), never another one (#480), and the app log names it. The tabs
  compared are the ones the loop already stamps as Claude tabs, so no provider
  name is compared anywhere new.
- Start (`session-restore-newest.ts`): a third pass applies the same rule to
  the saved targets, so a file written by beta.23 or earlier that already
  holds a pair is recovered at its first start: the tab whose conversation
  record names it keeps it (the database keeps one row per conversation,
  #480), else the first in the list. The other restores with no conversation
  and the log names both tabs. The header now says what the step guarantees.
- Launch (`restart-resume-target.ts` `resumableTarget`, called on the one line
  in `pty-manager.ts` that picks the effective target): a resume another live
  tab owns is dropped and logged; the tab starts in its own folder. Its own
  conversation, one no live tab owns, and any target when the binder cannot
  answer pass as before. `pty-manager.ts` stays at its line cap (the call goes
  on the existing line, the import on the existing import line).

**Left for the owner.** Whether the tab that gives the conversation up says
anything beyond the resume picker (ticket item 5). The launch change touches
the spawn's resume decision, an ADR-009 path; under the standing rule for
betas it gets its adversarial round before stable.

**User text.** `app-knowledge.ts`, the "Reopening after a crash" paragraph,
says that at a start one Claude Code conversation is never reopened in two
tabs (the restore step runs whatever the logging setting), and, separately,
what happens while the app runs with session logging on: the save keeps it on
the tab you opened it in while that tab is still on it, and the launch check
holds only while that tab's Claude Code is running on it. Once that tab has
left the conversation or its Claude Code has ended, the other tab may resume
it; with logging off the app never sees the /resume, so the other tab can
resume it at the same time. No tip mentioned it.

**Tests.** Binder: the other tab's kept bind goes on a bind, comes back on its
own later bind, and `liveOwnerOf`; both match a conversation id whatever its
case, tested with an id that has hex letters so upper-casing changes it.
Save: way 2 both orders, the exited tab, last bind over carried target, a
live bind over another tab's last bind or hooks-off guess with that tab first
in the list, a bound mark never beats a target, ties, no cross, other
providers untouched. Main's composed core (`app-session-durability`): the
save hands the rule main's app log, so the "saved with no conversation" line
reaches app.log. Durability core with the real binder: way 1 through the
save on the move, a save of the tab list and the exit flush. Start: a pair,
the record keeper, three tabs, no save time, a pair saved in two cases, the
mark beside a lost target, no cross, way 1 end to end. Launch: through the
real `spawnPty`. One existing fixture (a store that never answers) had saved
two tabs on one conversation by accident of its helper's default; it now
gives the second tab its own. The #480 cross-attack control (hooks off, two
cards in one folder) pinned both cards crossing onto one sibling
conversation; the heuristic is still used, but now only the first card keeps
it and the second is saved with none. Each new test was seen red with the
source changes stashed, and each of the four parts was removed alone and its
tests failed. The legacy ledger gained an `added` row for the new launch
test.
