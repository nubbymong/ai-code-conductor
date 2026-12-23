## 2026-12-22 -- Codex 0.179.0 for Windows draws a long paste late, not never

- The conformance run held that Codex 0.179.0 for Windows never draws 8,000
  characters pasted at it. CI run 51094464756 drew them between five and ten
  seconds after the paste; run 51023702031 had not drawn them at ten.
- The cases now assert what holds on both: nothing drawn at two seconds, and
  through the app's own door the text goes whole and once, or is said not drawn
  and is never sent. What the composer holds later is read, not asserted.
- The app itself is unchanged: it waits six seconds for a folded paste to be
  drawn, so whether such a text is sent there depends on the machine.
