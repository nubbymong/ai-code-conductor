## 2026-12-29 -- CSGN22: a sign-in run has a home of its own (#930)

- `src/renderer/stores/signInRunStore.ts` holds a sign-in of an account from the press to its end: one run for each, with an id of its own. The second part, below, makes the window and the panel read it.
- Cancel is the only thing that stops a run. It waits for the run's own answer and for a setup still being made, then abandons an add, whatever the sign-in answered. A sign in again is never abandoned; a setup it made for somebody else who signed in is. A second press joins the first. A setup main will not remove stays on its run as failed, with main's reason. X, Escape, Close and Sign in another way let it go at once, and main is asked once more without anybody waiting, unless the setup was taken up again or another sign-in holds it; refused again, it stays listed, with Discard in Settings, and Resume where its removal had not begun. A device sign-in's address is the one above its code; any other's is the newest on a line of its own, else the last one printed.
- One sign-in of a provider runs at a time, whatever its way, and a sign-in the accounts list shows counts too. No new one starts while a run of that provider is busy; an account signed in already may still be added beside the sign-in that runs. A setup or a sign-in no run holds (after the window was reloaded) can be taken up from the list.
- A new account whose sign-in is answered as failed though the account is signed in goes on to be named.
- What a form asks (name, colour, throwaway and its day) stays in the run until main has taken it. A throwaway mark that could not be written is kept on the run, to be said.
- The API key is never in the store, a run or a log: `sendKey` takes the field, reads and empties it in one step and hands the handle straight to the sign-in.
- The lines a sign-in prints, its address, its device code and the door the address opens through are read in one place, `src/renderer/stores/signInOutput.ts`, which the views use.
- Quitting the app, installing an update and SIGTERM end every sign-in under way (`AccountsService.stopSignIns`): an assistant's first sign-in, a new account's and a sign in again. At the next start a new account's setup ended this way is listed as not finished, with Resume and Discard. A sign in again's replacement is listed with Discard, and the next sign in again of that account removes it first. Nothing sweeps either at start.

### Lines for the 2.2.0-rc.1 entry

- What is new (fixed): installing an update now ends every account sign-in still under way, not only an assistant's first one.
- app-knowledge, tips, README: nothing this part makes untrue, and nothing to add.

## 2026-12-29 -- CSGN22, second part: signing in happens in the right-hand panel (#930)

- Add account on the Accounts page starts a sign-in in the right-hand panel. Closing the panel, leaving the page or choosing another card changes nothing for it; only Cancel, Sign in another way and Discard end it. One sign-in of an assistant runs at a time: the second form's button is off and says who is signing in, with Show.
- An account being added has a card of its own, first in Available, drawn from the list's pending setups (`accounts/pending.ts`), so it is there after a restart. It has no menu, details or usage, and nothing that picks an account reads it. The page's header and that group count it; the leftovers line counts only the setups with no card.
- Sign in again asks which account in the panel (`accounts/sign-in/SignInAgainStep.tsx`, which the window draws too). A sign-in already there for the account is shown instead.
- Resume in Settings opens the Accounts page with that setup: signed in, it asks Name and Colour; not signed in, it shows Try again (it no longer starts by itself).
- Setup and the Switch account list keep a window (`accounts/sign-in/SignInWindow.tsx`), where X, Escape and Cancel cancel. The two old dialogs are gone.
- Other places ask the page's panel through `src/renderer/stores/accountsPanelStore.ts`, read once.
- Left for the third part: the User Guide and Ask Conductor texts, the guide's recording of the Accounts walk, the pictures of the built states and the end to end check.
- The colour swatches are as they were (one Tab stop each): the app has four separate swatch rows and no shared one to give arrow keys.
- After the reviews of this part: a card of an account that is signing in again says so (no sign in pill beside it); the keyboard's focus moves by itself only from the right-hand panel or from nothing; one function gives a new account its name, colour and the colours taken; a name half typed in a naming step keeps its page; closing the window (X, Escape, its page) ends only a sign-in it started, its Cancel ends the one it shows, and it reports signed in only for the account it was opened for; of two setups left unfinished, card and panel say the same name. The look follows the drawing: one centred waiting block (a form of the waiting part, `centred` on `WaitColumn`), the panel's own buttons, the reason beside its button, and the smaller points of the look list.
- What the naming step holds (`naming` on the run) is there when the step is shown again. Files left behind are said in the page's notice line when the panel is not on that sign-in. In the window, "Sign in another way" on a sign-in it did not start goes back to its own form and ends nothing.
- The hover of The same account follows whether anybody is on record for it (`personOnRecord` in the accounts list: a yes or nothing, never who) and whether it is signed in. The button that opens the sign-in page names the page's host. The code shown is the first line below the newest address that holds only a code; with no such line, the first code after the address. The key's field is emptied when its step ends, on a hidden page too (`holdField`).
- Cancel of a sign in again answers cancelled and keeps nothing, also when somebody else signed in at that moment.

### Lines for the 2.2.0-rc.1 entry

- What is new (changed): signing a Codex account in now happens in the Accounts page's right-hand panel; closing it or leaving the page keeps the sign-in going, and the account has a card while it is added. Sign in again is asked there too.
- What is new (changed): Resume on an unfinished setup in Settings opens it on the Accounts page.
- app-knowledge (changed here, in the Codex accounts text): name and colour are chosen in Add account before the sign-in (a sign-in started while the app is set up asks for them afterwards); Sign in again's two answers are worded as they read now; "the dialog" is "the sign-in". No new entry.
- tips and README: nothing this part makes untrue, and nothing to add.

## 2026-12-29 -- CSGN22, third part: the texts, the map and the end to end check (#930)

- The User Guide, the README and Ask Conductor say where a Codex sign-in happens now. Device code is experimental and off by default, and the texts say so. The feature map no longer calls Add account a dialog.
- `tests/e2e/codex-sign-in-panel.spec.ts` runs in the Snap end-to-end job: the built app, a stand-in for Codex (`held` in `helpers/fake-codex.ts`), no sign-in anywhere. Its first test adds an account with the panel closed; the others write pictures of the panel's states and of the Switch account window into the job's upload, folder `codex-sign-in-pictures`, at 1280x800 with scale 1.5 and 1000x640. It switches the device code way on, so that its states are reached.
- Not pictured: stopping (it passes too fast), the states of a history carried over, no way of signing in (in Add account and in Sign in again), a failure sentence of several lines, and the window of the first start.
- The guide's walks are unchanged: the Accounts walk's "Add an account" step still says what is there, and no walk names a part that is gone.
- Left: the recorded pack of the Accounts walk, made with the release candidate.
- After the review of this part: the texts say that setup and Switch account sign in without the panel, name **Open the page again** as the private window, and name claude.ai beside GitHub as a sign-in that keeps its page. The stand-in waits for whole words and takes an API key sign-in only with the typed key (`tests/unit/scripts/fake-codex-sign-in.test.ts`).

### Lines for the 2.2.0-rc.1 entry

- One line for #930, in place of the two "changed" lines of the second part: What is new (changed): signing a Codex account in now happens in the Accounts page's right-hand panel; closing it or leaving the page keeps the sign-in going.
- app-knowledge, README (changed here): where the sign-in runs, what ends it, and that device code is not offered by default. PRIVACY (changed here): the API key is typed in the sign-in's key field. tips: nothing this part makes untrue, and nothing to add.
