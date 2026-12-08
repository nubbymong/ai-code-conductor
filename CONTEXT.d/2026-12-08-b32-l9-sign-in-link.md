## 2026-12-08 -- beta.32 lane L9: the sign-in link, and the sign-in tab that closes itself

Planning #550, plan v3.3 lane L9 (D49, D50; facts F11 and D54). Base 7eb4c2b4c. The owner
approved the beta.32 scope on 2026-12-08 and said "Dont worry just get on with it i trust your
judgement" to the build; plan section 3.8 does not gate L9 on a mockup. The owner's reports on
#550: the account sign-in tab for a remote machine "doesnt close after its pointless", and its
links "do not prepopulate the email ... they take on the last email from the browser".

### What changed

- L9.1, the link (D50). `TerminalView.tsx` sets the app's own `linkHandler` on every terminal's
  options, so a link a program marks itself (OSC 8; Claude Code's sign-in address is one, F11)
  no longer reaches xterm's own confirm question and `window.open`, which the app refuses. A
  marked link and a found link go through one door (`terminalLinks.ts` `openTerminalLink`):
  https only, then the tab's own way (`hostSignIn.ts` `openHostTabLink`). A marked link whose
  text shows another web address is not opened (`markedLinkMisleads`); the text is read from
  the buffer, rows xterm wrapped joined, never past a space (`markedLinkShownText`). The hover
  feeds the same record a found link's does, so "Copy link address" copies the marked link's
  real target. The context menu is unchanged.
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
  (its notice terminal), so it stays with its reason.
- L9.3, the account's own browser session. A sign-in tab's link goes to main
  (`ACCOUNT_WEB_OPEN_SIGN_IN_LINK`, one new typed channel: `ipc-channels.ts`, the handler in
  `account-web-handlers.ts`, `preload/index.ts`, `electron.d.ts`). The CLI's sign-in address
  (https, `claude.ai` or `www.claude.ai`, default port, no user part, path `/oauth/authorize`)
  for an account this computer holds opens in that account's own window
  (`account-web/sign-in-link.ts`) on its persistent partition `persist:claude-web-<id>`; one
  window per account, so two accounts never share one. Every other link, an account this
  computer does not hold, an id that names no partition, and a window refused while the
  account's web session is being cleared, go to the system browser. The window closes with
  the account's other web surfaces before a wipe (`claude-web-wiring.ts`).

### Decisions taken inside the lane

- The reason line is written through `spawnEndNotice.reportSpawnEnd`, as a refused Restart
  already writes its line into a tab from outside the view: no new element.
- Only the `/oauth/authorize` address enters the account's partition. The code page that
  follows it is on claude.ai, so the CLI's paste step works the same from that window; a
  localhost callback (http) is refused by the window's https-only guard, which only a sign-in
  tab on this computer would use, and those open the system browser themselves.
- L9.3 is Claude only: a registry account's sign-in tab names an address that is not on
  claude.ai, and its links open in the system browser as before.
- The window keeps nothing of its own: a sign-in made there is the account's partition's, and
  the start sweep wipes a partition with no record, as it does for the artifacts window.

### ADR-009 notes for #320 (no adversarial pass in this beta)

- A10, links. What a remote machine's output can make the app open: a marked or found link,
  https only (checked in the renderer, and again in main by `safeExternalHttpsHref`), on a
  plain left click, never from a right click or the macOS context gesture. A marked link whose
  text shows another web address (a host or a path the target does not have) opens nothing;
  a label that reads as a host fails closed. The hover records the real target, so "Copy link
  address" never copies the text. Rows are joined only where xterm wrapped them, and never
  past a space, so a word after the address is never part of it.
- A11, the tab closing. Decided on the exit code and the machine's own reading, never on
  screen text; both come in one notice from main over the channel the window already had. The
  code is what the other machine's helper recorded, so a machine that lies about it can close
  a tab only where its own reading also says signed in. The close touches only the sign-in tab
  the notice names, for the account it names.
- L9.3, the partition. A link may open in exactly one partition: the one of the account the
  sign-in tab signs in, and only for the CLI's sign-in address on claude.ai. The account comes
  from the tab's own record, checked against the profile id pattern in the renderer and by
  zod and the account list in main; the handler answers only the app window's main frame. The
  window is sandboxed, with context isolation, no Node, no preload and no webview; every
  permission is denied, downloads are blocked, it opens no window of its own, and it follows
  https only. No cookie or token crosses to the renderer: the channel's answer is where the
  link went. Logs carry the account id and the host only, never the address's path or query.

### Tests

New: `tests/unit/renderer/terminal-marked-links.test.ts` (the door, the misleading text, the
join), `tests/unit/renderer/terminal-marked-links-f11.test.ts` (the real xterm on F11's
recordings: one row at 120 columns and two at 60 each open the whole address once, with no
confirm question), `tests/unit/renderer/terminalview-marked-links.test.tsx` (the options carry
the handler, red at the base; Copy link address), `tests/unit/renderer/host-signin-tab-end.test.tsx`
(D49's outcomes, the order with a waiting tab, the tab's link door) and
`tests/unit/account-web-sign-in-link.test.ts` (the partition, the window's hardening, the
fallbacks). `host-accounts-launch.test.ts` pins codes 0, 3 and -1 on the notice; the sender
test has the channel's row. Twenty mutants (the base's missing handler, http let in, the
misleading check off, the wrapped join off, each D49 outcome, the close before the queue, the
code dropped, a shared partition, an unheld account given a window, the clear not wired, the
hand class left on the screen) each turn their tests red.

### Open, outside this lane's files

- The sign-in address does not carry the account's email, so claude.ai cannot fill it in;
  the account's own window means another account's browser session is never offered.
- The code page's copy button may not copy: the account partition denies every permission,
  clipboard included. Selecting the code and Ctrl+C works.
