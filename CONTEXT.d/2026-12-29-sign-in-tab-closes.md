## 2026-12-29 -- a sign-in tab on this computer closes once its account is signed in (#928)

- The tab that Sign in again (Accounts), the sign-in buttons of Insights or Sign in (Switch account) open on this computer closes, with its card, when its watch finds the sign-in finished (`useReauthAccount`). A sign-in tab of another machine closes by itself too (`signInTabEnd`).
- A sign-in is a new one when the time it lapses lies ahead and differs from the one read as the tab opened (main's `readProfileCredentialStamp` answers that time, `expiresAt`, and no other value of the file). Where a look gives no time, the file's stamp tells; a time that has passed is never a finished sign-in.
- The tab stays after a sign-in as another account and with nothing signed in. For a duplicate profile, a sign-in that still reads the shared address is no success; any other address closes the tab.
- While the identity on disk is older than the sign-in, the tab stays as it is, with its bar and its name; the caller hears of the sign-in after a few looks. It closes once the identity is newer, or two minutes after the sign-in was judged if the identity still names the right account (a token renewal writes the credentials alone). A new sign-in starts the two minutes anew.
- The watch lives as long as the tab: every 4 seconds for about 20 minutes, then every 30. Each look reads the stamp; the identity is asked only when there is something to judge.
- What is in front afterwards: the page the sign-in was started on (`lib/openPage`, App shows it by the rail's own call), or in the Switch account flow the session that waits (`hostAccountsStore.signInEnded`). No tab beside the sign-in tab comes to the front in between, and a user who has gone to another page or tab is left there.
- The tab is never saved with the session set (`transient`); Machines, This computer, still lists it while it is open.
- A new account's first tab stays: Claude Code asks its first questions there after the sign-in.
- The bar above the tab says that it closes by itself.

Lines for the 2.2.0-rc.1 entry:

- What is new (fix): The tab that signs a Claude Code account in again on this computer closes by itself once the account is signed in, as one for another machine does, and takes you back to the page you started from. (#928)
- app-knowledge and `docs/USER_GUIDE.md` are changed here. Tips and README: none.
