## 2026-12-08 -- beta.32 lane L5: machines in main (planning #540, #535, #551)

Plan v3.3 (D34, D38 to D41, D43, D55 to D57; section 5's L5 tests; F12). Base
04709298c. The owner approved the beta.32 scope on 2026-12-08 ("Yes") and the build
("Dont worry just get on with it i trust your judgement"). Four steps, each in its own
commits: L5.1 the name, L5.2 Connect, L5.3 the machine's own sign-in, L5.4 a machine with
no saved config. Then the tools reading, a kept session's start time and the reason codes.
L5.5 (a key file) is not built: it waits for the mockup's approval.

### What changed

- L5.1 (D39, D43): the probes read the machine's own name (POSIX: macOS's LocalHostName,
  else `hostname`, else `uname -n`; Windows: COMPUTERNAME), at most 256 bytes, as hex. A
  machine is named after itself (`hostName`); Rename (`MACHINES_REMOTE_RENAME`) keeps a
  name of the user's (`customName`) and an empty name gives its own back. A Check renames
  a machine that kept a config's label, never one the user named.
- L5.2 (D38, D40): Connect (`MACHINES_REMOTE_CONNECT`) takes an address, a user, a port
  and Key or Password, checked by the patterns Add uses. A machine added already at that
  user, address and port answers as itself before any contact (kind `existing`, for Open).
  Else the first connection and the probe alone, nothing written; a probe that reads the
  host key of a machine added already, with the same user, answers as that machine. Else
  the install question on a one-time token, which Add takes as today. Host keys are read
  on POSIX machines only (`/etc/ssh/ssh_host_*_key.pub`, kept as SHA256 fingerprints).
- L5.3 (D41, D56): with Password, the password is typed in the sign-in question ssh asks
  (REMOTE_SIGN_IN_ASK / REMOTE_SIGN_IN_ANSWER, keyed user@host:port) and never travels in
  the Connect request. Add keeps it in the credential store under `machine:<device id>`
  and the record says `signIn: 'password'`; a key that let them in means `signIn: 'key'`
  and nothing is kept. The askpass reads the machine's own password first, then the
  configs'. Remove takes it out. Where the store is not available, Password is refused
  before contact; Key still connects.
- L5.4: a machine with no saved config runs its Check, the list of its sessions, End,
  Remove and its sign-in tab from its record (tests only: nothing needed changing).
- Tools (D34, D55): a Check with a helper of 0.2.0 or later runs the tools mode after a
  passing self-test and keeps the reading in the record (`tools`); one that does not read
  leaves no stamps and the Check still passes. This computer's reading has its own call
  (`MACHINES_TOOLS`): the bundled helper file run with `tools` alone, no manager, 12 s
  bound, one run at a time, an answer kept 60 s, Refresh runs it again
  (`src/main/machine-tools.ts`).
- A kept session says when it started (`startedAt`, from the holder's own record).
- Reasons (D57): a code beside every sentence main sends the Machines page, and main fills
  every slot the contract opened (fix round): This computer's status parts and a failed
  status (`detailCode`); the list's state (`bundledCode`); a card's Needs Check by another
  helper (`lastCheckCode`) and a failed Check's detail as data (`lastCheckData`); its SSH
  Persistent row (`persistentCode`); the Add list (`whyCode`, `whyData`); the question
  asked again (`againCode`); a machine whose sessions were not listed (`whyCode`); and
  every refusal of prepare, Connect, Add, Check, End and Restart, busy and added-already
  included (`messageCode`). The self-test while the helper is off reads
  `self-test-not-available`. A code's data crosses bounded and on one line
  (reasonDataText); a text with no code (an ssh error, another machine's output) crosses
  whole as data, bounded the same way (`messageData`, `whyData`). Codes added to the
  words file: `machine-not-listed`, `name-refused`, `being-added`, `machine-busy`,
  `config-not-found`, `no-system-helper` and `question-expired`. The reason-codes test
  builds each slot and goes red for a sentence written inline in a return.
- The Add list by machine (D40; `addMachines` on the remote list): one entry per user,
  address and port the saved SSH configs reach, inactive ones included, each config under
  it in the configs' order, and the added machine's id for Open.
- Live: `tests/live/remote-machine-tools.live.ts` (new) for the six host legs (F12 and
  the tools reading). It is NOT run in CI by this lane, so it is not tested yet: ci.yml is
  lane L11's (D8), and the step that runs it is handed over to L11.

### Decisions taken inside the lane

- Known gap (D40): a Windows machine's host keys are not read, so its duplicate is found
  by user, address and port only; the same Windows machine reached at another address is
  offered as a new machine. The Windows probe is at its length bound (2860 of 2900), and
  a separate read (`%ProgramData%\ssh\ssh_host_*_key.pub`) needs a new script in both
  tables (scripts-windows.ts WINDOWS_SPECS satisfies `Partial<Record<ScriptName, ...>>`)
  that only a real PowerShell on the CI Windows legs can prove. Left for a later 2.1.3
  beta.
- Merging alone: L5.1 (575841c3b, 2048cfd0f, 8e8103d8f) names a machine after itself,
  which breaks the live review check's footer; 367cf7149 fixes it and applies straight on
  L5.1 (the live file is untouched between them). It travels with L5.1.
- A machine added from a config keeps no `signIn` field (as beta.31): it signs in from
  its config, as before.
- A sentence a tab shows in its own terminal (a report's, the four in brackets) keeps no
  code; it is named in the codes table as such, and the test goes red for any sentence
  left out of the table.

### Notes for #320's pre-stable security round (plan section 7)

No adversarial pass ran in this beta (owner rule). What the round should look at:

- A5, A6: the tools line is read strictly: version 1, only the known tools of the
  machine's system, each once, three booleans, counts within MACHINE_TOOL_COUNT_MAX, the
  line within MACHINE_TOOLS_LINE_MAX; anything else gives no reading. No string from the
  line is kept or shown. This computer's run: the bundled file in the app's own folder,
  `execFile` with no shell, a fixed argument, a limited environment, output bounded, one
  call from the app window only with a refresh flag as its one argument. On Windows the
  default install is per user (NSIS, not per machine: `%LOCALAPPDATA%\Programs\...`), a
  folder the user's own programs can write, and the tools run starts the bundled
  `resources\helper\aicc-helper.exe` there with no hash check against the manifest. The
  round should decide whether it checks the hash first.
- A7: the machine's name is text from that machine. It is bounded (REMOTE_MACHINE_NAME_MAX,
  no control or format characters) and shown beside user@address:port in the question.
  A machine can name itself like another; the target beside it is what tells them apart.
- A8: Connect takes an address, user and port from the window, checked by the same
  patterns as Add before any ssh. The host-key duplicate is the machine's own claim: a
  machine can only make itself look like a duplicate (and be offered Open); it never
  changes another record. Rename's bounds are the name's; nothing reaches the machine.
- A9 and the askpass: the password never crosses the Connect channel. It is held in
  memory only while its question is open and while its Add runs: a timer of its own
  (unref'd) drops the question and its password at its expiry (CONSENT_TTL_MS, 10
  minutes), with no later call needed; before the fix round it lasted until some later
  Add, Connect or question purged it. Then it is kept in the credential store under `machine:<device id>`, a key the renderer's
  credential door refuses; it is never in the record, a log or an answer to the window.
  The askpass asks the machine's own password first, then the configs'; a store that does
  not read says so and does not fall back. Remove deletes it. Without the store, Password
  is refused; nothing keeps it anywhere else.
- A16: a code picks a line from the app's own words file; a code's data and an uncoded
  reason are text from a system error or another machine. Main bounds both (an uncoded
  message crosses as its bounded `messageData` beside the message, which stays for the
  log and older readers); the page (lane L6) draws every such text as plain text on one
  line with its hover.
