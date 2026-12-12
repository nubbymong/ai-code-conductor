## 2026-12-12 -- beta.36 lane RNV: release notes name the CVE or GHSA id of every fixed runtime vulnerability

Lane RNV (branch docs/b36-release-notes-cves, base fc21dee8d, the beta.36 integration head). The
OpenSSF Best Practices entry (bestpractices.dev project 18033) had one requirement left that could
not pass: release_notes_vulns, "release notes MUST name every publicly known runtime vulnerability
(with a CVE or similar id) that the release fixes". Our notes said "dependency security updates"
and never gave an id. The owner also asked for the badge on the README and for this to be part of
the release process.

### What the list is

- Source: every Dependabot alert on the public repo, open and fixed, read with the API on
  2026-12-12 (63 open, 188 fixed; 31 open and 98 fixed are runtime scope). Dependabot reads main,
  which is exactly v2.1.2 (ec5d6e2ed).
- The 98 fixed runtime alerts were fixed on main before 2.1.2 (the last one on 2026-10-14, the tag
  is 2026-10-17), and none of their vulnerable versions is in the v2.1.2 lockfile (98 of 98 clean),
  so 2.1.2 already carries them. The 32 development-scope open alerts are not
  runtime and are left out.
- The 31 open runtime alerts are the list. Each was checked against package-lock.json: the version
  in v2.1.2 is inside the advisory's vulnerable range (31 of 31), and the version installed at
  fc21dee8d is outside it (31 of 31, checked against every copy of the package in the lockfile; ws
  has two copies, 7.5.14 and 8.23.1, both outside their ranges). All 31 name package-lock.json; none
  names helper/Cargo.lock.
- 31 alerts are 30 distinct advisories (GHSA-37g9-w4hg-h9qr is one advisory raised on two ws
  copies), in 13 packages: @hono/node-server, @modelcontextprotocol/sdk, body-parser, cross-spawn,
  dompurify, electron, fast-uri, hono, ip-address, katex, proxy-addr, source-map-js, ws. 27 have a
  CVE id; 3 have only a GHSA id (one @modelcontextprotocol/sdk, two dompurify) and the notes name
  those by GHSA.
- Cumulative, not new in beta.36: the beta.35 lockfile already has none of the 31 vulnerable
  versions (the earliest clean tags run from beta.1 to beta.26, and beta.34 or earlier for two
  dompurify advisories; the beta.31 to beta.33 tags are not in the local clone). So beta.36 fixes
  none of them newly. Its line says the 2.1.3 releases since 2.1.2 fixed them, which is true, and
  gives a reader the whole list the first time the notes carry ids. A later release adds only the
  alerts that appear after this one.

### What changed

- src/renderer/changelog.ts (2.1.3-beta.36): one "Security:" line grouped by package, CVE id where
  there is one and GHSA id where not, plus the clause that the Electron update (Electron 45) carries
  Chromium's and Node's security fixes as listed in Electron's own release notes. CHANGELOG.md
  regenerated; npm run changelog:check says in sync.
- README.md: the OpenSSF Best Practices badge in the top badge block, in the same anchor-and-image
  form as the others.
- AGENTS.md (Release Process, the user-facing surface sweep) and the matching table in
  CONTRIBUTING.md: two more surfaces, the vulnerability ids in the release notes and the
  .bestpractices.json answers with the project's entry at bestpractices.dev.
- .bestpractices.json: vulnerabilities_fixed_60_days, vulnerabilities_critical_fixed and
  release_notes_vulns are Met with justifications; the file has no "?" status left.
- .bestpractices.json exists on beta (PR 786) but not on the beta.36 integration branch, so this
  branch merges origin/beta (one commit, 88ad0b81a: .bestpractices.json, a CONTRIBUTING.md line, a
  SECURITY.md line) before editing it. When the integration branch later takes beta it finds that
  commit already in its history.

### For the next release

Re-read the open runtime Dependabot alerts, drop any whose vulnerable version is still in the
lockfile of the release, and add the new ids to that release's security line. Never name an alert
that is not fixed in the release being cut.

Dependabot reads main, the last stable. So a runtime package that is not on main is never seen there:
every crate in helper/Cargo.lock, and any npm package added since the last stable. For those, check
each version the release bumps against the GitHub advisory database (gh api advisories, with the
ecosystem and affects filters) and name any id it fixes. The gap closes for a package once a stable
that carries it reaches main.
