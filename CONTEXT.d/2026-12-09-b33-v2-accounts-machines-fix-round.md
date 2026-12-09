## 2026-12-09 -- beta.33 lane V2, the review fix round

The fix round of lane V2 (branch fix/b33-v2-accounts-machines, base fb8685b05), after an
independent review of the lane found 1 MAJOR, 5 MINOR and 6 NIT findings. Each is fixed on top of
the lane's commits, or recorded where the fix is a record. The lane's own fragment,
2026-12-09-b33-v2-accounts-machines-polish.md, is corrected to match.

### By finding

- 1 (MAJOR), the band change reaches the status line: moving ragFor to 50 and 90 also moves the
  multi-account footer's dots, and the in-app Settings help and two tips still give the old 70%
  point. Those files are not this lane's, so the lane fragment's "What changed" now names the
  footer, and its sweep list names every text found: SettingsPage.tsx:1143, tips-library.ts:1492
  and :1606, app-knowledge.ts:71 and :187, and README.md:77 (the last was missed by the review
  too), each with the words it should have.
- 2, End asked twice: a tab whose own close opens the End or Leave running question (an SSH tab
  kept by tmux, or by the session helper and on no kept list) is now ended there through that
  question's own End (sshCloseStore endRemoteAndClose) after the row's one question, as a
  helper-held row is; any other tab still closes as its own close does. A helper's tab its machine
  did not end is kept as left running (offered again) and the toast says No answer, never
  "ended".
- 3, the usage history read: removed from useAccountSessions, the page data, the ledger line and
  historyKeyOf. The page no longer reads it on open nor every minute on screen, nor re-renders for
  it. The bridge's usageHistory channel and the preload stay: renderer only.
- 4, motion under reduced motion: the pie, the card's words, the card head and the Add panel's
  Fill from config and sign-in parts ease on var(--m) var(--m-ease), which styles.css sets to 0 ms
  under reduced motion, as the hover lift does. The pie's comment is corrected.
- 5, one time style: the Accounts page's reset tooltips use the Services overlay's clockText,
  "Resets Tomorrow 08:50", as the Machines page does.
- 6, the e2e never ran: this round's last dispatch keeps the build's inputs (windows_tests), so
  the snap e2e job, the only one that runs tests/e2e/accounts-page.spec.ts, did not run. It is
  named in the lane fragment as a GATE the beta.33 aggregate must pass (a `snap_e2e` dispatch)
  before the cut.
- 7, the stranded comment: back above noFigure.
- 8, USED_UNIT: removed; nothing used it (the Switch Account list included).
- 9, Cancel's border: the approved mockup v3 draws Cancel as `.gb`, a filled button with no border,
  and plan D4 says the mockup wins over the brief's words, so the border is gone. Cancel also takes
  `.gb:hover`.
- 10, Fill from config's hover: the mockup's `.tb:hover` while its list is closed; open, it keeps
  its open shade.
- 11, the bar's 88 px label track against the mockup's 72 px: recorded in the lane fragment's Open
  list, with its reason.
- 12, the weekly order's memo: `active` is one of its inputs, so coming to the front works the
  order out again from the Accounts page's figures whatever main's read gives; behind, nothing is
  worked out and the last order stands.

Each new test was run red without its fix before it went in; the parts the red run did not isolate
(the No answer toast, each half of the End test, the hover kept while open, Cancel's hover) were
each mutated and each mutant failed a test.

No IPC, preload or main-process file changed; MachinesPage now calls an existing renderer End path
(sshCloseStore endRemoteAndClose), which is not on the ADR-009 path table, so no adversarial pass
applies. Nothing in the SSH statusline blast radius changed.
