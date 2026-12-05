## 2026-12-04 -- beta.29 step L7.2 review fixes: stale fixture sentences, the Windows refusal pinned, the writer folded

The independent review of step L7.2 and the remote label (the 2026-12-04 fragment before this
one) found two MINORs and two NITs, all fixed here in new commits on top.

- Stale quotes of a deleted sentence (MINOR). The L7.2 search looked for the deleted names, not
  their text. Two renderer fixtures (remote-machines-section.test.tsx and
  remote-machines-list.test.tsx) still passed the old NO_LINUX_HELPER sentence as the reason a
  build offers no Add, and one checked that the page shows "no Linux session helper". Since L3
  the main process sends NO_HOST_HELPER, so that sentence was one no code makes. Both fixtures
  now take NO_HOST_HELPER itself; the section test checks "no session helper for another
  machine". The scan test now also fails on any file under src/ or tests/ that quotes either
  deleted sentence (NO_LINUX_HELPER, CHANGED_LINUX_HELPER), by file and line; with the old text
  back in both fixtures it names both files and the section test fails too.
- The Windows host's Add refusal (MINOR). The review said no behaviour test pinned it. One did
  half the job: the Add list case checked that a Windows config is not addable and matches
  /Windows/, so a skipped branch was already red there (three cases fail with it skipped). What
  nothing pinned was the sentence. A new machines.test.ts case checks the exact words from the
  list and from prepare (nothing sent to any machine), and that the same config on a Unix
  remote is addable. With the old sentence back, that case fails.
- manifestFor (NIT). It had one caller after L7.2, so its rows and noneThere parameters did
  nothing. hostHelperManifest in scripts/write-helper-manifest.mjs now holds its body, with the
  same problems in the same words (the verify-bundled-helper and manifest tests pin them: nine
  cases fail when the none-there wording or the only-present test is changed). The header said
  the remote helper device check was "x86-64 only"; since lane L5 each leg builds its own row's
  helper only and writes its manifest with --only-present, so the header and one
  verify-bundled-helper.test.ts title say that.
- Item B against plan step L4.1 (NIT). The plan kept the Windows sentence ("The Windows
  sentence at :708 stays"); item B changed it. That is the lead's call under the owner's rule
  to decide by what the user sees, not an owner-approved design, and the owner may override it.
  The pull request body for the beta.29 aggregate (step L7.6) should say so in one line, in its
  in/out list or its surface sweep: item B departs from plan L4.1 (the Windows Add refusal now
  names Macs), as the lead's call.

Checks: typecheck; the touched tests and the seven workflow-reader tests; the WP1 legacy gate
(first and last, green, its matched paths unchanged); the CI guards over the touched tests.
