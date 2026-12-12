## 2026-12-12 -- beta.37 lane TFONT: a terminal font change reaches the terminals already open

Lane TFONT (branch fix/b37-terminal-font-live, base b080d92d3). Found by the beta.37 UX lane
on the settings sliders: Settings > Appearance > Terminal, a new Font Size or Line Height (or
font family) changed nothing in the session in front of the user; only a terminal opened after
it drew the new size.

### Premise, re-checked at the base

- src/renderer/components/TerminalView.tsx:903-930 reads `settings.terminal` once, in
  initTerminal, and builds the xterm Terminal from it: fontFamily, fontSize, fontWeight and
  fontWeightBold from terminalFontOptions(ts), and `lineHeight: ts.lineHeight || 1.2`.
- After that the view sets only the theme and the contrast floor on a theme flip (:640-689),
  the cursor options of a shell tab once (:1162-1167) and the link handler (:989). The file has
  no `useSettingsStore(` selector and no settings `subscribe`: nothing hears a later change.
- The Settings page writes each change into `settings.terminal` (SettingsPage.tsx:1519-1558:
  family select, Font Size range, Line Height range). So the store holds the new value and only
  a terminal built afterwards reads it. Not fixed at the base: still open.
