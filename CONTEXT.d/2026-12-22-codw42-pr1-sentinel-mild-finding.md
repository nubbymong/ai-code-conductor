## 2026-12-22 -- Sentinel lists a deprecation that still works (#845, first part)

- The reply of the analysis holds a second list, deprecations. Each one is a mild
  finding (info) with the app's own title prefix and note, matched to the notes
  and cleaned as a break is. A break of the same passage wins, and an absent or
  malformed list is an empty one. The note says what was read: "The release
  notes call this a deprecation that still works. An update of the app moves off
  it once there is another way."
- The store keeps a mild finding open at a load (an info finding is a leftover
  only when it has no surface), asks the list of handled changes about warnings
  only, and lets a warning take a mild finding's place (open again, a mute kept).
  A mild finding takes the place of a warning the app closed as handled (an
  earlier check had stored it), never of one the user dismissed or muted.
- Both prompts ask for the two lists, with one shared paragraph. A cut of the
  notes now keeps the lines that say "deprecat" (20 in all, 300 characters each):
  Codex 0.179.0 says it at character 14,606 of its notes. A cut goes back to a
  line end only when one is near, so the start of a very long line is still sent.
- The line of 0.179.0's startup notice is a second handled change (run
  50975073687). The launch is unchanged: the warning is Codex's, and Known issues
  says what it is and how to clear it.
- A finding's details now show the note of an info finding. Nothing else gains
  that line today: no info finding of the model checks has a note.
- Not measured: whether the model, asked about 0.179.0, lists the line. Re-run in
  Sentinel on an installed 0.179.0 is where it would show.
- Left for later parts of #845: the CI check that reads Codex's startup warnings,
  the hint row of a narrow pane, the last spinner title, and the ADR-049
  amendment; then `codex exec --effort` once Codex 0.180.0 is out. Raising the
  newest tested Codex is its own lane.
- ADR-009 note: none of its paths is touched (no IPC or preload, no MCP server,
  no PTY argv, no credential code, no updater, no webPreferences, no dependency).
  Release notes stay untrusted input: a reply cannot choose a mild finding's
  severity or note, both lists are cleaned the same way, and the kept lines are
  bounded. No adversarial pass in this lane.
