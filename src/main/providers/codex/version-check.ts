// Codex's own version backstop (`setup.versionCheck`): the one rule Sentinel's
// local check keeps (sentinel/sentinel-codex.ts codexVersionFindings), asked
// of a version alone, as the last Check of a machine reads one.
import { codexVersionFindings, staleCodexVersionFindingIds, type CodexVersionFacts } from '../../sentinel/sentinel-codex'
import { classifyCodexVersion, CODEX_MIN_SUPPORTED_VERSION } from './cli-contract'
import type { ProviderVersionCheck } from '../core'

const factsOf = (version: string): CodexVersionFacts => ({ discoveryState: 'found', version, compatibility: classifyCodexVersion(version) })

export const CODEX_VERSION_CHECK: ProviderVersionCheck = Object.freeze({
  raised: (installed: string, where?: { onMachine?: boolean }) => codexVersionFindings(factsOf(installed), { minimum: CODEX_MIN_SUPPORTED_VERSION }, Date.now(), where?.onMachine),
  retired: (stored: Parameters<ProviderVersionCheck['retired']>[0], installed: string) => staleCodexVersionFindingIds(stored, factsOf(installed)),
})
