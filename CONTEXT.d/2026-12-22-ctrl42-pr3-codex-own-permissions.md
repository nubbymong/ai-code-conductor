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
- Measured on the real Codex in CI: from 0.160.0 (read at 0.179.0) a
  conversation resumed with no flag keeps its approval setting, its reviewer
  and full access, and takes its workspace or read-only sandbox from
  config.toml again, so a config.toml with full access gives full access.
  0.153.4 and 0.155.1 take all three from config.toml. That is what Default
  means: Codex decides, and the app adds nothing.
- Leaving Unrestricted: the app takes back the full access it gave. A tab's
  record holds one yes or no, written before a start on Unrestricted is
  issued and never set back while the tab lives; a start on Default asks
  Standard for the conversation it resumes when it is yes, or when the start is
  from the list of conversations. A tab an earlier version saved is a yes when
  it is saved on Unrestricted. The rule is one function of the Codex renderer
  package (conversationRights), called once before the start.
- The yes follows the conversation. A card of a tab left on a machine is
  written with it, and the tab made from the card starts with it; a tab made
  from a card or by Re-attach with no saved yes or no starts with a yes. A pick
  of a conversation that may have had full access leaves a yes, whatever the
  tab starts on: on this computer the list's mark of the pick says so, on
  another machine every pick on Default does. Resume on the Transcripts page is
  a pick too: main reads the conversation at the press with the list's own
  reading, and the tab keeps what was read (that page offers no resume for a
  conversation of another machine).
- The resume list of this computer adds the words only where the picked
  conversation's last turn (or a settings change after it) does not plainly
  show a sandbox. Known limit: on another machine the list is Codex's own and
  the words go before the pick, so every conversation picked there on Default
  starts as Standard; ending that needs the session helper to read the record.
- A session of the app runs Codex embedded: where nothing else of the app's
  does it, --no-daemon, from 0.156.0.
- A session kept for its tab keeps the preset it was started with (now saved
  with the tab).
- The conformance job reads the real Codex's record for these launch lines
  (tests/integration/codex-rights-conformance.ts). A folder with no decision is
  two cases, with and without a project marker: without one 0.179.0 asks
  nothing and gives granular approvals, the older two ask.
- Not in this PR: 0.179.0 asks "Folder access / Open restricted" at every start
  in a folder that was said no to, and the card has to say Needs you for it
  (goes with #861); the strip is to show a granular approval as Custom (PR 2).
- ADR-009 note: this changes Codex's launch arguments here and on a machine
  (two flags left out for one choice, one entry added on Windows, one that says
  who answers, --no-daemon on some launches, a set of tool approvals removed),
  what a start that leaves Unrestricted is given, what the resume list reads (the
  end of the picked rollout file; main reads the same at a press of Resume on
  the Transcripts page) and the list a restored session is held to. No new IPC
  channel; one new optional field on a start's request (resumePermissions, one
  accepted value, dropped by the sanitizer otherwise), two on the saved tab
  record, and one each on a left-running card, the pick file's mark, the
  Transcripts resume target and the status update (main's own, dropped from
  every payload). No adversarial pass in this lane: it is held to the one round
  before stable. No live SSH matrix (it is retired;
  pty-manager.ts changes one type line).
- Surfaces: What's New, the Feature Guide, README and the User Guide changed.
  Tips, the guided tour and the Feature Guide cards need nothing: no new page
  or panel.
- Left for the other PRs of CTRL42: PR 1 (what is typed into a working
  session), PR 2 (the mode shown and changed in the session; where it records
  that no sandbox was shown as Default was picked, it sets the tab's yes), PR 4
  (one way of typing).
