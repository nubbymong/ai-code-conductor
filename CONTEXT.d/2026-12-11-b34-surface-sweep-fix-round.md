## 2026-12-11 -- beta.34 lane SWP34, the review fix round

Lane SWP34 (branch docs/b34-surface-sweep, base 62cac7e48). The independent review of the
sweep (CONTEXT.d/2026-12-11-b34-surface-sweep.md) found one MAJOR, two MINOR and four NIT
points. All seven are fixed in new commits on top; none was judged wrong.

### By finding

- MAJOR, the Machines card (src/renderer/training-steps.ts): it still said a session on another
  machine has a Restart menu with "Restart Claude Code on" the machine, which lane RS removed.
  It now says the same Restart as every tab, at the right of its status line, installing a
  waiting update first (the README's words). The sweep's own test had passed over the line
  because the card writes the words in Markdown bold: the test now strips Markdown before it
  matches, also looks for "Restart Claude Code on", and has a case proving the missed line is
  caught. The tips check reads through Markdown the same way. The beta.26 copy test pinned the
  old line and now pins the new one. The earlier fragment's claim that no card named the menu
  was wrong for this card.
- MINOR, the 5 s hold at an SSH password prompt (changelog warning and known issue): the words
  "(not an SSH Persistent one)" went past the VM evidence, which closed one kind of tab only,
  and the close path calls the same kill for a persistent tab on the usual path. Dropped from
  both, and CHANGELOG.md regenerated. The known issue also said "it ends by itself" twice; once
  now.
- MINOR, the Ask Conductor card: it now has a highlight and a bullet for lane AC's band above
  the prompt and the /machines and /accounts panes (Claude Code 2.1.337 or later). The card's
  variant for a user without Claude Code gets its own bullets (the earlier four), so neither
  line shows there.
- NIT, the Tokenomics card: summary and bullet say on this computer, as the page header does.
- NIT, the update screen: "A Memory page." told upgraders the page is new (it is from 1.5.38).
  The line is now "Memory, as one tree.", and its description names the page.
- NIT, the freeze entry (src/shared/app-knowledge.ts): the off reason is now a stable build, a
  test run, or that the stack watchdog could not start or had not started yet, which covers
  every label the record can write.
- NIT, the beta.33 upgrade case (whatsnew-showcase.test.tsx): it derives its anchor with
  whatsNewAnchorFor instead of writing 2.1.2.

### Tests

Red before the fixes: the touched test files ran 12 failed of 173, each failure one of the
findings above. Mutants: the beta.33 upgrade case goes red when the anchor rule gives a
beta.33 user the current version, and the written-anchor version stayed green under the same
mutant. One commit in this round (3bfa71811) staged the Machines card case by line number and
it landed inside the Session Configuration case, which vitest refuses; the next commit
(024af0793) moved it, with no assertion change. History is not rewritten, so that one
commit's tree has that case red.

### ADR-009 note for #320

Betas skip the pass. This round touches no ADR-009 path and no file in the SSH statusline
blast radius: Feature Guide cards, the Feature Guide text, the changelog, one update-screen
line, and tests.

### Open

- The 5 s hold itself (VM finding 2) still needs a lane that owns the PTY close path, with the
  live SSH matrix.
- The sidebar screenshot is still owed by the owner, and the beta.34 entry's date is for the cut.
