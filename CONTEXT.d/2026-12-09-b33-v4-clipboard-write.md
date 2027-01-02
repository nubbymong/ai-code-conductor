## 2026-12-09 -- beta.33 lane V4: Copy on claude.ai in the account pane and the artifacts window

From the Fable review of the released beta.32, finding 1 (MAJOR), and the carry-note "Copy in
the account pane and the artifacts window" (planning L9 recheck NIT 3). The review found, in the
artifacts window on the installed beta.32, that a page's `navigator.clipboard.writeText` (what a
Copy button calls) was refused with "Write permission denied", while Ctrl+C and
`document.execCommand('copy')` copied. The account pane installs the same handler.

Which handler a Copy asks. The repo said two things: account-pane.ts said only a
permission-CHECK handler breaks `navigator.clipboard`; ccc-ux-protocol.ts said a Copy goes
through the REQUEST handler as `clipboard-sanitized-write`. The review's probe settles it for
the shipped Electron: in the same window `navigator.permissions.query` reported the clipboard
write as granted (the check side, at Electron's default, since no check handler is installed)
while writeText was refused, so the refusal came from the partition's request handler. The fix
grants there and installs no check handler.

What changed (base c4ac34b10):

- `src/main/account-web/partition-permissions.ts`: `claudeAiPageMayUse` (:103) grants
  `clipboard-sanitized-write` only, only to a frame whose own URL is an https page on exactly
  `https://claude.ai` (`CLAUDE_AI_ORIGIN`, :89: that scheme, that host, its default port). A
  clipboard read, every other permission, any other origin, and a request that names no URL of
  its own are refused. The handler now tells a grant whether the URL is the request's own
  (`named`, :76, :81; `PermissionAllowance`, :53). The header (:31) says which handler a Copy
  asks and who is granted what.
- `src/main/account-web/artifacts.ts` :140, :148: the window's own webContents is granted that
  rule by its id through `allowPartitionPermissions`; the grant ends on 'closed'.
- `src/main/account-web/account-pane.ts`: a pane service's `pagePermissions` (:194), set for the
  claude.ai view only (:239); granted to the view's webContents by its id (:859), ended by
  `closeAccountPane` (:1062) and by an open that fails after the view was made (:1045). The wrong
  comment is corrected (:816-828).
- The sign-in link window's rule and grant (`sign-in-link.ts`) are not touched: its rule ignores
  the new argument, and its tests' assertions pass unchanged. Three comments that said every
  other surface on the partition is granted nothing (`sign-in-link.ts`, `in-app-sign-in.ts`,
  `account-web-sign-in-link.test.ts`) were corrected in a comment-only commit; no code moved there.

### ADR-009 note for #320 (no adversarial pass in this beta; one round runs before stable)

This touches Electron permission handling on an account's partition. At the boundary: before,
the pane view and the artifacts window were granted no permission request; now each is granted
one, `clipboard-sanitized-write` (a sanitized clipboard WRITE), for its own webContents only, by
id, while it lives, and only when the request's own frame URL has the origin `https://claude.ai`
over https. Nothing else moved: no clipboard read, no other permission, no other origin
(`www.claude.ai`, other ports and schemes included), no permission-check handler, no change to
navigation, downloads, popups, the sign-in windows' grants, or any other partition. The tests
that hold it: `tests/unit/account-web-partition-permissions.test.ts` (the rule: granted from
https://claude.ai; refused from another origin, http://claude.ai, claude.ai.example, xclaude.ai,
www.claude.ai, another port, a blob or local document, a sub-frame of another origin, a request
naming no URL; a clipboard read and each of Electron's other permission names refused),
`tests/unit/account-web-artifacts-and-ipc.test.ts` and `tests/unit/account-web-pane-view.test.ts`
(each surface's own webContents granted, another webContents not, the grant gone on close and
after a failed open), the chatgpt.com pane's test file (that view granted nothing),
and `tests/unit/account-web-sign-in-link.test.ts` (assertions unchanged). Each new rule is red
under its mutant: 15 mutants, one at a time, the file restored after each, all red.

What the rule is, for the pre-stable round: it decides on the requesting frame's last committed
URL, because that is all Electron's request details carry (`requestingUrl`); it does not see the
frame's security origin. So the round's list for #320 includes: a sandboxed or opaque-origin
document that is served from an https://claude.ai URL (claude.ai serves artifact content from
another host, so none is known today); a popup opened from the artifacts window (it is a separate
webContents with no grant, by design); and the repeat of the live clipboard probe on the released
beta.33 in the artifacts window, in the account pane, and with claude.ai's own Copy button.

No e2e or live check covers it on a CI leg: these windows load claude.ai over the network on a
signed-in account partition, no CI leg signs in to claude.ai, and a stand-in page served locally
has another origin, so the exact-origin grant cannot be exercised there. The review's clipboard
probe on the test VM is the check to repeat on the released beta.33.

### beta.33 surface lines

- Changelog (the cut writes it): "Copy buttons on claude.ai now work in an account's browser
  pane and its Artifacts window. Only a page on claude.ai may write the clipboard there, and
  nothing may read it."
- Known issues: none said Copy fails there (`src/shared/app-knowledge.ts`), so none is removed.
- Tips, the Feature Guide, the tour, README: nothing (no new control).
