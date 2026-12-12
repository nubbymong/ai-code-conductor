## 2026-12-12 -- beta.37 (built ahead): the sign-in guard; sign-in links open in a private window, and a sign-in here is checked against its account

Branch fix/b37-sign-in-guard, base ffcfde301 (PR 1's tip, fix/b37-account-usage). PR 2 of two.
Decision record: ADR-043.

### What changed

- One main-side opener (account-web/private-window.ts): the default browser's private window
  (Chrome, Chromium, Brave --incognito; Edge --inprivate; Firefox -private-window), found through
  Electron's default https handler (Linux: its desktop name and browser-paths.ts
  getLinuxPrivateBrowserPaths). spawn with no shell, the link one whole last argument, detached,
  nothing piped; https only; the link never logged. Anything else: the normal browser and one
  short reason (PRIVATE_WINDOW_REASONS), shown as Normal window with the reason on hover.
- Every sign-in link the app opens goes through it: the Claude door's fall-back (sign-in-link.ts:
  the account's own window first, then private, then normal), a link clicked in a sign-in tab
  here or on another machine (hostSignIn.ts signInLinkDoor; the one IPC door now also takes a
  registry account id, and a profile id marked `local` for a sign-in tab here, strictly), and the
  address a running Codex sign-in shows in Accounts (AddProviderAccountDialog.tsx). A Claude
  account's own sign-in window is unchanged: it still takes its own sign-in address from a tab on
  another machine, and a sign-in tab here never uses it (all its links go to a private window).
- CI conformance (claude-conformance and codex-conformance jobs): the CLI's sign-in starts in a
  scratch home with BROWSER set to a recorder in the app's form (browser-recorder-lib.ts), is
  ended after a bounded few seconds, and the answer must be the table's: CODEX_LOGIN_BROWSER_PROVEN
  (cli-env.ts, Linux) and CLAUDE_SIGN_IN_BROWSER_PROVEN (claude-conformance-lib.mjs, none).
- Where proven, the Codex browser sign-in here gets the app's own BROWSER (codexLoginBrowserEnv,
  for the login-browser operation alone; the inherited BROWSER still dropped), through a lookup
  main registers at start (account-web/private-window-source.ts, a seam with no imports, so the
  provider package imports nothing of Electron or main). A Claude sign-in tab gets none.
- A sign-in here that ends as another account than the account's label: the identity refresh keeps
  the label, backs nothing up, and answers otherAccount (account-auth-info.ts signedInAsOther);
  the card reads Other account with Sign in at once (signInProblemOf, wrong-account); the tab says
  Other account and keeps watching for a sign-in as the right account (useReauthAccount.ts).

### Left as it is

- A non-shell Claude session started on a home signed in as another account still reports through
  its status line; refusing that launch was left out by the owner's default.
- macOS: the private window is built from the table and not tried on a Mac (a Feature Guide
  known issue).

### ADR-009 surfaces for the pre-stable security round (not attacked in this lane)

- The opener (account-web/private-window.ts): the program it starts comes from the default https
  handler; its family and switch from fixed tables; the link as one argument. Attack: a handler
  path that is a share, a lookalike or a relative path; a link shaped like a switch; a link with
  quotes or control characters; a start that hangs or fails.
- The sign-in link door and its IPC (sign-in-link.ts, account-web-handlers.ts, preload/index.ts,
  electron.d.ts, renderer hostSignIn.ts and AddProviderAccountDialog.tsx): the strict union of a
  profile id, a profile id with `local: true`, or a registry account id, the trusted-sender
  check, the link never logged. Attack: a foreign sender, an extra key, a registry id or a local
  tab reaching a Claude partition, a non-https link, a failed door that loses the click or opens
  twice.
- The BROWSER allow-list boundary (providers/codex/cli-env.ts codexLoginBrowserValue and
  codexLoginBrowserEnv; auth-operations.ts loginBrowserCommand and run; the lookup's seam,
  account-web/private-window-source.ts): only the app's fixed
  value, only for the login-browser operation, only on a proven system. Attack: a program path the
  CLI would split or expand (space, colon, percent), a switch off the list, an inherited BROWSER
  surviving, the value reaching another operation, a lookup that never answers.
- The sign-in line in pty-manager.ts and local-sign-in-tab.ts: unchanged here (no BROWSER for a
  Claude sign-in tab); listed so the round confirms no inherited BROWSER reaches it.
- The identity check (account-auth-info.ts signedInAsOther, account-profiles-handlers.ts
  refreshIdentity, claude-account-identity.ts): the label kept, no backup over the account's own
  copy. Attack: a case or spelling variant of the same address, an empty label, a home that
  cannot be read, a sign-in that flips back.

### Review round 1 (an independent code review of the lane's diff)

- Fixed: a list that cannot be read at the identity refresh no longer lets the check through or
  backs anything up (the backup's own guard reads the same empty list); the poll asks again.
- Fixed: the re-auth poll judges a new credential stamp only once it has held for a whole poll,
  so the identity read beside it is the finished sign-in's (Claude Code writes the credentials
  and the identity as two writes); after Other account the stamp that caused it is the baseline,
  so an unreadable stamp later does not say it again.
- Kept, with a Feature Guide workaround: an SSO link opens in a private window, as decided; a
  sign-in that needs the computer's own work sign-on can be refused there (Copy link address,
  then the normal browser).
- Kept as decided: a labelled account signed in again as another address keeps its label (no
  relabel by sign-in; Remove and add again to change it); every link in a sign-in tab goes
  through the door; the Linux default-browser lookup is Electron's own call.

### Review round 2 (the same reviewer, on round 1's fixes)

- Fixed: the identity refresh backs nothing up while the identity file is older than the
  credentials (mid-/login: another account's token beside this account's email), and the
  credential stamp says so (identityBehind, optional); the re-auth poll waits up to three polls
  for the identity write before it judges, so a slow profile fetch is not read as the old
  account, and a sign-in is never stuck. One poll runs at a time.
- Left as it was (outside this lane's files, before this lane): the canonical backup's own email
  guard reads the list leniently, so a list that cannot be read lets any identity through at the
  other callers (the rotation follower, the exit-time backup, the session start). For the
  pre-stable round.

### Review round 3 (the same reviewer, on round 2's fixes; the last round)

- Fixed: each poll reads the credential stamp before the identity, so an identity write between
  the two reads cannot pass an old email for a new sign-in.
- Left, for the pre-stable round (a time-based signal has these limits): identityBehind also
  reads true after a token renewal or where the app itself wrote the identity before the
  credentials, so the identity refresh skips its backup there (the exit-time, rotation and
  session-start backups still run) and a re-auth waits up to three more polls; after that wait
  the poll judges the email it reads, so a sign-in whose identity write stalls past it can
  complete under the old label until Claude Code writes the identity (the card then reads Other
  account at its next read); and the backup still reads its files after the check, a narrow
  window that was there before this lane.

### Review round 4 (an independent review of the whole lane; one fixer round)

- Fixed: the Feature Guide now gives the private window's two limits as a known issue (all
  private windows of one browser share one session while any is open; a policy can turn private
  windows off, and the browser then opens a normal window without telling the app), with the
  workaround and the guard behind them; the changelog line no longer says a private window
  cannot sign in as the browser's account.
- Fixed: a sign-in tab on this computer took the door's first step, so a held account's
  claude.ai address opened in the account's own window (and signed in its claude.ai web
  session). It now goes to the door as `local` and every link it shows opens in a private window,
  as the plan has it. A tab on another machine is unchanged.
- Fixed: a re-auth tab closed after new credentials landed but before the poll judged them gets
  one last look (credentials moved, signed in, identity not behind them), so the card reads
  Other account at once.
- Fixed: the Feature Guide's link sentence reads as a sentence; main's registered lookup is
  called as a plain function; the clickable sign-in address no longer selects itself on the
  click that opens it; the re-auth fixtures use reserved .example addresses.
- TerminalView.tsx's comment above its link door now says a sign-in tab's links go to the
  account's window or the private window (recheck NIT, fixed by the orchestrating session, with
  the guide's Other account sentence narrowed to a Claude sign-in on this computer). A Codex
  sign-in is not checked against its account anywhere: the Codex adapter reports no subject
  (no provider sets providerSubject), so decideReauth answers with the user's own choice
  (rebind: the account keeps its name on the new sign-in) and recordAuthCheck finds no subject
  to compare after a lapsed sign-in; a Codex sign-in tab on another machine is taken by its
  folder. The guide says so as a known issue (corrected at the beta.37 UXS1 merge check: an
  earlier wording claimed a separate account, a refusal or a hold, none of which Codex can reach;
  tests/wp1/reauth-staging.test.ts pins the no-subject answer). OPEN WORK: a Codex identity
  check, for example reading the signed-in email from the new sign-in's auth file as the remote
  launch already does.
- Files this lane edited beyond the plan's PR 2 list, each for the item named:
  account-profiles-handlers.ts (refreshIdentity keeps the label and answers otherAccount, the
  credential stamp's identityBehind; P2.5), hooks/useReauthAccount.ts (the check when a sign-in
  here ends; P2.5), preload/index.ts and types/electron.d.ts (the door's registry and local
  forms, P2.2; the identity answer and the stamp, P2.5), main/index.ts and
  account-web/private-window-source.ts (main's lookup handed to the browser sign-in through a
  seam with no imports; P2.4), tests/unit/main/spawn-site-inventory.json (the opener's new
  process start), and the conformance case's files under tests/integration (P2.3). Merged with
  the crash recovery phase 2 branch, this lane adds no conflict beyond the ones PR 1 already has
  (the same files and the same hunk counts, by git merge-tree at both tips).
