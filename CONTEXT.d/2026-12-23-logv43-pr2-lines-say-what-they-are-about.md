## 2026-12-23 -- LOGV43 PR 2: every line says what it is about, and the app log is the one record

Part of #849. ADR-070.

- Every line of app.log ends with what it is about (machine, config, start,
  session, account) and the feature that wrote it, read where the line is made
  from its words, the work it is written in and the session directory. No log
  call passes them. A line names an account and a machine by their names, never
  by an address.
- What the services, the helpers and the terminal check kept in lists of their
  own is written to the log, one line an event; a change of a service's state is
  the one [services] line.
- The Services page's PTY integrity, Session Watchdog and Event log blocks and
  Show log go, with what fed them. Freezes today, This week and the sidebar's
  sleep mark stay.
- The specs that read a log line to its end take its fields off first
  (tests/e2e/helpers/log-line.ts).

ADR-009 note. Touches the tools server and the IPC wrap (each handler runs
inside a scope that changes nothing it is given or answers), the pty:spawn
handler, the end of a run (pty-manager.ts, sessions/process-gone.ts; no argument
of a start). No channel is added or opened wider. What to try: make a line name
the wrong tab, account or machine (two tabs, two runs, a restart on another
account, a tab closed while a run ends), and get an address into a field or past
the names into a line.

Left for PR 3: the reading once a minute, the marks and the helper's lines, and
the hourly records go.
