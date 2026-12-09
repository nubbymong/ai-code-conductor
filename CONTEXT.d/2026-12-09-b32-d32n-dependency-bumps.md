## 2026-12-09 -- beta.32 round D32n, the independent recheck of D32: dompurify to 3.5 and the Dependabot bumps (planning #320, #565)

Branch deps/b32-d32-security, base f24694e82. The owner approved the beta.32 scope on 2026-12-08
("Yes") and said "Dont worry just get on with it i trust your judgement" to the build. The
owner's standing rule for bugs that were already there, quoted exactly (2026-11-01): "pre existing
issues need to be fixed ... not left ... we dont just leave things as issues what are they - if
they need to be fixed we fix them". An independent Opus recheck of D32 found one MINOR and one NIT.
The MINOR is fixed in full; the NIT in part (jsdom is left for beta.33, below). The change is in
package.json, the lockfile and one new test. No source file changed.

### What changed

- Finding 1, MINOR, a flagged runtime dompurify in the shipped lockfile. dompurify moves from
  `^3.4.16` to `^3.5.0` in both places it is declared (the dependency, and the override that holds
  mermaid's copy to it), and the lockfile resolves to 3.5.1, the newest 3.x. The lockfile holds one
  dompurify copy and no nested one; mermaid takes the root copy. The two advisories (SAFE_FOR_TEMPLATES
  bypasses, fixed upstream in 3.4.18 and 3.5.0) were not reachable: nothing in `src/` sets
  SAFE_FOR_TEMPLATES. The shipped copy is no longer a flagged version, which is what the release
  check reads.
- Finding 2, NIT, four Dependabot bumps waiting as separate pull requests (#631 to #634). Three of
  the four are taken, with the same range moves as the pull requests, in one lockfile refresh with
  dompurify: zustand `^5.0.15` (locked 5.0.15), zod `^4.6.5` (locked 4.6.7, already past it), ws
  `^8.22.0` and @types/ws `^8.18.2` (ws locked 8.23.1, already past it; @types/ws locked 8.18.2).
  Each is locked at the version its pull request names, or the one already locked when that was
  newer, not at the newest in range (zustand 5.1.0 exists): a newer one comes in as its own
  Dependabot pull request. The pull requests are not closed or commented on here. The fourth, jsdom
  (#631), is NOT taken: see below.
- `tests/unit/meta/dependency-floors.test.ts` (new) holds each moved package at its new floor, both
  the range in package.json and the locked copy. dompurify is held on every copy in the lockfile,
  nested ones too; the others on the copy at the top of node_modules, because tunnel-rat keeps its
  own zustand 4 and chrome-remote-interface its own ws 7 on purpose. The checker is a pure function
  of the two parsed files, and the test runs each way it can fail on a copy put back to the old
  value, so each check is shown able to go red.
- Proof that each pin matters: a mutant per changed pin (the range or the locked version put back
  to the old one, the real file edited and restored byte for byte) turns the test red on exactly
  that pin's line: 6 package.json pins (dompurify twice, zustand, zod, ws, @types/ws) and 3 locked
  versions (dompurify, zustand, @types/ws; zod and ws were already locked past their floors, so
  only their range can go red).
- dompurify behaviour check: the sanitize pipelines of `markdownSanitizer.ts` (the strict
  GitHub and transcript one, and the memory one) were run on 17 inputs each (scripts, handlers,
  svg and math, noscript, template syntax, links in each scheme, nested lists, entities) with 3.4.17
  and with 3.5.1 under the same jsdom: no output differs.

### Left for beta.33, and why

- jsdom 30.0.1 to 30.1.2 (#631). It was taken first and the CI run on it (workflow_dispatch with
  windows_tests, run 48225047872, tip 4630ae89d) went red in all eight Windows test parts on four
  renderer tests, and on nothing else; the Windows build and native tests (npm ci) and the CLI
  conformance legs were green, so dompurify, zustand, zod and ws are not the cause. jsdom 30.1 depends on a
  new major of the css-color parser (6 to 7) and of the dom-selector engine (8 to 9), and the four
  tests read what jsdom reports: `footer-identity-pills.test.tsx` (the style attribute now writes
  `transparent 74%` where it wrote `transparent` inside color-mix), `canvas-bridge-exemptions.test.ts`
  ("declines when the TEXT colour does not resolve": the contrast check now gets a colour and
  reports color-contrast, not contrast-not-assessed), `account-panel.test.tsx` ("a card that closes
  while its Settings tab is hidden ... gives no focus to the hidden button") and
  `canvas-testing-evidence.test.tsx` ("takes keyboard focus out of the frame while the site is
  paused"). The lane could not reproduce jsdom 30.1 locally (its node_modules is shared and must
  not be installed into), and those test files are not this lane's, so jsdom stays at `~30.0.1`
  with its lockfile subtree as it was. beta.33 takes the move together with those four tests.
- vite 7 to 8 (#630) and the pull request that targets main (#649): a major build-tool move and a
  change on the wrong base; neither is taken.
- tar 7 to 8: a major of build tooling that app-builder-lib pins to `^7.5.7`; a dev dependency that
  never ships. Not moved.

### ADR-009 note (planning #320)

Not a security-sensitive path: no IPC or preload channel, Conductor MCP server, PTY argv, credential
or keychain code, updater verification or `webPreferences` is touched, and no runtime dependency
moves a major (dompurify 3.4 to 3.5 and ws 8.21 to 8.22 are minors; zustand and zod move a patch
or a minor inside their major). dompurify sanitises untrusted markdown, so the fail-closed check
was made: the move only raises the floor to the published fixed version, the allowlists and the
call sites in `markdownSanitizer.ts` are unchanged, and the differential above shows identical
output. An adversarial pass is not required for this change. The lockfile refresh ran with
`--package-lock-only --ignore-scripts`; the install in CI (`npm ci`) is the proof for the new
versions, since the lane's own node_modules is shared and still holds the old ones.
