## 2026-12-04 -- beta.29 lane L6, review round 2: the Mac password caveat everywhere, two strings taken back

The recheck of round 1 left two minor items and two nits. All four are handled in new commits on top.

- A saved password on a Mac, in every place that offers it. Round 1 added the caveat to the
  What's New line, tip.remote-add-mac and the guide's Add sentence only. README, the tip
  tip.remote-sessions-helper and the tour's Machines sentence still offered a saved password to a
  Mac with nothing said, and the user guide's sign-in bullet said "another machine". Each now says
  a saved password has not been tried on a Mac yet. The pin covers all of them.
- A saved sudo password on a Mac. The Feature Guide's Add paragraph said a sudo a post-connect
  command calls is answered with the config's saved sudo password, in a paragraph that now covers a
  Mac, but every macOS leg signed in by key and only the Linux legs ran a sudo check (plan out-item
  17). The paragraph's Mac sentence now says a saved password, and a saved sudo password, have not
  been tried there yet; README's Mac clause, the sudo tip and the user guide's sudo bullet say the
  same. Pinned.
- Two strings outside L6's file list, taken back out. Round 1 changed the Settings switch's label
  (SettingsPage.tsx) and a Windows machine's Add refusal (machines.ts) to name Macs. Neither file is
  in plan section 7.6, and step L4.1 froze the refusal; the L4 review round left whether it changes
  as the orchestrator's decision. Both now read as built ("(Linux, preview)" and "This preview adds
  Linux machines only."), with the tour row, the renderer fixture and the pins put back to match.
  Nothing in the guide, the tour or the README names the label's parenthesis, so the surfaces say
  the true thing without them. To reapply them, the orchestrator decides both strings and edits two
  lines (SettingsPage.tsx: the label; machines.ts: the Windows sentence) with the tour row and the
  training-steps.test.ts pin.
- Fragment wording. The round 1 fragment said every item was fixed; it now says nine are fixed and
  the tenth, the surfaces outside L6's files, is not fixed in this lane (the label and the refusal
  are taken back out, and the tour screenshot is left).

Checks: changelog in sync (CHANGELOG.md unchanged), the touched tests and the readers of each
touched file, typecheck, the guards and the WP1 gate (its matched paths are unchanged).
