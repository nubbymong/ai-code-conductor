## 2026-12-09 -- beta.33 lane V1, recheck fixes: a view that takes over a start, and the record made true

An independent Opus recheck of lane V1's review round (tip 33369d265) found one MINOR and
three NITs. All four fixed, new commits on top, base fb8685b05 unchanged. Premise: the MINOR was
a regression from the lane's own review fix (the Restarting end-signal gate), reproducible in a
unit test; the NITs are an inert-looking control, an overstated record and stale test words.

- MINOR, Restarting never ended for a view that mounted onto a start it did not issue. The
  review round's gate kept "this start has come back" in a per-view ref, set only by the spawn
  that view issued. A partner-terminal restart re-keys the main view (restartPartnerNow bumps
  createdAt) while the main PTY lives on, so the new view saw the session already spawned,
  issued no spawn, and its flag stayed false for good: every byte was set aside, the pane stayed
  at the restarting opacity, and the strip's Restart and the remote trigger stayed inert. The
  state is now the tab's record (stores/tabLinkStore.ts: noteStartIssued, isStartAwaited,
  noteOutputBeforeLanding, noteStartAnswered), keyed by pty id and the spawn token, so any view
  of the session reads the same answer. The issuing view's answer lands the start even after
  that view is gone (TerminalView's torn-down branch, guarded by isCurrentSpawn), and the grace
  timer lives in the store, so a view that took over a start still on its way gets the same
  grace the issuing view would have. A start that started nothing, and one whose spawn threw
  while its view was gone, are answered too, with no grace. Only the latest issued start counts
  (an answer of one a Restart replaced is ignored by its token); a tab going live drops the
  awaited start and its grace; markRestarting and a new start cancel a grace still running for
  the previous start. The ptyTracker was left alone on purpose: about 20 test files mock it while
  rendering TerminalView, and the tab-link store is the one both already read.
- NIT, the update offer on a remote tab (RemoteRestartControl) stayed drawn as a live brand
  button while the tab restarts, though its press is refused. It is not drawn then (a state and
  no sentence: nothing new is said), and is back, with the notice still on screen, once the tab
  is.
- NIT, this lane's fragment (2026-12-09-b33-v1-reattach-lamps.md) said the end-signal fix was
  complete. Reworded: only output that arrives before the start lands is set aside; a new
  PTY's first frame after landing still ends Restarting before the CLI draws (the usual local
  Windows case). Two open points added to it (a first frame after landing, which is L15's
  end-signal decision; EARLY_OUTPUT_GRACE_MS = 1500 as a judgement value), and a line on the
  offer corrected.
- NIT, two tests (codex-switch-account.test.tsx, host-codex-accounts.test.tsx) still named the
  strip's account popup and switchItemHint, both removed with 214285be4. They now name the
  session menu and the dialog list and read item.detail and item.state.

Proof (local, this tip's code): typecheck exit 0 (tsbuildinfo deleted first); the repo guards
and every test that imports or reads a changed file, with the lane's touched tests (448 files
run, 64 host-quarantined files left to CI), all green; the WP1 legacy gate green first and last.
New tests: a view mounted onto a running start ends Restarting on its first output; a view
that takes over a start still on its way holds output until it comes back, then ends on the
next, or settles a grace after; a start that started nothing is awaited no more; the store's
start record (latest token only, grace only after early output, a live tab and a new Restart
cancel it); the offer is not drawn while the tab restarts. The four view tests are red on the
previous code, and each new rule is red under its mutant: 14 mutants (scripted, one at a time,
file restored after each), all red: the awaited-start read, the issuing view's answer (live and
torn-down), the token match, the started flag, the early-output flag, the live tab's drop, both
grace cancels, the start's issue, the listener's gate, and the offer's hide.

No IPC, preload, main or other ADR-009 path is touched: no ADR-009 note for #320. No change to
the SSH statusline blast radius. CI: one dispatch on the final tip, windows_tests and snap_e2e
both true, reported with the lane; no job re-run.

Open points:

- The first run of the re-attaching shots in tests/e2e/sidebar-refresh.spec.ts is this lane's
  snap_e2e dispatch; their result is reported with the lane.
- A first frame after the start landed still ends Restarting (see open point a in the lane's
  first fragment): L15's decision.
