## 2026-12-05 -- beta.30 lane L6: launches on a Windows machine through the session helper (steps L6.1 to L6.6 and L5's six hand-offs)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing. Lane L6 builds what a tab starts on a Windows
machine. Base: the beta.30 aggregate at 40ed31131 (beta.29 with L1, L7 part 1, L4, L2, L3, the
helper fix H1 and the whole of L5).

At the base, before any change: the typecheck, the WP1 legacy gate and the repo-wide guards
(337 files, 57 skipped as host-quarantined) were all green, so L5 and the helper fix H1 meet
cleanly.

L5's hand-off 6, its console-order mutant. L5 part 2's fragment says the mutant that swaps the
manifest's console-file order turns 4 tests red, with no run of it on record. Run again here on
the base: with `WINDOWS_CONSOLE_FILES` in `manifest.ts` swapped, 4 of the 34 tests of
`tests/unit/remote-helper/manifest.test.ts` fail (the rows in their fixed order, a Windows row
read with its two console files, each Windows row's files in WINDOWS_HELPER_FILES' order, and
the app's table against the packaging script's), and without it all 34 pass. The claim stands
as written; this is its run.
