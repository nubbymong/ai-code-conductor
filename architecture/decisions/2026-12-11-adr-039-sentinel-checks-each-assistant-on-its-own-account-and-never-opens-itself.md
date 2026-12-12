# ADR-039: Sentinel checks each assistant on its own account, and never opens itself

- Status: Accepted (the owner approved the Services and Sentinel mockup v4 on
  the Agent Canvas with no notes, "Approved v1, canvas
  2db7e0ab91292cecba6c3577", 2026-12-11; the ask behind it: "We should
  probably uplift the sentinel UX as well to align with services
  location/format", and on R2: "I would prefer toast notififcations in that
  area to be session related."). Built by lane SVS of 2.1.3-beta.36 (PR 2 of
  the brief: Sentinel's main side and its overlay).
- Date: 2026-12-11
- Related: ADR-038 (the Services overlay's usage reads, PR 1 of the same
  brief), ADR-009 (adversarial review; tabled to the round before stable,
  #320)

## Context

Up to 2.1.3-beta.35 Sentinel ran one analysis for every assistant in use, on
one assistant (the one in use; with both on, the one Ask Conductor runs on),
as one account chosen in Settings (or the primary sign-in for Claude Code,
the review account for Codex). Its panel was a modal that opened by itself
when an analysis finished with open findings ("Auto-open findings panel", on
by default), and said its result in sentences. The title bar's Sentinel part
was a dot and a word.

## Decision

1. **Each assistant is checked on its own account.** Main keeps one record
   for each assistant (installed and tested version, models found and known,
   when it was checked, whether it runs now, why it could not run, and the
   account it ran on, with whether Auto picked it). The setting for each
   (`sentinelAccountProfileId`, `sentinelCodexAccountId`) left unset means
   **Auto**: the usable account with the least weekly use (signed in,
   active, under 100% weekly), the primary sign-in only on a Mac for Claude
   Code. A check that stops for its account under Auto is retried once on the
   next pick.
2. **Re-run takes an optional assistant** (`sentinel.rerun(harness?)`), so a
   row's **Use <account>** checks that assistant alone after it saves the new
   choice. The offer stands only on a row whose check ran on the account set
   in Settings and stopped for that account (a limit, signed out, inactive),
   and only when another account can run it. A check Auto ran offers none.
3. **Sentinel never opens itself**, at start-up or after a check, and shows no
   notice: the store's state push is a mirror only. The Auto-open setting is
   gone; a stored value is ignored. The overlay opens from the Sentinel part,
   or from an assistant's mark with that row open.
4. **The overlay is the Services frame.** It opens where Services opens, in
   the same frame (`services/useOverlayFrame.ts`, shared with Services), and
   one of the two is open at a time. One row for each assistant in use: mark,
   name, version, one result and a chevron. States, not sentences: the only
   reasons shown are why a check could not run, in two words.
5. **The result shows on the assistant's group.** A red count of breaking
   findings or an amber count of warnings sits over the assistant's logo in
   the title bar (no room taken; info raises none, muted findings are not
   counted); the Sentinel part says the worst result of the assistants in use
   with its dot alone.
6. **What counts.** A finding is listed when it is open or muted and reaches
   this setup (an info finding when it would as a warning); it counts when it
   is open. A finding that reaches nothing here is neither listed nor counted
   and stays in the copied report, under "Not reaching this setup".

## Consequences

- A user who never chose an account moves from the primary or review account
  to Auto. The release carries one warning line saying so.
- The overlay reads the accounts only while it is open (the Accounts page's
  own lines and main's last known figures, no sessions subscription), so a
  closed Sentinel costs nothing.
- `setStatus` gains `'open'` (Unmute). The state push carries an account id
  and an Auto flag only, never an email, a token or a path.
- The overlay drops the old sentences (the compatible verdict, the
  analysing line); the copied report keeps the last check's note.
