import type { CodexPermissionsPreset } from '../../../shared/types'

/** 'plan' (P3.8, L2 and round 2 PM1): Claude's Plan mode launch option. The
 *  CLI has no launch flag for Plan mode, so a Plan mode session launches
 *  READ-ONLY (the CLI's own sandbox option: no turn can write before Plan mode
 *  is on), and main types the CLI's own /plan (CODEX_PLAN_COMMAND) into its
 *  first ready prompt, here and on another machine. Accepting the plan leaves
 *  Plan mode, not read-only: the user widens what the CLI may do with its own
 *  /permissions. */
export const CODEX_PLAN_COMMAND = '/plan'
/** 'default' has no value of its own: the launch gives no flag for it (its
 *  words are Codex's own settings), so asking for one is a mistake in the
 *  caller and throws. */
export function sandboxFor(preset: CodexPermissionsPreset): 'read-only' | 'workspace-write' | 'danger-full-access' {
  switch (preset) {
    case 'default': throw new Error('the default permissions name no sandbox')
    case 'read-only':
    case 'plan': return 'read-only'
    case 'standard':
    case 'approve-for-me':
    case 'auto': return 'workspace-write'
    case 'unrestricted': return 'danger-full-access'
  }
}

export function approvalFor(preset: CodexPermissionsPreset): 'on-request' | 'never' {
  switch (preset) {
    case 'default': throw new Error('the default permissions name no approval policy')
    case 'read-only':
    case 'standard':
    case 'approve-for-me':
    case 'plan': return 'on-request'
    case 'auto':
    case 'unrestricted': return 'never'
  }
}

/** Who answers a question Codex asks (its `approvals_reviewer` key): the
 *  user, and Codex's own reviewer for Approve for me alone. A named choice
 *  says it at the launch, so what the user picked decides it, not the
 *  reviewer the conversation last had, a config.toml or an account's
 *  default. */
export function reviewerFor(preset: CodexPermissionsPreset): 'user' | 'auto_review' {
  switch (preset) {
    case 'default': throw new Error('the default permissions name no reviewer')
    case 'approve-for-me': return 'auto_review'
    case 'read-only':
    case 'standard':
    case 'plan':
    case 'auto':
    case 'unrestricted': return 'user'
  }
}
