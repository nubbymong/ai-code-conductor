## 2026-12-09 -- beta.32 lane L10, pass 2: the surfaces for L5.5, L17b, F4 and F5

Branch docs/b32-l10-pass2, base 909af7a88 (pass 1 with its fix round merged in). The owner
approved the beta.32 scope on 2026-12-08 ("Yes") and said "Dont worry just get on with it i
trust your judgement" to the build. The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). Pass 1 covered every lane merged before step
L5.5; this pass adds step L5.5 (a key file and a password in Add a machine), lane L17b (the
Services overlay v3 with every machine's session helper), round F4 (no user-facing change)
and round F5 (Open machine, the amber pill with no word, the view kept as chosen). L8 is not
in beta.32, and nothing here describes a new switch menu or dialog.

### What changed

- `src/renderer/changelog.ts` and `CHANGELOG.md`: the 2.1.3-beta.32 entry's highlights name
  the Services overlay; its Add a machine line says what Key file (a path, or Browse) and
  Saved password (typed, or ssh's own question) take, that a tab on the usual SSH path does
  not use the key file, and that a form filled from a config with a saved password uses it;
  a new line for the Services overlay, Open machine, the remembered view and the amber pill.
- `src/shared/app-knowledge.ts`: the section is now "The Services overlay" and says what v3
  draws (App rows, Session helpers cards, their states, actions and menus, Advanced's second
  column, the pill's amber with no word). Adding a machine says the key file, Browse, the
  password typed, ssh's question when it is left empty, and the config's saved password.
  Four known issues: the usual SSH path does not use a machine's key file (IdentityFile, or
  the agent); a helper before 0.3.0 reads No report (restart the tab); a helper under a
  minute old shows an empty chart (wait a minute); a machine with no link for long reads
  reconnecting for about two minutes (Reconnect checks it at once). Three sentences L17b made
  wrong are fixed: the hooks gateway's refused restart, where an armed session shows, and
  This computer's card reading failed in the Failed helper known issue.
- `src/renderer/tips-library.ts`: the Services tip is rewritten for the overlay (the amber
  pill with no word, Open machine, Simple or Advanced kept); the remote sessions tip says Key
  file with Browse, the usual SSH path and IdentityFile, and the password typed in Add.
- `src/renderer/training-steps.ts`: the Machines card's Add line says Key file and Saved
  password; the Settings card's Services line says the overlay, Open machine and the pill.
  `GuidedTour.tsx` needed nothing.
- `README.md` and `docs/USER_GUIDE.md`: the Services overlay (a new short section in the
  guide) and Add a machine's key file and password. No screenshot: no fragment names a green
  CI run of this beta with a shot of the overlay or the Add panel holding stand-in data only.
- ADR-036: decision 4 says the Connect request carries a typed password to main (it said it
  never did), decision 8 records the machine's own key file, and the consequence line says
  pass 2 added step L5.5.
- The L17b fragment (in place): its two decisions on the view and Open machine now say round
  F5 saved the view and wired Open machine. The L5.5, F4 and F5 fragments were read against
  the merged code and hold no overclaim.

### Tests

- `tests/unit/renderer/beta32-release-copy.test.ts`: two new blocks, 11 tests.
- `tests/unit/shared/app-knowledge.test.ts`: four pins of the beta.6 and beta.7 sweeps moved
  to the overlay's words, each with a dated comment (This computer's card reads failed or not
  installed, and off; the tip's Session helpers).
- 54 mutants, one for each new or moved pin, each red in exactly the test that holds it, and
  each file put back byte for byte (hash checked); the tree's diff hash was the same after.
- The WP1 gate and traceability: 46 green first and last. No file of this pass that the gate
  does not match gained the word it watches.

### ADR-009 notes for #320

This pass touches no security-sensitive path: the changelog, the Feature Guide text, tips,
cards, README, the user guide, an ADR's text, fragments and tests.

### Open points

- A recapture of the Services overlay and of the Add panel, from a CI run with stand-in data,
  joins pass 1's recapture list.
- Pass 1's open points stand.
