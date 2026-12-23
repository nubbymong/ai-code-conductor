## 2026-12-23 -- What a user chooses for Codex lives in config.toml, PR 1 (#879, lane TOML43)

Why: from 0.179.0 Codex warns that `-c` is deprecated for the effort and the
approver a session's launch line gives, so tabs opened with a warning.

What changed (ADR-049, amendment of 23 Dec):

- A new conversation on this computer gets no effort key where `config.toml`
  already says the same, and no approver key either except on Standard,
  Read-only and Plan: the app always says itself who approves where Codex asks
  you. One reader, over the settings part's TOML reader; project files can only
  keep a key on. It reads only where a key could be left off.
- Background runs use `codex exec`'s own flags where the version has them, on
  another machine by that machine's version.
- The conformance run proves what the files give, with and without the keys,
  and fails a background run's warning.
- The rights cases turn Codex's plugin sync off in their test homes (each held
  about 8,600 files, and tidying them ran past its hook's time on Windows) and
  delete each home in a process of its own.

Left open: a session whose choice differs from the files keeps `-c` (no tab
file: a profile does not carry it safely); sessions where Codex asks the user
keep the approver key; a session on another machine is unchanged; saving a
choice as the default for all, and a screen for `config.toml`, are 2.1.4.
