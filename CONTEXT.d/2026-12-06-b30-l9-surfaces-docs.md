## 2026-12-06 -- beta.30 lane L9: surfaces, docs and the release copy (items A to I)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas, every section 13 default standing. Lane L9 owns the long user-facing texts, the
changelog, README and the ADRs (plan section 8). It was interrupted by a planned restart after
two commits (fad5398f9, the entry and the version; d2490f8fd, gap G11's texts) and relaunched
fresh: both were read line by line against the items and the lane fragments, kept (never
rewritten or force-pushed), and what was wrong or missing was fixed in new commits.

### What changed, by item

- A. WP1 legacy gate first and last: 46 of 46 at the resumed tip and at the end (below).
- B. The 2.1.3-beta.30 entry (fad5398f9, completed in f2755e80a): the version set by hand in
  package.json and the lockfile's two fields, as the beta.29 cut did; plan section 5's scope
  statement in full (verbatim below). f2755e80a adds what the late fragments proved or changed:
  the Linux and Mac legs' saved-password sign-ins (part 2a, part 2c's keychain read), the usual
  SSH path's sign-in as the space-name account (part 2g, E9), the usual path to POSIX with a
  space or apostrophe folder not tried over a real connection (part 2g), the usual path taking
  a space in a name (part 2f), and `~bob/x` now a folder named `~bob` on the usual path (part
  2g). CHANGELOG.md regenerated with `npm run changelog`.
- C. Gap G11's texts (d2490f8fd), then fixed in e7fc7e957 (a Codex-only filter pin left on the
  old words), c77543849 (a saved password on a Mac is proved now: lane L7 parts 2a and 2c; the
  saved sudo password caveat stays), 8434f323b (the Feature Guide's remote paragraph no longer
  opens "On Windows, a preview"; the Windows folder rule names digits, both slashes and
  . _ - ~; the os-release sentence is a Linux machine's) and efe8b507b (the usual-path line,
  planning #531, in the Feature Guide in the tab's own words).
- D. Known issues (7a4a2d134), verbatim below; the attention issue narrowed to the usual SSH
  path, and a review on a Windows machine refused as on a Mac.
- E. Feature Guide cards and the tour (8434f323b): the Machines card lists Windows machines,
  says what Add asks and puts there and what the card shows; the Accounts row is not
  Windows-only; the Code review, Settings and Codex cards; the user guide gets a "A Windows
  machine." bullet. A tip for adding a Windows machine (ced871e47). beta30-release-copy.test.ts
  pins each; beta.29's and beta.25's pins changed only where superseded, each with a dated
  comment.
- F. README (c78c7c52f): the remote section, the Codex and Conductor MCP bullets, the
  downloads (one `AI-Code-Conductor-x.y.z.exe` for x64 and Arm64, the name release.yml writes),
  the Windows row (Windows 11 on Arm64, not tried on a real Windows on Arm PC) and the badge.
  No screenshot changed.
- G. ADR-030 (D10 as built, declared exception 2, "Windows hosts as built" and the S5
  sentences as the code has them), ADR-032's Windows-host row, helper-protocol.md section 2 (the
  shared user rule, the Windows exec status line) and section 15 (`conpty` and `line` as sent,
  `envBase` and `pathFirst`) (1cf509160).
- H. No AGENTS.md or CLAUDE.md change; no e-mail, address, personal path or account id added;
  nothing about an unfixed vulnerability.
- I. Codex starting on a Windows host, Windows names and folders with a space, accents or an
  apostrophe, drive-path remote folders with the refusal sentence, the login-name known issue,
  and the scope statement naming Codex's hooks on Windows and the packaged app's DPAPI key as
  not proved: in the changelog, the Feature Guide, README and the user guide.
- 6a8f65bc2: the new copy test names no second assistant (the gate's rule for a new file); its
  one Codex-card pin moved to beta25-release-copy.test.ts.

### Surface sweep, per feature

| Feature | Changelog | Feature Guide + Ask Conductor | Tips | Tour cards | README | User guide | ADR / protocol |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Remote preview from a Mac or Linux app (#491) | feature line, highlight | machines section, remote paragraph | six remote tips shown on every system | Settings, Machines, Code review | third preview "in the app on every system" | three lines that said Windows only | ADR-030 Windows paragraph |
| A Windows machine, x64 or Arm64 (#492, #530) | feature line, highlight | "A Windows machine" paragraph, card sentence | new tip.remote-add-windows | Machines card highlight, Accounts row | Machines bullet, card, kept or not kept | "A Windows machine." bullet | ADR-030 D10 + as built; protocol sections 2, 15 |
| Codex starts on a Windows machine | feature line | Codex sections (C) | none needed | Codex card | Codex bullet, requirements row | Codex preview paragraph (C) | ADR-030 exception 2 |
| Image paste and Snap on a Windows machine | in the Windows line | known issue and Windows paragraph (C) | none needed | Machines card | Windows sentence | none needed | ADR-032 Windows row |
| Attention indicator through the helper on Windows | none (C wording) | known issue narrowed to the usual path | tip.remote-attention (C) | none needed | line 41 | none needed | none |
| Account sign-in on a Windows machine (F19) | warning | known issue (L8), copy issue (D) | add-windows tip | Accounts row | accounts clause | Windows bullet | ADR-030 Windows paragraph |
| Names and folders (parts 2f, 2g) | names and folders lines | Windows folder rule, login-name issue | none needed | none needed | none needed | Windows bullet | protocol section 2 |
| Usual-path line (#531) | improvement line | remote paragraph (efe8b507b) | none needed | Machines card | none needed | none needed | ADR-030 S5 list |
| One Windows installer for x64 and Arm64 (L10) | feature line, highlight, go-back line | none needed (no in-app step) | none needed | none needed | downloads, Windows row, badge | none needed | none |
| Saved password on a Mac proved (L7 2a, 2c) | scope warning | machines section | two tips | Machines card | Machines bullet | sign-in bullet | none |
| Saved-password and console host fixes | two fix lines | none needed | none needed | none needed | none needed | none needed | none |

Tour: GuidedTour's whereSessionsRun was changed in d2490f8fd; no new page or panel needs a card.

### Known issues added, verbatim

- A Windows host on the usual SSH path (one that does not run through the session helper) does not raise the attention indicator in this release; a Claude Code tab through the session helper on a Windows machine you added does, through its hooks. Workaround: turn on Remote sessions through the session helper and add the machine on the Machines page, or keep the session visible, or check it now and then.
- Remote sessions through the session helper (preview): on a Windows machine you added, a few tabs keep the usual SSH path, and say why in one line above the terminal (a Codex session starts nothing and says what to change): a config that saves a sudo password and has a post-connect command (the session helper answers no sudo prompt there; the usual SSH path types the saved password); a config in a container; a Claude Code tab or a Codex session with a post-connect command when the machine's SSH shell is Git Bash, or, when it is cmd.exe, one whose command holds %, rem, if, for, a label or more than one line, or leaves a quote or bracket open; and a machine whose record does not hold its SSH shell yet. Workaround: do what the line says. Remove the saved sudo password or the post-connect command; set the config's Runtime to On the host; write the cmd.exe command on one line, without % or those words, or remove it; set the machine's OpenSSH DefaultShell to cmd.exe or PowerShell; or press Check on the Machines page; then Restart the tab.
- Remote sessions through the session helper (preview): a sign-in name that holds an apostrophe, a backtick, & ( ) { or } cannot be reached through the session helper yet. The ssh on this computer (OpenSSH 9.6 and later, and the earlier builds with the same fix, the 9.5p2 that Windows ships among them) refuses such a name when it is named on its command line, as the app names it, so Add and Check say so before connecting. OpenSSH 10.6 and later on this computer also refuse a name with a backslash (DOMAIN\user) or a $. Workaround: rename that Windows account's sign-in name to one without those characters (its profile folder keeps its name, so a folder with an apostrophe in its name still works); for a domain account, write it as user@domain.
- Remote sessions through the session helper (preview): on a Windows machine you added, each account's folder holds a copy of your CLAUDE.md and AGENTS.md from your home folder there, brought up to date at each launch once your own file changes. A change Claude Code or Codex makes to an account's copy stays with that account, and that copy is no longer brought up to date. Workaround: make the changes every account should share in your own file in your home folder there, not through an account's session.
- Remote sessions through the session helper (preview): on a Windows machine you added, a project's own hooks are added to a session only when the project's folder is one your account alone can write. A project in a folder made directly under a drive's root folder usually lets every signed-in user write it, so its hooks are left out, and a project on a network share is not read for them at all. Workaround: keep the project in a folder under your profile folder on that machine.
- Remote sessions through the session helper (preview): on a Windows machine you added, a step the app runs there that is ended from outside (its connection dropped, or the process stopped on the machine) can leave a small working folder behind in the app's aicc folder there; no Check removes those yet. They hold no password. Workaround: Remove the machine on the Machines page and Add it again, which clears the app's folder there (Remove signs that machine's accounts out first, so sign them in again after).
- Remote sessions through the session helper (preview): a Linux distribution of WSL that runs an SSH server of its own is added as a Linux machine, and its sessions last only while Windows keeps that distribution running; when Windows stops it, its sessions end with it, SSH Persistent tabs included. The card says so. Workaround: keep the distribution running while you work there, and restart a tab whose session ended.
- Remote sessions through the session helper (preview): every command the app sends to a Windows machine is one encoded Windows PowerShell script. Security software there that flags or blocks encoded PowerShell commands has not been tried, and could stop Add, Check or a tab's start. Workaround: allow the app's commands on that machine in that software, or turn the preview off, so tabs to that machine take the usual SSH path.
- Remote sessions through the session helper (preview): from the app on a Mac, reaching a machine on your local network needs macOS's Local Network permission for the app, which macOS asks for the first time; this has not been tried yet. Workaround: if Add or Check cannot reach a machine on your network that ssh in Terminal reaches, turn the app on in System Settings, Privacy and Security, Local Network, then press Check.
- (appended to the "Code review (preview): a review asked for from a Claude Code tab through the session helper" entry) So it is on a Windows machine you added, x86-64 or arm64.
The attention entry replaces "Windows remote hosts do not raise the attention indicator in this
release. Workaround: keep the session visible, or check it now and then." Planning numbers
(#448 for the Local Network permission, #541 for the apostrophe login) are kept out of the user
text, as the beta.29 cut kept them; ADR-030 names #541.

### The scope statement, verbatim (the entry's two scope warnings)

- Where the remote sessions preview was tried for this beta. The app's tests ran the built app, from its build folder, on GitHub's own runners, each reaching itself over SSH and signing in by key and by a saved password: a Linux x64 computer, a Mac with Apple silicon (its saved password read back from a keychain of the test's own), and a Windows Server 2025 x64 computer (there with cmd.exe as its SSH shell, signed in as an account whose name has a space, which the usual SSH path signed in as too). The app's own remote code, run without its window, reached a Linux arm64 machine, an Intel Mac, the Windows Server 2025 x64 machine under cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash as its SSH shell, and a Windows 11 Arm64 machine under cmd.exe and Windows PowerShell, there also once from the x64 build of Node. Sign-in names with an accented letter and with a space, profile folders with an accented letter and with an apostrophe, and an administrator account were tried on the Windows Server 2025 x64 machine only. Real Claude Code took a turn through the session helper on the Linux x64 computer, the Mac with Apple silicon and both Windows machines, also with Git for Windows hidden on the x64 one. Real Codex started through the session helper on both Windows machines and showed its own sign-in screen there.
- Not tried by the app's tests, so not yet known to work: two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine); a domain account, written DOMAIN\user or user@domain; signing in to Claude Code or Codex with a real account, on any machine; the installed app, so neither the signed app's own key for saved passwords on Windows nor its Keychain item on a Mac; Windows 10, and Windows 11 on x64; a real Windows on Arm PC, and the app on Windows on Arm reaching another machine; a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission (the tests reach their own computer, which needs none); WSL as a Windows machine's SSH shell; the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection (the lines it types there were run in real shells on the test computers); security software that flags encoded PowerShell commands; Codex's hooks running on a Windows machine, where no Codex account was signed in; the app's window with a PowerShell as a Windows machine's SSH shell; and image paste, Snap and account sign-in on a Windows machine over SSH, whose PowerShell ran only on the test computers themselves.
### WP1 legacy gate, before and after

`tests/wp1/legacy-codex-gate.test.ts` and `tests/wp1/traceability.test.ts`, through the host's
safe runner: 46 passed of 46 at the resumed tip (d2490f8fd) and 46 passed of 46 after the last
commit. The manifest and the ledger are not touched; no file the gate did not match before names
Codex now, and the new beta30-release-copy.test.ts names it nowhere.

### Pins and mutants

Each pin family was proved red under its own mutant on the final text, the source restored byte
for byte after each: the entry's scope, not-tried, names and folder lines; the Mac saved
password (a tip and the Feature Guide line); README's preview, attention and installer lines;
the Machines and Settings cards, the user guide's Windows bullet and the Feature Guide's remote
paragraph; five known issues; the new tip; ADR-030's sentences, ADR-032's row and the protocol's
status line; the moved Codex-card pin; the usual-path line. Each mutant turned one test red.

### ADR-009

Text only: the changelog, the Feature Guide, tips, tour cards, README, the user guide, two ADRs
and the protocol doc, with tests that read them. No IPC, preload, MCP, PTY argv, credential,
updater or webPreferences code, and no file in the SSH statusline blast radius, so neither the
adversarial pass nor the live SSH matrix applies.

### Open points

1. Screenshots, for the owner: `src/renderer/assets/training/step-machines.jpg` shows the
   Machines page before the Accounts move and with no Windows machine card; README's
   screenshots predate the Windows machine card. None was changed.
2. Lane L8 part 2's L8.1 and L8.3 are proved by real PowerShell on CI only, never over SSH,
   while the code ships them; whether that holds under plan section 12 is the orchestrator's
   call.
3. The user name rule as L5 first built it (C14's ASCII pattern) was superseded by part 2f's
   shared rule; helper-protocol.md section 2 strikes the old pattern rather than deleting it.
4. Part 2e's findings 1 and 2 (the spawn door refused a drive-path folder and a space in a
   name) were resolved by part 2f, so the user text says both work.
5. The CI run for this lane's tip is in the lane's report, not here: a fragment cannot name its
   own tip's run.
