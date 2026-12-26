## 2026-12-26 -- CDXB45 PR 1: Codex on a busy computer

Two faults that a loaded computer brought out, each with tests that were red
before the mend.

Typing into a running turn. Every key of the turn typing goes only on a read no
older than the hold. A computer that answered reads late got the text taken back,
and the text then waited for the end of the turn. Now a text taken back only
because the reads were late stays a text for that turn: the tab says it waits
(Waiting for Codex), the run's keys are given up for a pause of 1, 2, 4, 8 and
then 15 seconds, and the text is typed again, in the turn or, where the turn has
ended meanwhile, at the prompt. It stops for something true (a question, a list,
the user's own text, the session gone, the press taken back) or at the end of its
longest wait (CODEX_TEXT_LONGEST_MS, five minutes from the first write), and
then says why. The count of two tries is kept for a "/" that is never read (a
view that does not take it) and for a text too tall for the view; after those the
text waits for the turn's end, as before. ADR-053 has the paragraph.

The version read. codex --version was given 10 s, and a tab restarted on a loaded
computer was refused. The answer of a successful read is now kept with the file
it came from (path, size, modification and change times, device, id) in the
CONFIG folder (codex-version-answers.json, left out of the daily copy). Where the
very same file answered before, that answer stands when the new read runs out of
its 10 s; where none is known, the read is given 60 s. A launch whose check
still runs after 3 s says Waiting for Codex on its tab (the start-note channel,
one word, shared/cli-check-note.ts). A changed file, an answer with an error of
its own and a program that cannot be started are read as before.

ADR-009 note (what the app types into a session): the keys, their order, the hold
before each, the take-back and the refusal to type again without reading the
prompt clear are as they were; what is new is that a text whose take-back was
read clear is typed again inside the same turn after a pause, until its longest
wait is over, and that an Enter still goes only on a text a fresh read showed.
Once an Enter has gone the text is never typed again. A real Codex review
beside the second reviewer's is asked for before the merge.

Left for later: nothing of this pull request's plan. The conformance pack gained
one case (reads late for 20 s, then quick, go into the held turn).

## Lines for the beta.45 entry

What is new (src/renderer/changelog.ts, added when the beta.45 branch opens):

- On a busy computer, a prompt for a working Codex still goes in while it works.

App knowledge (src/shared/app-knowledge.ts): changed in this lane, in the
prompt button passage and the providers card passage. Tips: none needed.
README: no line made untrue.
