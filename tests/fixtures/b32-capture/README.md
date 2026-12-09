# The beta.32 capture run's frames (plan 2.1.3-beta.32, lane L11 step L11.1)

Raw terminal frames and logs from CI runs, kept so the facts F11, F13, F14
and F15, and lane L18b's session names in the prompt box's top border, can be
read again without running anything. No test reads a fact of F11 to F15 from
them on its own.
`tests/unit/scripts/b32-capture-lib.test.ts` reads every file here, decoded,
only to check that no sign-in value is left unmasked; lane L18b's recordings
are read by `tests/unit/shared/claude-screen-border-name.test.ts`.

## Where they come from

The folders `linux-x64/` and `second-linux-pinned/` come from one run of this repository's `ci.yml`: run 48072645785 (under
`actions/runs/48072645785`), on commit `542b6cfbc9e989c312f9623e12bdcc37decc3812` of `feat/b32-l11-capture`. The run was
dispatched with `b32_capture=true` and `remote_helper_e2e=true`, and was green at its first attempt.

| Folder | Job | Step | Artifact (id) |
|---|---|---|---|
| `linux-x64/` | `Remote helper e2e (linux-x64)` (job 147499301042) | `Record the beta.32 capture run (plan 2.1.3-beta.32, lane L11.1: facts F11, F13, F14, F15)` | `remote-helper-e2e-linux-x64` (16174825208, deleted on 2026-12-08: it held the piece named under "What was scrubbed"), folder `_temp/remote-helper-e2e/b32-capture` |
| `second-linux-pinned/` | The conformance job of the second CLI, pinned leg on ubuntu-latest (job 147499300668) | `Record ...'s long commands for the beta.32 capture run (plan 2.1.3-beta.32, lane L11.1: fact F15)`, where `...` is that CLI's name | That job's artifact for the leg (16172807632), folder `b32-capture` |

Each step runs one command: `node scripts/ci/b32-capture.cjs claude|second <out>`. The
script's header describes what it records.

`linux-x64-border-name/` comes from a later run of the first step (lane L18b, planning #568):
run 48125486280 (under `actions/runs/48125486280`), on commit
`9d347d05b013c2cd95f177bf9e16809c4963e445` of `fix/b32-l18b-long-border`, dispatched with
`b32_capture=true` and `remote_helper_e2e=true`, green at its first attempt. Job
`Remote helper e2e (linux-x64)` (job 147687227374), the same step, artifact
`remote-helper-e2e-linux-x64` (16197679626), folder `_temp/remote-helper-e2e/b32-capture`. Only
the files of that lane are kept here (see "The long session name" below); the run's other
recordings are left in the artifact.

`linux-x64-border-fit/` comes from the run after it, for lane L18b's review: run 48139820044
(under `actions/runs/48139820044`), on commit `311c6bf1de2947efc8502e994ab042a442e4b2ad` of
`fix/b32-l18b-long-border`, dispatched with `b32_capture=true` and `remote_helper_e2e=true`,
green at its first attempt. Job `Remote helper e2e (linux-x64)` (job 147738100869), the same
step, artifact `remote-helper-e2e-linux-x64` (16207940437), folder
`_temp/remote-helper-e2e/b32-capture`. Only the `border-fit-*` recordings and that run's
`capture-claude.json` are kept here (see "Names that fit the row" below).

## What each file is

- `f15-claude-80.json`, `f15-claude-120.json`, `f15-openai-80.json`, `f15-openai-120.json`
  (F15): one CLI at 80 and 120 columns, showing one reply from the model stand-in. The reply
  holds a long command in four forms: in prose, in a code block (with a short second line), as
  a line that starts with `!` (printed in the reply, never typed or run), and as one long
  token with no space.
- `f13-claude-120.json` (F13, F14): Claude Code at 120 columns. It starts a background
  agent, then a workflow, once the main turn has ended. Each agent is asked for effort low and
  model sonnet, and makes one tool call (a Read of a file the run wrote).
- `f13-hooks.txt` and `f13-status.txt` (the step wrote them as `.log`; the repository ignores
  `*.log`, and the facts test reads either name): every hook input and every status line input in
  that run. Each line starts with the time in milliseconds.
- `f11-sign-in-ctrl-c.json`, `f11-sign-in-escape.json` and `f11-sign-in-narrow.json` (F11): a
  sign-in tab started through the session helper on the runner's own sshd. Each is left
  unfinished: the first with Ctrl+C, the second with Escape and then Ctrl+C, both at 120x40;
  the third with Ctrl+C at 60x40, too narrow for the address's one row. `f11-readings.json` holds the Add and Check
  readings and the helper's log lines.
- `stand-in-claude.jsonl` and `stand-in-openai.jsonl`: one line per request to the model
  stand-in and per reply, which says what it chose. A request's line also gives the effort it
  asked of the model; the first of each kind gives its body's field names, and the tool
  schemas' lines give the values the Agent tool's model and effort take.
- `capture-claude.json` and `capture-openai.json`: each recording's outcome.
- `facts.json`: the lines the facts step printed, as printed in that run.

### The long session name (`linux-x64-border-name/`, lane L18b)

- `border-name-claude-80.json`, `border-name-claude-120.json`: Claude Code 2.1.332 started with
  `--name` and a session name of 200 characters (`LONG_NAME` in the script: `B32-HEAD`, then
  words `nNNN` that each give the index of their `n` in the name, then `B32-TAILEND`). Marks:
  `ready-empty` (the empty prompt under the named border) and `ready-typed` (`check the CI
  runs` typed, not sent).
- `border-rename-claude-80.json`, `border-rename-claude-120.json`: the same session started
  with no name, then `/rename` and the same name typed and sent. Marks: `before-rename`,
  `ready-empty`, `ready-typed`. The answer row says `Session renamed to:` and the whole name.
- `capture-claude.json`: that run's outcome for every recording, with `border` (one reading of
  the top border per mark, from the script's `borderReading`) and `lines` (the lines the step
  printed for them). In this file the count `shownLength`, and "name drawn 77 of 200" (117 at
  120 columns) in `lines`, count the ellipsis as one of the name's characters: 76 (116) of the
  name are drawn, then the ellipsis. The script now reports `nameDrawn`, which leaves the
  ellipsis out (`linux-x64-border-fit/capture-claude.json`).

What they show, the same at both widths and both ways of naming: the top border row is as wide
as the screen, starts with a space (no rule before the name), holds the first `cols - 4`
characters of the name and then an ellipsis (U+2026), then a space and one rule.
`tests/integration/b32-capture-border.ts` replays a recording to a mark as the app reads the
screen, and `tests/unit/shared/claude-screen-border-name.test.ts` pins those rows.

### Names that fit the row (`linux-x64-border-fit/`, lane L18b's review)

- `border-fit-<length>-claude-<cols>.json`: Claude Code 2.1.332 started with `--name` and a
  name of `<length>` characters, from `cols - 2` to `cols - 11` (78 to 69 at 80 columns, 118 to
  109 at 120). Each name is the start of `LONG_NAME` and then ` L<length>` (`fitName` in the
  script), so a row says which name it holds and whether its end was drawn. Marks: `ready-empty`
  and `ready-typed`, as above.
- `capture-claude.json`: that run's outcome for every recording (the four long-name runs again,
  the same rows as `linux-x64-border-name/`), with `border` and `lines` as above.

What they show, the same at both widths: Claude Code fills the row. The run of rules before the
name is `cols - length - 3` (a space, the name, a space, one rule). So `cols - 11` leaves eight
rules (lane L18's shape), `cols - 10` to `cols - 4` leave seven to one, and `cols - 3` leaves
none: the row is a space, the whole name, a space and one rule, with no ellipsis. A name of
`cols - 2` or more does not fit: a space, its first `cols - 4` characters, an ellipsis, a space
and one rule, as with the 200-character name.

A recording (format `b32-capture/1`) holds:

- `cols` and `rows`;
- `chunks`: each chunk the program wrote, as `{ t, hex }`, where `t` is milliseconds from
  the start and `hex` is the UTF-8 bytes in hex;
- `events`: what the driver did and saw (keys, rules, marks, each with the screen at that
  moment);
- `scrubbed`: what the scrub masked in the chunks.

`tests/integration/b32-capture-lib.ts` reads recordings. To print the facts again:

```sh
B32_CAPTURE_DIR=<a copy of linux-x64> B32_CAPTURE_EXPECT=claude,sign-in \
  npx vitest run --config scripts/ci/b32-capture-facts.vitest.config.ts
B32_CAPTURE_DIR=<a copy of second-linux-pinned> B32_CAPTURE_EXPECT=openai \
  npx vitest run --config scripts/ci/b32-capture-facts.vitest.config.ts
```

Use a copy: the test writes its own `facts.json` into that folder. Read again this way, the
files give back every line of `facts.json`: 106 for `linux-x64`, 13 for `second-linux-pinned`.
The facts file runs under its own config, so no push or pull request run loads it.

## What was scrubbed

No real account, token, e-mail address, host name or IP address is in these files. No
account was signed in: the model stand-in took a made-up key, and the sign-in tabs were
never completed. Every mask keeps the original length, so no frame moves:

1. In the run, `scripts/ci/b32-capture.cjs` (`scrubText`) masked these, letters and digits
   turned to `x`:
   - the runner's user name and host name, and the ssh account's name, as whole words;
   - the loopback address;
   - a sign-in address's one-time values: the id after `/oauth/authorize?`, 45 characters,
     twice in the chunks of each F11 recording, once in its link target and once in its
     text, and in each screen of its events.

   Each recording's `scrubbed` field counts what was masked in its chunks only:
   - the user name 6 times in each `f15-openai-*.json`;
   - the sign-in values 2 times in the chunks of each of the three `f11-sign-in-*.json`;
   - nothing in the `f13`, `f15-claude` and `border-*` recordings, which ran in a temporary
     folder. The `border-*` files were also read decoded before they were committed: the
     stream with every escape taken out and its row breaks joined (a value across rows or
     after an escape), and each screen joined the same way. No user, host or account name,
     address, key or e-mail address is in them; the window titles they set hold the name
     above.
2. When these fixtures were made, the second CLI's own five-letter name, in any case, was
   replaced by `xxxxx`. This was done in the chunk stream and in every other field:
   14 times in each `f15-openai-*.json`.
3. After a review, by hand: in `f11-sign-in-narrow.json` the run left a piece of the id
   unmasked. At 60 columns the id is on two rows, 26 characters and then 19, and the marks
   `address-shown` and `end` each held the 19 on the row after the address. The run
   scrubbed the events as JSON text, where a row break is the two characters `\` and `n`;
   that `n` joined the 19 into a run of 20 that was no piece of the id, so it was left. The
   19 were masked to `x` in both screens, the same length; the chunks were already masked.
   `scrubText` now finds a piece inside a longer run and a name right after an escape.
4. Left out: the vitest JSON reports of each step. They hold the runner's absolute paths.
   The second CLI's artifact keeps its step's report; the linux-x64 artifact was deleted.

Text that looks like an e-mail address in `f11-readings.json` is the masked ssh target,
`xxxxxx@xxx.x.x.x:2222`. In `facts.json` it is the marks' `name@time` notation.

## Not measured

What these files cannot answer, so no lane should read it from them:

- F14: the time formats past a minute's resolution. The longest time a row showed was
  2m 31s, so no row reached the per-minute format past the hour (such as `2h17m`) or a
  slower one, and how often a row redraws there is inferred, not seen. The facts print the
  formats reached and not reached.
- F11: an address the CLI breaks with its own newline. At 60 columns xterm wrapped it (one
  line of the CLI's); no width recorded here made the CLI break it.
- F13: a status line input written because of an agent's own activity. One was written while
  each agent ran, each right after a main-session event, and each read the main session's
  effort (high) while the agent ran at low.
- The second CLI's F11, F13 and F14: it was recorded for F15 only.
- L18b: widths other than 80 and 120 columns, and a name with a character two cells wide (where
  the name's length in characters and in cells differ). The rule `cols - length - 3` held at
  every length recorded at both widths.
- Any terminal but a Linux x64 runner's: no Windows or macOS frame is here.
