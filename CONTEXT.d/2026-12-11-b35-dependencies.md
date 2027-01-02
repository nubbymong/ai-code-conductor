## 2026-12-11 -- beta.35 lane DEP: tar 8, vite 8 with electron-vite 6, the lock refresh, and every open Dependabot alert

Lane DEP (branch build/b35-deps, base c2aef4ea5, the beta.34 aggregate head). The dependency lane
of the road to go-live: "Dependencies: tar 8; vite 8 and electron-vite 6; a lock refresh"
(the tar 8 update, the public Dependabot pull request #781, the lock refresh). The public repo's
Dependabot alerts are computed on main; this lane reads each open one against its own lockfile.
No alert was dismissed.

### What moved (lockfile, beta.34 -> this lane)

| Package | beta.34 | Lane | How |
|---|---|---|---|
| tar | 7.5.24 | 8.1.7 | overrides.tar ^7.5.24 -> ^8.1.7 |
| node-gyp | 12.4.0 | 13.2.0 | overrides["node-gyp"]["."] ^13.2.0 (new) |
| undici under node-gyp | 6.29.1 | 8.14.1 | overrides["node-gyp"].undici ^6.28.1 -> ^8.14.1 |
| @electron/rebuild | 4.2.0 | 4.2.1 | devDependencies ^4.2.0 -> ^4.2.1 |
| vite | 7.3.8 | 8.4.2 | devDependencies ^7.3.5 -> ^8.4.2 |
| electron-vite | 5.0.0 | 6.0.0 | devDependencies ^5.0.0 -> ^6.0.0 |
| rollup | 4.60.3 | (gone) | vite 8 bundles with rolldown 1.4.0 (electron-vite 6 with its own 1.2.19); overrides.rollup ^4.59.0 removed, it matched nothing once rollup left the tree |
| postcss | 8.5.25 | 8.5.34 | overrides.postcss ^8.5.18 -> ^8.5.34 (vite 8.4.2's own floor) |
| picomatch | 4.0.4 | 4.0.7 | overrides.picomatch ^4.0.4 -> ^4.0.7 (vite 8.4.2's own floor) |
| minimatch | 10.2.5 | 11.0.12 | overrides.minimatch ^10.2.3 -> ^11.0.12 |
| electron-builder, app-builder-lib, dmg-builder | 26.15.3 | 26.18.0 | lock refresh, in range |
| http-cache-semantics | 4.2.0 | 4.3.0 | lock refresh, in range |
| tailwindcss, @tailwindcss/vite | 4.3.3 | 4.3.5 | lock refresh, in range |
| @playwright/test, playwright | 1.63.0 | 1.66.0 | lock refresh, in range |
| axe-core | 4.13.0 | 4.14.1 | lock refresh, in range |
| @commitlint/cli, config-conventional | 21.2.3 | 21.3.0 | lock refresh, in range |
| node-abi | 4.36.0 | 4.43.0 | lock refresh, in range |
| source-map-js (runtime) | 1.2.2 | 1.3.0 | postcss 8.5.34 asks ^1.2.4; shared hoisted copy |

268 lockfile entries change against the base. On the runtime side, 5: source-map-js above, and
electron-screenshots' own jsonfile 6.2.1 and universalify 2.0.1 hoisted to the top level (same
versions).

### The steps

- The tar 8 update. tar 8 removed Node streams and callbacks; every command returns a promise.
  app-builder-lib 26 (latest 26.18.1 still asks tar ^7.5.7) takes 8 through the override: its two
  calls, create({ file, portable, cwd, prefix }, [dir]) and extract({ file, cwd, strip }), are
  tar 8 commands. node-gyp 12 piped a download into tar.extract() as a Node stream, so it cannot;
  node-gyp 13.2.0 is the first release on tar 8 (^8.0.2). @electron/rebuild 4.2.1, the latest,
  still asks node-gyp ^12.2.0, hence the node-gyp override. node-gyp 13.0.0's only breaking change
  is its node range (^22.22.2 || ^24.15.0 || >=26); CI runs node 24 (one probe job node 22).
- vite 8 with electron-vite 6 (#781). electron.vite.config.ts takes both migration notes:
  build.rollupOptions -> build.rolldownOptions (vite 8's name; entries unchanged), and the
  deprecated externalizeDepsPlugin() is dropped from main and preload, since electron-vite's
  build.externalizeDeps (default on) adds the same plugin with the same options.
  vitest.config.ts keeps its esbuild jsx options: vite 8 converts them to oxc itself, and the old
  local install (vite 7) has no oxc option. @tailwindcss/vite and vitest already took vite 8.
- minimatch 11 (alert 262, and npm audit's globparts advisory). app-builder-lib's file matcher,
  the consumer every package build runs, uses new Minimatch(), .set, .negate and
  .match(path, partial), all still in 11. The other consumers the override already lifted past
  their own majors (@electron/asar 3.4.1, @electron/universal 2.0.3, dir-compare, filelist, glob 7)
  sit on paths these builds do not take: the asar is packed with createPackageFromStreams, and
  @electron/universal builds universal macOS apps only (the macOS target is arm64).
- The lock refresh. npm update --package-lock-only over the 423 names that sit only in the
  development tree. The lock refresh asked for either electron-builder without got 11 (electron-builder 27, a
  prerelease) or a patched http-cache-semantics in range: 4.3.0 is in, and its advisory
  (GHSA-ch52-4w7c-c8xp) was withdrawn on 2026-10-28, so npm audit no longer names it. The got 11
  chain (app-builder-lib's @electron/get 3.1.0) stays until electron-builder 27.
- The dependency floors guard (tests/unit/meta/dependency-floors.test.ts) holds tar 8.1.7,
  minimatch 11.0.12 and node-gyp 13.2.0 (every copy) and vite 8.4.2 and electron-vite 6.0.0 (top
  level); it reads an object override by its "." range. On the lane base the new floors give ten
  lines below a floor; on this lane, none.
- The installer's app-builder-lib pin (installer-branding-guard.test.ts, and the comment in
  build/installer.nsh that names it) moves 26.15.3 -> 26.18.0. The lane's first CI run went red on
  that pin alone. Compared on electron-builder's own sources at both tags (templates/nsis, every
  file): uninstaller.nsh is the same, so customRemoveFiles still copies its removal line for line;
  the one change, -NoProfile -NonInteractive on the PowerShell calls of
  include/allowOnlyOneInstallerInstance.nsh, sits on the _CHECK_APP_RUNNING path, which this
  installer's own customCheckAppRunning replaces.

### Every open Dependabot alert (63, read 2026-12-11), against this lane's lockfile

"Closed at main": every one is open on main (2.1.2) today; each closes when its fix reaches main.
The list was read again after the independent review: 63 open, the same 63 numbers.

| Alert | Package | Scope | Severity | Advisory | First patched | beta.34 lockfile | Lane lockfile | Lane at or past fix | Closed at main |
|---|---|---|---|---|---|---|---|---|---|
| 270 | tar | development | high | GHSA-mhqm-9wj8-w7r4 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 269 | tar | development | high | GHSA-7c32-79xj-j3jp | 8.0.2 | 7.5.24 (below) | 8.1.7 | yes | no |
| 268 | tar | development | high | GHSA-wpwg-r92p-fjjh | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 267 | tar | development | high | GHSA-gvrf-jx37-rjv5 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 266 | tar | development | high | GHSA-mpg7-vg3p-wc3m | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 265 | tar | development | high | GHSA-qv2w-fc3h-pm27 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 264 | tar | development | high | GHSA-hqgx-p3r3-2cfg | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 263 | tar | development | high | GHSA-ffhw-4r4q-5cwv | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 262 | minimatch | development | medium | GHSA-c859-jr93-m5j4 | 11.0.8 | 10.2.5 (below) | 11.0.12 | yes | no |
| 261 | ws | runtime | high | GHSA-37g9-w4hg-h9qr | 8.23.0 | 7.5.14, 8.23.1 | 7.5.14, 8.23.1 | yes | no |
| 260 | cross-spawn | runtime | high | GHSA-m6qr-m48x-3xhh | 7.1.0 | 7.1.2 | 7.1.2 | yes | no |
| 259 | ws | runtime | high | GHSA-37g9-w4hg-h9qr | 7.5.14 | 7.5.14, 8.23.1 | 7.5.14, 8.23.1 | yes | no |
| 258 | dompurify | runtime | high | GHSA-hrxw-jjj6-2g2j | 3.5.0 | 3.5.1 | 3.5.1 | yes | no |
| 257 | dompurify | runtime | medium | GHSA-qm7q-q8h9-jg8q | 3.4.18 | 3.5.1 | 3.5.1 | yes | no |
| 256 | tar | development | medium | GHSA-p96f-8xj2-g85p | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 255 | tar | development | high | GHSA-ph3c-p786-j4rp | 7.5.24 | 7.5.24 | 8.1.7 | yes | no |
| 254 | tar | development | high | GHSA-rgjp-p5j7-w36x | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 253 | tar | development | high | GHSA-jmj2-9c5q-vw73 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 252 | tar | development | high | GHSA-3wwj-8j6r-q339 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 251 | tar | development | high | GHSA-4pf9-5fpx-xmr6 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 249 | tar | development | high | GHSA-6wwr-g865-f46r | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 248 | tar | development | high | GHSA-98v3-7xjr-fg83 | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 247 | tar | development | high | GHSA-25mm-r35j-6hgm | 8.0.0 | 7.5.24 (below) | 8.1.7 | yes | no |
| 246 | hono | runtime | medium | GHSA-46wx-v44x-9hh2 | 4.13.16 | 4.13.18 | 4.13.18 | yes | no |
| 245 | hono | runtime | medium | GHSA-4m76-xfj5-7975 | 4.13.16 | 4.13.18 | 4.13.18 | yes | no |
| 244 | hono | runtime | medium | GHSA-h7mg-cq63-vhpq | 4.13.16 | 4.13.18 | 4.13.18 | yes | no |
| 243 | hono | runtime | low | GHSA-3gg2-335m-rxc6 | 4.13.16 | 4.13.18 | 4.13.18 | yes | no |
| 242 | hono | runtime | medium | GHSA-4h7h-rv7c-7m2v | 4.13.16 | 4.13.18 | 4.13.18 | yes | no |
| 241 | @hono/node-server | runtime | medium | GHSA-qv5m-9pm6-hqp3 | 2.1.6 | 2.1.8 | 2.1.8 | yes | no |
| 240 | @hono/node-server | runtime | medium | GHSA-jpvv-r467-5p4w | 2.1.6 | 2.1.8 | 2.1.8 | yes | no |
| 239 | undici | development | high | GHSA-2m5v-pch6-74hx | 7.30.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 238 | undici | development | medium | GHSA-9fm3-97px-rjf6 | 7.30.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 237 | undici | development | high | GHSA-qrxm-fqhp-jwvm | 7.30.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 236 | undici | development | high | GHSA-4w7w-5xrc-9h26 | 7.30.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 234 | @modelcontextprotocol/sdk | runtime | high | GHSA-f897-62hf-6gxq | 1.30.1 | 1.32.2 | 1.32.2 | yes | no |
| 233 | fast-uri | runtime | low | GHSA-xhq7-xmqj-769h | 3.1.9 | 3.1.9 | 3.1.9 | yes | no |
| 232 | fast-uri | runtime | medium | GHSA-w74x-v6f9-j3xg | 3.1.9 | 3.1.9 | 3.1.9 | yes | no |
| 231 | fast-uri | runtime | low | GHSA-333x-w4r6-6crp | 3.1.9 | 3.1.9 | 3.1.9 | yes | no |
| 230 | ip-address | runtime | medium | GHSA-rxp7-6hxx-x8q5 | 10.7.4 | 10.7.6 | 10.7.6 | yes | no |
| 229 | body-parser | runtime | high | GHSA-27r3-jxmh-p828 | 2.4.0 | 2.4.0 | 2.4.0 | yes | no |
| 228 | undici | development | high | GHSA-xjj6-f33q-929c | 7.30.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 225 | fast-uri | runtime | medium | GHSA-wjr9-j795-jxcr | 3.1.9 | 3.1.9 | 3.1.9 | yes | no |
| 224 | undici | development | high | GHSA-xjj6-f33q-929c | 6.29.1 | 6.29.1, 7.30.2 | 8.14.1, 7.30.2 | yes | no |
| 223 | dompurify | runtime | low | GHSA-mrv2-3pqr-j5jr | 3.4.17 | 3.5.1 | 3.5.1 | yes | no |
| 222 | dompurify | runtime | low | GHSA-c6gr-qvv4-5v3f | 3.4.17 | 3.5.1 | 3.5.1 | yes | no |
| 221 | electron | runtime | high | GHSA-jr5w-w6x2-84p9 | 44.9.1 | 45.6.1 | 45.6.1 | yes | no |
| 220 | electron | development | high | GHSA-jr5w-w6x2-84p9 | 44.9.1 | 45.6.1 | 45.6.1 | yes | no |
| 219 | @vitest/mocker | development | medium | GHSA-qxg6-89mg-rqv8 | 4.1.12 | 5.1.2 | 5.1.2 | yes | no |
| 218 | vite | development | medium | GHSA-rq7h-c2jc-7f22 | 7.3.7 | 7.3.8 | 8.4.2 | yes | no |
| 217 | vite | development | low | GHSA-9jrq-w75r-8gcw | 7.3.7 | 7.3.8 | 8.4.2 | yes | no |
| 216 | @vitest/mocker | development | medium | GHSA-xp26-3454-mjgp | 4.1.12 | 5.1.2 | 5.1.2 | yes | no |
| 215 | vite | development | medium | GHSA-r825-w8mm-5pxw | 7.3.7 | 7.3.8 | 8.4.2 | yes | no |
| 214 | vite | development | high | GHSA-587h-7wmj-h5pm | 7.3.7 | 7.3.8 | 8.4.2 | yes | no |
| 213 | vite | development | medium | GHSA-698v-4r3x-3vcv | 7.3.7 | 7.3.8 | 8.4.2 | yes | no |
| 212 | @modelcontextprotocol/sdk | runtime | high | GHSA-46jr-4wx8-v453 | 1.32.0 | 1.32.2 | 1.32.2 | yes | no |
| 211 | @modelcontextprotocol/sdk | runtime | medium | GHSA-rvq5-wwqv-78pq | 1.32.0 | 1.32.2 | 1.32.2 | yes | no |
| 210 | @modelcontextprotocol/sdk | runtime | medium | GHSA-6prh-2h8m-c8cw | 1.32.0 | 1.32.2 | 1.32.2 | yes | no |
| 209 | @modelcontextprotocol/sdk | runtime | high | GHSA-22jm-h49p-29qw | 1.32.0 | 1.32.2 | 1.32.2 | yes | no |
| 208 | hono | runtime | medium | GHSA-5r4p-p66f-jhc7 | 4.13.11 | 4.13.18 | 4.13.18 | yes | no |
| 207 | @modelcontextprotocol/sdk | runtime | high | GHSA-6qxp-vccf-f47h | 1.31.0 | 1.32.2 | 1.32.2 | yes | no |
| 205 | katex | runtime | low | GHSA-238p-pmpm-9mq7 | 0.18.2 | 0.18.10 | 0.18.10 | yes | no |
| 204 | source-map-js | runtime | high | GHSA-68fv-2mgg-jv7q | 1.2.2 | 1.2.2 | 1.3.0 | yes | no |
| 203 | proxy-addr | runtime | critical | GHSA-jqcg-44mw-7w3h | 2.0.8 | 2.0.8 | 2.0.8 | yes | no |

63 alerts: all 63 at or past the first patched version in this lane's lockfile (every copy of each
package checked, nested ones too: no copy inside any alert's vulnerable range). On beta.34, 17
were not (16 tar, 1 minimatch). Alerts 267 to 270 (all tar, development) opened while this lane
ran and are in the table; 269 (GHSA-7c32-79xj-j3jp) is the one fixed only in 8.0.2, and the
lane's tar 8.1.7 is past it. No npm override was added where a parent release takes the fix.
Three overrides moved because no stable parent release takes the fix: tar and minimatch (the
only app-builder-lib releases that ask for tar 8 and minimatch 11 are the 27.0.0 alphas; 26.18.1,
the newest of the v26 line, asks tar ^7.5.7 and minimatch ^10.2.5) and node-gyp (@electron/rebuild
4.2.1, the latest, still asks node-gyp ^12.2.0). Two more moved for
a different reason, with no alert behind them: postcss and picomatch were raised to vite 8.4.2's
own floors (^8.5.34, ^4.0.7) so the existing global overrides do not sit below what vite asks for.

### npm audit, before (c2aef4ea5) and after (this lane), with --package-lock-only

| Run | Before | After |
|---|---|---|
| npm audit | 15 vulnerabilities (12 moderate, 3 high): tar, minimatch (2 advisories), glob, and the build-chain packages that depend on them | 10 moderate severity vulnerabilities: one advisory, glob GHSA-c6wh-w8c3-cv3g, counted on glob, @electron/asar, @electron/universal, app-builder-lib, dmg-builder, electron-builder, electron-builder-squirrel-windows, electron-winstaller, rimraf and temp |
| npm audit --omit=dev | found 0 vulnerabilities | found 0 vulnerabilities |

### ADR-009 note (for the pre-stable round)

Betas skip the pass (owner, 2026-11-15: one round before stable). No package.json dependency
(runtime) moves. What changes in shipped bytes:
- The bundler. Every byte of out/main, out/preload and out/renderer is now built by vite 8
  (Rolldown, Oxc transforms and minification, Lightning CSS for CSS) through electron-vite 6, in
  place of vite 7 (Rollup, esbuild). Same entries, same externals, same defines.
- The size of what ships, from the build step of the Build and native tests job on windows-2025,
  in the base run (48735504726, on c2aef4ea5) and this lane's run (48743396490, on 18c115d44);
  kB as vite prints them:
  - out/main: 9 files, 6,581 kB -> 8,723 kB (+2,142 kB). index.js 6,257.04 -> 8,306.02 (+33%).
    Of the other seven files present in both, six grow (the rollout normalizer 21.07 -> 29.40,
    tk-types 21.51 -> 44.36, transcripts-worker 49.57 -> 55.91, tokenomics-worker 96.32 -> 118.72,
    loop-stall-monitor 128.17 -> 163.32, project-key 0.47 -> 0.57); hooks-host shrinks 3.46 -> 3.31.
    Rolldown adds one shared chunk, chunks/rolldown-runtime (1.53 kB), and the 3.43 kB
    chunks/index chunk is gone.
  - Modules transformed: main 635 -> 636, preload 10 -> 11 (the same runtime), renderer 3,094 ->
    3,079. The main count says the bundle holds no extra dependency: they are still external.
  - out/preload: index.js 105.06 -> 84.27, snap-overlay.js 0.26 -> 0.95; still one file per entry,
    which the sandboxed snap overlay needs.
  - out/renderer: 187 files, 22,027 kB -> 207 files, 22,203 kB (+0.8%). JavaScript 130 files,
    18,216 kB -> 150 files, 18,393 kB (+1.0%): Rolldown splits the chunks differently. CSS (2
    files, 499 kB) and the other assets (55 files, 3,312 kB) are unchanged.
  - Build time on the same runner type: main 5.51 s -> 0.69 s, preload 288 ms -> 17 ms, renderer
    17.22 s -> 1.69 s.
  - Why main grew is NOT established. The logs carry sizes only, the local install is still vite
    7, and this lane cannot build the new bundle on this PC. Module counts and the unchanged
    externals rule out extra bundled packages; what is left is how Rolldown and Oxc write the same
    sources (a guess, not checked: helpers, comments and layout in output that is not minified).
    The Open list carries the measurement that settles it.
- Development packages bundled into the app: axe-core 4.13.0 -> 4.14.1 (the Agent Canvas
  analysis chunk, built by esbuild into the content frame's script) and tailwindcss 4.3.3 ->
  4.3.5 (the renderer's CSS).
- Runtime lockfile: source-map-js 1.2.2 -> 1.3.0 (under sass, under @excalidraw/excalidraw).
- Build chain (nothing of it ships): tar 8, node-gyp 13, minimatch 11, electron-builder 26.18.0.
No file in the SSH statusline blast radius and no IPC, preload, MCP server or updater code is
touched.

### Open

- A refresh of the whole lockfile (runtime tree too) was not taken: it would move 130 runtime
  entries, among them react and react-dom 19.3.1, zustand 5.1.0, mermaid 11.17.2, express 5.3.0
  (taking content-disposition 1 -> 2, under the MCP SDK) and @iconify/utils 3.1.8 (taking
  @antfu/install-pkg 1 -> 2). Those transitive majors are runtime major moves, so that part waits
  for its own decision and its own ADR-009 reading.
- npm audit's glob advisory (GHSA-c6wh-w8c3-cv3g, moderate, development only, not a Dependabot
  alert today): glob 7.2.3 under @electron/asar 3.4.1 (pinned exactly by app-builder-lib 26) and
  rimraf 2.6.3 (temp, under electron-winstaller). The fix is only in glob 14.0.6, whose API is a
  promise: @electron/asar 3's promisify(glob) would never resolve. electron-builder 27 (a
  prerelease) is the way out. Not forced here.
- The lock refresh's ticket can be closed by its owner: the advisory is withdrawn and 4.3.0 is in; the got 11
  chain alone is left for electron-builder 27.
- vitest.config.ts's esbuild options can move to oxc once the local install is on vite 8.
- KNOWN GAP, for the stable checklist: no CI job shows node-gyp 13 compiling through tar 8
  (the tar 8 update asks to prove the native rebuild, node-pty through node-gyp). On Windows nothing
  is compiled: the build job runs npm ci --ignore-scripts and the installer packs with
  --config.npmRebuild=false. On macOS and Linux the conformance jobs run @electron/rebuild for
  node-pty and better-sqlite3 (run 48743396490: 4.3 s on Linux, 12.2 s on macOS, and the step
  prints only "rebuild done"), but the call passes no buildFromSource and no force, and both
  packages ship their own prebuilds (node-pty 1.2.0-beta.15 and better-sqlite3 13.0.3, each with
  darwin-arm64, darwin-x64, linux-arm64 and linux-x64 in its package). So node-gyp's download of
  the Electron headers and the tar 8 extract of it most likely never ran there; the conformance
  dispatch does not prove it (ci.yml says these steps "rebuild from source"; that is the intent,
  and the call as written does not force it). What IS proven: tar 8's own extract() ran in the Windows installer
  build (app-builder-lib unpacked icons-bundle.tar.gz and 7zip-win-x64.tar.gz). node-gyp 13 is
  still CommonJS with the lib/node-gyp.js entry @electron/rebuild drives, and CI's node 24.22.3
  meets its ^24.15.0. To close it: one @electron/rebuild with buildFromSource: true and force: true
  for node-pty (rebuild({ buildPath, electronVersion, onlyModules: ['node-pty'], buildFromSource:
  true, force: true })) on a Linux runner and a macOS runner, in the aggregate's run or a one-off.
- The main bundle grew 33% under Rolldown (see the ADR-009 note: index.js 6,257 -> 8,306 kB) and
  its cause is not established. One measurement before stable settles whether it costs anything:
  main-process launch to first window on the aggregate's build, against the beta.34 build, plus one
  look inside out/main/index.js at what the extra 2 MB is. Not done here: this lane cannot launch
  the app or build with the new install on this PC.
- The global overrides.undici ^7.30.0 holds jsdom 31.0.1 (which asks undici ^8.12.3) on undici
  7.30.2, while undici 8.14.1 is already in the tree under node-gyp. It predates this lane
  (tests are green either way). Moving the ^7 floor onto @electron/get (the runtime copy that asks
  ^7.24.4) as an object override would let jsdom take its own 8; left for a later dependency pass.
- Two overrides match no package in the lockfile: rollup (removed here, vite 8 took it out) and
  @tootallnate/once ^3.0.1, which matched nothing already on beta.34 and is left as a floor.
- The macOS and Linux unit test jobs (they also run the native rebuild step) start on a pull
  request with ci-run or a push, not on a dispatch; the aggregate's pull request run is their run.
