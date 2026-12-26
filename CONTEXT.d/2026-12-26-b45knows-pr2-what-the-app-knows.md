## 2026-12-26 -- What the app knows about itself, read again (lane GUIDE45, PR 2)

Why: Ask Conductor answers from the paragraphs of `src/shared/app-knowledge.ts`,
and much of it told of builds, switches and pages a person no longer meets.

What changed:

- Known issues are the faults a person can meet now: 233 paragraphs to 80, each
  short. The Machines topic says what is on the page, in about a fifth of the words.
- Three new topics: the names the app has had, the first start, updates.
- Every topic was read sentence by sentence beside the code, by two readers, after
  the first pass. Each finding was applied, or answered in the lane's report, and
  the longest sentences were split.
- A fact that had gone with a known issue is back in the topic that meets it, and a
  test holds every sentence that points at Known issues together with its entry.
- Build numbers and "since" are gone outside the topics that need them; privacy is
  in paragraphs of its own; Linux key stores; what the app does and does not put
  into Codex's `config.toml`.
- One tip on which models an account can use.
- The two refusals for a `claude.cmd` or `claude.bat` launch name those files, not
  "npm launcher"; the refusals for extra arguments say Folder, as the field does.
- `tests/unit/shared/knowledge-rules.test.ts` holds the rules: size ceilings, gone
  words, known-issue length, a way out in every known issue but those it names,
  read from the sentences after the first.
- The user guide, the README and two tips say the sentences the topics changed.
  Cloud agents is replaced in "a later version", with no number.
- Two facts people ask about are said: a review is stopped after 5 minutes unless
  the assistant sets 30 to 900 seconds, and an Ask Conductor answer counts on its
  reviewer account's allowance.
- The paragraphs on quitting and on a card's Restart open with the words of the
  question. Restart is found sooner (place 7 to 4); quitting stays at place 28 of
  the text picked, as "quit" is its only word that counts.

Tests. A test that pinned a sentence that went was removed or moved to the new
one; a check of another text or of code inside such a test stayed. Where a removed
test also held words that still stand, those checks are back under their old
blocks (30 tests, 88 checks): the 84 sentences were altered at once, then put
back, and each was noticed. Counted by a run of each changed file as it was beside
the file as it is: 2,193 tests before, 2,072 after, in 53 files;
`knowledge-rules.test.ts` adds 93. Files with fewer: app-knowledge 346 to 277;
the release-copy files of betas 25, 26, 29 to 33, 35 and 36: 28 to 24, 24 to 23,
26 to 22, 35 to 34, 28 to 27, 36 to 30, 25 to 24, 13 to 10, 14 to 13;
container-surfaces 27 to 21; codex-settings-words 18 to 13;
post-connect-opens-surfaces 8 to 4; electron-44-release-copy 7 to 5;
post-connect-cli 5 to 4; remote-sudo-surfaces 8 to 6; remote-logind-surfaces 5 to
3; helper-tab-defects 4 to 2; password-sign-in 4 to 2;
disconnected-reconnect-copy 6 to 5; macp41-picture-copy 11 to 9;
macu42-release-copy 6 to 5; macu42-vision-copy 11 to 10.

For the merge. These sentences are true of this base and change with other pull
requests; each is named by how it opens.

- With the one short setup (lane SET45, PR 4):
  - providers: "It asks for no data or resources folder", "Setup's first step
    saves two folders", "If either folder is empty", "A fresh install asks Which
    assistants will you use?", "If Claude Code is not installed, the first setup
    screen", "That screen also offers Use Codex only", "Choosing Codex during
    setup".
  - troubleshooting: "If the app stops during setup", "The page lists the install
    commands", "On a Mac or Linux, Stop it and continue", "The setup screens where
    you choose", "These screens and the pages after them", "If you only use
    Codex", "First setup checks the version", and the words "first-run setup
    terminal" in "This does not yet cover".
  - shortcuts: the Title bar statuses page in "The pages that are new after your
    version", and "the first-run setup shows it" (the Beta mark).
  - services: "A setup page, Title bar statuses". codex: "Yes turns Codex on and
    opens the Set up Codex page".
  - known-issues: "Setup can say a folder could not be saved", and "right after
    first setup" in the missing status line entry.
  - first-run: the whole topic is written from that lane's branch; it is true once
    that is merged. The user guide's first-start part is that lane's.
- With what an update shows (SET45, PR 5):
  - updates: "An update asks first", "Before you choose", and from "Every session
    comes back behind one Restoring cover" down to "A notice then names".
  - shortcuts: "After an update, What's New shows", "The pages that are new",
    "A release's notes can open with warnings".
  - codex: "After updating, the app asks you once", "Yes turns Codex on", "Codex
    now signs in inside the app's own folder" (the 2.1.0 words).
  - machines: "At the first start after an update from 2.1.2". known-issues: "The
    Machines page shown after an update".
- That setup branch says the Feature Guide hides cards by assistant; at this base
  the guide has no cards. It is checked in that pull request's review.
- The tested Codex version is this base's.
- With the one short setup (SET45, PR 4): the tour (`training-steps.ts`) still
  words several things as the topics did before. The user guide's and the
  README's first-start, setup and tour sentences were not read against the topics
  here.

ADR-009 note: text, tips and tests, two refusal sentences and the word Folder in
two more. No check, argument or launch line changed. An attacker should try: the
two sentences differing between the app and the picker, and any paragraph that
tells how a protection is passed.

### Lines for the beta.45 entry

- What is new: "Ask Conductor and the guide's texts were read again, sentence by
  sentence, against this version."
- App knowledge: changed in this lane.
- Tips: one new, on which models an account can use; two put right (a config's
  arguments, remote sessions).
- README: the sentences the topics changed.
