## 2026-12-23 -- A canvas note waits out a Mac's unseen reply; a run's helpers go by their group

A canvas note into a reply a Mac does not show

- What was wrong: on macOS a Codex reply can stream under an empty, ready
  prompt and a still window title. A text that waits for the turn (a canvas
  note, a Watchdog retry) was typed, Codex then drew "tab to queue message"
  under it, and after 5 s the app took it out again and said it was not sent.
- Already closed before this change (#853, #880): every text that goes into a
  running turn (a prompt button, a broadcast, an Ask Conductor question, a
  Model or permissions line) is already typed in a way that works mid-reply.
- The mend: while the screen says a turn runs and the prompt holds only the
  app's text, the app leaves it there. A note waits for the reply to end (the
  turn's time does not count against its two minutes, ADR-053), a retry to its
  own limit. Then it is confirmed and its Enter follows, once. A key of the
  user's that comes as the Enter is due starts that wait again, so one not yet
  drawn is not sent with the text.
- While it waits: a question of Codex's gets no key, and the wait goes on; the
  keys the user pressed for it stop counting once the whole text is back at the
  prompt. A prompt emptied by the user counts as sent only when the whole text
  stands as a new message above it (sent, or queued), else not sent, with no
  key.
- The held text alone waits. Whatever else is asked of the run meanwhile
  (a message, a strip command, a button's "/" line, a pasted picture) gets the
  run's keys and is answered as it would be: where only the held text is at
  the prompt and no key came since, it is taken out first and typed again
  after; else it stays, and the other reads the screen and says what is there
  (text at the prompt, a question).
- Not held, so they answer as they did: the start's first command, the strip's
  own Codex commands and the clipboard's sentence.
- Measured, probe P19 on GitHub's macOS machine: with Codex 0.157.1 (run
  51388619486) and 0.170.0 (run 51388657728) a draft typed mid-reply stays and
  its Enter after the reply sends it; Tab queues it under "Queued follow-up
  inputs"; Enter mid-reply shows it under "Messages to be submitted
  after next tool call" (0.157.1) or sends it at once, and the running reply
  ends there (0.170.0).
- Not checked: the app itself on a Mac. A held text of more than three rows
  that the user queues or sends by hand mid-reply may be drawn cut in Codex's
  waiting list; it then reads as not sent and can be typed again. What Codex
  draws for a "/" command typed into such a reply was not recorded.
- Also seen, at the unchanged base code: with codex_rc_version=0.170.0 one
  conformance case (Default in a folder with no decision) fails on all three
  systems (run 51388657728).

Helpers left by a Codex run on macOS and Linux

- What was wrong: a run's end signalled its process group only while a member
  the app's reads had recorded still ran, and the process table had no group
  column, so a helper no read saw, or one that left the group, stayed.
- The mend: the table carries each process's group (and on Linux its session
  and start). At the run's end the group is signalled only while no process
  holds the run's own number and a live process of the group proves it the
  run's: a recorded member, or one started within the run (on Linux, in its
  session). A recorded member that left the group is signalled by itself.
- When that step runs, for a review, an analysis, a Cloud Agent or an Insights
  run: 2 s after the exit while something still holds the run's output, as
  before, and now also when the output has closed (a helper with pipes of its
  own holds none of it), then behind the run's answer, once. A sign-in's run
  has none, as before.
- Not checked: a process that left both group and session and was never read
  has nothing that proves it, and is left.

Windows, the reading (nothing built)

- GitHub's Windows machine (windows-2025), Codex 0.155.1, 40 `codex exec`
  runs each way that fail at once (a stand-in that refuses every request, set
  in the run's own settings with no websocket and no retries), then 10 s (run
  51421080175):
  - through npm's codex.cmd: 40 exits of 1, median 527 ms, longest 1066 ms,
    40 requests; no new process left at all;
  - the native program started directly: 40 exits of 1, median 458 ms, longest
    515 ms, 40 requests; no new process left at all;
  - the app's leftovers step ran for none of the 80, as each closed its output
    with its exit.
- So nothing is built for Windows, and the app's way of starting Codex there is
  unchanged.

ADR-009 note

- What is typed: the same text to the same run. No new key; a text already
  typed is taken back only by the take-back that was there, before something
  else is typed into the run. No key while a question is up.
- What is signalled: a process group on macOS and Linux only under the proof
  above, after a run's close too; on macOS the table has no session column, so
  the free number, the group and the start time are the proof there. Windows is
  unchanged.
- Log lines name kinds, lengths and ids only.

Left for a later change

- Nothing of this entry: its surface lines went in with the merge into the
  beta.43 aggregate. No new setting and no new word on screen.

Surface lines

- app-knowledge's known issue "On macOS, text the app types into a Codex
  session while Codex writes a reply can be taken back and not sent": done at
  the merge. It now names Compact, Plan mode's /plan and a Watchdog retry only.
  A canvas note is held until the reply ends (the unit tests in
  codex-composer-turn.test.ts over the recorded macOS screens). Compact and
  /plan are not held and were not measured; a Watchdog retry is held only to
  its own few seconds, so in a longer reply it is still taken back.
- Changelog, fixes (in the beta.43 entry): on a Mac a canvas note sent while
  Codex replies now goes once the reply ends; on macOS and Linux a helper a
  Codex run leaves behind is ended at the run's end.
- Tips and the Feature Guide: nothing.
