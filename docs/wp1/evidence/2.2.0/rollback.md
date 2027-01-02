# Rollback: the record of 2.2.0

The evidence for WP1.31 in `tests/wp1/traceability.json`: "Rollback to the pre-WP1 beta preserves existing Claude account
usability". "The pre-WP1 beta" is read as 2.1.0, the last release without this work, as the record of 2.1.1 did; that
beta itself was not installed. The record of 2.1.1 is `../rollback.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f (tree 5555b34eddea03d40884e0dfddf305dc25e7600b).

## With no installed build

`tests/wp1/rollback-reupgrade.test.ts` runs in the unit suite on every system (run 53272085497). It drives the
app's own account readers and writers over files held in memory: back to the older format, then forward again.

## On installed builds

`way-back.yml`, run 53279977508, on `windows-2025`, `ubuntu-24.04` and `macos-15`. The new version is the packages
of the dry run 53272077833, the build of this commit.

The chain, on one computer's data: 2.1.2 installed and used, 2.2.0 installed over it, back to 2.1.2, 2.2.0 again, back to
2.1.0, 2.2.0 again. 2.1.0 is the last release before this work.

Everything in it is made up: two Claude accounts under `example.invalid` (the computer's own sign-in, and a second one
that 2.1.2 makes itself) with invented tokens, a config for each, one config for a documentation address, a command
button, a saved conversation, and a stand-in for Claude Code. At each step the check reads whether each account is shown
signed in, whether a session of its config starts from the account's own folder, and what changed in the files the app
keeps.

| System | Result | Faults |
|---|---|---|
| windows-2025 | passed | 0 |
| ubuntu-24.04 | passed | 0 |
| macos-15 | passed | 0 |

What a passing run shows, and no more:

- On Windows and Linux, both accounts stay signed in and a session of each starts from its own folder, at all six steps.
- On a Mac, only the first account's result is claimed: it is the computer's own sign-in, and it stays signed in and
  starts at all six steps. For the second account the claim is only that its files survive.
- The Windows installs are silent and made by an administrator. The signature and the signer of each installer are read.

## What a person sees after going back

Read in this run: all of the lines below. The kept copies came back on Linux and macOS after going back to 2.1.2 and
to 2.1.0, and on Windows only after going back to 2.1.0.

- On 2.1.2, no account can run code reviews.
- On 2.1.2 the screen of accounts says that the account list is not available, and that the Claude accounts below still
  work.
- Going back, 2.1.x may write kept copies of an account's sign-in again, on any system. 2.2.0 takes them away at its next
  start.
- On a Mac, 2.1.x has one account, and says so: a config of the second account runs on the computer's own sign-in. 2.2.0
  starts no session on the second account there.
- On 2.1.0 the whole first-run walkthrough shows again.
- The command bar of 2.1.x has an overflow setting that 2.2.0, whose bar is one row, does not keep. The buttons are all
  still shown.

The release notes also warn that Codex sessions do not start in 2.1.2 and that Tokenomics can show an error there. This
check has no Codex account and reads neither.

## Limits

- No real sign-in and no real Claude Code: whether a real token still renews after going back is not read.
- On a Mac, Claude Code keeps its sign-in in the Keychain. The sign-in files in this chain were written by the check,
  so what the Keychain holds after going back is not read.
- On a Mac, 2.1.2 and 2.1.0 say that multiple accounts are not available there. The check made the second account
  through the app's own internal channel; a person could not have made it from their screens.
- No claude.ai web sign-in, no Codex account and no session on another machine is in the chain. Going back with Codex
  accounts is not checked on installed builds.
- The older versions are 2.1.2 and 2.1.0. No beta from before this work was installed.
- One chain, on GitHub's runners; the data is what the check and 2.1.2 made, not a long-used installation.
- Installs are done by the check, not through the app's own updater.
