# The staging: a fictional workspace for the app to run on

`stage/` puts the app on made-up data for pictures and measurements. It is used
by the Feature Guide's recorder (`scripts/guide-walks`, see its README) and by the
performance measurements (`scripts/perf`). The app is never started on the
owner's machine: the recorder runs on GitHub-hosted runners, the measurements on
the test VM or a runner.

The older way to take pictures from a test VM, `shoot.js` with its shot lists, is
gone. The app's pictures are now recorded by `scripts/guide-walks`.

## What is here

1. `stage/seed.js` writes the fictional workspace (`stage/content.js`) into one
   throwaway staging root (`CCC_STAGE_ROOT`), never into the user's own app data.
   It makes the root's marker file only in an absent or empty folder and refuses
   (exit 2, before writing anything) a root that is or holds the real home, sits
   in the real `~/.claude` or `~/.codex`, the app's or npm's app data folders, or
   the installed app's data folder, and any `CCC_STAGE_*` folder outside the root
   (`stage/stage-root.js`). The project folders the configs name,
   `C:\dev\{web,platform,data,notes}`, are made only when absent, marked and
   recorded; one that exists without its mark stops the run, and no file is ever
   overwritten. `seed.js --restore` undoes it.
2. `stage/launch.js start|stop` starts the app on the root with an isolated
   launch environment (`scripts/capture-env.ts`): `CCC_E2E_DATA_DIR`, the home,
   `LOCALAPPDATA`/`APPDATA` and the temp folder inside the root, every PATH folder
   holding a real `claude` or `codex` removed and the fake CLIs first, Electron's
   `--user-data-dir` inside the root, a dead loopback proxy and
   `--remote-debugging-port`. It sizes the window from the main process and
   records the launch, and `stop` ends only the process it recorded.
3. `stage/fake-*.js` stand in for the assistants: they draw the terminals with no
   account and no network.
4. `stage/scan-text.js` is the check for private text; `scripts/guide-walks`
   reads it at every picture.

All of the workspace is fictional and written by the seed: several groups of
configs, live sessions under more than one account, tokenomics history, a canvas
with a submitted review. No real account is ever signed in.

`--dom-terminals` (a `seed.js` flag) turns the terminal's GPU rendering off, so
the terminals' text is in the page and drawn in the app's own font on a machine
with no desktop.

The app itself is not network-isolated: the dead proxy reaches the processes it
starts, but on Windows its Electron and its Vision browser follow the system's
proxy settings, so their own background requests are not stopped. Nothing shown
depends on them.

## Trap: ad-hoc builds and `__APP_VERSION__`

`electron-builder --config.extraMetadata.version=X` rewrites `package.json` inside
the asar, but `__APP_VERSION__` is a **build-time define** baked into the JS by
electron-vite from `package.json` at `electron-vite build` time. Build with
`package.json` still at `beta.14` and the shipped renderer believes it is beta.14
whatever the installer says: the footer, the tour's version gates, and any
app-meta seed keyed on the version all follow the baked value. Real releases are
unaffected (the release workflow bumps `package.json` first); for a capture
build, bump `package.json` before `electron-vite build`, or seed app-meta with the
version the renderer actually reports.
