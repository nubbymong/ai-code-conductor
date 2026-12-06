## 2026-12-05 -- beta.30 lane L8 part 2: accounts, sign-out, image paste and Snap on a Windows machine through the session helper

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing; no screen change for S3 or S4. Lane L8 part 2
carries step L8.1 (the account scripts), step L8.3 (image paste and Snap) with the helper steps
they need (L4.6 and L4.11, the helper being L4's), two Machines page fixes (E, F) and part 1's
open points (G). Base: 15dcd74cb. Each item has a test that is red without it; every mutant
below was run and the file restored byte for byte.

### What the lane built

- G1, the field mode on Windows (helper step L4.11, carried here). `aicc-helper field` read
  its file under HOME, which a Windows logon may not set. On Windows the home is the profile
  folder (USERPROFILE: a drive path, never a drive's root or a share); the file is relative
  to it (names joined by `/` or a backslash) or absolute inside it, and each name is a plain
  Windows name (no stream, no character Windows reads as another path, no trailing dot or
  space, no device name). It is opened as Claude Code opens it, must be a regular file of at
  most 5 MiB by its name and once opened, and is read with one byte over the bound so a file
  that grew is refused, not cut. Red first (47341d150: the Windows legs of run 47608939078
  fail `field::tests::on_windows_a_path_is_under_the_profile_folder_with_plain_windows_names_only`
  at `field.rs:335`), green at 8a6a040f7 (run 47609154198). df1297521 keeps the field mode's
  Windows path table off a WP1 predicate about a CLI home folder.
- A, step L8.1 (7189f8bbc): the Windows table gets `field` (a launcher, both forms) and the
  loaded `accounts`, `account` and `signout`.
  - `accounts`: the machine's own sign-in, then each folder of `%USERPROFILE%\.aicc\accounts\`
    with this install's marker, each file read by the field mode (the launch hash checked
    before the first start and again before each later one); an earlier build's marker reads
    `old`, another install's `elsewhere` and is not read.
  - `account`: the folder, its marker (a staging file moved over it), a junction for each
    shared folder (cmd.exe's own `mklink /J` from SystemRoot, no shell of the account's), a
    `nolink` line for each shared file, and the settings copy as the loaded text's last value.
  - `signout`: the CLI found as the probe finds it, started with no shell (a `.cmd` by cmd.exe
    with its path quoted; 126 for a path cmd.exe would read), 60 s then `taskkill /T` (124);
    then the folder goes, its junctions first, each as a link.
  - host-accounts.ts gives a Windows machine its loaded input, logs each `nolink` file and
    names its account folder with backslashes; `shared/account-folder.ts` `underHostHome`
    takes a Windows profile folder. Red 12 of 197 on the base, green 207.
- B (96c271df6): Remove's sign-outs no longer skip a Windows machine; one that cannot finish
  stops Remove, as on a POSIX machine. A sign-out that exits 126 says why. Mutant (the skip put
  back): 1 of 30 red; the 126 test red before its line (1 of 46).
- C (f8fe82e7d): the gate in front of a Windows machine's accounts (`windowsAccountsLater`,
  `windowsAccountsSaid`, `windowsAccountsNotRead`) goes from its four places (a sign-in tab's
  note, the Accounts read and state, a row's Sign out, Adopt). F19's known-issues text added.
  Two mutants (sign-in and read gated again; sign-out gated again): 1 of 25 red each; the F19
  test red on the base knowledge text.
- D, step L8.3 (40d234763 red, c4a453304 helper, 9a5abf560 app). A Windows holder offers
  `clipboard` in its hello (`HOLDER_CAPS`, before `sudo`; offered only, as `app` and `wayland`
  are, and the app never acks it). The red commit's run 47612903711 fails two tests on both
  Windows legs (`serve.rs:3375`, `:2923`: `sudo` where `clipboard` was expected); the other
  four Helper legs pass. App side: on a Windows machine a launch that reads pictures (Claude
  Code's stand-in ask, the second CLI's socket ask) reads them from that machine's clipboard
  (`session.ts` `hostClipboardPaste`), served only when the holder its own connection reached
  offers `clipboard` (read at each connection, launch or attach); the picture goes by
  `file.put`, then the CLI's own Windows key (Alt+V for both). Never a typed path. A holder
  that stored the picture but could not put it on the clipboard (its `io` names the
  clipboard) gets its own note and no key (`paste/helper-route.ts`). Red 5 of 47 on the base;
  five mutants (the offer ignored, Claude Code's key read as Linux's, no clipboard note, no
  screen read, the second CLI's key read as Linux's) each turn one or two red.
- E (6394778c6): `credential-store.ts` `readCredential` tells a password that is not saved
  (no file yet, no entry, an empty one) from one that does not read (a file that does not
  parse, an entry that does not decrypt, no encryption to open one that is there);
  `loadCredential` is unchanged. `askpass.ts` `savedPasswordFor` reads none saved as
  `notSaved`, which offers to save one; only a read that failed keeps `unreadable`. Red 5 of
  53 on the base; the handler wired to a read that gives null: 7 of 11 red.
- F (06f17d79a): `renderer/utils/passwordSaved.ts` `saveConfigPassword` saves through the
  credential store's own door and then tells its listeners; the three places that save a
  config's password use it; the Machines page re-reads its Add list on each save while it is
  in front. Red 1 of 3 on the base; two mutants (a listener told after a save that did not
  store; a page that listens while not in front) 1 of 3 each.
- G3 (6dbd1260d): a Windows Check reads Claude Code's version, as it reads the reviewing
  CLI's: its package's version words (`--version`) through the helper's run mode (`cliread`)
  in a fresh folder named by the package's new `versionConfigVariable` (CLAUDE_CONFIG_DIR).
  Red 3 of 33 on the base.
- G4 (175b2e95d): `WINDOWS_PROBE_CLIS` names git after the two CLIs, so the Windows probe
  finds it by its own lookup (no change to the probe's script); the Check reads
  `git --version` through `cliread` in a fresh folder named by XDG_CONFIG_HOME and keeps the
  version (`gitVersionOf`) as the record's `git`. Red 3 of 35 on the base; mutants (line kept
  unparsed; never read) 1 and 2 red. Two fixes after it: 14bc3ca49 keeps `git --version`
  whole, as the sh probe's line is (the remote helper folder names no lone flag), and the
  commit after the first final run names the folder by XDG_CONFIG_HOME, not HOME (the WP1
  profile-home guard, a CI-only test, refused HOME on both Windows legs of run 47615475229).
- a3687dff5: the Windows table's two missing scripts (`standin`, `wlsock`) said step L8.3
  would add them; L8.3 is built without them, and each now says none is needed, and why. Red
  1 of 57 on the earlier words; the ssh exec test's copy of the refusal follows in 8d1ff1cd0.

### Departures from plan section 8 (each named by an item of the brief)

- `src/main/ipc/remote-machines-handlers.ts` is L2's: item E changes one argument on line 183
  (the askpass server gets `readCredential`), not a line step L2.2 changed (`:161`).
- `src/main/remote-helper/machines.ts` is L1's, then L5's: items B, G3 and G4 name the Remove
  and the Check. `src/main/providers/core/package.ts` and
  `src/main/providers/claude/remote-review.ts` (in no row) carry G3's version read.
- `RemoteMachinesSection.tsx` is L5's: item F adds one effect. `Sidebar.tsx` and `App.tsx`
  (in no row) save through `saveConfigPassword`.
- `session.ts`, `protocol.ts` and the providers' remote launches are L1's, then L6's: item D
  (step L8.3) names them. `helper/**` is L4's: the clipboard cap is step L4.6 and the field
  mode step L4.11, both carried here and named as such in their commits.
- The PowerShell table is L5's, then L8's for new entries only: `field`, `accounts`,
  `account` and `signout` are new entries; the WINDOWS_LATER words are not an entry.

### Notes for #320 (plan section 9; no attack pass at beta time)

- Item 1, Windows command construction: the four new texts (`field` a launcher; `accounts`,
  `account`, `signout` loaded, each run only when its SHA-256 is the `J` its fixed loader
  carries, its values on its first line as base64url). `account` and `signout` are the only
  ones that make or remove anything outside the device folder: an account folder under
  `%USERPROFILE%\.aicc\accounts\` (that folder checked private, an existing account folder's
  marker read first), junctions made by cmd.exe's own `mklink /J` from SystemRoot (each
  target a shared folder in the machine's own CLI folder, `%USERPROFILE%\<its folder>\<name>`,
  whose owner must be the account or Administrators, by the package's names), and on sign-out
  each junction removed as a link before its folder, so a removal never follows one.
  `signout` starts the CLI with no shell; a `.cmd` path cmd.exe would read is refused (126),
  and a run over 60 s is ended with `taskkill /T`.
- Item 2, the helper: the field mode's Windows path rule (G1) is the boundary that keeps a
  read inside the profile folder; what the pass should look at is a name Windows reads as
  another path, and a link inside the profile folder (followed, as Claude Code follows it;
  the size bound holds once opened). The `clipboard` cap adds no request: it is offered,
  never acked, and the holder's clipboard step (hostclip.rs) gains only the cap's name.
- Item 5, credentials: `readCredential` reads the same file through the same `safeStorage`
  as `loadCredential`; it returns no more than whether a password is there, and the askpass
  server's answer to the CLI is unchanged. `saveConfigPassword` passes no password to a
  listener (they take no argument).
- Item 1, the CLI reads (G3, G4): each runs through part 1's `cliread`, its argv the path the
  probe found and fixed words (`--version`), its config variable a fixed name naming a fresh,
  private folder removed after it. `git --version` reads no config; its read names that
  folder by XDG_CONFIG_HOME, never a profile-home variable.

### Sentences added, lifted or reworded (S5, S6)

- Lifted, in its four places: "signing in on a Windows machine is not available yet in this
  build" (`WINDOWS_SIGN_IN_LATER`), with "Nothing was signed out: ..." and "Nothing was
  adopted: ..." around it.
- Kept: the machine-own account's "(its ~/.claude)": `~` names the profile folder in
  PowerShell and in Claude Code's own docs on Windows.
- New, a sign-out that did not finish: "<CLI> could not be started there".
- New, in the log only: "<account>: its folder on <host> has no link to <file> in its <home>
  folder: on a Windows machine the app links folders only, as this computer's own Windows
  accounts do".
- New, known issues (F19): "Accounts on a Windows machine (preview, through the session
  helper): on a machine you reach with an SSH key, Windows cannot protect or read saved data
  for your account there (it answers Access is denied), because a key sign-in never gives
  Windows your password, which that protection is unlocked with. A CLI that keeps its sign-in
  that way cannot sign in on that machine, or cannot read its sign-in at the next start. A
  password sign-in works. Workaround: reach that machine with its password rather than a key
  (keep the password saved in its config, and leave the key out of your SSH configuration for
  that machine), both to sign an account in there and for the sessions that use it."
- New, S6, the paste notice of a tab whose holder does not offer `clipboard`: "Image paste is
  not available in this tab: the session helper on that machine is from an earlier version of
  the app, which does not put a picture on that machine's clipboard. Press Check on the
  Machines page to update it, then Restart this tab."
- New, a picture stored but not put on the clipboard: "The picture was sent to the session's
  machine, but it could not be put on that machine's clipboard, so nothing was pasted."
- New, the Add list and a sign-in's reason for a config with no password saved here: "no
  password is saved for it on this computer; save one in the config".
- New, in the log only: "<tab>: its holder on <host> does not offer clipboard; image paste in
  this tab is not available"; "<host>: Claude Code's version there was not read (<why>); its
  card names none until a Check reads it"; "<host>: git's version there was not read (<why>);
  a review of a change there is refused until a Check reads it".
- Reworded, the dispatcher's refusal (a bug alone reaches it) for `standin` and `wlsock`: was
  "L8.3", now "none needed: a Windows machine takes a picture through its clipboard (L8.3)".

### Part 1's open points, after this lane

1. git on Windows: done (G4). Reviews there stay refused by the proof record
   (`REMOTE_REVIEW_PROVEN` has no Windows row) until lane L7 part 2b proves one.
2. The Windows sweep of `cli-<N>` and `rv-<N>` folders: open. An exec killed from outside runs
   no finally (nor the sh table's `trap cl EXIT`), so either can be left. The Windows `sweep`
   entry is L5's (section 8: new entries only for L8); `cliread` has no room (its longest text
   in launch form 2 is 2898 of `WINDOWS_SCRIPT_MAX`'s 2900 characters); and a new entry needs
   an sh twin (`WindowsScriptName` is `keyof WINDOWS_SPECS & ScriptName`), where the sh table
   has the same gap. One step for both tables: remove such folders older than the longest
   read, named as the sweep names what it removes.
3. `field` on Windows: done (G1).
4. Claude Code's version in a Windows Check: done (G3).

### Open points

1. Image paste's known-issues paragraph (`app-knowledge.ts:333`) still says Windows machines
   are not taken yet: lane L9's (long user-facing texts).
2. The account scripts' real-PowerShell tests (HOST QUARANTINE) run on the CI Windows legs
   only, never on this computer.
3. The Windows probe finds git as it finds a CLI: on the logon's Path, then in
   `%USERPROFILE%\.local\bin` and `%APPDATA%\npm`. `reviewread` finds git.exe on the Path only,
   so a git in one of those two folders alone is recorded and then not found by a review there
   (which says so).
4. G4's record `git` takes the version git prints (`2.47.1` of `2.47.1.windows.2`), as the
   POSIX record does.
