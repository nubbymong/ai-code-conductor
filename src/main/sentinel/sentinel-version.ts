// sentinel-version.ts — Deterministic half of Trigger B (spec §5).
// Version parse and compare. No AI here. The floors check itself (the
// manifest's minCcVersion guards) is Claude Code's package's
// (providers/claude/version-check.ts, `setup.versionCheck`), reached through
// the registry (supported-range.ts versionCheckOf).

/**
 * Extract the first semver string from a raw `claude --version` line.
 * Returns null when no semver is found.
 * Examples that match:
 *   "2.0.13 (Claude Code)" → "2.0.13"
 *   "claude 2.1.0"         → "2.1.0"
 *   "2.1.0-beta.1"         → "2.1.0-beta.1"
 */
export function parseClaudeVersion(raw: string): string | null {
  const m = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(raw)
  return m ? m[1] : null
}

/**
 * Compare two semver strings numerically on the major.minor.patch tuple.
 * Pre-release suffixes are ignored for ordering purposes (consistent with
 * how minCcVersion thresholds work in practice).
 * Returns < 0 when a < b, 0 when equal, > 0 when a > b.
 */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('-')[0].split('.').map(Number)
  const pb = b.split('-')[0].split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  }
  return 0
}
