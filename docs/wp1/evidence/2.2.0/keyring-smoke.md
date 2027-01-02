# Keyring smoke: the record of 2.2.0

The evidence for WP1.11 (Codex's sign-in kept in the system's password store stays apart for each account folder, on
the pinned version) and WP1.72 (tests use a fake keyring; a native check uses a throwaway identity, with clean-up
verified and nothing left behind) in `tests/wp1/traceability.json`. The record of 2.1.1 is `../keyring-smoke.md`, kept
as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f. Run 53272085497 of `ci.yml`.

The app does not choose where Codex keeps a sign-in, and by default Codex keeps it in a file in the account's folder
(`docs/wp1/owner-decisions-2027-01-02.md#KR1`). This record is about the password store, which a user can turn on in Codex itself.

## With a fake keyring

Both run in the unit suite of every system (`ci-matrix.md`).

- `tests/wp1/codex-pinned-source-contract.test.ts`: from the Codex source at the release tags of the pinned and the
  oldest supported version, recorded in the repository, the name of a folder's entry in the password store comes from
  the folder's own path; the app gives each run the folder of its account, and two accounts never resolve to one folder.
- `tests/wp1/fake-keyring.test.ts`: an in-memory keyring named as that source names it stands where Codex's would be.
  The app's sign-in operations are run against it, and an account that is archived is signed out before its folder is
  retired.

## With the real CLI and the system's own store

The job `Codex CLI minimum` (0.153.4) and `Codex CLI pinned` (0.155.1) on each of `windows-2025`, `macos-latest` and
`ubuntu-latest` runs `tests/live/codex-sign-in-file.live.mjs`. Two folders are set, with Codex's own setting, to keep
their sign-in in the system's password store, and each is signed in with its own made-up key, which opens nothing.
The check fails unless:

- no entry for either folder is there before;
- the store then holds one entry for each folder, under two different names, and no sign-in file is written;
- each folder reads back its own key;
- signing one folder out leaves the other signed in;
- at the end, after the check's own clean-up, neither folder has a sign-in, a file or an entry in the store.

The store is asked for each folder's entry by name, so a run that never used it cannot pass, and an answer from the
store's tool that is neither "there" nor "not there" ends the check.

| System | Store | 0.153.4 | 0.155.1 |
|---|---|---|---|
| windows-2025 | Windows Credential Manager | passed | passed |
| macos-latest | a keychain made for the run | passed | passed |
| ubuntu-latest | a GNOME keyring in a session bus of its own | passed | passed |

The job's artifact holds what each step read, in `codex-sign-in-file.json`.

**On Windows, Codex's own sign-out leaves its entry's key in the Credential Manager.** The sign-in is removed from the
folder's encrypted file, but the key of that file stays in the Credential Manager. The check records this and then
removes the entry itself. What the run read: on both versions the store still held each folder's entry after that folder's sign-out, and the check's clean-up removed both.

## The identity used, and what is left behind

The keys are made up by the check and the runners are destroyed after the run. By `docs/wp1/owner-decisions-2027-01-02.md#TI1`
that is the throwaway identity WP1.72 asks for, and the ephemeral identity that WP1.11's check runs on.

The residue check is the last step above: the store is asked by name for both entries, and the two folders are read
for a sign-in file.

## Limits

- Made-up API keys only. No ChatGPT sign-in was put in a password store.
- Not run on the newest Codex tested (0.180.0).
- The check reads the CLI. It does not start the app, and the app never turns this setting on.
- It covers the three systems above; it does not run on Windows on Arm.
- On Windows the residue check looks for the entry in the store and for a sign-in file. It does not look for the
  encrypted secrets file that Codex writes in a folder there; the runner is destroyed after the run.
