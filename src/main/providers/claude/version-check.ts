// Claude Code's deterministic version backstop (HDEF39 PR 2): the half of
// Sentinel's Trigger B (spec section 5) that needs no AI. It is the package's
// (`setup.versionCheck`), so Sentinel asks the registry for it and names no
// function of its own for it. No AI here.
//
// The floors are the manifest's `minCcVersion` guards: the BREAKING subset of
// them, entries marked severity 'high' whose floor is above the installed
// Claude Code version. A known-breaking version floor still alerts when the AI
// pass is unavailable. Non-breaking (info/warn) guards no longer surface.
import type { SentinelFinding } from '../../../shared/sentinel-types'
import type { ProviderVersionCheck } from '../core'
import { compareSemver } from '../../sentinel/sentinel-version'
import manifestJson from '../../../../resources/sentinel-assumption-manifest.json'

export interface ManifestEntry {
  id: string
  area: string
  contract: string
  files: string[]
  failureMode: string
  severity: 'info' | 'warn' | 'high'
  configFixable: boolean
  affectedFeature?: string
  minCcVersion?: string
}

/**
 * Deterministic backstop (severe-breaking-only): the BREAKING subset of the
 * manifest's minCcVersion guards -- entries marked severity 'high' whose
 * minCcVersion exceeds the installed Claude Code version. So a known-breaking
 * version floor still alerts even when the AI pass is unavailable. Non-breaking
 * (info/warn) guards no longer surface.
 */
export function minVersionFindings(ccVersion: string, manifest: ManifestEntry[]): SentinelFinding[] {
  return manifest
    .filter((e) => e.severity === 'high' && e.minCcVersion && compareSemver(ccVersion, e.minCcVersion) < 0)
    .map((e) => ({
      id: `minver:${e.id}`,
      kind: 'compat' as const,
      severity: e.severity,
      title: `Claude Code ${ccVersion} is older than AI Code Conductor requires for: ${e.area}`,
      evidence: `${e.contract} (needs CC >= ${e.minCcVersion})`,
      affectedFeature: e.affectedFeature,
      badgeText: `Needs Claude Code ${e.minCcVersion}+ — currently ${ccVersion}`,
      status: 'open' as const,
      createdAt: Date.now(),
    }))
}

/**
 * 2.1.3-beta.37 (SENTVER, review round): the stored minimum findings whose
 * cause is gone. Their id names the manifest entry, not the version, so
 * nothing replaced one once Claude Code was updated past the minimum and it
 * stayed open until dismissed by hand. Those among `findings` that
 * minVersionFindings would not raise now for `ccVersion`; the caller (which
 * has read the version) hands them to SentinelState.retireOpen, which drops
 * the open ones and keeps a muted or dismissed one as the user left it.
 */
export function staleMinVersionFindingIds(findings: readonly SentinelFinding[], ccVersion: string, manifest: ManifestEntry[]): string[] {
  const now = new Set(minVersionFindings(ccVersion, manifest).map((f) => f.id))
  return findings.filter((f) => typeof f?.id === 'string' && f.id.startsWith('minver:') && !now.has(f.id)).map((f) => f.id)
}

/** The package's backstop over `manifest`'s floors. */
export function createClaudeVersionCheck(manifest: ManifestEntry[]): ProviderVersionCheck {
  return {
    raised: (installed) => minVersionFindings(installed, manifest),
    retired: (stored, installed) => staleMinVersionFindingIds(stored, installed, manifest),
  }
}

/** The shipped manifest's floors (resources/sentinel-assumption-manifest.json). */
export const CLAUDE_VERSION_CHECK: ProviderVersionCheck = createClaudeVersionCheck(manifestJson as unknown as ManifestEntry[])
