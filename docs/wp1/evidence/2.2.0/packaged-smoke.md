# Packaged smoke: the record of 2.2.0

The evidence for WP1.63 in `tests/wp1/traceability.json`: an installed or packaged smoke outside the source checkout on
Windows, macOS and Linux proves that the CLI is found and that a session runs in its account's own folder. The record of
2.1.1 is `../packaged-smoke.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f (tree 5555b34eddea03d40884e0dfddf305dc25e7600b).

## The packages that were checked

`release.yml`, a dry run, 53272077833: it builds, signs and checks the packages and publishes nothing.
Result: success. The Linux package job does not fail a run on its own; it read: success.

In a dry run some steps may fail without failing the run: four of the release gate (fetching the commit the evidence is
bound to; open milestone issues and the model list; asking whether the guide's pictures show this commit; fetching them)
and, in each build, laying out the guide's pictures; and, in the Windows build, making the Microsoft Store package, which
is not one of the packages below. What each did: one step failed and the others succeeded. The step for open milestone issues and the model list failed for two reasons: one open issue of the 2.2.0 milestone had none of the labels the step asks for (issue #1047, labelled `in-beta` since), and files had changed since the commit that the earlier evidence is bound to, with neither this record nor a declaration carrying the earlier one forward committed yet. It found the model list current. Fetching that commit succeeded; the check of the guide's pictures answered that they show this commit's app; 64 packs of them were fetched; laying them out succeeded in the three builds; and the Microsoft Store package was made.

The guide's pictures in the packages checked: 3058 pictures of 64 packs in each of the four unpacked apps (Windows x64 and Arm, Linux, macOS), each as the build was given them. The stable run requires them.

| System | Package | SHA-256 | Signature |
|---|---|---|---|
| Windows | AI-Code-Conductor-2.2.0.exe | 25558ef15cf0fcf5b14eeeeaa7127eed0da14480d050014f72db2fe40a89bf7d | Authenticode valid, signer certificate thumbprint 00EC0DEE208F91785D253C0731E28249C68053FD, timestamped |
| macOS | AICodeConductor-2.2.0-macos13.dmg | eeb3200b0703adb6e68374a0697d934df80201cbcd0b604415a756039f4ef76b | app signed with a Developer ID Application identity (identity hash F98527FB485A0AC9A64B6FF173EF470B81BBC8CF) and notarized (notarization successful) |
| Linux | AI-Code-Conductor-2.2.0-linux-x86_64.AppImage | e4a0b8fd63a3d3d2214c8eb025382019101e5626a0c5d8412f1fe4e55f860b4e | not signed, by convention |

**The packages that ship are made again by the stable run, so they are not byte for byte the ones checked here.**

## Windows: the install checks on GitHub

The dry run's install jobs install the signed installer silently, as an administrator, and check the install record,
every packaged file, the machine type of every program and library, the session helper, the native modules, that the app
starts and writes its boot line and its log database, and what a silent install leaves about data folders.

| Job | Result |
|---|---|
| windows-2025, x64, for one user | passed |
| windows-11-arm, arm64, for one user | passed |
| windows-11-arm, arm64, for every user | passed |

These jobs do not look for a CLI and start no session.

## Windows: the sitting on a test machine

On 2 January 2027 the dry run's signed installer was installed on a Windows test
machine, in a new account that is not an administrator, with no assistant installed, no Codex or Claude folder, no data
of the app, and the browser signed out of both providers. The owner pressed the app's own buttons; the agent read the
app's state. What was done and read is in `real-cli-matrix.md`; the step numbers are those of the list the owner was given.

| What | Read |
|---|---|
| Before anything: the app's version, not elevated, no account, neither assistant installed | the installer's SHA-256 as the dry run gave it and its signature valid; the app 2.2.0, not elevated, no account, Codex and Claude Code not installed |
| The app's own Install for Codex, then the CLI found, with its version | Codex 0.180.0, found where Codex's own installer puts it for that user, and on the PATH (installed with the app's Install button, as the owner's steps had it) |
| After the sign-in: the account, in a folder the app made | one Codex account, active, signed in and ready, in a folder the app made |
| The first session: running, with `CODEX_HOME` set to the account's own folder | one Codex session running, with `CODEX_HOME` the account's own folder; Claude Code, installed by then as well, was switched off |
| After Sign in again: a session in the new folder, and Codex answered | a session running in the new folder; one question, one answer, no error; the session strip showed the model and the context used (14k of 258k) |

## macOS and Linux: a new install of the packages

`update-mac-linux.yml`, run 53279983775, given the dry run's number; jobs `New install of a build on macos-15`
and `New install of a build on ubuntu-24.04`.

Each job installs the package as a new install, outside any checkout (on Linux the AppImage, started from the folder it
was put in; on a Mac the app copied from the disk image into Applications), with Codex 0.179.0
and Claude Code 2.1.351.
It then writes the setup, one added Codex account with a made-up key and a saved config for each assistant, starts a
session of each against a stand-in model, quits, starts the app again and looks for the same conversations.

It fails unless the app finds and starts the CLIs installed for the run, the Codex conversation is in the added
account's own folder and none is in the default Codex folder, and each session comes back on its own conversation.

| Job | Result |
|---|---|
| macos-15 | macOS: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault) |
| ubuntu-24.04 | Linux: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault) |

## The same packages with Claude Code, in the way-back check

The way-back check (`rollback.md`, run 53279977508) installs these packages on all three systems and starts, from
each Claude account's own folder, a stand-in for Claude Code that it put there. On a Mac this is the computer's own
account only. Result: success, with no fault on any of the three systems.

## Limits

- The new-install check seeds the setup, the account and the configs itself; no one walks the first setup in it.
- On a Mac a script copies the app, so Apple's check of a downloaded app is not exercised. No step reads Gatekeeper's
  answer for the disk image of this build.
- The keys are made up and the models are stand-ins on macOS and Linux. Signed-in use of an installed package is
  Windows only.
- On Windows, finding Codex and starting it in the account's own folder are shown by one sitting, on one machine; no
  GitHub job shows them for Codex with this package.
- Linux is one distribution, Ubuntu 24.04, on x64. macOS is arm64 only. Windows on Arm is installed and started by the
  install jobs, with no CLI and no session.
- Installing over an earlier version, and going back, are in `rollback.md`.
