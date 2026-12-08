## 2026-12-08 -- beta.32 lane L9: the sign-in link, and the sign-in tab that closes itself

Planning #550, plan v3.3 lane L9 (D49, D50; facts F11 and D54). Base 7eb4c2b4c. The owner
approved the beta.32 scope on 2026-12-08 and said "Dont worry just get on with it i trust your
judgement" to the build; plan section 3.8 does not gate L9 on a mockup. The owner's reports on
beta.31, quoted exactly: "the accoutn signi in windows fo remote it comes from stil doesnt close
after its pointless", and "please note these links do not prepopulate the email either they take
on the last email gfrom the broawer".

### What changed

- L9.1, the link (D50). `TerminalView.tsx` sets the app's own `linkHandler` on every terminal's
  options, so a link a program marks itself (OSC 8; Claude Code's sign-in address is one, F11)
  no longer reaches xterm's own confirm question and `window.open`, which the app refuses. A
  marked link and a found link go through one door (`terminalLinks.ts` `openTerminalLink`):
  https only, then the tab's own way (`hostSignIn.ts` `openHostTabLink`). A marked link whose
  text shows another web address is not opened (`markedLinkMisleads`): every address with a
  scheme in the text, and every word of it that reads as a bare address (`Sign in at
  claude.ai`), must be the target's host and path. The text is read from the buffer, rows xterm
  wrapped joined, never past a space (`markedLinkShownText`). The hover feeds the same record a
  found link's does, so "Copy link address" copies the marked link's real target. The context
  menu is unchanged.
- Found while wiring it, fixed here (it was already so at the base): hovering a marked link
  in a Claude tab blanked the terminal. xterm puts `xterm-cursor-pointer` on its screen for a
  marked link (it gives those no way to turn the hand off), and `terminalTheme.ts` hides every
  element of a Claude tab whose class names a cursor. The hover control
  (`createLinkHoverControl`, which already owns the app's hand cursor) takes that class off
  the screen in the same call, before anything is painted.
- L9.2, the tab closes itself (D49). Main's sign-in tab exit handler
  (`remote-helper/index.ts`, the `onExit` of `signInPty`) puts the code the helper there
  recorded on the `sign-in-ended` notice (`exitCode`, one optional field in
  `shared/host-accounts.ts`; -1 when the link to the holder was lost; the log line says it).
  The store's notice handler first queues a waiting tab's start (`signInEnded`, unchanged),
  then `settleHostSignInTab`, outside `signInEnded`, so its early return when no tab waits does
  not skip it. Code 0 with the account read as signed in there (`hostLaunchable`) closes the tab
  and its card (`closeSessionBatch`); any other end keeps it, with one line in its terminal, the
  account's own D54 word: "Not signed in", "Other account", "Not read" (or "Signed in" when
  the account is signed in there but the program did not end with 0). A wrong-account
  sign-in says "Other account" at once. A sign-in that could not start ends with code 1
  (its notice terminal), so it stays with its reason. Only the run that ended is settled: a
  tab whose record does not read `ptyExited`, or whose spawn is still tracked, is a live run (a
  Restart keeps the tab's id while main still reads the machine for the run it replaced), and
  that notice leaves it alone.
- L9.3, the account's own browser session. A sign-in tab's link goes to main
  (`ACCOUNT_WEB_OPEN_SIGN_IN_LINK`, one new typed channel: `ipc-channels.ts`, the handler in
  `account-web-handlers.ts`, `preload/index.ts`, `electron.d.ts`). The CLI's sign-in address
  (https, `claude.ai` or `www.claude.ai`, default port, no user part, path `/oauth/authorize`)
  for an account this computer holds opens in that account's own window
  (`account-web/sign-in-link.ts`) on its persistent partition `persist:claude-web-<id>`; one
  window per account, so two accounts never share one. The window is the app window's child,
  as the artifacts window is. It closes before a wipe with the account's other web surfaces
  (`claude-web-wiring.ts`), and when its sign-in ends signed in: the sign-in tab's exit in
  main emits `account-web/remote-sign-in-done.ts` (a zero-dependency seam, as
  `partition-revocation.ts`) on 0 with the Claude account read signed in, and the wiring closes
  that account's window. An SSO account's address goes to the system browser, as its claude.ai
  sign-in does (an embedded window cannot finish a managed workstation's SSO, #209/#216). Every
  other link, an account this computer does not hold, an id that names no partition, and a
  window refused while the account's web session is being cleared, go to the system browser;
  so does a link the account door refuses or fails on (the renderer falls back, never silent).
- The code page's Copy button. `account-web/partition-permissions.ts` is now the one
  permission-request handler of an account's partition: the sign-in link window, the artifacts
  window, the pane's view and the in-app sign-in window all install it. It denies every request
  but a grant held by webContents id; the sign-in link window grants itself
  `clipboard-sanitized-write` from https pages on claude.ai, claude.com and anthropic.com (and
  their subdomains, default port) and drops the grant when it closes. Electron keeps one request
  handler per session, so before this, whichever surface opened last would have taken the grant
  away. The other surfaces are granted nothing, as before.

### Decisions taken inside the lane

- The reason line is written through `spawnEndNotice.reportSpawnEnd`, as a refused Restart
  already writes its line into a tab from outside the view: no new element. It is written only
  into a run that has ended, so its listener's `markExited` never touches a live run.
- Only the `/oauth/authorize` address enters the account's partition. The code page that
  follows it is on Anthropic's own host (the address's redirect names `platform.claude.com`),
  so the CLI's paste step works from that window, Copy included; a localhost callback (http) is
  refused by the window's https-only guard, which only a sign-in tab on this computer would
  use, and those open the system browser themselves.
- L9.3 is Claude only: a registry account's sign-in tab names an address that is not on
  claude.ai, and its links open in the system browser as before; its sign-in's end names no
  window to close.
- The window keeps nothing of its own: a sign-in made there is the account's partition's, and
  the start sweep wipes a partition with no record, as it does for the artifacts window.
- Main decides the window's close on the same rule D49 closes the tab on (0 and signed in),
  from the read it already made; the remote module imports only the seam, never Electron.
- A dotted name whose last part is a file type that no top-level domain has (`.js`, `.json`,
  `.ts`, `.html`, `.css`, `.yml`, `.toml` and a few more) is not read as a host, so `Node.js
  docs` opens; any other dotted name in a label still reads as one (fails closed).

### ADR-009 notes for #320 (no adversarial pass in this beta)

- A10, links. What a remote machine's output can make the app open: a marked or found link,
  https only (checked in the renderer, and again in main by `safeExternalHttpsHref`), on a
  plain left click, never from a right click or the macOS context gesture. A marked link whose
  text shows another web address (a host or a path the target does not have), whether the
  whole text or any word of it, opens nothing; a label word that reads as a host fails closed.
  The hover records the real target, so "Copy link address" never copies the text. Rows are
  joined only where xterm wrapped them, and never past a space, so a word after the address is
  never part of it.
- A11, the tab closing. Decided on the exit code and the machine's own reading, never on
  screen text; both come in one notice from main over the channel the window already had. The
  code is what the other machine's helper recorded, so a machine that lies about it can close
  a tab only where its own reading also says signed in. The close touches only the sign-in tab
  the notice names, for the account it names, and only a run that has ended. The same rule
  closes the account's sign-in window, so a lying machine can at most close a window of the
  account it signs in.
- L9.3, the partition. A link may open in exactly one partition: the one of the account the
  sign-in tab signs in, and only for the CLI's sign-in address on claude.ai, and never for an
  SSO account (system browser). The account comes from the tab's own record, checked against
  the profile id pattern in the renderer and by zod and the account list in main; its sign-in
  method comes from main's own store, never the request; the handler answers only the app
  window's main frame. The window is sandboxed, with context isolation, no Node, no preload and
  no webview; it is the app window's child; every permission request is denied but a clipboard
  WRITE from an https page on Anthropic's own sites, granted to that window's webContents only
  (never a read, never another permission, never an identity provider's page, never another
  surface on the partition); no permission-check handler is installed; downloads are blocked,
  it opens no window of its own, and it follows https only. The partition's one handler is now
  shared by its four surfaces (`partition-permissions.ts`); for the three others it denies
  everything, as each did before. No cookie or token crosses to the renderer: the channel's
  answer is where the link went. Logs carry the account id and the host only, never the
  address's path or query.

### Tests

New: `tests/unit/renderer/terminal-marked-links.test.ts` (the door, the misleading text, words
of a label included, the join), `tests/unit/renderer/terminal-marked-links-f11.test.ts` (the
real xterm on F11's recordings: one row at 120 columns and two at 60 each open the whole address
once, with no confirm question), `tests/unit/renderer/terminalview-marked-links.test.tsx` (the
options carry the handler, red at the base; Copy link address),
`tests/unit/renderer/host-signin-tab-end.test.tsx` (D49's outcomes, the order with a waiting
tab, a Restart's old-run notice left alone, the tab's link door and its fallbacks),
`tests/unit/account-web-sign-in-link.test.ts` (the partition, the window's hardening, its
parent, its close on a sign-in done, the SSO route, the clipboard grant and its limits, the
fallbacks) and `tests/unit/account-web-partition-permissions.test.ts` (the shared handler).
`host-accounts-launch.test.ts` pins codes 0, 3 and -1 on the notice, which ends close the
account's window, and joins main's real notice to the renderer's handler (the tab closes on 0
and signed in, stays with "Not signed in" on 130); the registry sign-in names no window; the
sender test has the channel's row, the parent and the method; the artifacts, pane and in-app
sign-in tests pin the shared handler. Every regression test of the lane and of its fix round
goes red under its mutant.

### Open, outside this lane's files

- The sign-in address does not carry the account's email, so claude.ai cannot fill it in;
  the account's own window means another account's browser session is never offered.
- An SSO account's address opens in the system browser, where another account's claude.ai
  session can still take it (the workaround: a private window, or sign the browser out of
  claude.ai first).
- The Copy grant is unit-tested, not run on a machine: whether Chromium asks the request or the
  check handler for a clipboard write, the window now allows it on both counts.
