## 2026-12-31 -- the end-to-end files that ran in no job have one (#968)

Twenty `tests/e2e` files were started by no workflow, four of them named as
evidence in `tests/wp1/traceability.json`. `.github/workflows/screen-tests.yml`
now runs them on windows-2025, each file on its own with no retry, under the
rule ci.yml uses for its full run. A unit test fails when a spec file has no job.

What was out of date in them: the model menu carries a row's value as
`data-value`; the Machines page shows This computer with the session helper on;
Settings is no longer opened by a title attribute; and the app gives Codex its
Windows sandbox at every launch, so the real-Codex launch sees no sandbox menu.
The link test's pointer now comes from another row, because xterm keeps what it
last read for a row.

The session helper has to stand beside the built app for an unpackaged run
(`out/main/helper/target/release/`), or the app runs as one with no helper.
