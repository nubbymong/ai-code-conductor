## 2026-12-25 -- UNI44 PR 3: what a session is running

**What changed.**

- Main reads one count of agents, shells and watchers from the session's own hook events. A turn that ends with anything listed stays working until an end lists nothing. A kind the app does not know counts with the agents.
- Restart, Switch account, Close and the quit question ask of the same counts as the card.
- The Watchdog no longer reads task rows off the screen: what runs comes from the events. A session with work running is still never woken.
- One reader reads every open tab's footer and background terminals, hidden tabs too: only after its output came to rest, at most once in ten seconds for a tab, and nothing while no output came. A screen count can lower what the events said and never raise it.
- Codex's status and running model claim members; their two gaps leave the pinned list.
- A card shows the count beside its state mark, by the approved drawing.
- A quoted notice in your own message or draft is not taken for a real one, in screen reader mode too.
- An Ask question given up because something else wants the keys can be cancelled while it waits.
- Session helper: on Windows a terminal's end waits for each program of its job to exit, within the same bound. The self-test test ends the self-test while its terminal is held open, so it no longer depends on speed.
- The log's line about bytes unaccounted is judged at the window's next report, against what had been sent by the report before.

**A count that is never told down** does not hold Working for ever: the end of the process clears it at once; a restart or a new run clears it; a tab whose link is down is not held by it; the next end of a turn replaces it; a fresh start of the program zeroes it; and the screen lowers it. A program killed inside a shell that stays open keeps its count until one of these.

**Reads of hidden tabs.** Twelve quiet tabs cost no read in a minute; twelve tabs that print every three seconds cost 72 reads in a minute, six each.

**ADR-009 note.** The signal main sends the window carries counts, no text of a session.

**Lines for the beta.44 entry.**

- What is New: "A card shows what its session is running."
- What is New: "A quoted notice in your own message is not taken for a real one, in screen reader mode too."
- What is New: "A Codex session you are not looking at shows its own model and level on its card."
- App knowledge: changed in this lane (the sidebar's lines on the card's state and its count).
- Tips: none new.
- README: nothing made untrue, nothing to add.

**Left out.** Nothing of the later pull requests of this lane is here.
