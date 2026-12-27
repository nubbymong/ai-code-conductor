## 2026-12-26 -- CDXB45 PR 1: Codex on a busy computer

Two faults that a loaded computer brought out, each with tests that were red
before the mend.

Typing into a running turn. Every key of the turn typing goes only on a read no
older than the hold. A computer that answered reads late got the text taken back,
and the text then waited for the end of the turn. Now one rule covers every
answer that types again or waits: a try counts only where the app looked in time
and Codex did not show what it should. Where no read answered in time (late, or
no screen at all), nothing was learned about Codex: what was typed is taken back
once a screen can be read, the tab says it waits (Waiting for Codex), the run's
keys are given up for a pause of 1, 2, 4, 8 and then 15 seconds, and the text is
typed again, in the turn or, where the turn has ended meanwhile, at the prompt,
until the end of its longest wait (CODEX_TEXT_LONGEST_MS, five minutes). A read
that gives no screen neither starts nor ends a take-back's wait for the box to
read clear, nor the wait for the ready prompt that follows a pause. It stops
sooner, and says why, on a question, on a list or other text holding the prompt
for the button's own wait, on the user's own text or key, on the session gone or
the press taken back, and on a take-back the screen does not show done (two
seconds after a screen is first read the box still holds what was typed or no
prompt box can be read; or it did not show the text at all, which is then never
typed again).

Two counted tries, in a turn and at rest alike: a "/" missing on a prompt box
read in time (a view that does not take it) and a text too tall for the view wait
for the turn's end after the first and are said not sent after the second; a "/"
read in time that stands without reading as typed, or that the read ending the
wait for its Backspace still shows, and a text not whole within its own wait on
reads in time, are typed again inside the turn and said not sent after the
second. The log says which kind each try was. ADR-053 has the paragraph.

The version read. codex --version was given 10 s, and a tab restarted on a loaded
computer was refused. The answer of a successful read is now kept with the file
it came from (path, size, modification and change times, device, id) in the
CONFIG folder (codex-version-answers.json, left out of the daily copy). Where the
very same file answered before, that answer stands when the new read runs out of
its 10 s, and one log line says so (the version and the file's name, no folder);
where none is known, the read is given 60 s, at every check while none is kept,
so a person who presses again is let in rather than refused sooner. A launch
whose check still runs after 3 s says Waiting for Codex on its tab (the
start-note channel, one word, shared/cli-check-note.ts), worded as every Waiting
for toast is. A changed file, an answer with an error of its own and a program
that cannot be started are read as before. A Windows launcher an update leaves
unchanged, over a program it did update, could be answered with the old version
while reads run out of time.

ADR-009 note (what the app types into a session): the keys, their order, the hold
before each, the take-back and the refusal to type again without reading the
prompt clear are as they were; what is new is that a text whose take-back was
read clear is typed again inside the same turn after a pause, that the turn
rule's take-back waits for a screen that can be read where none can, and that an
Enter still goes only on a text a fresh read showed. Once an Enter has gone the
text is never typed again. A real Codex review
beside the second reviewer's is asked for before the merge.

Left for later: nothing of this pull request's plan. The conformance pack gained
one case (reads late for 20 s, then quick, go into the held turn).

## Lines for the beta.45 entry

What is new (src/renderer/changelog.ts, added when the beta.45 branch opens):

- On a busy computer, a prompt for a working Codex still goes in while it works.

App knowledge (src/shared/app-knowledge.ts): changed in this lane, in the
prompt button passage and the providers card passage. Tips: none needed.
README: no line made untrue.
