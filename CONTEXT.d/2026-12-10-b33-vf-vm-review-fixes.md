## 2026-12-10 -- beta.33 lane VF, the fixes from the VM review of the installed candidate

An independent review installed the 2.1.3-beta.33 candidate (base 18ddb887b, the beta.33
aggregate) on the test VM and compared it with the approved mockups (sidebar and title bar v8,
Switch Account v3, Accounts page v2). It found 11 problems, one MAJOR that held the release.
Lane VF (branch fix/b33-vm-review, on 18ddb887b) fixes all 11, the smallest change each, one
commit per finding, each with a test that was red before its change and is green after it.

### By finding

- 1 (MAJOR), What's New. The update screen listed twelve lines from beta.1 to beta.23 and nothing
  of beta.33. Four curated lines, tagged 2.1.3-beta.33 and upgrade only as the 2.1.3 set is,
  worded from the entry's highlights: Switch Account by week, One pie per account (a new
  Accounts & usage section in the 2.1.3 set), Search and Compact view, Tabs follow the sidebar
  (Sessions). The frozen tag table and the curated-list expectations follow.
- 2 (MINOR), the beta.33 warnings. 27 paragraphs put the first real line about two screens
  down. The entry keeps the seven warnings that are new or reworded since beta.32, then one
  line, "The other warnings of 2.1.3-beta.32 still apply.", then the way back. beta.32's entry
  keeps all 22, and the update screen still lists them, under beta.32, to anyone who passed
  over it. The warnings field's comment names the carry line as a second way to restate.
- 3 (MINOR), Ctrl+3 to Ctrl+8 and Ctrl+Tab from a focused terminal. xterm turns them into
  control bytes and a Tab and cancels the event, so the window's bubble-phase listener never
  heard them (Ctrl+1, 2 and 9 worked because xterm maps nothing to them). The tab chords move,
  as one switchTab, into the hook's existing capture-phase listener, the one the glyph and
  repaint chords use for the same reason. Ctrl+1-9 with Alt or Meta stays the terminal's.
- 4 (MINOR), the tab header pill's name lost its descenders on a 10px line box. .cap-name has a
  14px line box now; same text size, ellipsis and 18px pill.
- 5 (MINOR), the first open of a restored tab left the keys on the tab or card. The terminal of
  a tab restored behind another is built when the tab is first opened, and its focus rule read
  the isActive captured at mount. It reads isActiveRef now, with the same open-dialog guard.
- 6 (MINOR), Running drew a section, its groups and its Ungrouped heading at one indent. A
  section's body nests one step (ml-2), as Saved's does.
- 7 (MINOR), the Accounts sign-in dot said its state by colour alone. It is drawn as the
  mockup's .dot rules draw it: a ring, a half-filled ring, a filled dot with a halo, a dashed
  ring (styles.css .signin-dot by data-tone).
- 8 (NIT), Saved and Running changed by a hard cut. The view that comes in starts faded
  (data-swapping on its panel) and comes up on the compact view's own fade; at once under
  reduced motion.
- 9 (NIT), a compact card at the default 256px sidebar showed the whole model name. Under 244px
  of card the compact rule takes the model's tail away, as the harness pill's m1 fit does.
- 10 (NIT), Switch Account drew the rows a press switches to dimmer than the current one. Every
  row name is in the primary text colour; the tick alone marks the current account.
- 11 (NIT), "Close Session" in the card menu is "Close session", in the menu and in beta.33's
  warning; older changelog entries keep their words as released.

### Gates

- No security-sensitive path is touched (no IPC, preload, main-process spawn code, helper or
  webPreferences), so no ADR-009 pass applies; nothing for #320. No file in the SSH statusline
  blast radius is touched.
- Local: the typecheck, every changed test and every test that imports a changed file, the
  WP1 legacy gate and traceability tests, and the repo-wide guards, through the host's safe
  runner. No CI was dispatched for the lane: the aggregate PR's own CI runs after the merge.
