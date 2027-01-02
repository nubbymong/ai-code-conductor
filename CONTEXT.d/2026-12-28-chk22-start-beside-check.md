## 2026-12-28 -- 2.2.0-rc.1: a Codex tab waits for a check of Codex that is under way (#920)

- A session, a review or a background run starts the Codex the last check proved. While a new check runs there is no proof, and the start was refused with "The Codex CLI changed or moved since setup checked it"; a tab that opened by itself just after the app started could meet that. Such a start now waits for the newest check to end and is prepared again, three times at most (`afterChecks` in `src/main/providers/core/accounts-service.ts`).
- The package says how many checks have begun and when the newest has ended (`setup.checks`), so a check anyone asked for counts, and nothing of the package is held during the wait: its own sign-in, sign-out, status and usage operations answer beside a check as before. The start keeps its account during the wait, as every start does while it is prepared, and the on/off rule of Codex is asked once more after it.
- A Codex that is gone, too old or another file than the one checked is refused as before.
- The tab's "waiting for the check" note after three seconds now also comes for a check that begins while the start is being prepared.
