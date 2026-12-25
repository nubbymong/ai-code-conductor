## 2026-12-25 -- UNI44 PR 4: conversations of other machines in Transcripts and Tokenomics

The app's Claude Code and Codex tabs on other machines now have their conversation
copied to this computer over the helper (`conversation.list` / `conversation.read`,
protocol section 15), and both stores read the copies as any transcript.

**What is kept, and where.** `<data>/machine-conversations/<machine id>/`: one
`.jsonl` per conversation file and a small note beside it (which format, the
bytes taken, a digest of the last of them, which account from which byte, from
where words may be kept, and of a conversation its id, assistant and config).
Folders 0o700 and files 0o600. Every name in a path is made here: the machine's
id as this computer gave it, and a digest. No name from a machine is a part of a
path.

**Which file is which.** A conversation is known by its own id, another file by
its first line. Each copy goes to the file whose bytes it holds, the longest
copy first, so two tabs on one file share a copy, a file that grew out of
another takes its own, and a file rewritten into what another tab has copied
goes on into that copy. Before a copy is read on, the last bytes taken are read
again in the same read; where they are not there, it is taken again under a new
name.

**Words.** The one rule (`should-register-run.ts`): indexing off for the app,
the assistant or the config writes only the lines usage is counted from, and a
rollout's own head, which names its session; with Tokenomics off too, only the
files' lengths are noted, so that what was said then is never taken later. Off
stops a running tab's words at once; on counts for a tab started after, as on
this computer. An agent's file, or a file beside, is only ever numbers.

A conversation that had words left out stays so in every file of it, and in a
conversation forked from it (by the tab, or named by a record): each counts from
the length its file has when first seen with words on. Switching indexing off is
noted on every conversation kept, whether a tab of it is connected or not.

**When words were last switched on** is kept per machine, in
`<machine id>.words.json` beside its folder: the switches then off, the time one
last came on, the time of the last Delete all, and how far the machine's clock is
ahead (the times of its files show it). A note that would not change is not
written. A conversation with no note whose first
record is older, or names no time, starts its words at the length then listed; in
a copy that is new or begun over, a line from before that time or the last Delete
all is written as numbers. A line that names no time belongs to the one before
it. The record's time is the machine's clock, so its lead is taken off: a machine
that is behind may lose what was said within that lag. The lead kept is the
largest seen, so a machine whose clock was hours ahead once, and is right again,
keeps only numbers for that long after a Delete all or a switch-on: it loses
words, it never keeps words it should not.
(`indexing-gaps.ts` keeps periods of this computer's conversations, no switch
time, so it could not serve.)

**Whose usage.** The note lists from which byte of the copy which account. A
sign-in made inside a tab is followed where the app notices it for a machine's
tab (Claude Code); elsewhere the tab keeps the account it was started on.

**A note with no copy** is what stays of a conversation of a machine that is left
out: its lengths and a digest of the last bytes taken, nothing of the
conversation. Ticked again, it is given only to the file it was taken from: what
had been taken is words again, what was added meanwhile is numbers. Any other
file is one with no note.

**Bounds.** One copy takes at most 512 MB of a file (what a carry of a
conversation on this computer stops at), one machine's copies at most 2 GB, and a
line over 16 MB is passed over (neither worker reads one). The bounds are checked
before an append. Past a bound the tab's Transcripts pane says `Too large to
copy` and nothing more is asked for.

**Deletion.** One writer: the machine's own chain in main, which makes every cut.
Leaving a machine out deletes its copies and both stores delete its rows (a note
on disk carries that to a store that is not open). Removing a machine deletes its
copies and keeps the rows. Deleting a conversation in Transcripts, by hand or by
Keep for, notes its copy first and then has it cut to the numbers; Delete all
does the same for every copy in each machine's folder, with indexing on or off.
The time of a delete is kept in the notes of the copies, so words you deleted do
not come back: a copy taken again, or another file of that conversation, takes
only what was said after it. A copy that is noted is
appended to no further until the cut is made; one in use at that moment is cut at
the next turn on that machine or at the app's next start. At its start the app
also removes what an unfinished removal left of a machine (only where the record
of machines could be read and the folder listed); Delete all does so for one set
aside, and stops before the index goes where a machine's folder cannot be listed.

**Keys.** The machine is part of the key everywhere a row is found, changed or
deleted: the stored session id of a machine's turn carries the machine, so it
can never join, change or take the account of a session of this computer. The
store's own keys are unchanged. A message with the same keys as one of this
computer counts once in the figures, as this computer's.

**Cost at rest.** No timer, no poll, no program started. A machine is asked at a
turn's end, a sub-agent's end and once a tab's connection is up after a start or
an attach: one list, then one
read for each file that grew (it begins up to 1 KB before what was taken), and a
first-line read for a new file that has no id of its own. With indexing and
Tokenomics off it is one list and no read. The usage worker is neither started
nor kept alive.

**Nothing waits on the drive** on the main thread for the copies (the sync-call
ratchet holds that); what only the workers do is in `machine-copies-worker.ts`.

**Usage store.** One new column (the machine), added by the store's own upgrade
step; a store upgraded still opens in beta.43. Rows beta.43 writes name no machine
and read as this computer's; if beta.43 finishes a compaction that was under way,
earlier rows lose their machine mark and read the same way.

**For the adversarial pass (ADR-009: IPC and files written from another
machine).** A machine controls the bytes of its files, the sizes and times it
lists, and when it answers. Worth attacking: a size or generation that lies, a
file that shrinks or is replaced mid-read, a first line shared between two files,
lines that look like another conversation's keys, a tab closed or a machine left
out while an answer is on the way, and markdown in a message.

**Left for a later pull request.** Resume and Start from this for a machine's
conversation; a session started on a machine outside the app; Insights over the
copies; a conversation Codex writes afresh after going back (public issue 894);
after a machine is removed, the head of its conversations in Transcripts shows no
cost or model. A second file Codex writes after a delete brings the earlier
words along and is taken, as on this computer.

### Lines for the beta.44 entry

- What is new: "Conversations on your other machines are in Transcripts and Tokenomics."
- What is new: "Costs that stood under a wrong model name are put right."
- What is new: "A machine can be left out of Transcripts and Tokenomics, on the Machines page."
- What is new: "A conversation that is not copied says why in its Transcripts pane."
- App knowledge, tips, tour cards, README, user guide and PRIVACY.md are changed
  in this pull request.
