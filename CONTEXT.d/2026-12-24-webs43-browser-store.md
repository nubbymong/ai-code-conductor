## 2026-12-24 -- The built-in browser keeps its sign-ins encrypted with this computer's own key store

WEBS43, pull request 1 (2.1.3-beta.43).

- The packaged app is built with Electron's cookie encryption switch
  (`build.electronFuses` in package.json), set before signing on all three
  systems. CI reads each built program back
  (`scripts/ci/check-app-switches.mjs`) and fails when the switch is off or
  another switch moved from the way Electron ships it.
- The key is filed under the app's name (`claude-conductor`): the name must
  not change without a plan for the key, and a test holds it.
- On the first start of this version each sign-in store of an earlier version
  is saved again, once (`src/main/browser-store/`). One store at a time, after a
  restore that nobody was asked about, otherwise 15 s after the window is ready,
  never beside a sign-in or an open page of that account,
  and every value and attribute as it was. A store that cannot be written again stays as it was
  and is tried at the next start. `browser-store.json` in the app's own browser
  data folder records what is done. The log says counts only.
- A kept sign-in store opens only once this computer's key store has answered.
  `src/main/browser-store/door.ts` is the one place that makes or uses a session
  of one, and a test holds that. A store being removed is not opened until the
  removal has ended. Where the key store refuses, the page stays closed for the
  run and says to restart the app; while its question stands, the page offers
  Try again; the sign-in is kept, and the log gets one line.
- On Linux the kind of key store is kept for each store (the word the cookie
  store's own provider uses). A page saved with another kind stays closed and
  offers Start again, which empties that one store. When the key store does not
  answer on Linux, the page stays closed, with no button, and the sign-in is
  kept: a run that reaches the key store opens it again. Someone who has removed
  the key store for good frees an account with Sign out on the Accounts page.
- Every web sign-in started from a session opens that account's own page when it
  stays closed, from the menu and from the header.
- A claude.ai session's saved end is brought up when the account's page or
  artifacts window closes and when the save has read its store; a status read
  never asks the key store.
- CI shows it over a real update from 2.1.3-beta.42 with made-up sign-ins, on
  Windows and macOS (`tests/e2e/web-signin-update.spec.ts`): every value is read
  again after a restart, and Windows also runs once without a key. The macOS
  build there is not signed, so its Keychain readings are not the signed
  release's.
- A Linux computer with no key store: the browser engine uses a key built into
  it, which PRIVACY.md and SECURITY.md say.

Left for later: a reading of what a signed macOS build asks of the Keychain
(CI's build is not signed).
