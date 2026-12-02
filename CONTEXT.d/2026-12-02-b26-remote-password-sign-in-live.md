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

## 2026-12-02 -- the recheck of that fix round: an ssh nothing can answer never reaches a password prompt

An independent recheck of the fix round above found one fault and two loose ends.

- **F1 (a failed try nothing asked for).** Once the user ticked Keep on any key's passphrase
  (on any machine), or a machine had needed the user, every automatic ssh to a machine the
  app gives no saved password got the askpass with `BatchMode=no` and one password prompt.
  At a password prompt nothing can answer, the askpass fails, OpenSSH's `read_passphrase`
  returns an empty string, and ssh sends an empty password: sshd logs a failed password
  (fail2ban counts it, an account lock can follow), once per automatic step, and the
  machine was then marked as needing the user, so its later steps did the same. Before
  planning #487 those steps ran with `BatchMode=yes` and made no password try. Fix: a lease
  that gives no saved password and to which no password answer can come (the user is not at
  that machine with a dialog to show, and no typed password is held for it) carries
  `noPassword`, and its argv adds `PasswordAuthentication=no` (`BatchMode=no` stays, so a held
  passphrase still answers; `ssh-exec.ts` execArgv, both call sites). Its failure keeps the
  words "sign-in needed" when the machine's `Permission denied (...)` list names password
  (`permissionDeniedMethods`), and the machine is marked as needing the user as before, but not
  where a passphrase went to the ssh and was refused (that failure is the passphrase's, and it is
  dropped). Inside the asking window with the dialog available, or with a typed password held
  for that machine, nothing changes. A dialog the user cancels, or lets time out, at a press
  of their own still ends in the one empty try, which the user started themselves.
- **F2 (a header that contradicted the hold).** The `askpass.ts` header listed "one the machine
  refused this run" among the cases that sign in "by key (or with what the user types)". Dropped:
  a refused password's machine is held to key sign-in with nothing asked, as the header says above.
- **F3 (a promise the code did not keep).** "A password no config of that machine keeps is asked
  for in a dialog" did not hold for a machine whose configs keep a password the app cannot use
  (different passwords, one unreadable, one too long): a Check opened the dialog there. Chosen:
  keep the user-facing sentence as it stands and make the code keep it. Such a machine now gets
  key sign-in as before with nothing asked, like a refused one, and a Permission denied says why
  (`lease()`, `keepsPassword`). The same header sentence no longer says "or with what the user
  types". No user-facing text changed.
- **Tests.** `askpass-user.test.ts` and `ssh-exec-password.test.ts` (a passphrase kept on one
  machine, then an automatic ssh to a key machine and to a machine that needed the user: each
  argv has `PasswordAuthentication=no`; inside the window, with a typed password held, and with
  no dialog to show, as the flag says), `askpass.test.ts` (F3), and the live file's typed-password
  step (a held typed password keeps password sign-in on). Each red under its mutant (the flag
  never set; a held password or the dialog dropped from the rule; the option never added, added
  without its conditions, or dropped at the exec's or the bridge's call site; the end words and
  the mark dropped, widened, or not read from the list; the F3 return dropped).
- **ADR-009.** The askpass and ssh argv path again; its pass stays with the pre-stable round
  (planning #320). Files touched by this round: `src/main/remote-helper/askpass.ts`,
  `src/main/remote-helper/ssh-exec.ts`, `docs/remote/helper-protocol.md`,
  `architecture/decisions/2026-11-15-adr-030-one-session-helper-on-every-machine.md`, and the
  tests above.

## 2026-12-02 -- the second recheck: an unusable saved password holds nothing back, and a cancelled password sends nothing

An independent recheck of the recheck's fix found one fault and two loose ends.

- **F1 (the previous F3 was too broad).** Holding a machine whose configs keep a password the
  app cannot use (different passwords, one that does not read, one too long) to key sign-in
  turned off the key passphrase's dialog too, not only the password dialog. An Add from a key
  config whose key has a passphrase (not in ssh-agent), on a machine where another config keeps
  an unreadable password, was asked for the passphrase at its probe (a first connection, which
  takes no saved password) and answered it; the install step is not a first connection, so it
  got key sign-in only (`BatchMode=yes`), the key could not load, and the Add failed with "its
  config's saved password was not sent" after the user had answered, naming a config the Add is
  not from. Check, a tab and the cleanup Remove failed the same way. Decision: revert that one
  change (`lease()`, `keepsPassword` is `heldBack` again and is set for a refused saved
  password only). Such a machine behaves as at 933886ea8: at a press its ssh gets the user's
  own dialogs (a passphrase, and a typed password), and an automatic ssh there has password
  sign-in off like any ssh nothing can answer a password for; a refused saved password stays
  held back, which the live test pins. The user-facing sentence is made exact instead of being
  made true by the code: a key's passphrase is asked for, "or a password for a machine none of
  whose configs keeps a saved password the app can use" (the Settings text, How remote tabs
  work, the Feature Guide and its known-issues entry, the user guide). Changelog line: the lane's
  line file carries the sentence.
- **F2 (words that left a case out).** The protocol's "the dialog below is only ever for a
  machine no config keeps a password for" said the passphrase dialog too; it now says the
  password dialog. `SshSignIn.asking` and the header's "Which ssh gets the askpass" name what
  holds a machine back (a refused password; the app's own problem) and what does not (an
  unusable saved password).
- **F3 (a cancel still sent an empty password; pre-existing in the #487 lane).** A password
  question the user cancelled, or let time out, at their own press ended in one empty password:
  the askpass replied no, OpenSSH's `read_passphrase` returned an empty string, and ssh sent it
  (sshd logs a failed password, fail2ban counts it; several ssh sharing one dialog each sent
  one; a plain ssh the user Ctrl-C's at the prompt sends nothing). The earlier round called this
  unsafe to stop mid-ssh; it is not: ssh is blocked on the askpass until the reply. The lease
  now takes an abort hook that ssh-exec sets after spawn (`SignInLease.setAbort`, in an exec and
  in a bridge); when the dialog gives no answer for a password question the askpass calls it
  before it replies, so ssh is ended first. The exec's result carries `signInCancelled`, which
  `sshFailure` reads as the sign-in's own failure (the same words, "sign-in was cancelled") and
  `isFinalSshFailure` as final, as the old Permission denied was, so no caller treats an ssh the
  app ended as a remote command's exit or tries again by itself. A passphrase question that is
  cancelled is unchanged (a key that does not load sends nothing to the machine); an ssh the
  app ended does not clear a machine's need of the user (its exit status says nothing of the
  machine).
- **Tests.** `machines.test.ts` (an Add from a passphrase key config, on a machine where another
  config keeps an unreadable, different or too long password: one dialog, every ssh of the Add,
  the Check after it, and a failed Add's cleanup sign in), `askpass.test.ts` (the unusable
  password machine at a press, on a tab, and past the window), `askpass-user.test.ts` (the
  abort before the reply, for a cancel, an answer ssh cannot take and a timeout; one shared
  dialog; an ssh that ended meanwhile; the need of the user kept), `ssh-exec-password.test.ts`
  (a FakeSsh that sends an empty password when given no answer: killed before the reply in an
  exec and a bridge, the words and finality, a passphrase cancel unchanged), the pins of the
  user-facing sentence. Each red under its mutant.
- **ADR-009.** The askpass and ssh argv path again (credentials, askpass, ssh child control);
  its pass stays with the pre-stable round (planning #320). Files touched by this round:
  `src/main/remote-helper/askpass.ts`, `src/main/remote-helper/ssh-exec.ts`,
  `src/renderer/components/RemoteSignInDialog.tsx` (a comment), `src/shared/remote-machines.ts`,
  `src/shared/app-knowledge.ts`, `docs/USER_GUIDE.md`, `docs/remote/helper-protocol.md`,
  `architecture/decisions/2026-11-15-adr-030-one-session-helper-on-every-machine.md`, and the
  tests above.
