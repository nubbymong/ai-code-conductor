## 2026-12-02 -- beta.26: review fix round for sudo and containers through the session helper (planning #488)

The independent review of fix/b26-remote-shapes (planning #488) found one MAJOR, three MINOR
and three NIT findings. All are fixed on this branch, each in its own commit naming planning
#488. Its "also fix first" item (#487: the spawn-site inventory's reason for
`remote-machines-handlers.ts` execFile) was already done in ccc894567.

- **MAJOR: a saved sudo password the helper could not give.** The helper answers only a sudo the
  post-connect command calls by that name (SUDO_STEP's function); the usual SSH path types the
  saved password at the first sudo prompt after the command, whatever ran it. So a config with a
  saved sudo password whose command runs `./bring-up.sh` (or `/usr/bin/sudo`, `env X=1 sudo`, a
  Makefile) asked for the password it saves once the switch was on. `callsSudoByName`
  (post-connect-shape.ts) reads whether any simple command's first word, past assignments and
  reserved words, is `sudo`; the route keeps such a config on the usual path
  (`ROUTE_WHY.sudoNotByName`), reading the whole text the tab runs (`helperPostConnect`: its
  command, then a Terminal only tab's container entry, never a partner's). A Codex tab and a kept
  tab have no usual path and go through the helper all the same. A sign-in tab never runs the
  config's command, so its route no longer reads it (before, a borrowed config with su or a tmux
  attach stopped the sign-in too).
- **MINOR: the user-facing text still described the routing before #488.** The Settings switch
  text (paragraphs 1, 3 and 4) and How remote tabs work (points 2 and 6) now say: a sudo called by
  name is answered once, a sudo after that asks in the terminal, a config whose command calls none
  that way keeps the usual path, a Terminal only tab in a container goes through, and only a
  Claude Code or Codex session in a container is not through the helper yet. The Feature Guide,
  the known issue (narrowed), the tip (a Codex config in a container does not start) and the user
  guide say the same; tests/unit/shared/remote-sudo-surfaces.test.ts pins it.
- **MINOR: the reviewer's mutant M2 survived.** A Terminal only tab whose Runtime needs sudo, with
  no command of its own, depends on the sudo answer being made for the whole text it runs.
  `plainTerminalLaunchOf` (index.ts) now makes a plain terminal's launch in one place; the tab and
  the live check both use it, and a route test drives that shape through the real spawn.
- **MINOR: an ask the app declines ended sudo's try.** The asker now asks in the terminal, as an
  askpass on a terminal does (`tty::ask` in helper/src/sudo.rs: `/dev/tty`, only from its
  foreground process group, echo off, the terminal put back on every way out, a signal raised
  again after), so a wrong saved password or a second sudo is typed in the tab as on the usual
  path. With no terminal it exits 1 as before. The live check types the right password after a
  wrong saved one, and after `sudo -k`.
- **NITs:** `postCommandShell` names a container entry too; only the tab's own connection acks
  `sudo` (an end's link from a driver with its answer still to give acks none: the reviewer's
  M4, now red); after a Terminal only tab's container entry, one neutral line,
  `[Back on the machine, outside the container.]` (`CONTAINER_LEFT`).

No cargo on the build machine: CI's Helper job is the first compile and run of the Rust change.
The ADR-009 pass for these files is deferred to pre-stable with the rest of #488 (planning #320).
