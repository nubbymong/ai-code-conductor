## 2026-12-31 -- The way back to 2.1.2 and 2.1.0 with the Claude accounts, checked (#967)

- `.github/workflows/way-back.yml` installs 2.1.2 on hosted Windows, Linux and macOS runners with made-up accounts, puts the new version over it, goes back to 2.1.2 and to 2.1.0 with the new version again in between, and reads the accounts, one session per account, the user's files, the window and app.log at every step (`tests/e2e/way-back.spec.ts`). The assistant is a stand-in named `claude`. Its judges are in `tests/e2e/helpers/way-back-judges.ts` and are run by `tests/unit/scripts/way-back.test.ts`.
- The new version is a published one, or with `build_run` the packages of a finished, green release.yml run of this repository. readings.json records the version, the build's run, commit and branch, the commit of the check, the runner's image and the start and end time.
- A copy of a sign-in that the new version takes away passes, as changed by design, only where app.log says the app took it away and the account is right at that step: signed in, its session started from its own folder, its live sign-in file equal. On a Mac the first account's session runs on the computer's own sign-in, and no session is asked of the second. The other changes that pass are named from the source in `way-back-explained.ts`.
- On a Mac only the first account's result is claimed for a person; the second account is a check that its files survive.
- A named result, not a fault: back on 2.1.2, no account can run code reviews.
- A push to `probe/way-back` runs it. A start by hand needs the workflow file on the default branch.
- Not covered: the Windows installs are silent and by an administrator; no claude.ai sign-in, no second assistant's account and no SSH session start.
