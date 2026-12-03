## 2026-12-03 -- beta.26: the lane merge of the planning #487 live check into fix/b26-remote-shapes, and its recheck fixes (F1-F9)

fix/b26-pw-live (the planning #487 live check and its two rechecks) was merged into
fix/b26-remote-shapes (planning #485 to #488) at b3d8cd420. Four files had edits from both
sides: ADR-030, `src/shared/app-knowledge.ts`, `src/shared/remote-machines.ts` and
`tests/unit/shared/app-knowledge-password-sign-in.test.ts`. Each was resolved by keeping both:
the live check's sign-in sentences (a refused password is not sent again; the typed password is
for a machine none of whose configs keeps a saved password the app can use) beside #488's sudo
and container sentences. The independent recheck at that merge then found F1-F9, fixed in their
own commits (ba89d475c to 01544dfc0, WP1 files at 540a87d45). The behaviour changes:

- **F2 (askpass.ts lease, a new keyOnly note).** Where the app has a sign-in problem of its own
  (no askpass program, one in a folder outside ASCII with no short name, an ssh older than 8.4),
  it asks nothing, a press of Add or Check included. A machine whose configs keep no password got
  a null lease there, and a key with a passphrase failed with "press Check: the app asks you for
  it there", a loop of Checks that never asks. The lease now answers keyOnly with
  `ASKPASS_TEXT.cannotAsk`, which says why and what to do.
- **F5 (machines.ts remove opens the asking window).** A Remove is the user's own press, so its
  list and remove ssh may ask once for a passphrase or a typed password, as a Check's do; a
  refused saved password stays held back (`asking`, not `retry`). Before, a Remove more than three
  minutes after a Check signed in by key only and could forget the machine with ~/.aicc left on it.
- **F7 (route.ts sudoNotByName).** The by-name question is asked only of a config with a
  post-connect command of its own. A Terminal only tab whose one step is its container's entry
  (the app's composed entry calls sudo by name or none) goes through the helper again. This
  supersedes the #488 review fragment's sentence that the check reads the container entry with no
  command of its own.
- **F9 (session.ts answerSudo's log line).** A declined sudo ask's line ends "it is asked in the
  terminal", which is what happens next.
- The other findings were text only: F3 (the tip and KEY_SIGN_IN_REFUSED say which password is
  asked for), the ADR's first-connection sentence and three re-wrapped paragraphs. The WP1 files
  were regenerated after them.

ADR-009 files touched by the round, for planning #320 (the pass is deferred to pre-stable by the
owner's beta rule): `src/main/remote-helper/askpass.ts`, `src/main/remote-helper/machines.ts`,
`src/main/remote-helper/route.ts`, `src/main/remote-helper/session.ts`,
`src/main/remote-helper/ssh-exec.ts`, `src/renderer/components/RemoteSignInDialog.tsx` and
`helper/src/askpass.rs` (its module comment only), with the merge's own `askpass.ts` and
`ssh-exec.ts` changes from the live check.

Open at the round's end: the app's ssh askpass variables (AICC_ASKPASS_TOKEN,
AICC_ASKPASS_ENDPOINT) could reach a machine's login shell through an ssh config's SendEnv and
the machine's AcceptEnv, and the helper picks its askpass mode before its sudo mode
(helper/src/main.rs), so a post-connect sudo would ask a server that is not there. It needs
non-default settings on both ends and leaks nothing. Closed in the next round (planning #489's
first fixes, L1): SUDO_STEP's sudo function unsets both before `command sudo -A`;
helper/src/main.rs is left as it is.
