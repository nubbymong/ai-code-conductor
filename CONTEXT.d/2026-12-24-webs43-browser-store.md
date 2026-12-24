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
  is saved again, once (`src/main/browser-store/`). One store at a time, after
  the sessions are back, never beside a sign-in or an open page of that account,
  and every value and attribute as it was. A store that cannot be written again stays as it was
  and is tried at the next start. `browser-store.json` in the app's own browser
  data folder records what is done. The log says counts only.
- A kept sign-in store opens only once this computer's key store has answered.
  `src/main/browser-store/door.ts` is the one place that makes or uses a session
  of one, and a test holds that. Where the key store does not answer, the page
  stays closed, says so with a Try again button, and the sign-in is kept; the
  log gets one line. A session's sign-in end time never asks the key store.
- CI shows it over a real update from 2.1.3-beta.42 with made-up sign-ins, on
  Windows and macOS (`tests/e2e/web-signin-update.spec.ts`): every value is read
  again after a restart, and Windows also runs once without a key. The macOS
  build there is not signed, so its Keychain readings are not the signed
  release's.
- A Linux computer with no key store: the browser engine uses a key built into
  it, which PRIVACY.md and SECURITY.md say.

Left for later: the changelog entry, and a reading of what a signed macOS
build asks of the Keychain (CI's build is not signed).
