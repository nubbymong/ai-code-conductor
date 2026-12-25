## 2026-12-25 -- UNI44 PR 4: conversations of other machines in Transcripts and Tokenomics

The app's Claude Code and Codex tabs on other machines now have their conversation
copied to this computer over the helper (`conversation.list` / `conversation.read`,
protocol section 15), and both stores read the copies as any transcript.

**What is kept, and where.** `<data>/machine-conversations/<machine id>/`: one
`.jsonl` per conversation file and a small note beside it (which format, whose
usage, bytes taken). Folders 0o700 and files 0o600. Every name in a path is made
here: the machine's id as this computer gave it, and a digest of the machine id,
the format and the file's first line. No name from a machine is a part of a path.
The words follow the one rule (`should-register-run.ts`): indexing off for the
app, the assistant or the config writes only the lines usage is counted from; with
Tokenomics off too, nothing is asked. An agent's file, or a file beside, is only
ever numbers.

**Bounds.** One copy takes at most 512 MB of a file (what a carry of a
conversation on this computer stops at), one machine's copies at most 2 GB, and a
line over 16 MB is passed over (neither worker reads one). Past a bound the tab's
Transcripts pane says `Too large to copy` and nothing more is asked for.

**Deletion.** Leaving a machine out deletes its copies and both stores delete its
rows (a note on disk carries that to a store that is not open). Removing a machine
deletes its copies and keeps the rows. Deleting a conversation in Transcripts, by
hand, Delete all or Keep for, cuts its copy to the numbers.

**Keys.** The machine is part of the key everywhere a row is found, changed or
deleted. A message with the same keys as one of this computer counts once in the
figures, as this computer's.

**Cost at rest.** No timer, no poll, no program started. A machine is asked at a
turn's end, a sub-agent's end and a tab's start or attach: one list, then one read
for each file that grew (a first-line read too for an entry new since the tab's
start or attach). The usage worker is neither started nor kept alive.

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
copies; a conversation Codex writes afresh after going back (public issue 894).

### Lines for the beta.44 entry

- What is new: "Conversations on your other machines are in Transcripts and Tokenomics."
- What is new: "Costs that stood under a wrong model name are put right."
- What is new: "A machine can be left out of Transcripts and Tokenomics, on the Machines page."
- App knowledge, tips, tour cards, README, user guide and PRIVACY.md are changed
  in this pull request.
