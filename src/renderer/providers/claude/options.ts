// Claude Code's own options (claudeOptions) in the window: a tab's record holds
// them as flat fields, and a saved tab of Claude Code gets them back as the one
// object (the `options` member, providers/core/options.ts).
import type { ClaudeOptions } from '../../../shared/types'
import type { Session } from '../../stores/sessionStore'
import type { OptionsPart } from '../core'

export const claudeOptionsPart: OptionsPart = {
  field: 'claudeOptions',
  toRecord: (options) => {
    const o = options as ClaudeOptions | undefined
    return {
      model: o?.model,
      legacyVersion: o?.legacyVersion,
      agentIds: o?.agentIds,
      effortLevel: o?.effortLevel,
      permissionMode: o?.permissionMode,
      extraArgs: o?.extraArgs,
      disableAutoMemory: o?.disableAutoMemory,
      enableCodexReview: o?.enableCodexReview,
    }
  },
  // The flat fields are shared names, so only a tab of Claude Code keeps them as its options.
  toSaved: (record, own) => {
    if (!own) return undefined
    const s = record as Session
    return {
      model: s.model || undefined,
      legacyVersion: s.legacyVersion,
      agentIds: s.agentIds,
      effortLevel: s.effortLevel,
      disableAutoMemory: s.disableAutoMemory,
      enableCodexReview: s.enableCodexReview ? true : undefined,
      // #397 Group 4: round-trip these so a restored session keeps its permission
      // mode and extra CLI args (previously dropped on save, so relaunch lost them).
      permissionMode: s.permissionMode,
      extraArgs: s.extraArgs,
      // rc.14 review F14: the per-session indexing opt-out. Restore reads it
      // from here and the run-registration gate treats a missing value as
      // enabled, so dropping it on save indexed a session the user excluded.
      loggingEnabled: s.loggingEnabled,
    }
  },
}
