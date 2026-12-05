## 2026-12-05 -- beta.30 lane L5 part 2: install, the helper's own scripts, Add and Check for a Windows machine, its route and its card (steps L5.3 to L5.6)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing, and screens S3/S4 v2, approved by the owner on
5 Dec 2026 with no notes (v1 had been rejected: "too busy", alignment and spacing). Part 1
(L5.1, L5.2, L5.7, L5.8) built the Windows script table's frame, the Windows probe and its
reader. This part builds the rest of lane L5 in the app. Built first: the three STEP 0 fixes
of the part 1 review (a backslash user name for an ssh of 10.6 or later, the usual-path note's
lead, the view test's escapes).

What changed, and why:

- L5.3 `scripts-windows.ts` gains install, commit and discard. The layout is
  `<LocalApplicationData>\aicc\<device id>\` with its owner file, `helper\<folder>\` (the row's
  three files: `aicc-helper.exe`, `conpty\conpty.dll`, `conpty\OpenConsole.exe`), `store\` and
  `sessions\`. Each folder is checked private before it is read (AiccPv): a real folder, not a
  reparse point, and its security descriptor, with the account's own SID written as `LA`,
  owned by the account, SYSTEM or Administrators, with no allow entry for anyone else.
  The upload is one exec per file: its bytes as base64 lines of 3072 bytes on standard input,
  decoded whole, its length checked, written, read back and hashed. The app checks each
  reported hash against that file's own manifest hash, and a mismatch discards the staging
  folder (`helper\.new-<first exec's nonce>`). Commit then moves the staging folder into place.
  An existing folder of the same three files is kept: a Check that installs the same build
  while a session runs it passes. A folder in use (Windows' sharing violation) gets one bounded
  wait (3 s) and one more try, then `file-in-use`.
- The standard input reader (fact F4): install reads standard input through the overlapped
  handle reader F4 measured as correct (`FileStream` on the standard input handle, opened for
  overlapped reads, then `ReadToEnd`). If the handle refuses overlapped reads it falls back to
  a synchronous `FileStream`. It never reads the console stream, which F4 showed can lose or
  alter bytes. With no such type it refuses (`no-stdin-reader`). Only install reads standard
  input. The anchor does not carry this reader: with its two starts it would not fit the
  2900-character budget. It waits instead through the helper's own `__echo` mode, a second
  start that reads standard input with the same Rust reader the bridge uses and ends when the
  input ends. The part 1 rule stands: each script stays within the budget, and work is split
  over more execs.
- L5.5 version, selftest, list, hold, anchor, bridge, unsession, remove and sweep. Before every
  start, each launcher hashes the three files and checks one launch hash. The launch hash is
  the SHA-256 of the three SHA-256s in .NET `BitConverter` form (upper-case pairs joined by
  `-`, the three joined by `,`), as lower-case hex. It is pinned by a vector. Anything else
  ends 97 with the `AICC-HASH` line. Form 1 starts the helper with the call operator, as a
  statement of the script. Form 2 is one function, defined once per script: it quotes each
  argument with one expression (doubling backslashes before a quote and at the end, then
  quoting) and starts the helper through .NET. The form table (F5.1) uses form 1 under every
  shell; form 2 is built and tested for a row that needs it. There is no form 3. A helper
  folder name is bounded to 40 characters. The Windows sweep starts no program, so the app
  runs `list` first to drop the records of holders that are gone. Every script fits the budget
  in both forms with its longest values, and each text is pinned by hash.
- L5.4 `machines.ts`. Add offers a config whose remote OS is Windows. The question is for the
  system the config names and lists only that system's files (C12). A Windows question has its
  own two lines and "Remote OS set to Windows". Provision runs C4's order: the sh probe first,
  unless the question or the record is Windows. `readPosixProbe` and `readWindowsAnswer` decide
  whether the other probe runs. The second exec reuses the first one's sign-in and is never a
  first connection. The Windows probe gets the two CLI names as its `L` value. A machine of the
  other system, either way, is asked again before anything is sent (S4). The new question has
  its own one-time token, its row's files only, the machine's mark and system line, and the
  sentence why. The machine's own architecture answer, else the process's, picks the row by
  equality (C8), so an x64 PowerShell on an arm64 machine takes the arm64 row. The record
  keeps the system, that answer, the home folder (a non-ASCII one, and one with a space, read
  back from the store), the ssh shell, SystemRoot, no Path, the three hashes and the
  self-test's job reading (`outside` is `left`, `inside` is `stayed`). The record's shell is
  the Windows PowerShell every script runs in. `launchHash(m)` is exported for the session and
  review lanes. `manifest.ts` reads a Windows row's two console files with its helper, each
  checked as the helper is.
- L5.6 S5's refusals in short words: a build before 17763 (Windows 10 1809, Server 2019); a
  language mode other than FullLanguage; an ssh shell the app does not know, or WSL as the ssh
  shell; WSL behind the Windows ssh server; a missing required variable; and a policy that
  blocks the helper's start. That last one is read when the hash passed, no version came back
  and the script's trap line names the error, and it is said on the card. `logoutCleanUp`
  reads a Windows machine's job reading: `left` is off, while `stayed`, or no reading, is on.
  The route and `index.ts`'s clean-up read follow it, so where Windows ends a holder with its
  connection a tab is not kept (no re-attach) and every holder starts from an exec kept open.
  The `windowsHost` route rule is gone: the record decides, not the config's remote OS. A
  WSL distribution reached through its own ssh server is added as Linux, and its card says its
  sessions last only while Windows keeps it running.
- The card, built as drawn (S3/S4 v2). The address is small and muted beside the name. There
  is one quiet system line (system, architecture, and "SSH shell <name>" on Windows) and one
  quiet line of what runs there (the CLIs, then the helper's version), with no helper-route
  line. One spacing scale: 4 px inside a part and 12 px between parts. A Windows card's kept
  line is muted; its not-kept line is a warning with a triangle and names no logind. The Add
  card shows the question's Windows lines with Details closed, and the asked-again card shows
  the machine's mark, its system line and the sentence why before the question. Linux and Mac
  cards take the same two lines, as the approved page draws them.

Proof: one local Windows PowerShell 5.1 run in a scratch folder, writing nothing in the repo.
It parsed every script text, both forms. It checked AiccPv: true for a real private folder;
false for a folder with another account's entry, a missing path, a file and a junction. It
checked the SDDL rule on twelve descriptors, and the launch hash for ok, mismatch (97) and a
missing file (97). It read a 4 MiB upload through a pipe and through a file handle (the
synchronous fallback). Form 2's arguments survived a round trip with a space, non-ASCII
letters, a trailing backslash, quotes and an empty argument. It ran the whole flow: install
three times, busy, short-upload, not-this-install, commit, version in both forms, a mismatch,
a commit of the same files while they were open (kept), discard, sweep, unsession and remove.
Unit tests: the scripts' pins and rules, the manifest's console files, provision through a fake
ssh that decodes each Windows command back to its script (x64, arm64, x64 on arm64, no answer,
MINGW, both WSL cases, a non-ASCII account, an account with a space, both mismatch directions,
each S5 refusal, a hash mismatch), the route and the card for left, stayed and no reading and
each shell's form, and the card's parts against the approved page. Each new test was seen to
fail with its change undone (21 mutants).

ADR-009 notes for the security-sensitive parts (planning #320; plan section 9): nothing a host
prints reaches a command line or a path. Each file's hash is checked against the installer's
manifest, never against host data, and the launchers check the three files' launch hash before
every start. Every value written into a script is checked against its allow-list first, as in
part 1. Each folder is checked private (owner and access list, and not a link or junction)
before it is read or written. A folder of another install is refused by its owner file, and
the staging folder is made only by its own first exec. The architecture answers only select a
row by equality. A host whose system does not match its question gets nothing: the question
is asked again with a new token before any write. The quoting function of form 2 is one
expression, tested against the Windows argument rules. The adversarial pass for these items is
owed before stable (tabled for betas by the owner's rule).

For L9 (user docs): with OpenSSH 10.6 or later on this computer, a `DOMAIN\user` name is refused
before the question (C14); `user@domain` works.

Open points: the session, kept-list and review callers (lanes L6 and L8) must pass
`launchHash(m)` and the record's script host to every Windows launcher. Until they do, a
Windows session start reports a hash mismatch, which is safe but does not run. The Windows
probe reads no CLI versions, so a Windows card shows the CLIs found without their versions
until a reader is added. The anchor's run on a real machine is the CI leg's (L7); here it is
covered by its parse, its pinned text and its line tests. The second probe is never a first
connection, so it accepts no new host key; where the user signs in with a password they type
(a machine whose configs keep none the app can use), its ssh may ask for it once more, which
this part does not change.
