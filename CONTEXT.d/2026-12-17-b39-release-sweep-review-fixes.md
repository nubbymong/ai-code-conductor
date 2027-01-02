## 2026-12-17 -- Five findings of the review of the beta.39 surface sweep, fixed

An independent read of the swept texts against the code found five that were wrong or missing.
Each was checked against the code before it was changed.

### What changed

- Changelog, the After connecting line: a command that ends in a shell of your own user has the
  assistant start inside it, but not where the login shell is fish, csh or tcsh, and not on a
  Windows machine. There the tab starts nothing and says Opens a shell (`postCommandOpensOn`,
  `windowsCommandOpensShell`). The line now says so. `CHANGELOG.md` follows.
- Changelog, the config editor line: the Account row is drawn only for a harness form that has an
  account, which is Codex (`hasAccount`); Claude Code has none, Terminal never. Terminal has no
  Model and Effort menus either (`ROWS` in `places.ts`). The line says which tab has which.
- Feature Guide, the saved configs paragraph: it said a session on a machine ends when the
  connection drops unless Persistent is on. A tab that is not persistent is held with the away
  clock (`REMOTE_AWAY_SECS`, two minutes), so a link that comes back in time gets it back, as the
  guide says in three other places. The paragraph, the Session Configuration card and the Saved
  configs card of the guided tour (same sentence, pinned by its test) now say two minutes, then
  Persistent until you end it, and a machine that cannot keep sessions ends one when the
  connection drops either way.
- Feature Guide, a new known issue for a host with no helper build (FreeBSD or another BSD, a
  32-bit Arm Linux machine). Add refuses such a host and names what the build adds, so a config
  that names it says Needs helper, with Install. No helper build is what a machine already on the
  list says when this build holds no file for it. The sweep had removed the older entry about
  these hosts with nothing in its place.
- Feature Guide, the Under tmux known issue: a Restart whose End the machine did not answer starts
  the new session and leaves the old tmux session on the machine, with nothing in the app that
  lists it. The first LEG39 fragment recorded that open point; the guide now says it and how to
  end the session there.

### Open points

- The workaround in the new known issue (a Terminal only config on This computer whose Command is
  `ssh user@host`) was read in the code (`buildTerminalLaunchLine` types the Command into the
  local shell when the terminal opens) and has not been run in the app against a FreeBSD host.
- The sentence about a machine that cannot keep sessions points at the bar on the Machines page
  (SSH Persistent, Off under Connection), which is where the Check records it.
