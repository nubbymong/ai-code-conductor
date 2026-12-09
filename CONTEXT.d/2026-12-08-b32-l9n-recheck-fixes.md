## 2026-12-08 -- beta.32 lane L9, the independent recheck's two findings (planning #550)

Plan v3.3 lane L9, on branch fix/b32-l9-sign-in-link, base 7eb4c2b4c; the lane's own fragment is
`2026-12-08-b32-l9-sign-in-link.md`. The owner approved the beta.32 scope on 2026-12-08 ("Yes") and
said "Dont worry just get on with it i trust your judgement" to the build. The owner's standing rule
for bugs that were already there, quoted exactly (2026-11-01): "pre existing issues need to be
fixed ... not left ... we dont just leave things as issues what are they - if they need to be fixed
we fix them". An independent recheck of the lane found one MINOR and one NIT; both are fixed here.

### What changed

- MINOR, the link label (A10). `markedLinkMisleads` read only plain ASCII words, so a label that
  looks like an address but has a character the eye does not see, or a letter that only looks like
  another, matched neither of its two rules and the link opened. The text is now read as the eye
  reads it, before either rule: look-alike forms are folded (NFKC: a fullwidth or one-dot-leader
  full stop is a `.`, a fullwidth colon or slash is one) and the characters that show nothing are
  taken out (Unicode category Cf: zero-width space and joiners, soft hyphen, word joiner, byte-order
  mark, bidi marks). A word that still has a character outside ASCII (another script's letter, an
  ideographic full stop) is read as the browser reads it: it is a host when `https://` + the word
  parses as a dotted host (punycode), and that host is the one compared with the target's, so it
  fails closed. The file-type names (`.json`, `.js`) are still no host there. The marks a sentence
  puts around an address now include curly quotes, guillemets, CJK brackets and the ideographic
  comma and full stop, so `"claude.ai"` in curly quotes is read as the address it shows (found
  while fixing this; the same class, and it keeps an honest label in quotes from being refused).
- NIT, the account's sign-in window. It closed only when the sign-in ended 0 with the account
  signed in. A sign-in tab closed mid-sign-in, or a kept one ("Not signed in", "Not read", "Other
  account") closed later, left the window on a claude.ai authorize or code page for a CLI that is
  gone. `remote-helper/index.ts` now keeps each Claude account's sign-in tab (`signInTabs`, by app
  session id, to its account); `forgetRemoteHelperTab`, which the renderer's kill reaches in main
  after the kill, closes the account's window through the same seam
  (`account-web/remote-sign-in-done.ts`) when the tab is closed and no other sign-in tab of that
  account is left. A Restart (`restart` true) keeps the entry and the window, as before: a kept
  tab's Restart reuses it. The window stays on "Other account" and on any kept tab still open. A
  registry account's sign-in tab (a provider that names itself) is not tracked: it has no window.

### ADR-009 notes for #320 (no adversarial pass in this beta)

- A10, links. What a remote machine's output can still make the app open is unchanged: a marked
  link, https only, on a plain left click, never from a right click, and only when no word of its
  text reads as another web address. The text is now normalised (NFKC, no format characters) before
  it is read, and a word outside ASCII is read by the browser's own parse. This round's rule still
  let two kinds of label past, found by the next recheck (lane L9b) and fixed in
  2026-12-08-b32-l9bn-recheck-fixes.md: a host inside a word that is no bare address as a
  whole ('claude.ai' with a hidden or underscore suffix), and a letter or symbol drawn as a full
  stop that neither NFKC nor the browser's host mapping turns into one. It is NOT true of this
  round alone that a label cannot show an address the reader sees and the rule does not; the
  check is best effort, and how far it reads is stated in that fragment. Fails closed: a label word that parses
  as a host but is not the target's is refused, and a text that does not parse to a target is
  refused. The hover and "Copy link address" still give the real target.
- The window's close touches only the account the sign-in tab's own start named (the spawn's
  account option, which must match the account-folder id pattern, as the sign-in itself requires),
  closes that account's one window (the call is idempotent), and only when that tab is closed with
  no other sign-in tab of the account left. A renderer that sends a close for a tab id main has no
  sign-in record of changes nothing. No cookie, token or address crosses.

### Tests

`tests/unit/renderer/terminal-marked-links.test.ts`: the finding's five labels over another host,
and the invisible, look-alike and quoted ones around them, with the honest counterparts (the
target's own host with the same characters, a Cyrillic host over its own punycode target, words
outside ASCII that are no address). `terminal-marked-links-f11.test.ts`: the real xterm, a
zero-width space and a Cyrillic letter written into a marked link's label stay in its cell text,
and the click opens nothing. `host-accounts-launch.test.ts`: a tab closed mid-sign-in, a kept tab
closed later, a Restart that keeps the window, two tabs of one account, two accounts, a tab that is
no sign-in tab; the registry account's sign-in test names no window on a close. Every pin goes red
under its mutant (kept in the lane's scratch log).

### Open, outside this lane's files

- Unchanged from the lane's fragment: the sign-in address does not carry the account's email, and
  an SSO account's address opens in the system browser.
