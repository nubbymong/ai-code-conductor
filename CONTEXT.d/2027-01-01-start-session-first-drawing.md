## 2027-01-01 -- The Start session dialog shows the asking tab's account from its first drawing (#977)

- `src/renderer/components/AccountLaunchGate.tsx` is mounted once and answers one tab after another. It kept one selection and set it again in an effect, so a new tab's dialog was drawn once with the selection of before. The pick is now kept with the question it was made in, as `SshCloseDialog.tsx` does, and with no pick the account is the tab's own.
- Found by the going-back check on macOS (run 53059069468).
- `tests/unit/renderer/start-session-first-drawing.test.tsx` reads every drawing of the dialog, before the effects that follow it: each case of a first drawing is red on the code as it was.
- One consequence: while a dialog is open and nothing is picked, its account follows a change of the accounts (an account made inactive leaves the control at once). A picked account that is made inactive or removed meanwhile is no pick any more: the tab's own account shows again.
- The going-back check (`tests/e2e/way-back.spec.ts`) holds the new version to its first reading of the dialog. 2.1.2 and 2.1.0 draw the dialog once with the account of before, so there the account counts once two readings in a row agree.

## 2027-01-01 -- A question stays with its machine or account (#979)

- `src/renderer/components/MachinesPage.tsx`: Remove, Remove anyway, the question before a machine is left out and Sign out are kept with the machine they were asked for. When a machine answers a removal or a sign-out after another bar was opened, or after the page was left, the page says the answer with the machine's name and asks nothing there, and the open bar stays. The bar's fields and its account questions are made anew for each machine.
- `src/renderer/components/NewAccountPrompt.tsx`: a second new account found while the prompt is open gets a prompt of its own, and the end of the first one leaves it there (`src/renderer/App.tsx`).
- `tests/unit/renderer/machines-page-questions.test.tsx` and `new-account-prompt.test.tsx`.
