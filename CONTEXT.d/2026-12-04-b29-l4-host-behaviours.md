## 2026-12-04 -- beta.29 lane L4: Add takes a Mac and a 32-bit ARM Linux machine, and the host behaviours that follow

Premise (aicc_planning#490, plan section 7.4): after L3 every lookup of a machine's helper is by its
row of the host table (its system and architecture), but one marked condition still kept Add to
Linux x86-64 and arm64. L4 opens that gate and makes the behaviours a Mac or a 32-bit ARM machine
needs, one commit per step.

- L4.1: Add takes every row (`machines.ts` provision). A host with no row is refused with the rows
  this build carries, armv6l with its own sentence, a build without the row's file by the row's
  name. The question names files by row name; the build-level refusals are `manifest.ts`'s own
  (`bundledHelpersToday` is gone). The Windows candidate sentence is unchanged.
- L4.2: the probe reads `sw_vers -productVersion` (64 bytes, as hex); the app keeps it for a Darwin
  probe only, and only when it is a version, so a card says "macOS 15.1". armv7l and armv8l read
  "32-bit ARM".
- L4.3 (D8): a Darwin record reads `off` for logout clean-up, so an SSH Persistent tab on a Mac is
  kept until ended and its card has no note. Linux records read as before.
- L4.4 (D7): a row with no vendor CLI build (linux-armv7) passes its Check on the helper's self-test
  when no CLI is found, and its card says what runs there (switch on only). Every other row keeps
  the rule; its sentence is now the exported `NO_CLI_FOUND`, for L5.10.
- L4.5 (D13): the private-folder check takes macOS's `@` only when `ls -lde` prints one line (no
  access list); `+` is still refused. A text pin runs on the host; the real-sh cases are in a
  quarantined file (CI and VM only).
- L4.6: one function, `hostLang`, gives LANG where the host gave none: en_US.UTF-8 on a Mac,
  C.UTF-8 elsewhere, at the run environment and both launches.
- L4.7: the Windows-host and no-helper reasons and steps, the Settings switch text and How remote
  tabs work name Linux and Mac machines; the platform and Windows-host gates are untouched.
- L4.8 (D12): F9's line from the macOS job (run 47328573078) was FILE and KEYCHAIN AFTER UNLOCK, so
  FILE holds: no refusal is added, and a unit test pins that a Darwin record's sign-ins read, state
  and bind as a Linux record's do. KEYCHAIN AFTER UNLOCK goes to the follow-up ticket only.
  Limits of that reading (plan section 5.9): a throwaway keychain on a CI runner is not a user's
  login keychain on a Mac, and FILE shows the read side only, never a sign-in's own write over SSH.

Every new behaviour test was shown failing against the source before its step (the D12 one against
two refusal mutants). Existing tests changed only where they pinned the refusal L4.1 removes, or its
user-facing form in the not-yet list.

Left for later steps: the macOS script fixes and F11's answer (L4.10, after L5.8); the review clause
"on Linux x86-64 so far" (L7.4); older "until L4.1" comments in two review test files (L7.4 and
L3's owners); the user surfaces sweep (L6 and L7).
