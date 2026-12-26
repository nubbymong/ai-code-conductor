## 2026-12-26 -- What the app knows about itself, read again (lane GUIDE45, PR 2)

Why: Ask Conductor answers from the paragraphs of `src/shared/app-knowledge.ts`,
and much of it told of builds, switches and pages a person no longer meets.

What changed:

- Known issues are the faults a person can meet now: 233 paragraphs to 80, each
  short. The Machines topic says what is on the page, in about a fifth of the words.
- Three new topics: the names the app has had, the first start, updates.
- Build numbers and "since" are gone outside the topics that need them; privacy is
  in paragraphs of its own (what is kept, what is sent and to whom); the Codex
  topic drops what an older settings page was; Linux key stores; what the app does
  and does not put into Codex's `config.toml`.
- One tip on which models an account can use.
- The two refusals for a `claude.cmd` or `claude.bat` launch name those files,
  not "npm launcher" (app and resume picker, the same letters).
- `tests/unit/shared/knowledge-rules.test.ts` holds the rules: size ceilings, gone
  words, known-issue length.

Tests that pinned removed sentences were removed or moved to the new ones. Tests
per file, before and after: app-knowledge 345 to 234; the release-copy files of
betas 25, 26, 28 to 33, 35 and 36: 24 to 20, 24 to 23, 15 to 11, 26 to 15, 35 to
28, 28 to 25, 36 to 30, 25 to 22, 13 to 9, 14 to 13; container-surfaces 27 to 21;
codex-settings-words 15 to 10; post-connect-opens-surfaces 8 to 4;
electron-44-release-copy 7 to 4; machines-nav 17 to 14; post-connect-cli 5 to 2;
remote-sudo-surfaces 8 to 6; remote-logind-surfaces 5 to 3; helper-tab-defects 4
to 2; password-sign-in 4 to 2; hook-events-not-kept 19 to 17;
disconnected-reconnect-copy 6 to 5; macp41-picture-copy 11 to 9;
macu42-release-copy 6 to 5; macu42-vision-copy 11 to 10.

Not done, and owed before the "sentence by sentence" line below is true: most
sentences that stayed in the long topics (sessions, remote sessions, accounts,
services, status line, Codex, providers, shortcuts, pages) were not proven again
beside the code. Checked were the parts named above.

For the merge:

- The first-start topic is written from the branch of the one short setup (lane
  SET45, PR 4), not from this base: read it again once that is merged. The user
  guide's first-start part is left to that lane, which rewrites it.
- That branch says the Feature Guide hides cards by assistant; at this base the
  guide has no such rule. Check before it lands.
- The tested Codex version is this base's; lane CDXU45 moves it.

ADR-009 note: text, tips and tests, and two refusal sentences. No check, argument
or launch line changed. An attacker should try: the two sentences differing
between the app and the picker, and any paragraph that tells how a protection is
passed.

### Lines for the beta.45 entry

- What is new, as asked: "Ask Conductor and the guide's texts were read again,
  sentence by sentence, against this version." Hold it until the reading above is
  finished, or say "were revised against this version".
- App knowledge: changed in this lane.
- Tips: one new, on which models an account can use.
- README: nothing from this lane.
