## 2026-12-28 -- signing in to an inactive account brings it back (#910)

- An account made inactive by the user keeps that: `inactiveByHand` goes with the state. The user's own Make inactive writes it, and so do the registry's write back to the app's account list, Archive of an active registry account, and a throwaway's day on an account that was inactive before it. Becoming active removes it. An expiry that takes an active account leaves none. An account inactive for its throwaway day has `throwawayExpiredOn` and no such mark.
- An account parked by hand in an older version, whose day has passed since, is taken for one its day made inactive: the record cannot tell the two apart.
- Clearing Throwaway, or giving a day that has not passed, drops the applied day and makes an account active again when its day was what made it inactive. One write for the app's own accounts (`setProfileThrowaway`); for a registry account the lifecycle change goes through the accounts service, which checks the sign-in as Make active does. If that check refuses, the mark is changed, the account stays inactive and the answer carries the refusal's sentence.
- A finished sign-in makes an inactive account active: Codex's Sign in again, and the claude.ai and chatgpt.com sign-ins (window or browser pane) when the email that signed in is the account's own. With no email read, or somebody else's, the account stays as it was. The seam is `account-web/signed-in.ts`; `account-signed-in.ts` decides.
- An account made active (Make active or a sign-in) keeps the day that was applied; one whose day had passed unapplied takes today as applied. So the next expiry pass leaves it active. A sign-in to an account that is still active after its day does the same.
- The throwaway pass reads each registry account afresh before acting on it, and remembers the ones it made inactive until their day is written.
- A claude.ai or chatgpt.com sign-in started on the Accounts page opens in its own window. With In-app browser pane chosen in Settings, Accounts, a claude.ai one opens in the browser pane of a session that runs on that account, the one in front first; with none, in the sign-in window. A session whose machine or command line reports another email is not on the account; where two accounts have the email, a session on another machine hosts only the one it was started on.
- A pane opened for a sign-in ends with it: a pane that was closed closes, a page that was open is back, and so is a canvas or logs surface it put away. A surface the user opened stays, one they open again is theirs, and a page asked for meanwhile keeps the pane open on it.
- A claude.ai view says a sign-in was made in it (`signInDone`) after a signed-out reading or a write of its own cookie on the sign-in page, and when it is found signed in with no record. One opened for a sign-in also counts a session it already holds when the email is the account's own. A chatgpt.com view has no sign-in page to read, so it knows no sign-in over an older session.
- An account surface belongs to the account the session runs on. When the session is on another account, the surface of the one before is not opened again.
- An inactive account's sign-in row has Make active. The web row's button names its site ("Sign in to claude.ai again"), so it is not taken for Claude Code's own.
- Signing in on the Accounts page moves no session; Switch account does, as before.
- Not changed: with an older claude.ai session still there, a sign-in step that leaves claude.ai opens in the real browser from the pane.

Lines for the 2.2.0-rc.1 entry:

- What is new (fix): Signing in to claude.ai, Codex or chatgpt.com on an inactive account, as that account, makes it active again. So does taking off Throwaway, or giving it a day still to come, when its day made it inactive. (#910)
- What is new (fix): A claude.ai or chatgpt.com sign-in you start on the Accounts page opens in its own window, or for claude.ai in a session on that account if you chose the in-app browser pane, and what it opened closes by itself once you are signed in as that account. (#910)
- app-knowledge and `docs/USER_GUIDE.md` are changed here.
- Tips: none (the throwaway tip stays true).
- README: none.
