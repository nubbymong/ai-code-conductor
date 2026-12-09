## 2026-12-09 -- beta.32 round F4n, the independent recheck of F4 and the L15 open point: six findings (planning #551, #540, #567, #553, #565)

Branch fix/b32-f4-followups, base 40d6975f0. The owner approved the beta.32 scope on 2026-12-08
("Yes") and said "Dont worry just get on with it i trust your judgement" to the build. The
owner's standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". The owner's rule for UI text (2026-12-08): no explanatory
sentences; a state plus 1-3 word actions (#565). An independent Opus recheck of F4 found five
NITs (findings 1 to 5, the first three from round F3 and two from step L5.5) and the orchestrator
added one more from lane L15's second round (finding 6). All six are fixed here.

### What changed

- Finding 1, a stale number. The tab overflow test's "open tab is always brought into view"
  comment said 16px in from the edge; the reveal pad is 34 (`REVEAL_PAD`, clear of the 28px fade).
  Comment only.
- Finding 2, scope honesty. The F3n fragment said the recheck "found four NITs"; it found five
  (one of them the F2n fragment's wording), plus the two MINOR items the orchestrator added.
  The fragment is edited because the finding names it. Commit 73a6f9bda's body still says
  "four NITs" over five bullets: it is pushed, so it stays (no force-push).
- Finding 3, a React warning. `machineCardStyle` set `background` together with
  `backgroundRepeat`, so each re-render between lit and off logged "Updating a style property
  during rerender (background) when a conflicting property is set (backgroundRepeat)": on every
  Machines card (already there) and, since F3, on every Accounts card. Both branches drop
  `backgroundRepeat`: every layer is a gradient the size of its own padding or border box, so
  repeat changed nothing on screen. The function's doc says why.
- Finding 4, revoked host keys. `hostKeyNotKnown` read only one of OpenSSH's revoked-key
  outputs as a key that stands refused. It missed the key's own banner ("REVOKED HOST KEY
  DETECTED") with "The ED25519 host key for X is marked as revoked.", and the RevokedHostKeys
  line ("Host key ED25519 SHA256:... revoked by file ..."); all three strings are in the ssh
  this computer ships, each ending in "Host key verification failed.". On Fill from a saved
  password config, a machine showing a revoked key was read as "not known yet": Connect started
  a second ssh with accept-new and logged "its host key is not known yet", which was not true.
  No password went either way (OpenSSH refuses a revoked key before any sign-in, in every
  StrictHostKeyChecking mode), so it was an extra connection and a false log line. The three
  phrases join the exclusion; the doc comment lists every line OpenSSH says.
- Finding 5, scope honesty. The step L5.5 fragment said the record never says `password` with no
  password anywhere. Connect checks the credential store only on the Password side; on the Key
  side, when the key fails and the user answers ssh's question while the store cannot keep the
  answer (Linux with no keyring), Add logs "its password could not be kept in the credential
  store; its next sign-in asks for it" and the record still reads `password`, because that is
  what let the machine in. Decision: keep the behaviour, which is the same as the Password side's
  and tells the truth about the machine (recording `key` would send it to a sign-in it refuses),
  and reword the note. A comment at the code says so; a test pins the behaviour.
- Finding 6, dead words. Lane L15's second round removed the lost-terminal success notes (a
  restart that worked says nothing). `tab-toast-words.ts` still held four `NOTE_RULES` for those
  sentences and `LAUNCH_WORDS.lostSession` and `lostTerminal`. All six are removed (no behaviour
  change: nothing gave those sentences). Kept, still used: `LAUNCH_WORDS.notCarried`,
  `argsLeftOut`, `planModeOff` and `usualPath`, and the Disconnected toast's own words for a
  terminal lost again (`TOAST_WORDS.disconnected`; the sentence is its hover).

### Tests

Each changed pin was run red under its own mutant, each restored byte for byte (hash checked):
the card style with `backgroundRepeat` back in the lit branch only, the off branch only and
both; a repeat added at the Accounts card alone (the unit pin passes, the render pin logs the
React conflict and goes red); the exclusion with each added phrase dropped on its own (banner,
"marked as revoked", "revoked by file") and with all three dropped (the three new pins red, the
older pin green); Add recording `key` when the store cannot keep the answer; Add's log words
changed; `LAUNCH_WORDS.lostSession` back; a rule for the lost-terminal sentence back. Findings 1
and 2 change a comment and a fragment, so they carry no pin. One mutant tried and dropped: an
extra save call in Add's not-kept branch changes nothing a test can see (the unavailable store
keeps nothing by construction), so it is no mutant. New and changed pins:
`accounts-cards-page` (the style, and a card going lit and off logs no style conflict),
`machine-key-file` (`hostKeyNotKnown` with OpenSSH's own revoked banner and RevokedHostKeys line,
Connect not asking again for each, and the store that cannot keep the answer) and
`tab-toast-words` (no rule and no state for the lost-terminal sentences).

### Open points

- `tests/unit/renderer/tab-toast.test.tsx` still uses the text "Helper lost session" as an
  example notice for the store's queue behaviour (a string, not a reference to the removed
  words). It is a store test and gives the string no meaning; it was not in the finding.

### Security (ADR-009, #320)

No adversarial pass ran in this beta (owner rule). One main-process change, narrowing a
reading: `hostKeyNotKnown` (`src/main/remote-helper/ssh-exec.ts`) now refuses to call a revoked
key "not known yet", so Connect starts no second ssh to a machine whose key OpenSSH refuses as
revoked. It adds no channel, no shared type, no argv, no credential path and no script; the
saved password is still sent only on a host key ssh already knows. Finding 5 adds a comment and
a test to `machines.ts`, no code. Nothing in the SSH statusline blast radius is touched.
