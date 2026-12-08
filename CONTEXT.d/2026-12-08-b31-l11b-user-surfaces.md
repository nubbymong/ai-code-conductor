## 2026-12-08 -- beta.31 lane L11b: the user-facing text for extra CLI arguments, and the lanes merged after L11 (planning #544 part 2)

Premise: plan step L16.5 handed lane L16's user-facing text to the surfaces
lane, and L11 ran before L16 merged, so the Feature Guide on the beta.31
integration branch (c81179c6b, every lane merged) still listed --mcp-config,
--agent and --plugin-dir as refused, which L16 made untrue. The owner
approved the beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent
Canvas the same day ("Approved"). The branch,
docs/b31-l11b-user-surfaces, was made at c81179c6b in the track the
orchestrator set aside (the track was on lane L5r's merged branch).

### What changed, by surface

- `src/renderer/changelog.ts` and `CHANGELOG.md` (npm run changelog): the
  2.1.3-beta.31 highlights add one sentence; the channels line names the
  inbound-arrow mark on a tab and its sidebar row; new lines for the seven
  options taken (and that a start on this computer or on the usual SSH path
  is checked by the app's tests only), every refusal its own reason and why
  --setting-sources and --restricted stay refused, the note and slashed
  circle for saved arguments left out at a start, and the prompt box a
  prompt button and Announce now wait for (nothing typed into Claude Code's
  development channels warning). Lanes merged after L11: L16g's sentence as
  its builder wrote it, L7f's paste hint fix, L2f's Accounts page without
  its explanatory text.
- `src/shared/app-knowledge.ts`: the Sessions section's paragraph on Claude
  Code's extra CLI arguments is rewritten from L16's table (the seven taken
  options and their checks, how a path is given, each refused family with
  its reason, the fold-in, the first-word and leading = rules, the channel
  mark and tooltip lines, the left-out note), and the prompt-button
  paragraph says Claude Code's prompt box gate. Known issues: what was
  started with the real Claude Code and what was not (L16's NOT TESTED
  rows, and --channels itself, which the live check never started); the
  development channels warning the app does not answer; the path limits;
  the saved-arguments entry says what the tab shows. Image paste: the arm64
  sentence (below), L7f's may-be-sent hint as an entry of its own with its
  two narrow cases and the Alt+V workaround, and the Windows entry's hint
  words. L2f's handed sentences: the Accounts entry (the email is the
  account; settings shared less what picks the account) and the
  settings-scope line.
- `src/renderer/tips-library.ts`: the channels tip says what its mark means
  and that the app types nothing into the warning; a new tip,
  tip.claude-extra-args (Claude Code's mark, every system), for the seven
  options, as L16 handed over.
- `docs/USER_GUIDE.md`: "Extra CLI arguments, and channels" under Working
  with sessions, and L2f's sentence for the isolation paragraph.
- `architecture/decisions/2026-12-08-adr-034-...`: D18, and which way the
  hook fold-in went (both options refused, with the condition to take them).

### Decisions taken here

- The owner's hand test (2026-12-08, on 2.1.3-beta.30: "Image paste works
  over helper!"): the Feature Guide now says a paste into a Claude Code tab
  through the session helper on an arm64 machine was tried by hand on a
  Raspberry Pi 5, not by the app's tests, and that the second assistant's
  session on arm64 is still not tried. Nothing else in that entry changed. No
  changelog line: the beta.31 warnings hold no list of where image paste was
  tried for it to join.
- Lane L5r: no changelog line. It fixed a slowdown that lane L5's
  account-prompt check brought into this beta's own integration branch; no
  release had it, so between beta.30 and beta.31 nothing a user sees changed.
- Lane L7f's windows: the scope says the two narrow cases are reported as
  may be sent; L7f's fragment says the hint is gone there, and the code
  agrees with the fragment (`pasteClaudeClipboard` answers `placeholder`
  when a hook carries more picture placeholders than the start, and that
  answer shows no hint). The first build worded the entry as if the hint
  shows; the review round below says what the code does: no hint at all in
  those two cases, and the workaround covers the case with no hint too.
- Lane L2f: all five handed sentences applied (they were true at the base).
  One more sentence of the same fault was fixed under the owner's rule for
  pre-existing issues: Known issues' isolation entry said the Accounts page
  shows a refusal "under the account's line"; it is in the account's
  details, under Running, now.
- "The app never types into the warning": a prompt button, Type it only and
  Announce read the prompt box first, and canvas markers wait for the empty
  prompt (L16.4). L16's open points name three paths that type without a
  screen reading, each held by another guard; the surfaces claim only what
  the four gated paths do.

### Tests

- `tests/unit/renderer/beta31-release-copy.test.ts`: the changelog lines,
  the tips, the user guide and ADR-034, each sentence checked against the
  rule (claudeExtraArgsProblem, CLAUDE_ALLOWED, CLAUDE_ARG_TABLE), the marks
  (claudeExtraArgsMarks, extraArgsMark, LEFT_OUT_LEAD) and the screen
  reading (DEV_CHANNELS_WARNING reads blocked). Red on the base text: 8 of
  24 cases on the base changelog, 2 on the base tips library, 1 on the base
  user guide; the ADR case cannot read a file the base does not have.
- `tests/unit/shared/app-knowledge.test.ts`: two new describes (8 cases)
  and three older pins moved to the new words; 11 cases red on the base
  Feature Guide. The no-personal-paths guard caught a sample path in the
  first draft; the Feature Guide gives none now.
- `tests/unit/renderer/tips-provider-mark.test.tsx`: the new tip classified
  as Claude Code's; red on the base tips library.
- Green here: the typecheck; every non-quarantined test that imports or
  reads a changed file (46 files, 1040 tests); the WP1 legacy gate and
  traceability, first and last; the repo-wide guards.

### Review round 1 (an independent review: 2 MINOR, 6 NIT, all fixed)

- MINOR, the L7f windows: the Known issues entry now says a paste that did
  fail shows no hint at all in the two narrow cases (the app takes the
  picture of an earlier prompt for the new one), and its workaround reads
  "after a paste, whatever the hint says, and also when none shows". A new
  case in the Feature Guide's test runs `pasteClaudeClipboard` with fakes
  and pins both cases to `placeholder`, and a prompt with no picture to the
  may-be-sent answer.
- MINOR, refusal reasons: the Sessions paragraph gives each kept option it
  names a reason taken from CLAUDE_ARG_TABLE (--tmux, --session-id,
  --prefill and --prefill-b64, --bare, --safe-mode, --plugin-url,
  --messaging-socket-path, --watch-artifact, --project-config-root,
  --managed-settings, --client-data-url). A test table checks each guide
  phrase against the rule's own reason for the same option.
- NIT: "Either channel option is taken only spelled exactly so"; the tip's
  short text and body carry no "more" or "now"; the changelog's image paste
  fix line says the gateway-off exception, and the beta.31 warning gives
  "or the conversation if you sent it"; the saved-arguments entry names the
  tab that shows no slashed circle (an SSH config that does not name its
  system and a Windows drive path left out for a Mac or Linux machine; the
  note above the terminal still says so); a Known issues entry for
  --setting-sources and --restricted (reason, Terminal only tab workaround,
  the condition to take them); the L5r negative pin in the release-copy
  test names the L5r words, not "batch".

Red and green, each against the previous file (copied in, run, restored,
cmp RESTORED): app-knowledge.test.ts 5 failed, 251 passed (256) on the
previous app-knowledge.ts; the release-copy test 1 failed on the previous
changelog.ts (the image paste line), 1 on a copy with only the warning
reverted, 1 on the previous tips-library.ts; the narrowed L5r pin stays
green with the word batch in the entry and fails with the L5r sentence; the
paste watch case fails (outcome no-placeholder, not placeholder) under a
run-screen.ts mutant that never takes the hook, restored. Green on the new
text: app-knowledge, release-copy and tips-provider-mark, 291 of 291; 60
test files that import or read a changed file, 1775 of 1775 (no file of them
host-quarantined); the typecheck after deleting the tsbuildinfo files; the
repo-wide guards (356 files, 60 skipped as host-quarantined, GUARDS GREEN);
the WP1 legacy gate, first and last.

### ADR-009 note for #320

Copy, docs, one ADR and tests only. No IPC channel, preload member, check,
credential or launch path changes, and no file in the SSH statusline blast
radius is touched. The pre-stable round's lines for this feature are plan
rows A16 and A17 and lane L16's own list, unchanged; ADR-034 points at
them. Nothing here describes an unfixed weakness: both options the fold-in
concerns are refused.

### Open points

- The session dialog's hint (SessionDialog.tsx, not this lane's file) names
  six of the seven taken options: --plugin-dir-no-mcp is missing there.
- The first-run Accounts page (onboarding/AccountsStep.tsx, not this lane's
  file) still says only "memory, projects, and history are shared".
- The tab shows no mark of its own while Claude Code waits at its
  development channels warning (plan S35); Known issues says to open the
  tab and answer it.
- The extra arguments live check runs on the Linux legs only, and it never
  showed the warning; a start on this computer, on the usual SSH path, and
  on a Mac or Windows machine through the helper stays NOT TESTED.
