# CI matrix: the record of 2.2.0

The evidence for WP1.30 in `tests/wp1/traceability.json`: Windows ACL and Unix mode tests prove owner-only protection
of the Codex account folders. The record of 2.1.1 is `../ci-matrix.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f (tree 5555b34eddea03d40884e0dfddf305dc25e7600b), on GitHub's hosted runners.

## The runs

| Workflow | Run | Jobs read for this item |
|---|---|---|
| `ci.yml`, started by hand | 53272085497 | `Test (macos-latest)`, `Test (ubuntu-latest)`; `Test part 1 to 4 of 4` and `Build and native tests`, each on `windows-2025` and on `windows-11-arm` |
| `standard-user-tests.yml` | 53272100766 | `Standard user cases` (`windows-2025`) |

Every run and job was on its first attempt.

On each system the suite jobs run `npm ci`, the type check, the unit and integration tests (vitest), the native tests
(under Electron as Node) and a build. macOS and Linux rebuild the native modules first; Windows uses the shipped
prebuilt ones.

## Results

| Job | System | Result | Tests |
|---|---|---|---|
| Test parts 1 to 4, Build and native tests (windows-2025) | Windows, x64 | passed (5 of 5 jobs) | 3080 files; 62955 passed, 0 failed, 455 skipped, 2 todo, 6 expected to fail |
| Test parts 1 to 4, Build and native tests (windows-11-arm) | Windows on Arm | passed (5 of 5 jobs) | 3080 files; 62946 passed, 0 failed, 455 skipped, 2 todo, 6 expected to fail |
| Test (macos-latest) | macOS, arm64 | passed | 3080 files; 62723 passed, 0 failed, 1060 skipped, 2 todo, 6 expected to fail |
| Test (ubuntu-latest) | Linux, x64 | passed | 3080 files; 62518 passed, 0 failed, 1049 skipped, 2 todo, 6 expected to fail |
| Standard user cases | Windows, x64, a user who is not an administrator | passed: all four cases ran and passed | the four cases below |

Every skipped test is listed in `skip-ledger.md`.

## WP1.30: what proves it, and where it ran

| Test file | What it holds | Real folders or a fake | Runs on |
|---|---|---|---|
| `tests/wp1/codex-realm-folders.test.ts` | On macOS and Linux the managed root and each account folder are made owner-only (mode 0700), and are refused where that cannot be set. On Windows the app's owner-only rule is asked for before a folder is used, and a folder that does not read back so is refused | an in-memory file system | all four suite jobs |
| `tests/wp1/codex-realm-isolation.test.ts` | Two managed accounts get separate folders, owner-only; on macOS and Linux their mode is read from the disk | real folders, a fake Codex | all four suite jobs; one Windows case only in `Standard user cases` |
| `tests/unit/providers/codex/realm-folders-owner-only-wiring.test.ts` | The managed folders on a real disk are handed to the app's owner-only rule | real folders, the rule replaced | all four suite jobs |
| `tests/unit/main/owner-only-folders-real.test.ts` | The rights Windows really leaves: exactly the user and SYSTEM, inheritance off, the user the owner, Constrained Language Mode included | real folders | the Windows suite jobs; three cases only in `Standard user cases` |
| `tests/unit/main/owner-only-folders-native.test.ts` | The Constrained Language Mode route of the Windows rule | an in-memory fake | all four suite jobs |

The four cases that need a user who is not an administrator skip in the suite jobs, because the runner's user is one.
`standard-user-tests.yml` makes an ordinary user for the run, runs `owner-only-folders-real.test.ts` and
`codex-realm-isolation.test.ts` as that user, and fails unless all four ran and passed.

## Limits

- The Windows rights are read on GitHub's Windows runners. No case runs on a second drive's root of a user's computer;
  the standard-user case builds a folder that gives the user that kind of right.
- The `Standard user cases` job runs on x64 Windows only, not on Windows on Arm.
- macOS is read on an arm64 runner only.
