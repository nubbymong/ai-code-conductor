## 2026-12-05 -- beta.30 remote lane L2: remote tabs from a macOS or Linux app machine

Lane L2 of the beta.30 remote plan (planning #491), which the owner approved on 5 Dec 2026 as
version 1 of the plan page on the Agent Canvas, with no notes, so every open question kept its
default. Base: the beta.30 aggregate after L1, L4 and L7 part 1 (a4b723846). Until this lane the
remote sessions preview ran from the app on Windows only; six rules and their texts kept it
there. Each step below lifts one, with unit tests red before it and green after.

- L2.1 (gaps G1, G3): `src/main/remote-helper/route.ts` no longer sends every SSH tab of an app
  on macOS or Linux the usual SSH path; its reason and step texts (`ROUTE_WHY.platform`,
  `HELPER_ONLY_STEP.platform`) are gone. `RouteInput.platform` stays, read by no rule (dropping
  it would touch the route tests lanes L5 and L6 change in parallel). In the remote helper's
  `index.ts` a helper-only tab, or a sign-in tab, started before the deps are in says "not ready
  yet" on every system. A guard test (`app-platform-rules.test.ts`) lists every line of
  `src/main/remote-helper` that asks which system the app runs on: one is left, the askpass
  server's endpoint kind (a named pipe on Windows, a socket in a private folder elsewhere), which
  keeps no system without an askpass.
- L2.2 (gap G2): `src/main/ipc/remote-machines-handlers.ts` makes the askpass server, the ssh
  runner, the machine records, the review deps and the start-up list on every system, so the
  Machines page's other-machines section (S2) and the sign-in question dialog (S8) appear on
  macOS and Linux with no change of their own. The short-name lookup through cmd.exe (probe P2)
  stays Windows only. Only a run with no folder for the records (a dev or end-to-end data root
  that is not a full path) plugs in none of it; its sentence now says that and names no system.
- L2.3 (gap G10): `src/main/paste/helper-route.ts` no longer answers "not available yet" to a
  picture pasted or Snapped from a macOS or Linux app; the `platform` the IPC layer gave it for
  that rule is gone (`ipc/paste-handlers.ts`).
- L2.4 (gap G4, screen S1): the Settings switch shows on every system, labelled "Remote sessions
  through the session helper (preview)". The Feature Guide's Machines card quotes that label in
  its Remote row, and a test binds the two, so that one row follows (without its "On Windows:"
  lead); the rest of the card is lane L9's.
- L2.5 (gap G12, screen S9): the New Session dialog shows one note, on every system, for a config
  of the second CLI on another machine. The WP1 text gate ran first and last, green both times;
  the dialog keeps its predicates.

Security notes for the pre-stable round (#320; plan section 9; ADR-009 passes are tabled until
stable, so none ran here):

- Item 4, IPC handlers that now run on macOS and Linux (L2.2, L2.3): the remote machines doors and
  the sign-in answer door keep their checks unchanged (the app window's main frame only, each
  value's pattern before the machine list is asked); what is new is that they reach real work off
  Windows. The paste channel's helper route now sends a picture to the session's machine from a
  macOS or Linux app, by the same file.put and the same door as on Windows, never a typed path.
- Item 5, credentials (L2.2): a saved password is read from the credential store at each ssh on
  macOS and Linux too, and released by the askpass server only to a prompt that names the
  machine's user, under the folder and peer checks of the askpass on those systems (lane L4.1
  gave the Mac its askpass mode). What the pass should look at: the askpass socket's private
  folder on a Mac (its short fallback folder when the temporary one is too long) and that no
  password reaches a command line, a variable or a file on either system.

Fix round 1, after the independent review of the five steps (every finding dealt with; no
BLOCKER or MAJOR):

- The plain-ASCII rule for the askpass program (probe P2) is the Windows ssh client's limit, and
  L2.2 had made the askpass server reachable on macOS and Linux with that rule still applied on
  every system: an app under a folder with a letter outside ASCII in its name (an accent in a
  folder under /Applications, an AppImage mount) would have been refused password and passphrase
  sign-in, with a reason that blamed Windows. `src/main/remote-helper/askpass.ts` now gives the
  program to ssh as it is off Windows and looks no short name up there (`AskpassDeps.
  needsAsciiProgram`, default: the platform is win32; a test sets it to try the rule on any
  host). The one new platform line is listed in the app-system guard with its reason, and
  `docs/remote/helper-protocol.md` says the rule is Windows only. The knowledge, user guide and
  Machines texts that name this refusal already say "Windows keeps no plain short name", so they
  stay true and need no edit.
- ADR-009 note for #320 on that change (item 5, credentials): off Windows the value of
  SSH_ASKPASS is now the app's own installed helper path whatever letters its folder has. The
  path is the app's, never the user's or a host's; OpenSSH starts an askpass by exec with the
  prompt as its one argument (readpass.c), not through a shell, so a space or an accented letter
  in it changes nothing about what runs. The pass should confirm that on macOS and Linux and
  that nothing else about the lease (token, endpoint, folder and peer checks) moved.
- The test that said cmd.exe is never asked for a short name off Windows could not fail (its
  helper path was plain ASCII). It now uses a path with a letter outside ASCII and holds both
  layers: the handlers build the lookup on Windows only, and the askpass server looks none up
  elsewhere.
- The app-system guard (`tests/unit/remote-helper/app-platform-rules.test.ts`) reads a literal,
  so Windows-host code that lanes L5 and L6 add to `src/main/remote-helper` will turn it red
  unless it names the host's system by L1's flavour (`host-flavour.ts`: posix or windows),
  never by a platform literal; the guard's header and its failure message now say so. Put that
  in the L5 and L6 briefs.

For the aggregate and the lanes that follow, so none is dropped:

- One L2 edit sits inside lane L9's surface: the Remote row of the Machines card in
  `src/renderer/training-steps.ts` (line 733 at the lane base) now names the Settings label
  without "On Windows:", because `tests/unit/training-steps.test.ts` binds that row to the
  label. Say so in the aggregate PR, so L9's sweep keeps it. The card's Accounts row ("On
  Windows: Machines -> ...", line 734) and its bullets are L9's.
- Lane L9 should build its list of texts that still say the preview is only in the app on
  Windows with `git grep -n -i "in the app on Windows"` and `git grep -n "On Windows:"` on
  `src/renderer/training-steps.ts`, not from a list written here. At the lane base the first one
  finds, outside the changelog: `README.md` 41, 89, 118; `docs/USER_GUIDE.md` 687;
  `src/shared/app-knowledge.ts` 187, 389; `src/shared/remote-machines.ts` 26 to 31;
  `src/renderer/training-steps.ts` 97, 104, 300, 642; `src/renderer/tips-library.ts` 465, 1134,
  1281; `src/renderer/components/GuidedTour.tsx` 32, 34;
  `src/renderer/components/SessionDialog/ProviderSegmentedControl.tsx` 68; and the onboarding
  pages (`AssistantsStep.tsx` 124, `showcase-pages.ts` 245, and the reconfirm and hello pages
  the grep finds). Most of those lines hold the word the WP1 gate matches, so L9 runs that gate
  first.
- After lane L6 merges, drop `RouteInput.platform` (route.ts) and `RemoteHelperDeps.platform`
  (index.ts): no rule reads them any more. They stay for now so the route tests that L5 and L6
  edit in parallel do not churn. `tests/live/remote-paste.live.ts` (lane L7's) still passes a
  `platform` to the paste route's deps, which the route ignores.
- The first aggregate dispatch: read the result of the unit job on macos-latest and ubuntu-latest
  for "on this macOS or Linux host, a passphrase is asked in the app window and answered from it"
  in `tests/unit/main/remote-machines-password-handlers.test.ts`. It needs a real socket, runs
  on macOS and Linux hosts only, and had not run anywhere when this lane was built on Windows.
  If it is red there, the aggregate is red for an L2 reason.
- Fix round 1 said its own tests run on every host. That was not yet true:
  `tests/unit/remote-helper/ssh-exec-password.test.ts` built two of its askpass brokers with
  the host's platform and a program in a folder with a letter outside ASCII, and expected the
  plain-ASCII note, which after round 1 only a Windows host gives, so the macos-latest and
  ubuntu-latest unit jobs would have gone red on 2 tests. Fix round 2 switched the rule on in
  those two brokers (`needsAsciiProgram: true`, as the askpass tests do) and added a
  counterpart for each with the rule off. No test of the lane, that file included, now expects
  a Windows host; the ones that read the host do so to pick its own endpoint kind and program
  path, or to run a case only where it can run (the passphrase test named just above, and the
  shell cases where /bin/sh is). Fix round 2 below lists them.

Fix round 2, after the independent recheck of round 1 (one MAJOR, one NIT):

- The MAJOR is the line just above. Proof on this Windows host: a temporary copy of
  `ssh-exec-password.test.ts` that gave every broker built with the host's platform the
  macOS and Linux rule (the flag off, keeping this host's named pipe) went red on 2 tests
  before the fix and green after it; the copy was deleted.
- Every unit test in the lane's diff, or that imports a file the lane changed, and that reads
  `process.platform` or builds something with it, was checked. `askpass.test.ts`,
  `askpass-user.test.ts` and `machines.test.ts` pick a plain ASCII program path and the
  endpoint kind by host, and every case with a folder outside ASCII sets the rule's flag or
  names a system; the same kind of temporary copy of each stayed green. The four brokers of
  `ssh-exec-password.test.ts` now set the flag or use a plain ASCII path.
  `remote-machines-password-handlers.test.ts` reads the host only to skip its macOS and Linux
  passphrase test on Windows. `paste-handlers-helper-route.test.ts`,
  `paste-keybindings-folder.test.ts` and the pty manager's route test for helper-only tabs set
  `process.platform` for each case and put it back. `post-connect-sh.test.ts` runs its shell
  cases only where /bin/sh is, and imports one constant of `route.ts`. The guard
  `app-platform-rules.test.ts` holds platform lines as text and reads no host. Every
  `registerRemoteMachinesHandlers` call in the tests names a system, and no changed product
  file reads the host's platform any more apart from that function's default.
- The paragraph of `docs/remote/helper-protocol.md` on the askpass program is re-wrapped to its
  width; its words are unchanged.
- No product file changed in this round, so there is nothing for the ADR-009 pass (#320)
  beyond round 1's note above.

Left to other lanes, named so none is dropped: the texts above are lane L9's surface sweep;
packaging the host helpers and a manifest in the mac and linux packages is lane L3's (until then
such a build finds no helper for a machine and says so); the CI proof on the linux-x64 and
macos-arm64 legs (E1 to E7, E10) is lane L7's. One test of the full passphrase round over a real
socket runs on a macOS or Linux host only, so it was not run on the Windows host this lane was
built on.
