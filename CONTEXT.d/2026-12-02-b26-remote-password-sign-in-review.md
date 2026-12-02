## 2026-12-02 -- planning #487 review fixes: key sign-in kept, passphrases and typed passwords asked, short askpass path

The review of the password sign-in work (planning #487) found a regression and an
unbuilt half; both are fixed on this branch.

- Regression (key configs): the askpass server read the saved password per machine
  and refused the whole ssh before it started whenever any config for that machine
  kept a password the app could not use now (an app folder name outside ASCII, an
  ssh older than 8.4, configs with different passwords, one unreadable or too long,
  one refused this run). A key config to the same machine then started nothing, and
  a key config's Add lost accept-new. Now such an ssh signs in by key exactly as
  before and the reason is only the note a Permission denied shows; an Add's first
  connection takes a saved password only from the config it is from.
- Built: a key's passphrase and a password no config keeps are asked in an app
  dialog, only for an ssh the user started (Add, Check, a tab opened or
  re-attached), shared by ssh asking at once, held for the run on Keep (and,
  since the recheck below, for the rest of what the user started) and dropped
  when refused. Automatic steps ask nothing and say sign-in is needed.
- Built: an app folder whose name has a letter outside ASCII is given to ssh by its
  8.3 short name (cmd.exe, looked up once); password sign-in stays off only where
  there is no plain short name.
- Live: the CI password check now also runs the typed password and a passphrase key
  (the job makes it); its header and the job comment give the real reason an SSH
  Persistent re-attach and a Claude Code tab are not run over the password sshd.
- Decision still open (owner): the ASCII-path askpass route instead of the
  in-process SSH library (ADR-030, the P2 result's as-built note).
- Not built: keyboard-interactive and one-time-code hosts. A machine reached
  through a jump host signs in by key as before.
- Recheck (an independent Opus pass) fixes: one answer now serves every ssh of
  what the user started (an Add, a Check, a tab's start) for the rest of its
  asking window, so one press asks once; Keep still holds it for the run, and a
  refusal drops it. An ssh whose askpass answers only what the user types or
  holds keeps the sign-in methods the user's own ssh configuration names and
  turns off only keyboard-interactive. A queued dialog question now goes at its
  wait from when it arrived. The preload's two sign-in channels are pinned, and
  the tab and sign-in-tab asking windows are pinned by mutant-checked tests.
- Rust: helper/src/askpass.rs waits 120 s now; no cargo on the authoring PC, so
  CI's Helper job is its first compile.
- ADR-009: the change touches IPC and preload and the askpass path; its
  adversarial pass is deferred to the pre-stable round (planning #320), which
  lists the files the recheck fixes touched.
