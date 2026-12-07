## 2026-12-06 -- beta.30 lane L9: surfaces, docs and the release copy (items A to I)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas, every section 13 default standing. Lane L9 owns the long user-facing texts, the
changelog, README and the ADRs (plan section 8). It was interrupted by a planned restart after
two commits (fad5398f9, the entry and the version; d2490f8fd, gap G11's texts) and relaunched
fresh: both were read line by line against the items and the lane fragments, kept (never
rewritten or force-pushed), and what was wrong or missing was fixed in new commits. An
independent review then found one MAJOR, five MINORs and six NITs; the fix round (7 Dec 2026)
is below. Line numbers are at the fix round's last commit.

### What changed, by item

- A. WP1 legacy gate first and last, in the build and in the fix round: 46 of 46 each time
  (below).
- B. The 2.1.3-beta.30 entry, src/renderer/changelog.ts:43-74 (fad5398f9, completed in
  f2755e80a and 62705306d): the version set by hand in package.json and the lockfile's two
  fields, as the beta.29 cut did; plan section 5's scope statement in full, :50-51 (verbatim
  below), with what the late fragments proved or changed (parts 2a, 2c, 2f, 2g) and, from the
  fix round, the Linux arm64 restart check, the cmd.exe shell of the Windows real-CLI rounds,
  and a config saved in the app as not tried. CHANGELOG.md regenerated with `npm run changelog`.
- C. Gap G11's texts (d2490f8fd), then e7fc7e957, c77543849, 8434f323b and efe8b507b: the
  preview in the app on every system (app-knowledge.ts:46, :187; tips-library.ts:1744-1830;
  remote-machines.ts:26-31; GuidedTour.tsx:24-36), a saved password on a Mac as tried, the
  Windows paragraph (app-knowledge.ts:189) and the usual-path line (app-knowledge.ts:46).
- D. Known issues (7a4a2d134, fixed in 276bee537), verbatim below.
- E. Feature Guide cards and the tour (8434f323b): the Machines card (training-steps.ts:724-727),
  the Code review card (:349), the Settings card (:846) and the second CLI's card (:301); the
  user guide's "A Windows machine." bullet (docs/USER_GUIDE.md:156-182). A tip for adding a
  Windows machine (tips-library.ts:1780, ced871e47). beta30-release-copy.test.ts pins each;
  beta.29's, beta.25's and remote-logind-surfaces' pins changed only where superseded, each with
  a dated comment.
- F. README (c78c7c52f): the badge (:7), attention (:41), Conductor MCP (:87), the second CLI's
  bullet (:89), the remote preview (:96), the downloads (:105, `AI-Code-Conductor-x.y.z.exe`,
  the name release.yml writes) and the Windows row (:121). No screenshot changed.
- G. ADR-030 (D10 as built :200; "Windows hosts as built" :1398-1444; the S5 sentences
  :1446), ADR-032's Windows-host row (:152), helper-protocol.md section 2 (:181, :219) and
  section 15 (:1785, :1794) (1cf509160; ADR-030 corrected in 515993a25 and 4d9a5a6a5).
- H. No AGENTS.md or CLAUDE.md change; no e-mail, address, personal path or account id added;
  nothing about an unfixed vulnerability.
- I. In the changelog (:66, :68, :69), the Feature Guide (app-knowledge.ts:189, :565, :567),
  README (:96) and the user guide (:156-182): the second CLI starting on a Windows host (its
  hooks named as not seen running), Windows names and profile folders with a space, accents or
  an apostrophe, the folder rule with its refusal sentence, the login-name known issue, and the
  scope statement naming the second CLI's hooks on Windows and the packaged DPAPI key as not
  proved. The orchestrator's item I said a remote folder "may be a Windows drive path (the dialog
  says so)"; the fix round found the app cannot reach that (MAJOR 1 below), so no surface says
  it.

### Fix round (2026-12-07): the independent review's twelve findings

Numbered as this round's commits number them.

1. MAJOR, fixed (62705306d, 515993a25). No renderer code writes `sshConfig.remoteOs`
   (SessionDialog.tsx:438 reads it; useLaunchConfig.ts:234 passes it on), so a config made in
   the app names no system: Add runs the sh probe first (windows-probe.ts:62 firstProbe) and asks
   again once it finds Windows (machines.ts:1211 askAgain), and the dialog (SessionDialog.tsx:438)
   and the spawn door (pty-handlers.ts:166) hold its folder to the POSIX rule, so `C:\...` is
   refused with "The remote directory cannot hold : (U+003A)". The tip no longer asks for a
   Remote OS (tips-library.ts:1788); the changelog (:69), the Feature Guide
   (app-knowledge.ts:189), the user guide (:158-161, :172-176) and the Machines card
   (training-steps.ts:725) say Add asks as for a Linux machine or a Mac and asks again for a
   Windows machine, and that a folder there is given under the home (`~/My Work`), a drive path
   refused for now. ADR-030:1402-1407 records it. Every live check and the app e2e marked its
   configs Windows by hand (remote-windows-host.live.ts:398, remote-restart.live.ts:625,
   remote-password.live.ts:198, remote-app-machine.spec.ts:476), so the changelog's not-tried
   list (:51) now names adding a Windows machine from a config saved in the app.
2. MINOR, fixed (62705306d). changelog.ts:66 no longer says the second CLI's "status line" is
   written for PowerShell (it is read after each hook event, app-knowledge.ts:391) and says its
   hooks were not seen running; :68 says Claude Code's hooks work in such a profile folder, with
   Git for Windows or without, and the second CLI starts there with hook commands not yet seen
   running (part 2e, "What the runner cannot run").
3. MINOR, fixed (ac614f5a1). The tip (tips-library.ts:1788), README:96 and the user guide
   (:179-182) now use the known issue's hedge (app-knowledge.ts:563): a key sign-in cannot unlock
   Windows' data protection there, so a CLI that keeps its sign-in that way cannot sign in.
4. MINOR, fixed (276bee537). The per-account copies entry (app-knowledge.ts:569) names the
   shared files where scripts-windows.ts:1394-1396 reads them: the CLAUDE.md in the .claude
   folder and the AGENTS.md in the .codex folder of the home (claude remote-launch.ts:268
   `links.home`, the second CLI's remote-launch.ts:270).
5. MINOR, fixed (this fragment): file:line on each row and claim; rows for the Check finding a
   CLI behind an alias or a function (L5 part 1, scripts.ts:574), a folder of dots alone refused
   and `~bob/x` read under the home on the usual path (part 2g).
6. MINOR, fixed (276bee537). Part 2g's open points 2 and 6 now have a known issue
   (app-knowledge.ts:285): on the usual SSH path a home whose path holds a space cannot use the
   app's own tmux, which lands in that home: the wrapper's tmux path (ssh-shim.ts:912) and the
   stage sentinel (ssh-sentinel-parsers.ts:205, `\S` up to a line end, then
   ssh-tmux.ts:46 SAFE_TMUX_BIN_RE) take only `[A-Za-z0-9_./-]`, and the push's bare `$HOME`
   words split (part 2g item 13). It rests on reading the code, not on a run.
7. NIT, fixed (62705306d). The scope statement's real-CLI sentence names the Linux arm64
   machine (part 2e run 47651022575: linux-arm64 restart 5/5; ci.yml's restart step has no
   entry condition) and cmd.exe as the Windows machines' SSH shell for it.
8. NIT, fixed (4d9a5a6a5). ADR-030:1437-1441: the module checks under all four shells; the
   real-CLI rounds under cmd.exe.
9. NIT, fixed (4d9a5a6a5). tip.remote-sessions-helper (tips-library.ts:1752) lists a Mac's
   outline and the Windows mark, and gives a Windows machine's not-kept reason in the card's
   words (machines.ts:290).
10. NIT, fixed (4d9a5a6a5). REMOTE_SWITCH_TEXT paragraph 1 (remote-machines.ts:27) scopes the
    shell-family clause to a Linux machine or a Mac.
11. NIT, fixed (276bee537). The Windows usual-path list (app-knowledge.ts:189) and its known
    issue (:565) name a post-connect command that opens a shell of its own (cmd /k, powershell
    -NoExit, Enter-PSSession: post-connect-shape.ts:560 windowsOpensShell, route.ts:519), with
    its step (route.ts:379).
12. NIT, fixed (4d9a5a6a5). GuidedTour.tsx:24-28's comment says every system.

### Surface sweep, per feature

| Feature (source) | Changed, with file:line | Needs nothing, and why |
| --- | --- | --- |
| Remote preview from a Mac or Linux app (#491; L2, L3) | changelog.ts:46, :64; app-knowledge.ts:46, :187; tips-library.ts:1468-1830 (`platforms` dropped on six tips); training-steps.ts:724, :846; README:96; USER_GUIDE.md:351; ADR-030:1400 | Tour: no new page (GuidedTour.tsx:32-36 strings only) |
| A Windows machine, x64 or Arm64 (#492, #530; L4-L6) | changelog.ts:46, :65; app-knowledge.ts:189, :191; tip at tips-library.ts:1780; training-steps.ts:724-725; README:96; USER_GUIDE.md:156-182; ADR-030:200, :1398-1444; helper-protocol.md:181, :219, :1785, :1794 | none |
| Add on a dialog-made config: sh probe first, asked again for Windows (L5 part 2; fix round) | changelog.ts:51 (not tried); app-knowledge.ts:189; tips-library.ts:1788; training-steps.ts:725; USER_GUIDE.md:158-161; ADR-030:1402-1407 | none |
| The second CLI starts on a Windows machine (L7 part 2e) | changelog.ts:66, :68; training-steps.ts:301; README:89; ADR-030:410 (declared exception 2) | Tips: tip.remote-sessions-helper already says a config of it runs there through the helper |
| Image paste and Snap on a Windows machine (L8 part 1) | changelog.ts:65; app-knowledge.ts:189; training-steps.ts:727; README:96; ADR-032:152 | User guide: its picture bullet names no system |
| Attention through the helper on a Windows machine (L8) | app-knowledge.ts:515; tips-library.ts:1468; README:41 | Changelog: L8's line in :65 says hooks come through the helper |
| Account sign-in on a Windows machine (F19; L8 part 2) | changelog.ts:49; app-knowledge.ts:563, :569; tips-library.ts:1788; training-steps.ts:726; README:96; USER_GUIDE.md:179-182 | none |
| Names: a space, accents, an apostrophe; logins ssh refuses (parts 2f, 2g; #541) | changelog.ts:68; app-knowledge.ts:567; USER_GUIDE.md:177-179; helper-protocol.md:181 | Tips and cards: the Add refusal is its own sentence |
| Folders: the rule, the sentence, under the home on Windows (part 2g; fix round) | changelog.ts:69; app-knowledge.ts:189; tips-library.ts:1788; USER_GUIDE.md:172-176 | README: names no folder rule |
| A folder of dots alone now refused (part 2g) | changelog.ts:69 | Known issues: the tab names the step itself |
| `~bob/x` read as a folder under the home on the usual path (part 2g) | changelog.ts:69 | Feature Guide: the helper already read it that way |
| A home with a space on the usual SSH path: no app tmux (part 2g open points 2, 6) | app-knowledge.ts:285 (known issue, fix round) | Changelog: not a change of this beta |
| The usual-path line (#531, L5 part 1) | changelog.ts:70; app-knowledge.ts:46 | Tips: the line explains itself above the terminal |
| The Check finds a CLI behind an alias or a function (L5 part 1, scripts.ts:574) | changelog.ts:70 | Feature Guide: nothing for a user to do; the card's no-Claude line (remote-machines.ts:73) says the step |
| Windows tabs that keep the usual SSH path (L6, route.ts `windows*`) | app-knowledge.ts:189, :565; ADR-030:1446 | none |
| WSL, encoded PowerShell, a Mac's Local Network permission | app-knowledge.ts:575, :577, :579; changelog.ts:51 | Tips: known issues carry them |
| One Windows installer for x64 and Arm64 (L10) | changelog.ts:46, :61, :67; README:7, :105, :121 | Feature Guide and tour: no in-app step |
| A saved password on a Mac, tried (L7 parts 2a, 2c) | changelog.ts:50; app-knowledge.ts:187; tips-library.ts:1752, :1762; training-steps.ts:724; README:96; USER_GUIDE.md:129 | ADRs: nothing designed changed |
| Saved-password wording and console host fixes | changelog.ts:71, :72 | Feature Guide, tips, cards, README: fixes a user does not act on |

### Known issues added or changed, verbatim

- A Windows host on the usual SSH path (one that does not run through the session helper) does not raise the attention indicator in this release; a Claude Code tab through the session helper on a Windows machine you added does, through its hooks. Workaround: turn on Remote sessions through the session helper and add the machine on the Machines page, or keep the session visible, or check it now and then.
- (appended to the "Code review (preview): a review asked for from a Claude Code tab through the session helper" entry, app-knowledge.ts:331) So it is on a Windows machine you added, x86-64 or arm64.
- Remote sessions through the session helper (preview): on a Windows machine you added, a few tabs keep the usual SSH path, and say why in one line above the terminal (a Codex session starts nothing and says what to change): a config that saves a sudo password and has a post-connect command (the session helper answers no sudo prompt there; the usual SSH path types the saved password); a config in a container; a Claude Code tab or a Codex session with a post-connect command when the machine's SSH shell is Git Bash, or, when it is cmd.exe, one whose command holds %, rem, if, for, a label or more than one line, or leaves a quote or bracket open; a post-connect command that opens a shell or a session of its own (cmd /k, powershell -NoExit or Enter-PSSession, for example), since the session helper starts the assistant only after that command ends; and a machine whose record does not hold its SSH shell yet. Workaround: do what the line says. Remove the saved sudo password or the post-connect command; set the config's Runtime to On the host; write the cmd.exe command on one line, without % or those words, or remove it; make a command that opens a shell one that ends (a cd, or an environment set up), or remove it; set the machine's OpenSSH DefaultShell to cmd.exe or PowerShell; or press Check on the Machines page; then Restart the tab.
- Remote sessions through the session helper (preview): a sign-in name that holds an apostrophe, a backtick, & ( ) { or } cannot be reached through the session helper yet. The ssh on this computer (OpenSSH 9.6 and later, and the earlier builds with the same fix, the 9.5p2 that Windows ships among them) refuses such a name when it is named on its command line, as the app names it, so Add and Check say so before connecting. OpenSSH 10.6 and later on this computer also refuse a name with a backslash (DOMAIN\user) or a $. Workaround: rename that Windows account's sign-in name to one without those characters (its profile folder keeps its name, so a folder with an apostrophe in its name still works); for a domain account, write it as user@domain.
- Remote sessions through the session helper (preview): on a Windows machine you added, each account's folder holds a copy of your shared CLAUDE.md (the one in the .claude folder of your home folder there) and AGENTS.md (the one in the .codex folder there), brought up to date at each launch once the shared file changes. A change Claude Code or Codex makes to an account's copy stays with that account, and that copy is no longer brought up to date. Workaround: make the changes every account should share in those shared files themselves, the CLAUDE.md in the .claude folder and the AGENTS.md in the .codex folder of your home folder there, not through an account's session.
- Remote sessions through the session helper (preview): on a Windows machine you added, a project's own hooks are added to a session only when the project's folder is one your account alone can write. A project in a folder made directly under a drive's root folder usually lets every signed-in user write it, so its hooks are left out, and a project on a network share is not read for them at all. Workaround: keep the project in a folder under your profile folder on that machine.
- Remote sessions through the session helper (preview): on a Windows machine you added, a step the app runs there that is ended from outside (its connection dropped, or the process stopped on the machine) can leave a small working folder behind in the app's aicc folder there; no Check removes those yet. They hold no password. Workaround: Remove the machine on the Machines page and Add it again, which clears the app's folder there (Remove signs that machine's accounts out first, so sign them in again after).
- Remote sessions through the session helper (preview): a Linux distribution of WSL that runs an SSH server of its own is added as a Linux machine, and its sessions last only while Windows keeps that distribution running; when Windows stops it, its sessions end with it, SSH Persistent tabs included. The card says so. Workaround: keep the distribution running while you work there, and restart a tab whose session ended.
- Remote sessions through the session helper (preview): every command the app sends to a Windows machine is one encoded Windows PowerShell script. Security software there that flags or blocks encoded PowerShell commands has not been tried, and could stop Add, Check or a tab's start. Workaround: allow the app's commands on that machine in that software, or turn the preview off, so tabs to that machine take the usual SSH path.
- Remote sessions through the session helper (preview): from the app on a Mac, reaching a machine on your local network needs macOS's Local Network permission for the app, which macOS asks for the first time; this has not been tried yet. Workaround: if Add or Check cannot reach a machine on your network that ssh in Terminal reaches, turn the app on in System Settings, Privacy and Security, Local Network, then press Check.
- An SSH Persistent session on the usual SSH path to a Linux or Mac host whose home folder's path holds a space (an account from a directory service, for example) runs without tmux persistence unless tmux is installed outside your home folder there. When tmux is not installed, the app puts its own copy of tmux in your home folder on the host, and it cannot use a tmux from a folder whose path holds a space, so the session runs like an SSH session that is not persistent: its tab says persistent session unavailable, when the link drops it ends, and starting it again picks the conversation up with --continue. Workaround: install tmux from the host's own packages (for example sudo apt install tmux), or add the machine on the Machines page with Remote sessions through the session helper on, so its tabs run through the session helper, then start the session again.

The attention entry replaces "Windows remote hosts do not raise the attention indicator in this
release. Workaround: keep the session visible, or check it now and then." Planning numbers
(#448 for the Local Network permission, #541 for the apostrophe login) are kept out of the user
text, as the beta.29 cut kept them; ADR-030 names #541.

### The scope statement, verbatim (the entry's two scope warnings, changelog.ts:50-51)

- Where the remote sessions preview was tried for this beta. The app's tests ran the built app, from its build folder, on GitHub's own runners, each reaching itself over SSH and signing in by key and by a saved password: a Linux x64 computer, a Mac with Apple silicon (its saved password read back from a keychain of the test's own), and a Windows Server 2025 x64 computer (there with cmd.exe as its SSH shell, signed in as an account whose name has a space, which the usual SSH path signed in as too). The app's own remote code, run without its window, reached a Linux arm64 machine, an Intel Mac, the Windows Server 2025 x64 machine under cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash as its SSH shell, and a Windows 11 Arm64 machine under cmd.exe and Windows PowerShell, there also once from the x64 build of Node. Sign-in names with an accented letter and with a space, profile folders with an accented letter and with an apostrophe, and an administrator account were tried on the Windows Server 2025 x64 machine only. Real Claude Code took a turn through the session helper on the Linux x64 computer, the Linux arm64 machine, the Mac with Apple silicon and both Windows machines (there with cmd.exe as the SSH shell), also with Git for Windows hidden on the x64 one. Real Codex started through the session helper on both Windows machines and showed its own sign-in screen there.
- Not tried by the app's tests, so not yet known to work: two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine); adding a Windows machine from a session config saved in the app, which cannot yet mark its machine as Windows (the tests marked theirs by hand, so the question Add asks again once it finds Windows ran only in unit tests); a domain account, written DOMAIN\user or user@domain; signing in to Claude Code or Codex with a real account, on any machine; the installed app, so neither the signed app's own key for saved passwords on Windows nor its Keychain item on a Mac; Windows 10, and Windows 11 on x64; a real Windows on Arm PC, and the app on Windows on Arm reaching another machine; a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission (the tests reach their own computer, which needs none); WSL as a Windows machine's SSH shell; the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection (the lines it types there were run in real shells on the test computers); security software that flags encoded PowerShell commands; Codex's hooks running on a Windows machine, where no Codex account was signed in; the app's window with a PowerShell as a Windows machine's SSH shell; and image paste, Snap and account sign-in on a Windows machine over SSH, whose PowerShell ran only on the test computers themselves.

### WP1 legacy gate, before and after

`tests/wp1/legacy-codex-gate.test.ts` and `tests/wp1/traceability.test.ts`, through the host's
safe runner: 46 passed of 46 at the resumed tip (d2490f8fd), at the build's last commit
(a466215a0), at the fix round's first run (a466215a0) and after its last commit. The manifest
and the ledger are not touched; no file the gate did not match before names the second CLI
now, and beta30-release-copy.test.ts names it nowhere.

### Pins and mutants

Build: each pin family was proved red under its own mutant on the final text, the source
restored byte for byte after each. Fix round: each commit's sources were put back to the
commit before it, with its new pins in place: 62705306d 4 tests red, 515993a25 6, ac614f5a1 4,
276bee537 3, 4d9a5a6a5 3 (beta30-release-copy.test.ts and remote-logind-surfaces.test.ts);
every source restored byte for byte (cmp).

### ADR-009

Text only: the changelog, the Feature Guide, tips, tour cards, a comment in GuidedTour.tsx,
README, the user guide, two ADRs and the protocol doc, with tests that read them. No IPC,
preload, MCP, PTY argv, credential, updater or webPreferences code, and no file in the SSH
statusline blast radius (the known issue at app-knowledge.ts:285 cites three of them, read
only), so neither the adversarial pass nor the live SSH matrix applies.

### Open points

1. Screenshots, for the owner: `src/renderer/assets/training/step-machines.jpg` shows the
   Machines page before the Accounts move and with no Windows machine card; README's
   screenshots predate the Windows machine card. None was changed.
2. Lane L8 part 2's L8.1 and L8.3 are proved by real PowerShell on CI only, never over SSH,
   while the code ships them; whether that holds under plan section 12 is the orchestrator's
   call.
3. The user name rule as L5 first built it (C14's ASCII pattern) was superseded by part 2f's
   shared rule; helper-protocol.md section 2 strikes the old pattern rather than deleting it.
4. For the orchestrator (fix round, MAJOR 1): the session dialog has no Remote OS control, so
   a config made in the app names no system. The dialog and the door then refuse a drive path
   and a backslash on a Windows machine, Add asks the sh question first, and the usual SSH
   path's Windows setup (ssh-shim.ts:1587 and pty-manager.ts:3761, keyed on `remoteOs`) is not
   selected. Every live check marked its configs by hand, so that path is unit tested only.
   Also: hostAccounts.ts:236 (`signInConfigFor`) leaves out a config marked Windows, so a
   control that sets the field would also stop the card's sign-in from using that config. A
   product fix is a UI control (it needs a mockup) or the rule taken from the machine record;
   neither is this text-only lane's. The build's open point 4 (part 2e's findings resolved,
   so a drive path works) was wrong for a dialog-made config.
5. The second CLI's hooks on a Windows machine have not been seen running (no account on the
   runner); the changelog (:51, :66, :68) says so.
6. The tmux known issue (app-knowledge.ts:285) rests on reading the code (fix round, finding
   6). Its fix is in the SSH statusline blast radius (ssh-tmux-push.ts, ssh-shim.ts) and needs
   an owning lane.
7. The CI run for this lane's tip is in the lane's report, not here: a fragment cannot name its
   own tip's run.
