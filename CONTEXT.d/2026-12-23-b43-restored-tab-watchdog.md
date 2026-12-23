## 2026-12-23 -- b43: a restored tab with Transcripts off, the Watchdog and your own words, two left-overs

### Who reads the transcript binder, and what each means by it

With Transcripts off the binder was never made, so "there is a binder" meant two
things at once: "main knows which conversation a tab is on" and "Transcripts are
on". The binder is now made at every start. Each reader, and its answer with
Transcripts off:

| Reader | What it asks | With Transcripts off |
|---|---|---|
| session-resume-enrich.ts, through app-session-durability.ts | the conversation a tab is on (exact, latest, last exact) | answers: that is the point |
| app-session-durability.ts `isBinderAvailable` | are Transcripts on | removed; the Hooks Gateway question beside it stays |
| ipc/resume-handlers.ts | the conversation a tab is on | answers; its stored record is asked of the log service, which is not there |
| canvas/canvas-session-link.ts | a label for the resume list | answers |
| index.ts, the transcript route | tells the binder a conversation was named | tells it |
| restart-resume-target.ts | which tab is live on a conversation; what a Restart carries | answers: both now hold with Transcripts off |
| ipc/logs2-handlers.ts, Rename | which transcript takes the name file | a Transcripts write: asks the log service, so none is written |
| providers/claude/local-launch.ts `discoveryOn` | are Transcripts on | removed: a target main captured itself came from the binder |
| pty-manager.ts `managedLaunchGateDirs` | the same | removed |
| pty-manager.ts, the run's registration | records the run | every local run of a recorded conversation; the search for a transcript stays for an indexed run |
