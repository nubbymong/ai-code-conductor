## 2026-12-26 -- beta.44: a run of the Codex typing suite ends only once its programs are gone

- CI run 51901743212, job 160466567246 (Codex CLI minimum, windows-2025), at 5a1f0c6cd: case (f) of the typing suite
  could not start Codex, which failed on its own state database (disk I/O error, code 1546). The same job passed in
  the dispatched run of the same commit (run 51901741958).
- The typing suite asked a run to end and waited half a second. On Windows Codex runs under its Node launcher, and the
  native program can still hold the database when the next run starts on the same CODEX_HOME. Read from the code, not
  proven. The rights suite met the same error before and waits for the programs of a run; the typing suite now does the
  same, with the same helpers.
- Tests only, no app code. The other harnesses of that file still wait a fixed time after they ask a run to end.
