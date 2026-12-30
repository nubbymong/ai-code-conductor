## 2026-12-30 -- the privacy and security pages say what the app does

- `PRIVACY.md` and `SECURITY.md` are replaced with their checked texts: what is stored, where and for how long, what is sent and when, and how a report is handled.
- The in-app network tip says every row of the privacy page's table of requests, and the app's own reference (`src/shared/app-knowledge.ts`) says the same as the two pages where it speaks of storing and sending.
- The tests that held an old sentence hold the new one, and the tip is still compared with the table row by row.

Lines for the 2.2.0-rc.2 entry: none (words only).
