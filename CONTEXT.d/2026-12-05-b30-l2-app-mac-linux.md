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

Left to other lanes, named so none is dropped: the texts that still say the preview is in the
app on Windows (G11 and the onboarding, tour, tips, provider card and user guide sentences that
say the same) are lane L9's surface sweep; packaging the host helpers and a manifest in the mac
and linux packages is lane L3's (until then such a build finds no helper for a machine and says
so); the CI proof on the linux-x64 and macos-arm64 legs (E1 to E7, E10) is lane L7's. One test of
the full passphrase round over a real socket runs on a macOS or Linux host only, so it was not
run on the Windows host this lane was built on.
