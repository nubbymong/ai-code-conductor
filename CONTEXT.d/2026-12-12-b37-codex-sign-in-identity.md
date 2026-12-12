## 2026-12-12 -- beta.37 lane CODEXID: a Codex sign-in is checked against its account

Branch fix/b37-codex-sign-in-identity, base e20794e24 (loop/beta/beta37-aggregate). Closes the
Codex half of the sign-in guard (CONTEXT.d/2026-12-12-b37-sign-in-guard.md left it open).

### What changed

- A pure reader of who a ChatGPT sign-in names (cli-contract.ts parseCodexSignInIdentity): the
  ID token in the CLI's sign-in file (tokens.id_token), its middle part strict base64url JSON.
  The person (`sub`) is the subject; the ChatGPT account it acts in
  (`https://api.openai.com/auth`.chatgpt_account_id, the account id the CLI keeps beside its
  tokens) is the authority; the `email` claim is taken only as one clean address, for the label
  and the machines' compare. Both ids or nothing (a subject alone would hold recorded accounts).
  Refused, naming nobody: a file over 64 KiB, a token over 16 KiB, not three parts, bad base64,
  not JSON, a missing claim, an id over 256 characters or with a control, format or spoofing
  character or a space at either end, an email that is not one clean address. Never throws, keeps
  nothing, logs nothing.
- The bounded read beside the file's one constant (realm-folders.ts readCodexSignInFile,
  readCodexSignInIdentity): lstat a plain file within the bound, then readCheckedFile (no link
  followed, the device and file id the check saw, refused over the bound), the text handed
  straight to the parser.
- The adapter (auth-operations.ts whoSignedIn): status, and every sign-in result that leaves a
  managed realm signed in with ChatGPT (signed in, already signed in, not confirmed, failed but
  signed in anyway), carry providerSubject, providerAuthorityId and providerLabel (the email,
  when 120 characters or fewer, the registry's label bound). Read under the realm's hold right
  after the status run, bounded at 3 s. Never for an API key sign-in or the external home.
  index.ts wires the real read only when the realm folders are the real file system's; a test's
  folder tree reads none unless the test gives its own (testAuthPorts takes signInIdentity).
- No new decision code: decideReauth and recordAuthCheck engage as for any provider. Sign in
  again as another ChatGPT account (another person, or the same person in another ChatGPT
  account) is separate; as one another live account holds, a conflict; a lapsed sign-in signed
  in again in place as another account is held (sign-in-changed) until This is still my account.
- The upgrader rule: an account an earlier build set up has no subject; its first reliable
  reading is recorded with its label and holds nothing (the registry already adopted a first
  pair; the service now passes the label with it). Pinned on a registry literal shaped as
  earlier builds wrote it (schema 3 and 4) and through the service.
- The label is part of who is signed in: recordAuthCheck now writes it only when nothing drifted
  (a held account keeps its name); reconcileAccountSignIn records it. accounts-service.ts
  subjectOf copies the label with the pair.
- Remote: codexHostProfiles (remote-launch.ts) gives each account the email its sign-in here
  recorded (its label, only when one clean address), so signInStateOf compares it: a folder
  signed in as another email reads someone-else (Other account), never this account. No email
  recorded: taken by its folder, as before (folderMatch 'folder').
- Guide (app-knowledge.ts): the "not checked" sentences replaced.
  Changelog: one line in 2.1.3-beta.37.

### Credential paths touched (for the pre-stable ADR-009 round, #320)

- src/main/providers/codex/cli-contract.ts: parseCodexSignInIdentity, codexSignInEmail (sign-in
  file text and ID token claims).
- src/main/providers/codex/realm-folders.ts: readCodexSignInFile, readCodexSignInIdentity (the
  one read of a managed realm's auth.json).
- src/main/providers/codex/auth-operations.ts: whoSignedIn; status and login results.
- src/main/providers/codex/index.ts: realAuthDeps (the real read wired), testAuthPorts.
- src/main/providers/core/accounts-service.ts: subjectOf, checkInput (the label passed on).
- src/shared/providers/registry.ts: recordAuthCheck (label only without drift),
  reconcileAccountSignIn (label recorded).
- src/main/providers/codex/remote-launch.ts: codexHostProfiles (accountEmail to the machines'
  compare).
- tests/wp1/legacy-codex-retired.test.ts: the WP1.57 guard now takes one more use of
  CODEX_AUTH_FILE, the first argument of an awaited readSignInFile inside
  parseCodexSignInIdentity (directly or through a join); every other use is still flagged, with
  synthetic cases. This replaces "auth.json is never opened" (design 9.2) for the identity read.

### Open points

- An ADR for the design change (auth.json read for identity, not only probed) is not written in
  this lane. The ledger's WP1.57 evidence text still says the constant is used only by the
  probe; the orchestrator owns the ledger.
- The claim names (sub, chatgpt_account_id, email) come from the CLI's code and the helper's
  claims read; no real sign-in was read on this computer. If `sub` differs by sign-in method for
  one person, the account is held once and This is still my account clears it.
- Two accounts an earlier build set up on one ChatGPT sign-in: the first checked records it, the
  second is held (WP1.45: one sign-in is never two live accounts). Pinned, unchanged.
- On a machine the compare is by email alone (the helper reads no subject): the same person's
  two ChatGPT accounts share an email there, and the machine's own sign-in as that email is now
  taken for a Codex account (Machine's own), as for a Claude Code account. The guide's Machine's
  own sentence still names Claude Code alone (tests/unit/renderer/machines-nav.test.tsx pins its
  words; not this lane's file).
