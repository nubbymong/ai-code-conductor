## 2026-12-25 -- UNI44 PR 3: what a session is running

**What changed.**

- Main reads one count of agents, shells and watchers from the session's own hook events. A turn that ends with anything listed stays working until an end lists nothing. A kind the app does not know counts with the agents.
- While a turn is on, the number is the greater of what the last end listed and the agents heard one by one.
- Restart, Switch account, Close and the quit question ask of the same counts as the card.
- The Watchdog no longer reads task rows off the screen: what runs comes from the events. A session with work running is still never woken.
- One reader reads every open tab's footer and background terminals, hidden tabs too: only after its output came to rest, at most once in ten seconds for a tab, and nothing while no output came. A read that gets no screen is tried again, and a tab that could not be read is read once its link or machine is back.
- While no turn is on, a screen can lower what the events said, never raise it, and only the kinds it speaks of. Claude Code's footer counts shells and monitors and never agents or workflows; "background tasks" names no kind. It says none of a kind only where the footer row that carries the count is drawn whole: a menu, the help or a file list in its place, or a cut row, says nothing. A Codex line cut too short to read says nothing.
- An agent's end that leaves nothing running is taken a second later, so the card does not drop before the main agent it wakes says so.
- Codex's status and running model claim members; their two gaps leave the pinned list.
- A card shows the count beside its state mark, by the approved drawing.
- A quoted notice in your own message or draft is not taken for a real one, in screen reader mode too.
- An Ask question given up because something else wants the keys can be cancelled while it waits.
- Session helper: on Windows a terminal's end waits for each program of its job to exit, within the same bound. The self-test test ends the self-test while its terminal is held open, so it no longer depends on speed.
- The log's line about bytes unaccounted is judged at the window's next report, against what had been sent by the report before.

**What lets a count go.** The end of the process, a restart, a new run or a fresh start of the program clears it. A tab whose link is down or whose machine is waited for shows none. The next end of a turn replaces it, an agent's end lowers it, and the screen lowers its shells and watchers. A program killed inside a shell that stays open sends none of these: its count is dropped once the assistant's prompt is off the screen and nothing was printed or heard for eleven minutes, the time a lost agent has. While the prompt stays on the screen a count is kept however long the session is silent, so an agent whose own end is lost is counted until the next end of a turn. After an interrupted turn, an agent whose own end was never heard is counted again in the next turn, until that turn's end: an agent in the background can go on after an interrupt, so forgetting it would be the worse mistake.

**Reads of hidden tabs.** Twelve quiet Codex tabs cost no read in a minute; twelve that print every three seconds cost 72 reads in a minute, six each. A Claude Code tab with a count is looked at every ten seconds while no turn is on. A Codex tab that holds a count and falls silent is read once more after eleven minutes, to see whether its prompt is still there.

**ADR-009 note.** The signal main sends the window carries counts, no text of a session.

**Lines for the beta.44 entry.**

- What is New: "A card shows what its session is running."
- What is New: "A quoted notice in your own message is not taken for a real one, in screen reader mode too."
- What is New: "A Codex session you are not looking at shows its own model and level on its card."
- App knowledge: changed in this lane (the sidebar's lines on the card's state and its count).
- Tips: none new.
- README: nothing made untrue, nothing to add.

**Left out.** Nothing of the later pull requests of this lane is here. The log's count of work per minute (main/background-context.ts) still reads the list on its own, for the log alone.
