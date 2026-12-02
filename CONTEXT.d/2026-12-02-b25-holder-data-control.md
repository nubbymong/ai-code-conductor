## 2026-12-02 -- The holder serves Codex's clipboard read from a private data-control socket

aicc_planning#481, plan 2.1.3-beta.25 phase 5, helper half (ADR-032 R4). Probe PR2 passed on the
Rocky test host (Codex 0.157.1 binds `ext_data_control_manager_v1` when both managers are
offered; either alone works), so the holder now serves the picture a remote Codex session reads.

- **The contract.** A holder on Linux offers the capability `wayland`; a `term.launch` may then
  carry `wayland: true`. The holder binds `sessions/<sid>/wl` (the session folder and `sessions/`
  made and checked as `file.put` checks them, the socket 0600, peers checked by user id), serves
  it before the program starts, and adds `WAYLAND_DISPLAY` (the socket's absolute path) and
  `DBUS_SESSION_BUS_ADDRESS=unix:path=/dev/null` to the program's environment. `term.launched`
  says `wayland: ok`, or why there is no socket (`path-too-long`, `not-private`, `in-the-way`,
  `io`); the program starts either way, as the `xclip` stand-in "fails nothing". The socket goes at
  the session's end. One switch for the app side, as `clipStandIn` is for Claude Code.
- **A long home folder.** The session folder sits 84 bytes below the home folder and a socket's
  address holds 107, so a home folder of more than 23 bytes (a login of 18 characters or more, or
  a directory service's `user@corp.example.com` homes) would have had no socket. Then the socket
  is still made in the session folder (bound through the folder's descriptor under
  `/proc/self/fd`), and `WAYLAND_DISPLAY` names a short link to it, `/tmp/aicc-<uid>/wl-<sid>`, in
  the run folder the holder's own socket uses (checked and set back to 0700 first). Only a link
  that names the same socket is ever replaced or removed; the holder's clock makes it again if a
  cleaner of /tmp takes it (only in a run folder that is still the user's own, a real folder open
  to nobody else) and marks it as used every hour, as it does its own socket; it goes with the
  socket at the end. Codex's own connect through the link checks nothing of the folder; another
  user making the run folder first after a cleaner took it is recorded in the threat model, not
  guarded. `path-too-long` is now only for a session folder whose own name is
  over about 80 bytes, which no session id a holder takes can be.
- **What it serves.** `wl_seat` (v7, no capabilities), the ext manager (v1) and the zwlr manager
  (v2); no compositor. The selection is the session's current picture when it is a PNG (the
  `xclip` stand-in's reader and checks), as `image/png` alone; a JPEG or none is an empty
  selection. A copy (`set_selection`) is cancelled at once: nothing is taken from a client.
- **Bounds and refusals.** One client at a time (a second waits up to 2 s, then is closed unread:
  Codex's three connections per paste come one after another); 10 s idle, 60 s per connection;
  4096-byte messages, 256-byte strings, 64 objects, 4 held descriptors, 16 types per source;
  a picture written within 10 s, one at a time; every malformed request ends the connection with
  `wl_display.error`.
- **The D-Bus decision.** PR2 recorded Codex's start reaching the login's session bus and D-Bus
  starting desktop services (one left failed) on a host with no display. A helper tab's launch
  carries no bus address and no `XDG_RUNTIME_DIR`, yet a Rust D-Bus client falls back to
  `/run/user/<uid>/bus`. Taken: a bus address that parses and never answers, for that launch only.
  Not taken: a private `XDG_RUNTIME_DIR`, which a bus address exported by the login shell's files
  would get round, and which would move what the agent's commands find there (the user's systemd
  manager, rootless containers' run folder, agent sockets). Cost: no session bus for Codex and its
  commands in such a tab (no secret-service keyring, no D-Bus notifications). The commands Codex
  runs also inherit `WAYLAND_DISPLAY`: they find a display with no compositor (GUI toolkits,
  `xdg-open`, `pinentry` fail there; `wl-paste` reads the picture). While one of them holds a
  connection open it holds the one client's turn: each of Codex's connections in that time waits
  2 s and is then closed unread, so a paste then finds no picture (refused, not delayed). A quiet
  connection (`wl-paste --watch`) is closed after 10 s with no request; one that keeps sending
  requests is closed after 60 s. The app side can take `WAYLAND_DISPLAY` from Codex's commands
  alone (and give them the bus back) with Codex's `shell_environment_policy`; it decides that when
  it sends the field, and its paste route should expect a paste with no `[Image #N]` while a
  command holds the socket.
- **Proof.** `helper/tests/wayland.rs` (18 tests: the server alone with a wire-level client, and
  behind `hold --detach`, a home folder too deep for a socket's address, a busy client past its
  lifetime and a client that never reads its events among them) and unit tests in `wayland.rs`, `request.rs` and `serve.rs`, each red
  under its mutant; the whole helper suite green on the Rocky test host, glibc and static musl.
  A throwaway check there read a picture through the server with arboard 3.6.1 (the library Codex
  0.157.1 reads with): same pixels, 3 ms, no `XDG_RUNTIME_DIR`, no `DISPLAY`.
- **Not in this slice.** The app side (the launch field per session, Ctrl+V on the holder's screen,
  the tab's paste route) and a run with a real Codex through a holder
  (`tests/live/remote-paste.live.ts`); arm64 is proven by CI's arm64 Helper job.
