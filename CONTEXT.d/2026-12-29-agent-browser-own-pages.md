## 2026-12-29 -- the agent's browser opens web pages, each session with its own pages

- `vision_navigate` and the browser's start address take an http or https page, or about:blank. Any other address is answered with how a built page is looked at: `canvas_render`, or a local server.
- `vision_tabs` and `vision_tab` show a session its own pages: those of its browser context, or, where the browser gives no context, the page made for it and those opened from it.
- `vision_text` returns the text that shows. `vision_html` and `vision_eval` read the page's source.
- The browser is started on a port the system gives. The app reads the port and the browser's own address from `DevToolsActivePort` in the profile folder, and connects by that address. 9222 and 9322 name the profile folder.
- `vision_status` answers whether the browser is connected and which one. An address of the browser's own port is not a page to open or read.
- A browser is the app's by its profile folder. Before a start the app ends its own left-over browsers and waits for that folder to be free.
- Chrome or Edge is started by a full path only.
- On Linux the profile folder is this account's own, in the temp folder or else in the app's data folder.
- A browser spec in the built app (`tests/e2e/vision-own-pages.spec.ts`) runs in the Test job and in the Windows build job.

The review of this change was done by others than its author and passed.

Lines for the 2.2.0-rc.1 entry:

- What is new (change): The agent's browser opens web pages, and each session sees its own. A site you built opens on the canvas or through a local server.
- app-knowledge and README are changed here. `docs/USER_GUIDE.md`: none. Tips: none.
