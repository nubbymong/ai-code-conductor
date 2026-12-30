# 2026-12-30: vision_navigate and vision_reload always answer (#944)

- `src/main/vision-page-load.ts` (`openAndWait`): what the browser says is listened to before the page is opened, and the whole call has 30 seconds, the browser's own answer included. A load counts once the document that answer names is there.
- A part of the page already open is there at once; a file and an empty answer are said to be no page. After 30 seconds a page that is there and still loading is answered with a note, and one that has not come with "No new page opened". A page that asks whether it may be left is left.
- A lost connection and a stop of the browser end the wait; a page's connection is closed once (`letGo`), and calls of a session that come together at its start have one page.
- Tried with a headless Chrome (300 pages, the program busy for up to 120 ms after each call, every load heard; a server that never answers; a reload with an empty answer). `tests/e2e/vision-own-pages.spec.ts` opens 20 pages while the built app is busy.
- Line for the 2.2.0-rc.2 entry (fix): "The agent browser always answers when it opens or reloads a page: at once for a link to a part of the open page, a file or an empty answer, and after 30 seconds when a page is still loading or its server does not answer. (#944)"
