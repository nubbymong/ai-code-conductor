## 2026-12-11 -- beta.34 lane ND, review round 1 fixes

An independent review of lane ND (branch feat/b34-approved-ux-gaps; the lane's own fragment is
2026-12-10-b34-approved-ux-gaps.md) found one MAJOR, four MINORs and six NITs. All are fixed in
new commits on top, or recorded below where the fix is a record.

### Fixed

- MAJOR, the close dialog for a remote tab: the pick stayed after the question went. End session
  picked, then Cancel or Escape, then the same tab closed again opened with the red End session
  picked and focused. The pick now belongs to the question it was made on and is dropped when
  the question goes; every question opens on Leave running with Close tab focused. A regression
  test covers Cancel, Escape and a new question while one is up.
- The start confirm's dead switch path: its switch selector and reply branch, the store's
  requestChoice and switchAccount, the offerSwitch and resumesConversation fields,
  TerminalView's branch that moved the session and its saved config, and the helpers only that
  branch used (switchAccountOptions, switchTarget, configRepointPatch). This touches files
  outside the lane's first list (TerminalView.tsx, launchAckStore.ts, launchAccount.ts and
  their tests); it is one commit, so it can be reverted alone. The provider-name ratchet then
  asked for launchAccount.ts's ceiling to follow its count down (rederivations 2 to 1, total 87
  to 86, in tests/wp1/provider-name-ceilings.json and the ratchet test): a second commit, to be
  reverted with it.
- The More menu's open state is read from the confirm's own More button (a ref), not from a
  document-wide query on a test id.
- The Feature Guide ask has no counter (it was always 1; a new ask is a new object).
- The MCP server row's reason reads Did not start when a failed start has no words of its own
  (it read "null" or "[object Object]").
- The Other machines test now checks the unreadable list too, as its title says.
- The Services panel has one handler for Restart and Relaunch; the where-chip helpers moved
  from KeepRunningDialog.tsx to utils/tabWhere.ts, so the ui/ dialog parts do not import from a
  feature component.
- The planning #320 list in the lane fragment now names the launch confirm rework and the
  removed switch answer.

### For the owner's beta feedback

- The hooks gateway's fallback row is not drawn exactly as the approved Services v3 mockup: it
  reads "Exited N times" with no action, where the mockup has "Exited 3 times in a minute" and
  Restart. The supervisor's restart budget is 5 restarts, given back after 5 minutes up, not a
  one-minute window, so "in a minute" would be false; and the supervisor refuses a restart in
  fallback (going back to its own process while the app runs is deferred, supervisor spec
  section 7), so a Restart there could only fail.
- A saved config on the earlier home-folder sign-in is no longer moved off it at launch. The old
  confirm's in-place picker moved the session and the saved config together (owner-agreed
  2026-10-11). Now Use another account opens Switch Account for the tab, which moves the tab;
  the saved config keeps the account it names, so it asks again at its next start until the
  config is changed. The Feature Guide and the user guide already say so ("A saved config keeps
  the account it names until you change it").
- The copy edits beyond the named files (the replace page for that earlier sign-in, the user
  guide bullet, the hide tip) stay: their old words described the removed picker.

### Process

- Commit e2e406f13's subject starts with a capital and fails commitlint subject-case (husky is
  not installed in this track). CI lints only the PR title; the aggregate squash title must be
  lower case. Every commit of this round was linted and committed in one chained command.
