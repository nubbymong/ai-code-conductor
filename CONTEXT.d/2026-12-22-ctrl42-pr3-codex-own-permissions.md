## 2026-12-22 -- A new Codex session follows Codex's own permissions (CTRL42 PR 3, #852)

- One list of permission choices (src/shared/types.ts), with Default and
  Approve for me added; the other copies import it.
- Default gives no --sandbox, --ask-for-approval or approvals_reviewer. Every
  named choice says who answers (-c approvals_reviewer). New configs start on
  Default; a saved one keeps what it says.
- The Windows sandbox entry now goes on every Windows launch, Unrestricted
  too, so a session changed back from full access has a sandbox to use.
- Only the three canvas reading tools are approved at the start, on every
  choice: an approval given at the start stays in force whatever the session is
  changed to, and Unrestricted needs none. codex/conductor-tools.ts had no
  other reader and went.
- Leaving Unrestricted: a resumed conversation can keep full access, so a
  tab saves what its last start was given, and a start on Default asks Standard
  for a conversation it resumes when that was Unrestricted or is not known,
  once. The rule is the Codex renderer package's (conversationRights); the view
  and the record ask it without a name check. A start that may only have
  attached to a running session (kept through an app update, or kept by its
  machine) does not clear an Unrestricted record. A tab whose machine keeps no
  session of its own yet is not counted as attaching.
- The conformance job reads the real Codex's record for these launch lines
  (tests/integration/codex-rights-conformance.ts).
- Measured on the real Codex in CI: 0.179.0 keeps a resumed conversation's
  approval setting and full access, and takes a Standard conversation's sandbox
  from config.toml, full access included, also at the start after one that
  left Unrestricted; 0.153.4 and 0.155.1 read config.toml again. 0.179.0 asks a
  folder that was said no to whether to open it restricted, and asks nothing
  in a folder with no decision and no project marker. The words claim only
  this.
- Open: those 0.179.0 results differ from what the change was planned on, so
  the cases that expect the planned ones are left as they are and are red on
  that version until decided.
- ADR-009 note: this changes Codex's launch arguments here and on a machine
  (two flags left out for one choice, one entry added on Windows, one that says
  who answers, a set of tool approvals removed), what a start that leaves
  Unrestricted is given, and the list a restored session is held to. No new IPC
  channel; one new optional field on a start's request (resumePermissions, one
  accepted value, dropped by the sanitizer otherwise). No adversarial pass in
  this lane: it is held to the one round before stable. No live SSH matrix (it
  is retired; pty-manager.ts changes one type line).
- Surfaces: What's New, the Feature Guide, README and the User Guide changed.
  Tips, the guided tour and the Feature Guide cards need nothing: no new page
  or panel.
- Left for the other PRs of CTRL42: PR 1 (what is typed into a working
  session), PR 2 (the mode shown and changed in the session, which also asks
  Standard when the record showed no sandbox as Default was picked, by setting
  the saved mode to unrestricted), PR 4 (one way of typing).
