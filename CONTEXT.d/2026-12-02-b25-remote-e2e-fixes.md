## 2026-12-02 -- beta.25 remote helper e2e: End removes its own folder again, and the Codex paste step answers the hooks review

The first remote helper e2e dispatch on the beta.25 aggregate (the job had not run since beta.21)
failed four cases. Two causes.

- **End left its session's folder (a product gap #475 exposed).** Two device cases (a kept session
  ended by End; a kept session whose holder's tree was killed, then End) waited for the session's
  folder to go and it stayed. Each run's log had End's `unsession` refused `held`: the holder's
  record was still in the store. A holder answers `term.end` before it drops its record
  (`helper/src/serve.rs` carry_out_end), so End's removal, a new ssh exec a moment later, can find
  it; and a holder killed on the host leaves its record until list mode drops it. Until beta.24
  the start-up list's removal (unnamed, on a connection the user did not start) took what End
  left, which hid both. aicc_planning#475 rightly stopped that, so the folder stayed until the
  next Check. The tests' contract is the product's own (End: term.end, then its folder; a holder
  already gone counts as ended), so the product is fixed, not the tests: End's removal
  (`RemoteDriver.removeFolder` from `endKept`) now, on `held`, waits (250 ms, 1 s, 2 s), runs list
  mode (it drops a gone holder's record and keeps a live one's, as the start-up list's list mode
  always has) and asks again; a record still there after the three waits keeps today's line (the
  next Check removes it). Only End does this: a tab's own end does not know its holder ended (a
  quit does not wait for it), so it is as before. Nothing new is deleted: `unsession` still
  removes only that session's folder, and only once its holder has no record.
- **The Codex paste step met Codex's hooks review (test setup).** Step 5 of the paste e2e (first
  run in CI) timed out waiting for Codex 0.157.1's composer; the holder's screen showed Codex's own
  "Hooks need review / 6 hooks are new or changed". The run's CODEX_HOME is new to Codex, so this
  is that account's first session, and a user sees the same screen there and answers it once
  (Hello Codex: Trust all and continue). The app reads the screen as blocked and types nothing into
  it, which is right. The step now answers it as the user does (Down to "2. Trust all and continue",
  Enter, once, by the marked option, as probe P20 does on 0.157.1) and asserts what the user saw:
  the review of the app's six hooks, read as blocked, then the composer. Step 6's `busy` was the
  same screen. The second dispatch showed the next first-session screen: Codex's offer of a newer
  model than the tab's gpt-5.5 ("1. Try new model / 2. Use existing model"). The step answers it
  as probes P11 and b25-PR2 do on 0.157.1 (Use existing model, so the tab keeps the model the
  stricter ready check reads in the footer), from one table of first screens, each answered once.
- **The answer loop reads the live screen, and the offer reads as blocked (fix round).** Codex
  draws in an inline viewport, so an answered menu's last frame can stay above the live one; the
  loop took the topmost marked row and any title on screen, so a stale hooks frame above the offer
  could have made it press Enter on "Try new model". It now takes the live screen and its marked
  row from `liveFirstScreen` and `selectedRow` in `tests/e2e/helpers/codex-first-screens.ts` (the
  lowest title; the last marked row of that menu), which gained a `model` rule for the offer. The
  offer itself was read as no prompt, so a prompt sent while it was up was told Codex "was still
  working"; `BLOCKING_RE` now names its option rows, so the user is told Codex was showing a
  question of its own. Hello Codex and the Feature Guide say that Codex may also offer a newer
  model in an account's first session and to choose Use existing model, which keeps the model
  the session was set up with: on another machine the app reads Codex's ready prompt by that model, so
  Try new model leaves its prompt buttons and notes unable to reach the prompt until the first message
  (a known-issues entry says so).

Tests: `tests/unit/remote-helper/end-folder-held.test.ts` (End after `held`: a gone holder, a
holder that drops its record late, a record that stays, other refusals not retried; the three
`held` cases fail with End's single try), a tab's-end case in `session-folders-6.3.test.ts`; the
offer's rule and a stale hooks frame above it in `tests/wp1/mode-matrix.test.ts`, the offer's
screen in `codex-screen-p41.test.ts` and `codex-composer-submit.test.ts`; and the live cases
unchanged apart from the paste step's answers to the hooks review and the model offer.
