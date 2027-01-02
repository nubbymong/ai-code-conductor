## 2026-12-28 -- 2.2.0-rc.1: es-toolkit 1.54.0, hono 4.13.28 and semver 7.8.6 (#919)

- `package.json` `overrides`: `hono` from `^4.13.26`, and a new floor `es-toolkit` `^1.53.1`. `es-toolkit` comes in through `mermaid`, which takes `memoize`, `merge`, `clone` and `isEmpty` from it, and through the commitlint packages (development only); both give the same results with 1.54.0.
- The `semver` copies of `@electron/get`, `node-abi`, `node-api-version` and `simple-update-notifier` are at 7.8.6. `app-builder-lib` holds its own at `~7.7.3` until electron-builder moves; it is not shipped.
- Only the lock file and the overrides changed; no other package moved.
