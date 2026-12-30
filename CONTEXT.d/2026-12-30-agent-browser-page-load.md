# 2026-12-30: vision_navigate and vision_reload always answer (#944)

- `src/main/vision-page-load.ts` (`openAndWait`): what the browser says is listened to before the page is opened. A load counts once a new document has taken the place of the one before.
- An address that brings no new page is answered at once: a part of the page already open is there; a file and an empty answer are said to be no page. A page that has not finished after 30 seconds is answered with a note that it is still loading. A lost connection and a stop of the browser end the wait.
- Tried with a headless Chrome: 350 pages, the program busy for up to 120 ms after each call, every load heard. `tests/e2e/vision-own-pages.spec.ts` opens 20 pages while the built app is busy.
- Line for the 2.2.0-rc.2 entry (fix): "The agent browser always answers when it opens or reloads a page: at once for a link to a part of the open page, a file or an empty answer, and after 30 seconds when a page is still loading. (#944)"
