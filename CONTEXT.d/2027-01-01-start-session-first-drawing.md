## 2027-01-01 -- The Start session dialog shows the asking tab's account from its first drawing (#977)

- `src/renderer/components/AccountLaunchGate.tsx` is mounted once and answers one tab after another. It kept one selection and set it again in an effect, so a new tab's dialog was drawn once with the selection of before. The pick is now kept with the question it was made in, as `SshCloseDialog.tsx` does, and with no pick the account is the tab's own.
- Found by the going-back check on macOS (run 53059069468).
- `tests/unit/renderer/start-session-first-drawing.test.tsx` reads every drawing of the dialog, before the effects that follow it: four cases, each red on the code as it was.
- One consequence: while a dialog is open and nothing is picked, its account follows a change of the accounts (an account made inactive leaves the control at once).
