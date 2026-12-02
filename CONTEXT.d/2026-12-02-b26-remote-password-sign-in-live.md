## 2026-12-02 -- planning #487 live check fix round: a refused saved password holds its machine to key sign-in

The first dispatch of the Remote helper e2e job at the planning #487 head went red in two of
the password check's nine steps; the unit suite was green at that head.

- **The wrong-password step (a real fault).** After Check sent a wrong saved password and the
  machine refused it, the next automatic ssh ran within the three-minute asking window that
  Check opened, so it got an askpass for what the user types (BatchMode off) and the app showed
  a password dialog for a machine whose config keeps a password. That broke three promises:
  the typed-password dialog is only for a machine no config keeps a password for; a refused
  password stops automatic sign-in until the user acts; and an automatic step must not make a
  password try (a prompt the askpass leaves unanswered still ends in one, sent empty). Past the
  window the same happened whenever any answer was kept for the run or the machine had needed
  the user. Decision: while a refused saved password is held back (until Check, Add or a new
  password), every ssh to that machine signs in by key exactly as before, BatchMode on and no
  askpass, within an asking window or past it, a tab opened there included, and its failure
  says why (`AskpassBroker.lease`). The user-facing sentence now says nothing is asked for that
  machine either (Settings text, How remote tabs work, the Feature Guide, the user guide), and
  the protocol, ADR-030 and askpass.ts say the same.
- **Remove (a cascade, not a fault).** Remove failed with "it did not take the saved password
  of its config": that text comes only from a saved password that was sent and refused. The
  red step stopped before it put the right password back, the next steps' Check cleared the
  hold (its retry), and the typed-password step signed in with the right password after it, so
  the account was not locked. The live file now resets its shared state after every step,
  passed or failed (afterEach: the right password, no typed one, no dialog answer, no tab, the
  machine's hold cleared, the clock past the asking window). Remove keeps its promise as
  written: it does not clear a hold, as only Check, Add or a new password do.
- **Tests.** `askpass.test.ts`: the hold within the window the user's Check opened, past it
  with a passphrase kept for the run, and on a tab opened there, until the next press;
  `machines.test.ts`: the live sequence against a fake password host (Add, a wrong Check, an
  automatic exec within and past the window with the key argv and environment exactly as a key
  config's, no dialog, the next Check retried, the right one passes). Each red under its mutant
  (the hold dropped; the hold kept within the window only; a tab clearing it; Check not
  clearing it). The live step now checks both sides of the window and that nothing is asked.
- ADR-009: this touches the askpass path; its pass stays deferred to the pre-stable round
  (planning #320), which lists the files.
