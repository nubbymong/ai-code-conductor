## 2026-12-08 -- beta.32 lane L11.1: the capture run (facts F11, F13, F14, F15)

Plan 2.1.3-beta.32, lane L11, step L11.1. Four facts that the later beta.32 lanes build on
were only guesses. Nothing on this side had recorded them:

- F11: how a remote sign-in tab shows its address, what a click on it does, and its exit
  code when left unfinished;
- F13: the hook and status line fields while a background agent or a workflow agent runs;
- F14: the tab's rows while those run after the main turn has ended, and what the Watchdog
  makes of them;
- F15: where each CLI breaks a long command at 80 and 120 columns.

### What changed

- `.github/workflows/ci.yml`: a new `workflow_dispatch` input, `b32_capture` (boolean,
  default false), so no push or pull request run changes. It adds two steps, each one
  `node scripts/ci/b32-capture.cjs` command:
  - on the linux-x64 leg of remote-helper-e2e, after the extra arguments check and before
    the password sshd's comment and step;
  - on the pinned Linux leg of the second CLI's conformance job, with a home and config of
    its own.
- `scripts/ci/b32-capture.cjs` records each CLI on a terminal of its own, against a model
  stand-in on the loopback with a made-up key. It saves every chunk with its time, scrubbed
  to the same length of:
  - the user, host and ssh account names;
  - the loopback address;
  - a sign-in address's one-time values, and their pieces.

  It then runs two vitest parts, each with retries off and a JSON report of its own, judged
  from that report, and each under a config of its own, so no push or pull request run
  loads either: `tests/integration/b32-capture-sign-in.capture.ts` (HOST QUARANTINE, CI
  only; three sign-in tabs) and `tests/integration/b32-capture-facts.capture.ts`
  (`scripts/ci/b32-capture-facts.vitest.config.ts`), which prints each fact.
- `tests/integration/b32-capture-lib.ts` and `b32-capture-xterm.ts` are the readers. Unit
  tests cover them: `tests/unit/scripts/b32-capture-{lib,xterm,job}.test.ts`. Each fix below
  was red before it and red under its own mutants.
- `tests/fixtures/b32-capture/`: the frames of run 48072645785. Its README names the job,
  step and artifact of each file, what was scrubbed, and what the files cannot answer.

### Runs (all dispatched with `b32_capture=true`, `remote_helper_e2e=true`)

| Run | Head | Result | What it showed |
|---|---|---|---|
| 48048797842 | b0bb27626 | failure (linux-x64 capture step) | The Claude Code prompt regex had lost a no-break space. The sign-in scrub missed the short `/oauth/authorize?<id>` form, and that run's log printed part of a 45-character id from an unfinished, never-approved sign-in on a throwaway runner. The run's logs were deleted on 2026-12-08; that job's log now returns 404. |
| 48053359279 | db40f8723 | success | F11 and F15 measured. F13 stopped: auto mode (the default in 2.1.332) asked about the gateway's missing check. |
| 48057183420 | 54716f6c9 | success | F13 stopped at "Make auto mode your default permission mode?". |
| 48059149840 | 2381ba9e0 | success | Every step reached. Neither agent made a tool call, and both ran at the main session's effort, so F13's effort answer decided nothing. |
| 48063270603 | 49c602106 | success | The reviewed tip: the same facts. |
| 48072645785 | 542b6cfbc | success, first attempt | After the review's fixes: each agent ran at effort low and made a tool call, and a 60-column sign-in tab was added. The fixtures come from this run; read again, they give back every line it printed. Its linux-x64 artifact was deleted on 2026-12-08: its 60-column tab's file held a piece of the id (see the recheck below). |
| 48077896896 | 0a543ce3a | success | The review round's own check. Its linux-x64 artifact held the same kind of piece of that run's id and was deleted on 2026-12-08. Its log, like 48072645785's, prints every address with the id masked. |
| 48094759840 | d280d1027 | success, first attempt | The recheck's own check. The run itself masked the 60-column tab's second row in both screens. Every file of both capture artifacts (79 files), read decoded, holds no unmasked sign-in value. Its log prints all 14 address values masked. |

### The review's fix round

The review of the lane found that F13 recorded no tool event from inside an agent (2.1.332
offers its agents no Glob, which the stand-in asked for) and that every agent ran at the main
session's effort. Fixed by:

- the stand-in starting each agent at effort low and model sonnet, picked from the Agent
  tool's own lists, and having each agent Read a file the run writes;
- the readers telling an agent's events from the main session's, and saying "not decided"
  when no agent ran at another effort.

It also fixed:

- F11 measured at 120 columns only: a third tab at 60 columns;
- F14's unreached time formats left unnamed: printed now, and listed below;
- this fragment's F15 lines contradicting the run's: one verdict per CLI and width now;
- the capture step put between the password sshd's comment and its step;
- the README's `!` line;
- a time of day ("done 1:46 PM") read as an elapsed time;
- an agent's row split in two whenever its token count changed;
- xterm's own underline on a marked link's cells, now counted apart from the CLI's.

### The recheck's fix round: a piece of the sign-in id in a fixture

The recheck found the 60-column tab's file holding a piece of the id. At 60 columns the 45
characters are on two rows, 26 and then 19. The marks `address-shown` and `end` each held
the 19 in clear text on the row after the address. The round before had said the fixtures
were scrubbed and scanned clean; that was wrong for this file.

The cause: the events were scrubbed as JSON text, where a row break is the two characters
`\` and `n`. The piece pass matched runs of 6 or more id characters, so that `n` joined the
19 into a run of 20 that was no piece of the id. The chunks were masked. The same gap let a
name at the start of a row, or right after a terminal escape such as `ESC [ 1 m`, pass the
whole-word masks. No such name is in these files.

Fixed by:

- `scrubText` masking every stretch of 6 or more that is a piece of a value seen, inside a
  longer run too;
- `scrubText` reading a word as starting right after an escape: a JSON one (`\n`, `\r`, `\t`,
  `\b`, `\f`, `\uXXXX`) or a terminal one, raw or written in JSON. Every caller gets this:
  the events, the stand-in's lines and the readings;
- the 19 characters masked to `x` in both screens of `f11-sign-in-narrow.json`, by hand,
  the same length;
- a unit test that reads every committed file decoded (JSON strings, the hex chunks, each
  `.jsonl` line) and fails on an unmasked query value or an id's row after an address row.
  It prints lengths only, never a value.

Each new test was red before its fix. Each of the 10 scrub mutants turns at least one scrub
test red, and each of the 2 file-check mutants turns the file check red. The README's and this fragment's scrub claims are corrected.

Outside the repository, done by the orchestrating session on 2026-12-08:

- the linux-x64 artifacts of runs 48072645785 and 48077896896 deleted (both now 404);
- the logs of run 48048797842 deleted (that job's log now 404).

The lane merges into the aggregate as one squashed commit, so the commit that first added
the fixtures never reaches `beta`.

### The facts (run 48072645785)

- F11: candidate 1. Claude Code 2.1.332 `auth login --claudeai`, through the session helper,
  prints the address marked with OSC 8. It is 79 characters: `/oauth/authorize?` and an id.
  - At 120x40 it is on one row. xterm's own provider and the app's link finder both match the
    whole address.
  - At 60x40 it is on two rows (60 and 19 cells). xterm wrapped them: one line of the CLI's,
    never broken by it. xterm's provider gives a link on each row, each opening the whole
    address. The app's finder gives one link over both rows.
  - A mouse click on any of those rows goes to xterm's provider and raises its confirm
    question, not the app's open (no `linkHandler` is set).
  - The underline on those cells is xterm's own, for a marked link; the CLI wrote no SGR
    underline.
  - Exit code 130 after Ctrl+C. Escape alone does not end the tab: exit 130 after Escape,
    then Ctrl+C at 13.8 s.
- F13:
  - The Agent tool takes `model` (sonnet, opus, haiku, fable) and `effort` (low, medium,
    high, xhigh, max). Asked for low and sonnet, each agent's requests asked effort low of
    `claude-sonnet-5-5`. The main session's asked high of `claude-opus-5-5`.
  - From inside an agent, PreToolUse and PostToolUse carry `agent_id` and `agent_type`
    (`general-purpose`, then `workflow-subagent`), the main session's `session_id` and
    `transcript_path`, and `effort.level` low: the agent's own effort.
  - SubagentStart carries `agent_id` and `agent_type` and no effort. SubagentStop adds
    `agent_transcript_path`, `effort.level` (low) and `background_tasks`. The main
    session's Stop and its own tool events carry high.
  - The status line's effort did not change. One status line input was written while each
    agent ran at low, and both read high and model `claude-opus-5-5`, as every other input
    did.
- F14: rows that show a time are redrawn every second (median 1.0 s).
  - The agent row runs 0s to 2m 30s, written `Ns` and then `Nm Ns`.
  - The workflow row runs 0s to 2m10s, written `Ns` and then `NmNs`, with no space.
  - The Watchdog keeps those rows as content and reads not working. Over the replay it never
    went silent.
  - Spinner rows that start with U+2736 or U+273B are chrome. The same kind of row that
    starts with a plain `*` (`* Nesting... (running UserPromptSubmit hook - 0s)`, its
    middle dot written here as `-`) is kept as content.
- F15: both CLIs break prose and code blocks with their own newlines; xterm wraps no row.
  - Claude Code: wrap width 80 at 80 columns and 120 at 120, right margin 0 at both,
    continuation indent 2, no break after a mark.
  - The second CLI: the same widths, margin 0 and indent 2. It breaks after a mark: the
    `!` line's row 2 ends at column 79 after `/` (80 columns), and the long token's first
    row ends at column 11 after its `-` (80 and 120 columns).
  - Rows of a code block or a `!` line end short of the width where the CLI breaks at a
    space (Claude Code's `!` line at 75 of 80); the long token, broken inside the word,
    gives the width.

### Not measured, and why

- F14: the time formats past a minute's resolution. The longest time a row showed was
  2m 31s, so no row reached the per-minute format past the hour (such as `2h17m`) or a
  slower one; how often a row redraws there is inferred, not seen.
- F11: an address the CLI breaks with its own newline. At 60 columns xterm wrapped it; no
  width recorded made the CLI break it.
- F13: a status line input written because of an agent's own activity. Each one written while
  an agent ran came right after a main-session event.
- The second CLI's F11, F13 and F14: it was recorded for F15 only.
- Any terminal but a Linux x64 runner's: no Windows or macOS frame was recorded.

### ADR-009 note for #320

These are CI-only test tools. No shipped code is touched: no IPC channel, preload member,
PTY argv, credential path, updater or `webPreferences`. Nothing in the SSH statusline blast
radius is touched.

The new steps run only on a manual dispatch. They use a made-up key and a loopback
stand-in, and they never complete a sign-in.

For the round before stable: the scrub masks by rule. It masks:

- names as whole words, also right after an escape;
- the loopback address;
- sign-in query values of 12 or more characters;
- every stretch of 6 or more that is a piece of a value seen, inside a longer run too.

A new one-time value of another shape would pass it, and so would a piece of under 6
characters. So read every fixture, decoded, before committing it.

The first scan (`scan.cjs`) read the files' JSON text and passed the 19-character piece. The
recheck's scan decodes every JSON string, the hex chunks and each `.jsonl` line first. It then
checks for names, addresses, e-mail shapes, token shapes, unmasked sign-in values and an id's
row after an address row. Like the first, it lived in the session's scratch folder and is
not committed. The committed unit test makes the sign-in part of that check on every file.
