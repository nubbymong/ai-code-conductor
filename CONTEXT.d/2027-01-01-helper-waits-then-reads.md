## 2027-01-01 -- The helper waits for a request before it reads it (#1020)

- `helper/src/hook_http.rs` (the tool events port): `readable` waits until a
  connection has something, `read_within` then reads what is there. No read has
  a time limit of its own any more. `poll` on macOS and Linux, `WSAPoll` on
  Windows.
- Why: a request's head was waited for with reads of 5 ms. On Windows on Arm a
  read whose bytes came just at that limit ended with error 997, and the helper
  hung up on the caller. Seen once in ci run 53152978579.
- Measured in run 53157776439 on `windows-11-arm`, the old code and the new
  one beside each other: 44 of 104,000 requests missed before, none of about
  236,000 now. On `windows-2025` an earlier measurement of the old code, about
  46,000 requests, never met error 997.
- Helper 0.7.2. `windows-sys` gets the feature `Win32_Networking_WinSock`; no
  crate is added. The "No networking" step knows `WinSock` too: only
  `hook_http.rs` may name it, and only for that wait.
- Nothing in the protocol changes, and the limits of a request are the same.
