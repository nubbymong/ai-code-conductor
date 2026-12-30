## 2026-12-29 -- a Codex account's usage is read soon after its sign-in (#929)

- Signing in to a Codex account again, adding one, or a check of its sign-in that finds it signed in where it was not, tells the background check (`noteSignedIn`, `src/main/usage/run-ended.ts`): a pause that began for failed reads ends (`HostPauses.lift`), and the account is due at the next turn (`UsageChecker.markSignedIn`), so within about ten minutes. What a read begun before the sign-in came to no longer counts against it.
- Refresh goes out while only failed reads paused the check. One that fails leaves that pause as it is; one that answers ends it. One read a minute for each account still holds, and so does a rate limit: an answer of Codex's that names HTTP 429 is one (`app-server-client.ts`), to its own end. Rate limits and failed reads each climb steps of their own: a sign-in sets back the failed reads' steps, a read that answers both.
- With everything due held by a pause, the check looks again after ten minutes at most, so a pause that ends early holds no other account back.
- A run of the app's own on the account (a review) changes neither, as before: it says that the account was used, not that its reads work.
- Where the folder of a session on a Windows machine could not be opened and the machine gives no cause, the tab now says "If it is missing, make it there" (#925): a path too long for a start gives the same error.
- Release notes: one line.
