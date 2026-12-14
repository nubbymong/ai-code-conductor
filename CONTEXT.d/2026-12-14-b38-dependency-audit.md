## 2026-12-14 -- beta.38 dependency audit: every open Dependabot alert read against the beta.38 lockfile

The dependency lane of beta.38 (branch chore/b38-dependency-audit, base 9dc069580, the beta.38
aggregate). The approved plan's phase 9: "Audit the beta.38 lockfile; fix what is still open on
beta, runtime first", tested by "code scanning and Dependabot counts read before the cut". It
builds on the beta.35 dependency lane (2026-12-11-b35-dependencies.md) and the beta.36 release
notes lane (2026-12-12-b36-release-notes-cves.md). No package moved. No alert was dismissed and
nothing was back-ported to main.

### The matrix, and where each number was read

- Read on 2026-12-14 at about 16:04 UTC. Alerts: the open Dependabot list of the public repo
  (state=open, every page). Lockfiles: main at ec5d6e2ed (v2.1.2, 2026-10-17, the commit
  Dependabot reads) and this lane's base 9dc069580.
- 68 alerts open on the default branch. 67 are fixed in the base lockfile and close by themselves
  at the 2.1.3 promotion. 0 are fixed by this lane (none needed a move). 1 stays open with a
  written case (glob, alert 274). The alerts are not cleared: they are open on main until main's
  own lockfile holds the fixes.
- Dependabot raises alerts from main's manifests only, and .github/dependabot.yml sends its
  update pull requests to beta (npm and github-actions, weekly). Every alert below names
  package-lock.json except 220 (electron, package.json); none names helper/Cargo.lock or a
  workflow file. helper/Cargo.lock is not on main, so Dependabot does not see it (below: GitHub's
  comparison lists its crates, none vulnerable).

### The five groups (68 alerts)

1. Already fixed in the base lockfile, stale on main: 67. Runtime 32 (critical 1, high 12,
   medium 13, low 6); development 35 (high 26, medium 8, low 1). Each closes when main's
   package-lock.json holds the fixed version, that is at the 2.1.3 promotion. How beta got there:
   36 by a patch or a minor (runtime 13 patch and 17 minor, development 6 patch); 1 by katex
   0.16.45 -> 0.18.10 (alert 205, a 0.x minor, breaking under the caret rule); 30 by a major
   (28 development only: tar 19, vite 5, @vitest/mocker 2, undici 224, minimatch 262; and the
   two electron alerts, 220 and 221, by Electron 44 -> 45).
2. A patch or minor bump still needed: 0.
3. A major bump of a runtime dependency still needed: 0.
4. A development-only bump still needed that can be taken today: 0.
5. No fix available to take: 1. Alert 274, glob 7.2.3, development, medium,
   GHSA-c6wh-w8c3-cv3g. The case is below.

Where this differs from the plan's reading of 13 Dec (66 open): two alerts opened since, 278
(GHSA-343g-5v7x-x325) and 279 (GHSA-5qxq-cgm8-6j7r), both tar, development, high, range below
8.0.0; the base has tar 8.1.7, so both are group 1 (development high 24 -> 26). The plan counted
katex with the patches and minors (37); it is listed apart here (36 + 1). The base lockfile has
885 entries besides the root (380 of them neither development nor devOptional; what the packager
collects into the app is read under "undici, settled").

### Every open alert

Main is v2.1.2 (ec5d6e2ed); base is 9dc069580. "Step" is how the base's copy differs from main's.
Every copy of each package in the base lockfile was checked against the alert's range (ws,
undici: two copies each), not only the first.

| Alert | Package | Scope | Severity | Advisory | Main | Base | Step | Group | Closes at |
|---|---|---|---|---|---|---|---|---|---|
| 203 | proxy-addr | runtime | critical | GHSA-jqcg-44mw-7w3h | 2.0.7 | 2.0.8 | patch | 1 | the 2.1.3 promotion |
| 204 | source-map-js | runtime | high | GHSA-68fv-2mgg-jv7q | 1.2.1 | 1.3.0 | minor | 1 | the 2.1.3 promotion |
| 205 | katex | runtime | low | GHSA-238p-pmpm-9mq7 | 0.16.45 | 0.18.10 | 0.x minor (breaking) | 1 | the 2.1.3 promotion |
| 207 | @modelcontextprotocol/sdk | runtime | high | GHSA-6qxp-vccf-f47h | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 208 | hono | runtime | medium | GHSA-5r4p-p66f-jhc7 | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 209 | @modelcontextprotocol/sdk | runtime | high | GHSA-22jm-h49p-29qw | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 210 | @modelcontextprotocol/sdk | runtime | medium | GHSA-6prh-2h8m-c8cw | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 211 | @modelcontextprotocol/sdk | runtime | medium | GHSA-rvq5-wwqv-78pq | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 212 | @modelcontextprotocol/sdk | runtime | high | GHSA-46jr-4wx8-v453 | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 213 | vite | development | medium | GHSA-698v-4r3x-3vcv | 7.3.5 | 8.4.2 | major | 1 | the 2.1.3 promotion |
| 214 | vite | development | high | GHSA-587h-7wmj-h5pm | 7.3.5 | 8.4.2 | major | 1 | the 2.1.3 promotion |
| 215 | vite | development | medium | GHSA-r825-w8mm-5pxw | 7.3.5 | 8.4.2 | major | 1 | the 2.1.3 promotion |
| 216 | @vitest/mocker | development | medium | GHSA-xp26-3454-mjgp | 4.1.11 | 5.1.2 | major | 1 | the 2.1.3 promotion |
| 217 | vite | development | low | GHSA-9jrq-w75r-8gcw | 7.3.5 | 8.4.2 | major | 1 | the 2.1.3 promotion |
| 218 | vite | development | medium | GHSA-rq7h-c2jc-7f22 | 7.3.5 | 8.4.2 | major | 1 | the 2.1.3 promotion |
| 219 | @vitest/mocker | development | medium | GHSA-qxg6-89mg-rqv8 | 4.1.11 | 5.1.2 | major | 1 | the 2.1.3 promotion |
| 220 | electron | development | high | GHSA-jr5w-w6x2-84p9 | 44.5.1 | 45.6.1 | major | 1 | the 2.1.3 promotion |
| 221 | electron | runtime | high | GHSA-jr5w-w6x2-84p9 | 44.5.1 | 45.6.1 | major | 1 | the 2.1.3 promotion |
| 222 | dompurify | runtime | low | GHSA-c6gr-qvv4-5v3f | 3.4.16 | 3.5.1 | minor | 1 | the 2.1.3 promotion |
| 223 | dompurify | runtime | low | GHSA-mrv2-3pqr-j5jr | 3.4.16 | 3.5.1 | minor | 1 | the 2.1.3 promotion |
| 224 | undici | development | high | GHSA-xjj6-f33q-929c | 6.29.0 | 8.14.1 | major | 1 | the 2.1.3 promotion |
| 225 | fast-uri | runtime | medium | GHSA-wjr9-j795-jxcr | 3.1.8 | 3.1.9 | patch | 1 | the 2.1.3 promotion |
| 228 | undici | development | high | GHSA-xjj6-f33q-929c | 7.30.0 | 7.30.2 | patch | 1 | the 2.1.3 promotion |
| 229 | body-parser | runtime | high | GHSA-27r3-jxmh-p828 | 2.3.0 | 2.4.0 | minor | 1 | the 2.1.3 promotion |
| 230 | ip-address | runtime | medium | GHSA-rxp7-6hxx-x8q5 | 10.7.3 | 10.7.6 | patch | 1 | the 2.1.3 promotion |
| 231 | fast-uri | runtime | low | GHSA-333x-w4r6-6crp | 3.1.8 | 3.1.9 | patch | 1 | the 2.1.3 promotion |
| 232 | fast-uri | runtime | medium | GHSA-w74x-v6f9-j3xg | 3.1.8 | 3.1.9 | patch | 1 | the 2.1.3 promotion |
| 233 | fast-uri | runtime | low | GHSA-xhq7-xmqj-769h | 3.1.8 | 3.1.9 | patch | 1 | the 2.1.3 promotion |
| 234 | @modelcontextprotocol/sdk | runtime | high | GHSA-f897-62hf-6gxq | 1.30.0 | 1.32.2 | minor | 1 | the 2.1.3 promotion |
| 236 | undici | development | high | GHSA-4w7w-5xrc-9h26 | 7.30.0 | 7.30.2 | patch | 1 | the 2.1.3 promotion |
| 237 | undici | development | high | GHSA-qrxm-fqhp-jwvm | 7.30.0 | 7.30.2 | patch | 1 | the 2.1.3 promotion |
| 238 | undici | development | medium | GHSA-9fm3-97px-rjf6 | 7.30.0 | 7.30.2 | patch | 1 | the 2.1.3 promotion |
| 239 | undici | development | high | GHSA-2m5v-pch6-74hx | 7.30.0 | 7.30.2 | patch | 1 | the 2.1.3 promotion |
| 240 | @hono/node-server | runtime | medium | GHSA-jpvv-r467-5p4w | 2.0.12 | 2.1.8 | minor | 1 | the 2.1.3 promotion |
| 241 | @hono/node-server | runtime | medium | GHSA-qv5m-9pm6-hqp3 | 2.0.12 | 2.1.8 | minor | 1 | the 2.1.3 promotion |
| 242 | hono | runtime | medium | GHSA-4h7h-rv7c-7m2v | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 243 | hono | runtime | low | GHSA-3gg2-335m-rxc6 | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 244 | hono | runtime | medium | GHSA-h7mg-cq63-vhpq | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 245 | hono | runtime | medium | GHSA-4m76-xfj5-7975 | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 246 | hono | runtime | medium | GHSA-46wx-v44x-9hh2 | 4.13.8 | 4.13.18 | patch | 1 | the 2.1.3 promotion |
| 247 | tar | development | high | GHSA-25mm-r35j-6hgm | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 248 | tar | development | high | GHSA-98v3-7xjr-fg83 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 249 | tar | development | high | GHSA-6wwr-g865-f46r | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 251 | tar | development | high | GHSA-4pf9-5fpx-xmr6 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 252 | tar | development | high | GHSA-3wwj-8j6r-q339 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 253 | tar | development | high | GHSA-jmj2-9c5q-vw73 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 254 | tar | development | high | GHSA-rgjp-p5j7-w36x | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 255 | tar | development | high | GHSA-ph3c-p786-j4rp | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 256 | tar | development | medium | GHSA-p96f-8xj2-g85p | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 257 | dompurify | runtime | medium | GHSA-qm7q-q8h9-jg8q | 3.4.16 | 3.5.1 | minor | 1 | the 2.1.3 promotion |
| 258 | dompurify | runtime | high | GHSA-hrxw-jjj6-2g2j | 3.4.16 | 3.5.1 | minor | 1 | the 2.1.3 promotion |
| 259 | ws | runtime | high | GHSA-37g9-w4hg-h9qr | 7.5.11 | 7.5.14 | patch | 1 | the 2.1.3 promotion |
| 260 | cross-spawn | runtime | high | GHSA-m6qr-m48x-3xhh | 7.0.6 | 7.1.2 | minor | 1 | the 2.1.3 promotion |
| 261 | ws | runtime | high | GHSA-37g9-w4hg-h9qr | 8.21.3 | 8.23.1 | minor | 1 | the 2.1.3 promotion |
| 262 | minimatch | development | medium | GHSA-c859-jr93-m5j4 | 10.2.5 | 11.0.12 | major | 1 | the 2.1.3 promotion |
| 263 | tar | development | high | GHSA-ffhw-4r4q-5cwv | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 264 | tar | development | high | GHSA-hqgx-p3r3-2cfg | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 265 | tar | development | high | GHSA-qv2w-fc3h-pm27 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 266 | tar | development | high | GHSA-mpg7-vg3p-wc3m | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 267 | tar | development | high | GHSA-gvrf-jx37-rjv5 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 268 | tar | development | high | GHSA-wpwg-r92p-fjjh | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 269 | tar | development | high | GHSA-7c32-79xj-j3jp | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 270 | tar | development | high | GHSA-mhqm-9wj8-w7r4 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 274 | glob | development | medium | GHSA-c6wh-w8c3-cv3g | 7.2.3 | 7.2.3 | - | 5 | no fixed release the packager can take; case below |
| 276 | cross-spawn | runtime | high | GHSA-w3gc-668g-rf8f | 7.0.6 | 7.1.2 | minor | 1 | the 2.1.3 promotion |
| 277 | unzipper | development | high | GHSA-2756-j7rr-9464 | 0.12.3 | 0.12.5 | patch | 1 | the 2.1.3 promotion |
| 278 | tar | development | high | GHSA-343g-5v7x-x325 | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |
| 279 | tar | development | high | GHSA-5qxq-cgm8-6j7r | 7.5.22 | 8.1.7 | major | 1 | the 2.1.3 promotion |

### What GitHub and npm know beyond the alert list

- GitHub's dependency comparison of main and 9dc069580: 478 changes. 245 added (226 npm
  entries, 17 crates in helper/Cargo.lock, 2 actions in .github/workflows/upstream-cli-watch.yml),
  none with a known vulnerability. 233 removed, 23 of them vulnerable versions; nothing that
  replaced them is vulnerable.
- Six reviewed advisories match versions in main's lockfile and have no Dependabot alert at all
  (not open, not fixed, not auto-dismissed). All six are fixed at the base:
  - cross-spawn GHSA-ghv9-86vm-4v8m (critical, CVE-2026-137199): 7.0.6 -> 7.1.2
  - zod GHSA-mrhx-c7xc-m3w5 (high, CVE-2023-54404): 4.5.4 -> 4.6.7
  - qs GHSA-6pq8-jhm2-2vcw (medium, CVE-2026-110816): 6.16.0 -> 6.17.1
  - @hono/node-server GHSA-rmxm-3fg6-px4f (medium, CVE-2026-118663): 2.0.12 -> 2.1.8
  - dompurify GHSA-cg2g-xh64-v4q7 (low, no CVE id): 3.4.16 -> 3.5.1
  - minimatch GHSA-g3hv-75wg-m249 (medium, development): 10.2.5 -> 11.0.12
  The first five are runtime, and no release-notes line named them: the beta.36 method reads the
  alert list only. See What's New below.
- Seven alerts were closed by GitHub's own auto-triage (state auto_dismissed, not by a person):
  226, 227, 235 (undici, development, medium) and 250, 272, 273, 275 (tar, development, high).
  All seven are fixed at the base. No alert is in state dismissed (0). 188 are in state fixed,
  the last on 2026-10-14, before 2.1.2.
- Reconciled: npm audit on main's lockfile names 78 distinct advisories = the 65 behind the 68
  open alerts (GHSA-37g9-w4hg-h9qr, GHSA-xjj6-f33q-929c and GHSA-jr5w-w6x2-84p9 are each raised
  on two alerts) + 7 auto-dismissed + 6 with no alert.

### npm audit, before and after (--package-lock-only, on scratch copies, npm 11.16.0)

Nothing moved, so the base is both before and after. Main is shown for what 2.1.2 holds.

| Lockfile | npm audit | npm audit --omit=dev |
|---|---|---|
| main ec5d6e2ed (2.1.2) | 38 vulnerabilities (4 low, 21 moderate, 11 high, 2 critical), 78 advisories; the first run, minutes earlier, printed 36 (19 moderate) | 20 vulnerabilities (4 low, 6 moderate, 8 high, 2 critical), 44 advisories |
| base 9dc069580 | 10 moderate: one advisory, glob GHSA-c6wh-w8c3-cv3g, counted on glob, @electron/asar, @electron/universal, app-builder-lib, dmg-builder, electron-builder, electron-builder-squirrel-windows, electron-winstaller, rimraf and temp | found 0 vulnerabilities |

### The critical one: proxy-addr, alert 203

- Correct for main, stale for beta. Main's lockfile holds proxy-addr 2.0.7 (inside >= 1.1.0,
  < 2.0.8); the base holds 2.0.8, the first fixed version, its only copy. It closes at the
  promotion.
- The app never loads express, proxy-addr's only parent (express 5.2.1, asked for by
  @modelcontextprotocol/sdk 1.32.2 and by express-rate-limit, itself under the SDK). git grep
  under src/ finds no import or require of express and no trust-proxy setting, at the base and at
  main.
- The four SDK modules the app requires (src/main/conductor-mcp-server.ts:748-757: server/mcp.js,
  server/sse.js, server/streamableHttp.js, types.js) load neither express nor proxy-addr nor
  body-parser. Shown two ways. Loaded in a plain node process with a resolve hook recording every
  package (the shared install's SDK is 1.32.2, as the lockfile says), they pull in only
  @hono/node-server, ajv, ajv-formats, bytes, content-type, depd, fast-deep-equal, fast-uri, hono,
  http-errors, iconv-lite, inherits, json-schema-traverse, raw-body, safer-buffer, setprototypeof,
  statuses, toidentifier, unpipe, zod and zod-to-json-schema. A static walk of their require
  closure in the published package finds no require of the three at 1.32.2 (20 files) or at
  1.30.0 (19 files), the version 2.1.2 ships; main's src/main/conductor-mcp-server.ts:674-682
  requires the same four modules. So 2.1.2 users were not exposed through the app either. The same
  holds for body-parser (alert 229).
- The advisory also needs an application that sets a trusted proxy rule in a particular wrong
  form. The app sets none.

### glob, alert 274: the case for the pre-stable round

The registry, read-only, 2026-12-14: electron-builder's dist-tags are latest 26.18.0, v26
26.18.1 and next 27.0.0-alpha.17; there is no stable 27. app-builder-lib 26.18.0 and 26.18.1 pin
@electron/asar 3.4.1 exactly (glob ^7.1.6). 27.0.0-alpha.17 asks @electron/asar ^4.3.2 (glob
^14.0.2), and its electron-builder-squirrel-windows no longer asks for electron-winstaller.
glob's fixed releases are 14.0.6 to 14.0.9 and the 15 line (latest 15.0.3); the 7 line ends at
7.2.3 with no fix. electron-winstaller's latest, 5.4.4, still asks @electron/asar ^3.2.1 and temp
^0.9.0 (temp 0.9.4, its latest, asks rimraf ~2.6.2).

Question 1, the default taken: electron-builder 27 is not taken in beta.38, and no stable 27
exists today. The alert stays open. The other reading (take the packager major now, proven by the
installer build, install and update legs on both Windows runners and the macOS and Linux package
builds) is left for the owner.

The case, each line checked (dismissal reason: vulnerable code not used, the API's not_used):

> Vulnerable code not used. glob 7.2.3 is a build-time package only: it is marked development in
> the lockfile, npm audit --omit=dev reports nothing, and no production package asks for it, so
> the packager, which copies production dependencies, does not put it in the app. Its two
> callers are @electron/asar 3.4.1 (pinned exactly by app-builder-lib 26.18.0) and rimraf 2.6.3
> (under temp 0.9.4, under electron-winstaller 5.4.0). Neither passes the ignore option. asar's
> one glob call (lib/crawlfs.js:51, glob promisified at :35) takes the options given to
> createPackageWithOptions (lib/asar.js:67-71: options.globOptions, plus dot). That function has
> these callers in the tree, and none passes globOptions or an ignore option: @electron/universal
> 2.0.3's mergeASARs (dist/cjs/asar-utils.js:166, { unpack } only); the same package's
> makeUniversalApp, through asar's createPackage (dist/cjs/index.js:175 and :224; lib/asar.js:64-66
> passes {}); and asar's own pack command (bin/asar.js:38, which passes unpack, unpackDir,
> ordering, version, arch, builddir and dot only), which no build runs. rimraf's two glob calls (rimraf.js:69
> and :280) take options.glob, which defaults to { nosort: true, silent: true } (rimraf.js:10-13
> and :41), and temp passes { maxBusyTries: 6 } only (lib/temp.js:126, :168, :180, :222).
> Neither call is reached by this app's builds: app-builder-lib 26.18.0 writes app.asar with
> createPackageFromStreams (out/asar/asarUtil.js:69-70), which never calls glob; @electron/universal
> is loaded only by doUniversalPack (out/macPackager.js:145, :188), for a universal macOS build,
> and the app's macOS target is arm64; electron-winstaller is loaded only for the Squirrel.Windows
> target (out/winPackager.js:78-80, and electron-builder-squirrel-windows
> out/SquirrelWindowsTarget.js:12), and the app's Windows targets are nsis (package.json
> build.win) and appx (the Store package step of release.yml), neither of which loads
> electron-winstaller (out/winPackager.js:70-92 picks the target class; out/targets/AppxTarget.js
> requires none of it). Were they reached, the
> paths they are given are the build's own output and temp folders on the build machine, never a
> user's or another party's. Every fixed release (14.0.6 and later) returns a promise, which asar
> 3's promisified call and rimraf 2.6.3's callback call cannot use. Revisit when a stable
> electron-builder release moves to a fixed glob (27.0.0-alpha.17 does).

Where the evidence was read: @electron/asar 3.4.1, rimraf 2.6.3, glob 7.2.3, temp 0.9.4,
electron-winstaller 5.4.0 and @electron/universal 2.0.3 in the shared install, the same versions
as the base lockfile; app-builder-lib 26.18.0 and electron-builder-squirrel-windows 26.18.0 from
the published packages, because the shared install still holds app-builder-lib 26.15.3. Neither
caller passes the option, so the wording stays "vulnerable code not used", not "risk accepted".
Read a second time after review: every caller of asar's createPackage functions in the
tree (the three above; app-builder-lib 26.18.0 calls createPackageFromStreams only, and
electron-winstaller 5.4.0 calls extractFile only, lib/index.js:171), the appx target's requires
(out/targets/AppxTarget.js in 26.18.0), and the lockfile's dependents of glob (asar and rimraf
only) and of rimraf (temp only).
Changed from the plan's draft: the archive step is named as it is (createPackageFromStreams, no
glob), and the sentence that neither call is reached by this app's builds is added.

Dropped design: overrides.glob ^14.0.6 (development only). Because neither call is reached, it
would likely build, and it would close the alert at the promotion. Not taken: one more override
to maintain, it pulls glob 14's own tree (minipass, path-scurry, minimatch ^11.0.8) into the build
chain, and the day a universal macOS or Squirrel.Windows target is added the build would hang
silently (a promise that never settles), not fail. The dismissal case keeps fewer parts.

The dismissal is not made by this lane: dismissing an alert goes through the adversarial pass
(ADR-009, AGENTS.md), held for the pre-stable round.

### Runtime majors that reached beta since 2.1.2 (from the two lockfiles)

Two readings agree. First, every lockfile entry that is neither development nor devOptional, main
against the base, by package name, for a new major line (a new minor line for 0.x). Second, the
packager's own selection (undici, settled, below) over each lockfile: 318 packages by name in
each, none added or removed, and the same two new lines (katex and commander) plus electron, which
the packager never collects (the Electron binary is the host runtime, not a package in the app):
- electron 44.5.1 -> 45.6.1
- katex 0.16.45 -> 0.18.10, with the commander under it (node_modules/katex/node_modules/commander)
  8.3.0 -> 15.1.0
No other package gained a major line, and none was added or removed by name (380 such lockfile
entries in each). Both are already on beta and are for the pre-stable round; this lane takes no
runtime major.

### What's New

One line in the 2.1.3-beta.38 entry (src/renderer/changelog.ts:71), CHANGELOG.md regenerated: the
six runtime advisories that no line named, by CVE id or GHSA id: the five above that have no
alert (@hono/node-server CVE-2026-118663; cross-spawn CVE-2026-137199; dompurify
GHSA-cg2g-xh64-v4q7; qs CVE-2026-110816; zod CVE-2023-54404) and cross-spawn CVE-2026-137197
(alert 276, opened after the beta.36 line was written). AGENTS.md's release sweep asks the notes to name every publicly known runtime
vulnerability the release fixes; the beta.36 line (changelog.ts:147) named the 31 runtime alerts
open on 12 Dec. No package moved in this lane: the line closes that sweep's gap, it is not a new
fix. undici's advisories are not in the line: the packaged app does not carry undici (undici,
settled, below). For the next release, the beta.36 method gains one step: also read npm audit
--omit=dev on main's lockfile, since GitHub raised no alert for five of these.

### For the day after the promotion

Read the open alert list on main. It should hold group 5 only (alert 274, unless a stable
packager has taken a fixed glob by then) plus any alert opened after this reading. Any other alert
still open then is a finding: main's lockfile would not hold what the base did.

### Still open from the beta.35 lane (named, not reopened)

- The refresh of the whole runtime tree (it moves 130 shipped entries, some across a major): its
  own decision and its own ADR-009 reading.
- The known gap for the stable checklist: no CI job shows node-gyp 13 compiling through tar 8.
- As that lane left them: the main bundle's growth under the new bundler (not measured),
  overrides.undici ^7.30.0 holding jsdom on undici 7, and the @tootallnate/once floor that
  matches nothing.

### undici, settled

undici 7.30.x is devOptional in both lockfiles: an optional dependency of @electron/get 5.0.0,
which electron asks for; electron is a production entry of the lockfile only because
electron-screenshots lists it as a peer. Dependabot calls its alerts development; GitHub's
comparison and npm audit --omit=dev count it with the runtime tree. The question was whether the
packaged app carries it. It does not, by the packager's own selection:
- app-builder-lib asks npm for the list of the production tree with
  `npm list -a --include prod --include optional --omit dev --json --long`
  (out/node-module-collector/npmNodeModulesCollector.js:16). That output does list undici
  (devOptional is dropped only when optional is omitted as well), under electron-screenshots >
  electron > @electron/get.
- Then the collector keeps a child only if the parent's own `_dependencies` names it
  (nodeModulesCollector.js, isProdDependency; npmNodeModulesCollector.js, extractProductionDependencyGraph).
  electron-screenshots' `_dependencies` are debug, fs-extra, node-screenshots and react-screenshots:
  electron is only its peer, so the walk never enters electron, @electron/get or undici.
- Run over the base lockfile (npm 11.16.0, --package-lock-only, on a scratch copy; the walk is a
  small script kept in the lane's scratch folder, not committed): a graph of 350 nodes, 318
  packages by name, with undici, electron, @electron/get, jsdom, node-gyp, csstype, @types/react
  and @types/react-dom all absent and electron-screenshots present. Over main's lockfile: 348
  nodes, the same 318 names, the same absences, so 2.1.2 did not carry undici either. No file
  under src/ imports undici.
- The same two collector files were read at app-builder-lib 26.15.3 (the shared install) and
  26.18.0 (published): the npm command and isProdDependency are identical; the two versions differ
  in error handling and in cycle guards only.
So the release-notes line needs no undici id, and the 8 undici advisory ids need no mention.
A listing of a built installer's app.asar would confirm this reading directly; it is a
confirmation, not an open question, and the cut can take it from the aggregate's installer build.

### Open, new

- The installer branding guard (tests/unit/main/installer-branding-guard.test.ts) fails on this
  PC only: it reads node_modules/app-builder-lib, and the shared install holds 26.15.3 where the
  lockfile pins 26.18.0. CI installs from the lockfile.

### ADR-009 note (for the pre-stable round)

Betas skip the pass (owner, 2026-11-15: one round before stable). This lane touches no
security-sensitive path: package.json and package-lock.json are unchanged, and the change is this
fragment plus one release-notes line (changelog-only work is exempt). No IPC, preload, MCP
server, PTY argument, credential, updater or webPreferences code, and no file in the SSH status
line blast radius. For the round:
- The dismissal case for alert 274 above (a Dependabot dismissal goes through the pass).
- The runtime majors since 2.1.2, already on beta: electron 44.5.1 -> 45.6.1; katex 0.16.45 ->
  0.18.10 with commander 8.3.0 -> 15.1.0.
- This lane proposes no runtime major.
