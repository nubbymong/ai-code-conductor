## 2026-12-08 -- beta.32 lane L5: the recheck's two findings (A9 timer test, Add list fallback)

The independent recheck of lane L5's fix round found one MAJOR and one NIT. Both are fixed
on the lane's branch; nothing else changed.

### MAJOR: the A9 timer test was flaky under load

- The test faked setTimeout and clearTimeout but read the real clock. `hold()` read the
  clock twice: the caller set `expires` from one read, and the timer's delay was
  `expires - now()` from a second read after the purge loop. When the clock moved 1 ms or
  more between the two, the timer fired 1 ms early, and the check that the question is
  still held 1 ms before its expiry went red. It failed once in the repo-wide guards run
  and passed on its own.
- Fix in the code: `hold()` reads the clock once. It takes the question without
  `expires`, sets `expires = now + CONSENT_TTL_MS` itself, and starts the timer with
  `CONSENT_TTL_MS` as its delay. The expiry and the timer cannot drift apart. The three
  callers (prepare, the question asked again, Connect) no longer set `expires`.
- Fix in the test: the test injects its own clock (`now`), which moves 1 ms at every
  read, as a loaded run's does, and fakes Date as well. No part of it reads the real
  clock. Under the old two-read `hold()` it is red on every run (the same "expected +0
  to be 1" the guards run saw), so the race is now pinned, not just avoided.
- Proof: red with the timer disabled (`if (q) return`), red with a second clock read
  for the delay, green otherwise; 20 runs of the file in a row, all green.

### NIT: an uncoded fallback sentence in prepare

- `prepare` sent `cand.why ?? 'It cannot be added.'`: a fixed sentence outside
  MACHINE_TEXT with no code. It was unreachable (`addable` is `!why`), and the
  inline-sentence scan missed it because the sentence followed `??`.
- Fix: `candidates()` now returns a narrowed type in which an entry that cannot be added
  always has `why` and `whyCode`; `prepare` sends those and no sentence of its own. The
  shared `RemoteAddCandidate` type is unchanged, so the page and its tests are untouched.
- The scan now also reads a sentence after `?? `, with a verify-the-verifier line for it.
  Red with the fallback put back; red with the scan's new branch taken out.

### Note for #320's pre-stable security round (ADR-009, plan section 7)

No adversarial pass ran in this beta (owner rule). The A9 touch is to the code that
holds the password typed at Connect: what is held, where, and for how long is unchanged
(memory only, dropped by its own unref'd timer at CONSENT_TTL_MS, 10 minutes). The
change only makes the timer's delay and the recorded expiry come from one clock read,
so the password cannot outlive its expiry by the drift between two reads, nor be
dropped before it. The Add list change sends the same text and code as before on every
reachable path.
