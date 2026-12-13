## 2026-12-12 -- beta.37 lane CODEXID: a Codex sign-in is checked against its account

Branch fix/b37-codex-sign-in-identity, base e20794e24 (loop/beta/beta37-aggregate). Closes the
Codex half of the sign-in guard (CONTEXT.d/2026-12-12-b37-sign-in-guard.md left it open).

### What changed

- A pure reader of who a ChatGPT sign-in names (cli-contract.ts parseCodexSignInIdentity): the
  ID token in the CLI's sign-in file (tokens.id_token), its middle part strict base64url JSON.
  The person is the subject: the OpenAI user id in `https://api.openai.com/auth`,
  `chatgpt_user_id` else `user_id`, as the CLI itself reads it (codex-rs login token_data.rs
  parse_chatgpt_jwt_claims; review round F3: `sub`, which names the login method, was the first
  build's choice and is never read now). The ChatGPT account it acts in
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
  recorded: taken by its folder, as before (folderMatch 'folder'). A folder-matched account
  never takes the machine's own sign-in (review round F5).
- Guide (app-knowledge.ts): the "not checked" sentences replaced.
  Changelog: one line in 2.1.3-beta.37.

### Credential paths touched (for the pre-stable ADR-009 round)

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

### Review round (one round, every finding)

- F1 (MAJOR): an account an earlier build set up had no subject until something read it, and
  nothing reads it at start, so Sign in again took the user's answer and rebound it to another
  ChatGPT account's sign-in. accounts-service.ts recordFirstSignInReading: under the sign-in
  lease, before anything is staged, an account signed in with no subject on record has its own
  realm's status read and recorded by recordAuthCheck (first reading adopted, never a
  mismatch). The decision then compares with it. A reading of another kind than the record's
  holds the account before any sign-in runs. A reading that is already another live account's
  records nothing (round 3, below). A reading naming nobody changes nothing. The staging
  test that pinned "nothing ran in the old folder" now allows that one status run; an account
  with a subject on record gets none.
- F2 (MAJOR): the guide said the checks without their condition. It now says when the app knows
  who an account is, what is taken as the account until then (an earlier-build account signed
  out and signed in again included), and that an API key account or an unreadable sign-in is not
  checked this way. The beta.37 changelog line matches.
- F3: `sub` replaced by the CLI's own person claim (above). Proof: the CLI's source, read as
  published (names only; no real sign-in was read). Fixtures carry the user id, and a pin shows
  one person signing in another way is the same account.
- F4: realAuthDepsForTests (index.ts) and two wiring cases (a made-up file in a temp folder read
  through the real ports; the package's one call passing the real-folders flag). Both go red
  with the wiring line removed and the flag forced off.
- F5: signInStateOf never takes the machine's own sign-in for a folder-matched provider, so a
  Codex account never reads Machine's own (as before this lane); the email still tells a folder
  that is someone else's. The guide's Machine's own sentence stays right as it is.
- F6: ADR-043 amended (decisions 5 to 7): the bounded identity read and its limits, the
  registry's part, the remote compare, and the guard's tie to the read's parameter name.
- F7: a Feature Guide known issue for two earlier-build accounts on one ChatGPT sign-in, with
  its way out (Sign out of Codex, Still my account, Sign in again as the right ChatGPT
  account; or archive the duplicate), pinned through the service. Sign in again on an account
  held only by a subject conflict was considered and left out: it needs new decision code in
  beginAccountReauth, rebindAccountRealm and the sticky block (design 5.5).
- F8: the registry exports REGISTRY_LABEL_MAX and REGISTRY_SUBJECT_MAX; the adapter and parser
  use them.
- F9: the Codex Sign in again and Needs attention texts in the guide, the tip and the tour say
  another ChatGPT account too.

Credential paths touched in the review round (for the pre-stable ADR-009 round):
accounts-service.ts recordFirstSignInReading and its call in signInAgain; cli-contract.ts
parseCodexSignInIdentity (person claims) and CLAIM_ID_MAX; auth-operations.ts
ACCOUNT_LABEL_MAX; index.ts realAuthDepsForTests; remote-helper/host-accounts.ts
signInStateOf; providers/types.ts folderMatch (doc); shared/providers/registry.ts bound
exports.

### Recheck round (round 3: 1 MINOR, 3 NIT)

- MINOR: the pre-read made one case worse. Two accounts an earlier build set up on one ChatGPT
  sign-in, the first checked, the second not: Sign in again on the second recorded its old
  reading (the first's), found it taken, and held and refused it before any login ran, a dead
  end (Still my account fails for it with subject-conflict; the dialog pointed there). Before the
  pre-read the same press moved it to the right account. Now the pre-read records nothing when
  its reading is already another live account's (shared/providers/registry.ts
  readingHeldByAnotherAccount, a pure test beside subjectTaken, asked inside the same registry
  transition that would record it). The staged sign-in decides: as another person the account
  moves to that person; as the taken one it is refused at the decision (subject-conflict, the
  staged sign-in removed, nothing changed). Red first: the two-account case failed at
  872e2356f (refused before any login) and, with the check forced off, fails again. The old pin
  "held before any sign-in runs" changed its value on purpose; the pin that the second account
  is held at a CHECK (WP1.45) is unchanged.
- NIT: the Needs attention hover (providerAccountsStore accountState) reads "signed in a
  different way or as another account" and the hint under The same account as before in Sign in
  again says another account becomes a new account (not "ChatGPT account": the dialog is
  provider-neutral, and a provider-name check there trips the provider-name ratchet); five pins
  changed their value on purpose (accounts-ledger, accounts-cards-page, accounts-line-parity,
  provider-accounts-store, accounts-dialogs). The hint is chosen by the account's sign-in in
  round 4 (the next section).
- NIT: the orchestrator sanctions the WP1.57 guard edit (tests/wp1/legacy-codex-retired.test.ts).
  The two ledger entries that said CODEX_AUTH_FILE is used only by the absence probe (the
  auth.ts entry's evidence and the account-identity.ts entry's resolvedEvidence) now name the
  bounded identity read; text of those two fields only, no path, predicate, disposition, digest
  or head field.
- NIT: the codexHostProfiles doc comment in remote-launch.ts is re-wrapped (comment only).

Credential paths touched in round 3 (for the pre-stable ADR-009 round): accounts-service.ts
recordFirstSignInReading (the new skip; its transition); shared/providers/registry.ts
readingHeldByAnotherAccount (new, pure, writes nothing). The renderer texts and the ledger
text are not credential code.

### Recheck round (round 4: 2 MINOR, 1 NIT)

- MINOR: the hint under The same account as before said another account becomes a new account
  for every account. That holds only where the account is signed in now (signed in again in a
  new folder). Signed out, expired or not yet checked, it signs in again in its own folder and a
  sign-in as another account is held for the user to confirm (sign-in-changed, reauth-staging
  pins it). The hint is now chosen by the account's lastKnownAuthState, not by provider, so the
  provider-name ratchet holds: signed in keeps the text; any other state reads "A different kind
  of sign-in, or another account, waits for you to confirm it in Accounts." accounts-dialogs
  pins both (signed in, expired, signed out); red first (2 failed at the old source).
  The round 4 recheck (MINOR) found both texts wrong for an API key, which names no account
  (another key is taken as the account, signed in or not), and the second too wide for an
  account with no identity on record. The orchestrating session made the hint follow the
  account's method as well (a method check, not a provider one): an API key reads "A different
  kind of sign-in waits for you to confirm it in Accounts; another key is taken as this
  account.", and the not-signed-in text reads "A different kind of sign-in, or an account other
  than the one on record, waits for you to confirm it in Accounts." Pinned: signed in, expired,
  signed out, and an API key.
- MINOR: a private ticket's number was in the fragment (three places, now plain words) and in
  the bodies of commits fc385465e and 5a374110a. History is not rewritten, so the squash into
  beta needs an explicit body without those two lines. Searched the whole lane diff (added
  lines) and every lane commit body for a private ticket's number or a private tracker's name: only
  that one number, in those three fragment lines and those two bodies, and nothing else.
- NIT: five more current texts for a held account gave only the one cause. They now say "signed
  in a different way or as another account": the Insights roll-up Left out reason
  (CODEX_NEEDS_ATTENTION, now pinned in insights-codex-rollup), the Feature Guide's session
  sentence and Switch sentence, the Switch Account tip, and the User Guide's session sentence and
  Needs attention entry. app-knowledge.test.ts pins changed their value on purpose. Old changelog
  entries and the S8 line of the release-qualification evidence (a record of what an earlier
  build showed) stay as they were.

Credential paths touched in round 4: none. The hint is a renderer text chosen from a state the
snapshot already carries, and the rest is wording (a constant string, the guide, the tip, the
User Guide).

### Open points

- The Sign in again hint says "another account", not "another ChatGPT account": naming ChatGPT
  needs per-provider copy (a field on the renderer provider descriptor), not a provider-name
  check in the dialog.
- The claim names are from the CLI's published source; no real sign-in was read here. If a
  token ever lacks both user id claims, the sign-in names nobody and is not checked.
- On a machine the compare is by email alone (the helper reads no subject): the same person's
  two ChatGPT workspaces share an email there and are not told apart.
- A pre-read reading that is another live account's, on an account that is also of another kind
  than its record, records nothing and so does not hold it before the sign-in; the staged
  sign-in's own recording still blocks a kind that differs, as before this lane.
