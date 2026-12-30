## 2026-12-29 -- The guide's sample folder is a repository for the GitHub walk only

- The recorder takes several walks in one run, and every walk shows the same sample session. The GitHub panel walk makes that session's folder a git repository; a new hook, `after/<name>.cjs`, puts it away once the walk's app has stopped, and the walk's other theme gets the same repository back.
- So the walks taken after it show the session without the "Detected repo" bar, whichever walks a recorder takes together.
