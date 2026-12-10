## 2026-12-10 -- beta.34 lane SA, the Running cards' one left edge

The owner reported a regression in the released 2.1.3-beta.33, with a shot: "New bug in beta 33
the al,ignment of the left panels is now off". Lane SA (branch fix/b34-sidebar-card-alignment, on
600baba83, the beta.34 integration branch) finds the cause and fixes it.

### The cause

- The shot (Windows at 150%) shows Running: three headings, a card under the first two. Read off
  its pixels: the three headings' chevrons all start at x 56; the unlit card under the first
  heading starts at x 56; the lit card under the second heading starts at x 44. 12 shot pixels
  are 8 CSS px: Tailwind's ml-2.
- src/renderer/components/Sidebar.tsx:1918 (at 600baba83): Running drew a section's body as
  `<div className="ml-2 space-y-0.5" data-testid="running-section-body">`, so a section's cards
  were stepped in with its headings. That came in with 57f64bf7c "fix(sidebar): nest a Running
  section's headings one step, as Saved does" (the VM review of the beta.33 candidate, its
  finding 6), shipped in 73433be9d (2.1.3-beta.33, #782). At 0ef8e3dde (2.1.3-beta.32) the body
  had no indent.
- A group outside a section, and the Ungrouped tail, draw their cards with no indent, and a
  section and a group wear the same heading (GroupHead). So the shot's first heading is a section
  of loose cards (its card 8px in) and the second a group (its card on the list's edge).
- The lit state is not the cause. The stylesheet's card block is the same in beta.32 and
  beta.33, and no rule for a card's state sets anything that moves or sizes it.

### The fix (f7cffb6e3)

- Sidebar.tsx: the section's body is not stepped in. Its group headings and its Ungrouped
  heading each sit in an `ml-2` wrapper of their own, so finding 6 still holds (a section's
  headings nest one step, the true Ungrouped tail stays at the top), and every card, lit or not,
  in a section, a group or the tail, in the normal and the compact view, keeps the list's one
  left edge and one width. Before, a section's cards were also 8px narrower, so a narrow sidebar
  could cross the card's container widths (176px, 166px) at a different sidebar width for them.
- Saved is not changed: its rows nest under their headings, as mockup v8 draws Saved.
- One line in the 2.1.3-beta.34 changelog (a fix), CHANGELOG.md regenerated.

### The proof

- Unit (jsdom has no layout, so the classes and the stylesheet), sidebar-v8-states.test.tsx:
  - "every card in Running keeps the list's one left edge": the shot's layout (a section of
    loose cards, a section with a group and an Ungrouped heading, a group holding the lit card, a
    group holding a remote SSH card, the Ungrouped tail). No class or inline style between any card
    and its list moves it sideways (ml, mr, mx, ms, me, m, pl, pr, px, ps, pe, p; margin, padding,
    transform, left), in the normal and the compact view and with the keys' ring on each card in
    turn; the lit card has the same classes as every unlit one; the section's headings still nest
    one step. Red on 600baba83 (3 failed: the section's three cards carried ml-2), green after
    (45 of 45).
  - "a card's states never move its box": parses styles.css and finds no rule for a card in a
    state (lit, under the pointer, picked, the keys' ring, needs you, an alert, asleep,
    re-attaching, dimmed) that sets a margin, padding, border width, size, position, display or
    transform; its own mutants (a margin on the lit card, a padding under the pointer, a
    transform on the ring, a border width inside an at-rule) are each found.
  - Every test that imports Sidebar.tsx (21 files, 512 tests) green; the CI guards green.
- Built app (2f4ba7841, tests/e2e/sidebar-refresh.spec.ts, run by the dispatched Snap e2e job):
  the pinned config two tabs started from is seeded into a section, so Running draws a section
  of two cards, the lit one among them, above the Ungrouped tail of two. The cards' test measures
  every card's left edge, width and content start equal (sidebar-cards.png is shot there); puts
  the beta.33 drawing back for a moment (ml-2 on the section's body) as the measure's own mutant
  and reads the section's cards one step right of the tail's; and reads the same edges under the
  pointer on an unlit and on the lit card, and with the keys' ring on each card. The narrow test
  reads one edge at its narrowed width and at the floor (200px), the compact test in Running. No
  test or hook was added, so the job's time budget is the same.

### For the ADR-009 pass before stable (planning #320)

- Nothing on a security-sensitive path: renderer layout (Sidebar.tsx), tests and the changelog.
  No IPC, preload, Conductor MCP, PTY argv, credential, updater or webPreferences change, and no
  file in the SSH statusline blast radius.
