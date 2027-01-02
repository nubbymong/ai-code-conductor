## 2026-12-07 -- beta.31 lane L11n: the surface sweep's wording, after the independent recheck

Premise: the Opus recheck of lane L11 (branch docs/b31-l11-surfaces, tip b8617af76) found one
MINOR and four NITs, all in words this lane wrote or in its own fragment. The owner approved
the beta.31 scope on 2026-12-07 ("Yes") and plan v4 on the Agent Canvas the same day
("Approved"). Under the owner's standing rule of 2026-11-01 ("pre existing issues need to be
fixed ... not left"), each is fixed in new commits on top; none needed a new decision.

### What changed

- The canvas-decision warning in the changelog and the matching known issue in
  `src/shared/app-knowledge.ts` now say "a Claude Code tab the session helper holds on this
  computer that started while the HTTP Hooks Gateway was off". A held tab on another machine
  keeps its hooks on its holder whatever the gateway does (the helper's `takesInbox`), and only
  this computer's manager has the gate, so the item no longer reads as a held tab anywhere, and
  no longer reads as contradicting the sentence before it.
- Image paste into a held tab: both changelog sentences (the warning and the improvement line)
  now say "on this computer". A held tab on another machine has had the screen read since
  beta.21; the known issue already said so, and the changelog and the Feature Guide now agree.
- The pills: only a session of the second assistant has a Permissions pill, and a Claude Code
  session's Model pill was already on the strip. The four surfaces (the command bar page of the
  first-run flow, the Feature Guide's sessions section, the changelog's improvement line, the
  user guide) now say that session's Permissions and Model pills are on its status strip, beside
  Claude Code's Model pill.
- `CONTEXT.d/2026-12-07-b31-l11-surfaces.md`: the open point for README's images names all six,
  each with its reason (the left rail from before beta.27 moved Accounts, on every one; the
  v2.1.3-beta.23 footer and its usage chips, on the three full-window shots), and the heading
  of fix round 1 says eleven findings, not ten. No image is edited or removed: nothing can be
  recaptured on this PC.

### Tests

`beta31-release-copy.test.ts` and `onboarding-commandbar-step.test.tsx` pin each new wording
and its old wording absent. Each pin was run against a mutant that restores the old words and
failed there (the logs are in this lane's scratch folder); for the four pill sentences a
second mutant drops only the qualifier, and failed too.

The pill pins leave the second assistant's name out of both test files. WP1's legacy-assistant
gate matches any test file that holds it, and neither file held it before this round, so a pin
that spelled it would add two paths the ledger has no row for (the orchestrator owns the
ledger). The pins say `beside Claude Code's Model pill` and, as a pattern, `and a <word>
session's Permissions and Model pills`; the changelog line, the Feature Guide, the first-run
page and the user guide name the session kind in their own words. The gate is green on this
branch: no file it does not match today holds the name, and the one line added to
`docs/USER_GUIDE.md` that names it sits in a file the gate already matches.

### ADR-009 note for #320

Copy, docs, tests and this log only. No channel, check, credential or launch path changes, and
nothing in the SSH statusline blast radius is touched.
