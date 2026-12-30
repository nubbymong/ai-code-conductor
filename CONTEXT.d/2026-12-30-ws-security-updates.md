## 2026-12-30 -- ws 8.23.4 and 7.5.16 (#954)

- `ws` is raised to 8.23.4, and the copy under `chrome-remote-interface` to 7.5.16 (the override in `package.json`). Both are patch releases with the fixes of GHSA-w7p6-25gg-jppr, GHSA-rx28-c24h-x234, GHSA-25qv-j4h4-x525 and GHSA-8862-65x6-997w (CVE-2026-162250 to CVE-2026-162253).
- The published packages of the old and the new versions were compared file by file: the changes are those of the release notes.
- `tests/unit/meta/dependency-floors.test.ts` holds both copies at these versions. A floor can now name the package whose own copy and override it means.
- #949 raises only the first copy; this takes its place.

Line for the 2.2.0-rc.2 entry: "The ws library is updated to 8.23.4 and 7.5.16, with the fixes of four published advisories: GHSA-w7p6-25gg-jppr, GHSA-rx28-c24h-x234, GHSA-25qv-j4h4-x525 and GHSA-8862-65x6-997w (#954)."
