## 2026-12-28 -- 2.2.0-rc.1: the app's window is shown in every start (#921)

- The app's window is made hidden and shown at Electron's `ready-to-show`, after its page's first drawing. New `src/main/first-show.ts` gives that wait a limit: where the page has been loaded for three seconds and the word has not come, the window is shown all the same, once, and the log says so. The clean-up steps, and the line about a saved folder that could not be used, come with the show.
- Left alone at the limit: a window that is gone, one that is on the screen already, and one that is hidden for a close.
- A start in which the word comes stays as it was; a word that comes after the limit does not show the window a second time.
