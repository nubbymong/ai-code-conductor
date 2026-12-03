## 2026-12-03 -- planning #487: the probe P2 short-name test was Windows-only by its path; it now runs the same on Linux

The beta.26 aggregate's first Linux unit run (Test (ubuntu-latest) at c428cc29a; the remote
lane's dispatch-only runs skip the unit suite) failed one of 33201 tests:
`tests/unit/main/remote-machines-password-handlers.test.ts`, "a helper program in a folder whose
name has a letter outside ASCII is given to ssh by the short name cmd.exe gives it (probe P2)",
`expected +0 to be 1` at its first `vi.waitFor` (about 1 s, the default wait): cmd.exe's
short-name lookup was never asked. The same test was green on all four Windows parts.

- **Cause (shown).** The test made its helper path with the host's `path.join` under
  `os.tmpdir()`: on Windows a full drive path (`C:\...`), on Linux `/tmp/aicc-j...rgen-.../...`.
  `windowsShortPath` (`src/main/remote-helper/askpass.ts`) never asks cmd.exe about a path that is
  not a full drive path (`/^[A-Za-z]:\\.../`, pinned by `askpass-user.test.ts`), so on Linux it
  answered null before the mocked `execFile` was reached. Reproduced on Windows: the original test
  with its helper path given forward slashes failed the same way at the same line
  (`expected +0 to be 1`, :228); with only that drive-path check widened to a leading forward
  slash, it passed. That widening is red in `askpass-user.test.ts` (the paths never asked).
- **Production: unchanged.** The Windows build's helper path comes from `path.join` on win32 over
  Electron's `resourcesPath` / `getAppPath()`, so it is always a backslashed drive path; refusing
  any other shape is the intended rule.
- **The test.** It now gives the helper the Windows build's own path shape on every host (a
  fixed `C:\Users\J...rgen\...\resources\helper\aicc-helper.exe`), and the test file's `fs`
  mock answers `statSync` for exactly that path as a file (every other path is the real file
  system's), since a drive path can be a real file only on Windows. No wait was lengthened and
  nothing is skipped. Red under each mutant: the stub dropped (the program is not there), no
  start-up lookup (`warm`), cmd.exe from another folder, ssh given the long path.
- **Unproven here:** the fixed test has not been run on Linux in this round (it was run on
  Windows only); it builds no host path and its other inputs (`process.execPath`, the
  askpass server the file's other tests already run on Linux) are the same as before. The next
  Linux CI run is the proof.
