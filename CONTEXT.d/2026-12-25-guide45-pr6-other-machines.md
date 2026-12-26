## 2026-12-25 -- GUIDE45: the walks of another machine and another account

**What landed.** Three walks of the Feature Guide: `machines` (your other
computers), `remote-sessions` (a session on one of them) and `switch-account`
(the Switch account list of 2.1.3-beta.44). The finished beta.44 was merged in
first, so the walks run on it.

The two machine walks run on a real Linux made on the runner before the app
starts (`scripts/guide-walks/before/`):

- it is a WSL 1 Linux with its own ssh server on the loopback, named in the
  runner's hosts file by a name reserved for examples, its account outside
  `/home`, and a key made in the run, put in the ssh folder of each walk's own
  home;
- the Linux image, node and the three packages of the ssh server are listed by
  address and SHA-256 (`linux-packages.json`), and every one is checked before
  anything runs;
- WSL 1 runs no logind and names itself in its kernel release, so the app
  would keep no session there and say they end with WSL; two small programs on
  the machine answer those two questions as a plain Ubuntu server does;
- it is made only on a GitHub-hosted Windows runner, told by more than one
  sign, and its Linux script refuses anywhere else at its first lines;
- the two sample assistants are `claude` and `codex` there; because the sample
  Claude Code does not run a status line command itself, a small loader runs
  the app's own one, so a session there shows its context and limits as one on
  this computer does.

`remote-sessions` closes the app while its session works and starts it again,
and opens a plain terminal on the machine, in the session’s place.

`switch-account` opens Accounts before its first step: the list shows a Codex
account’s week only once that page has read it. The sample Claude Code reports
the account of the home it is started with, so after the switch the strip shows
the new account’s own limits. No sample session runs on the second Codex
account, so its sample history says what its week has used, beside each token
count as the CLI writes it, and the list shows its share and hours.

**ADR-009 note.** New code runs on a hosted runner only: it downloads pinned
files, imports a Linux, writes the runner's hosts file and an ssh key, stops
the runner's own ssh server for the port, and starts processes. An attacker should try: a download that is not what the list
says; starting any of it on a person's own computer with the variables of a
runner set; a settings file on the Linux that names another program as its
status line; a walk's pictures showing the runner's own name or paths.

**Left for later pull requests.** The guide's page; accepting the packs into the
build; the other features' walks; the answers and the app's own knowledge.

## Other surfaces

- What is new: nothing yet. No screen a user sees has changed, so the
  2.1.3-beta.45 entry gains no line.
- App knowledge, tips, README: nothing is made untrue by this change.
