## 2026-12-04 -- beta.29 lane L3: a machine's helper row is its system and architecture, never its architecture alone

Premise (aicc_planning#490, plan section 5.2): every lookup of a machine's helper took its
`uname -m` answer alone (`linuxHelperRow(arch)`, `bundledSha256(arch)`, the review proof record
keyed `x86_64` and `aarch64`). Once L1's table has a Mac row, that key collides: an Intel Mac
answers `x86_64`, as Linux x86-64 does, so a Mac record would read the Linux file's hash, route
its tabs through it and count as review-proven by the Linux PASS. L3 moves every site of
section 5.2 to the host's row before L4 lets any new machine in.

What changed (no behaviour change for the two rows of today):

- Add and the records (L3.1, `machines.ts`): the offered hashes in an Add's token and the file
  sent are keyed by row id; the probe's two answers pick the row (`hostHelperRow`); the record
  keeps the host's own `arch` answer; a record with no file named reads the row of its own system
  and architecture (an old record with no system still reads Linux x86-64). One marked condition
  keeps Add to Linux x86-64 and arm64; L4.1 removes it. Add and the Machines state read the host
  helpers; `bundledHelpersToday` keeps the build-level sentences in today's words and `rowWord`
  keeps the question's file names (x86-64, arm64) until L4.1 rewrites them.
- The cards, the routing and the session manager (L3.2): `views`, `routeSshTab` and the deps'
  `bundledSha256` take a host (`HostPair`; a record is one); the handler answers from
  `manifestSha256ForHost`. The state's files carry `id` and `name` in place of `arch`.
- The review proof record (L3.3): keyed by row id (`linux-x64`, `linux-arm64`), `provenFor(proof,
  host)`, `reviewProofKey(host)` exported; the refusal names the row, in today's words for the two
  Linux rows and for a host with no row.
- A scan test (L3.4): no file under `src/` names an old Linux-only export of `manifest.ts`; those
  exports stay in `manifest.ts` for the scripts and live files that still read them.

New unit tests pin the collisions with a hand-made Mac Intel record: its card and its tabs compare
with the `darwin-x64` entry and never the `linux-x64` one, a build with no `darwin-x64` file routes
it as no helper, and neither review counts it as proven. Each was shown failing against the lane
base's source. Existing tests changed only a key or an argument.

Left for later lanes: the live review file still writes the proof record by architecture (L5.7,
plan section 7.8); renderer test fixtures of the Machines state still carry the old `arch` field,
which nothing reads.
