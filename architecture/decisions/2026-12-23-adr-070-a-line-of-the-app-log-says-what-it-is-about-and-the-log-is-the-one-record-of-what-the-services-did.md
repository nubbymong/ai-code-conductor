# ADR-070: A line of the app log says what it is about, and the log is the one record of what the services did

- Status: Accepted (2.1.3-beta.43, issue #849)
- Date: 2026-12-23
- Related: ADR-009 (adversarial review), ADR-045 (the harness contract), ADR-050 (one session contract, the session
  directory), ADR-065 (the feature map)

## Context

A fault was read from several places: `app.log`, and lists held in memory for the Services page (each service's event
log, the terminal check's figures), which were gone when the app closed. A line did not say which tab, config, machine
or account it was about, nor which part of the app wrote it.

## Decision

### The line

```
[time] [LEVEL] [tag] text | machine=... config="..." start=N session=xxxxxxxx account=Name feature=layer.feature
```

- A field is there only when it is known, in this order. A value holds no double quote and no line break, is at most
  60 characters, and is quoted when it holds a space.
- `machine` is `this-computer`, a machine's name, or `machine-<short id>`.
- `start` counts the starts asked for of a tab since the app started.
- `session` is the first eight characters of the tab's id, and the whole id where two open tabs share them.
- `account` is the account's name, else the name the user gave it, else `account-<last four of its id>`, or `default`.
- `feature` is read from the line's tag by one table (`src/shared/feature-map/writers.ts`). Its ids are the feature
  map's, and name a feature, never an assistant.
- A line names an account and a machine by their names, never by an address. One place cleans every line of the log
  before it is written.

### Where the facts come from

No log call passes them. The one place a line is made reads them from the line's own words, from the work the line is
written in (`src/main/log-scope.ts`, opened in five places: an IPC handler, a hook event, a tool call, a start and a
run's end) and from the session directory. `index.ts` hands in the names of machines and accounts, read again only
when they are said to have changed: never a file for a line.

A field that is wrong is worse than none. Where two tabs, two runs or two machines fit a line, the field is left out.

The account is the tab's as the session directory holds it. From a start until that is written again, a line of the
start and of its run says the account the start was asked with, and none where it named none: what the directory
still holds then is an earlier run's. A write of none counts: from then on they say no account.

### One record

- The Services page's PTY integrity, Session Watchdog and Event log blocks go, with Show log in its menus, the lists
  they drew (the hooks and Transcripts services, the tools server, this computer's session helper, the helpers' events,
  the terminal check) and the snapshot's parts that carried them.
- What had no line of its own in the log is now one line an event. A change of a service's state is the one state line,
  `[services] <id>: <from> -> <to>`.
- The terminal check writes its two findings, the width and the bytes, each when found and when over.
- The Watchdog's part of the snapshot stays, as the sidebar's sleep mark reads it. Freezes today, This week and
  Sentinel's findings stay as they were.

### One reading a minute

- `src/main/log-minute.ts` writes one `[minute]` line a minute from Electron's own process list and counts the app
  holds. What happened between two readings reaches it as counts of a closed list of kinds (`log-marks.ts`), each
  marked where it is known; what only the window knows comes on one one-way channel, `log:mark`.
- The records kept beside the log for this end: `freeze-counts.jsonl` and what filled it. The week's rule for a
  background process is fed once an hour from the reading, so it counts from the app's start.
- A figure the system does not give is a dash, never 0 and never another figure in its place.

## Consequences

- What happened survives the app closing and is read in one file, opened from Settings or from the Services menu.
- A tool that read the snapshot's list of lines or its terminal part finds neither. The measuring scripts in
  `scripts/perf` read main's per-terminal figures from builds up to 2.1.3-beta.42 only.
- A test or a script that reads a log line to its end takes the fields off first (`tests/e2e/helpers/log-line.ts`).
