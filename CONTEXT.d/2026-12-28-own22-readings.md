## 2026-12-28 -- three readings and one hover: an account's address, a card's count, CPU in Services (OWN22)

**The account's address on hover.** The strip's pill and the header's chip had come to say only "Switch account". Both
now say the address the app knows for the account the session runs on, then "Switch account" on a second line
(`utils/accountChip.ts` `sessionAccountAddress`, `switchHover`). With no address known they read as before.

**A card's count of what runs.** A turn's end lists what still runs; what a turn starts is in no list until then.
Claude Code's footer counts it at any moment, so that screen is now read both ways, a turn on or not
(`descriptor.screenCountsRunning`, `claudeRunningOnScreen`). A higher number is taken at once, a lower one when two
looks ten seconds apart both say less. Where the footer counts everything, that is the number, a workflow as one, and
agents heard one by one are not added. A footer that lists agents under it without counting them speaks only of its
shells and monitors, as before. A tab that prints without coming to rest is read at most once in ten seconds; a silent
one is not read. Codex is unchanged.

**A workflow is one, never its agents.** The same holds where the agents are heard one by one: an event of a
workflow's agent says so (`agent_type`, of which main passes the window a flag alone; another machine's kept event
carries it too), and all of them count as one, beside the other agents, from the first of them until a list that names
no agent, a turn's end, the run's end or eleven minutes with no word of any, so the card does not go to none between two
phases. An agent's end that left nothing running is also no longer undone by a screen read within the second after it,
and one that left only shells or monitors started since counts those. Known limits, until a list or the screen counts
them: two workflows of one turn are one, and an agent that a workflow starts as a named kind may count by itself.

**CPU in Services.** The figures were of one processor, added up. Each card now says the share of the whole computer:
this computer's processors from main, another's from its session helper, which names them in its hello (`cpus`, helper
0.7.1; an earlier app ignores it, a value that cannot be used is taken as none, and an earlier helper's figures stay of
one processor, their hover saying so, unless another session's helper has named that machine's count). The
sparklines are drawn against their own highest value, so they look as before. A share that is worth next to nothing
hovers "under 0.01 of N processors". The `[minute]` line in the log is still of one processor. The Rust change was not
compiled where it was written; CI builds and tests it.

**Lines for the 2.2.0-rc.1 entry:**

- What is new (fix): Pointing at a session's account shows its address again, on the status line and in the tab's header
  (#914).
- What is new (fix): The number on a session card matches Claude Code's own count of what runs, during a long turn too
  (#915).
- What is new (fix): Services says CPU as a share of the whole computer, as Task Manager does; hover a figure for how
  many processors it is worth (#916).
- app-knowledge: changed here (the account's address, the card's number, CPU in Services).
- Tips: none.
- README: none. `docs/USER_GUIDE.md` and `docs/remote/helper-protocol.md` are changed here.
