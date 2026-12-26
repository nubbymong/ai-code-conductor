// WP2 commit 6e: which assistants the user runs, as the saved settings say
// it. PURE (no store imports).
//
// The saved keys are the ones main reads for each provider's on/off
// (PROVIDER_ENABLED_SETTING in providerAccountsStore): `claudeEnabled`
// absent means on (Claude-only users change nothing), `codexEnabled` is on
// only once the user has said so.

export interface ProviderChoiceView {
  claudeEnabled?: boolean
  codexEnabled?: boolean
}

/** Claude Code is in use unless the saved setting turns it off. */
export function usesClaude(s: ProviderChoiceView): boolean {
  return s.claudeEnabled !== false
}

/** Codex as the saved settings say it: on or off once the user answered,
 *  else not answered yet, which every surface reads as "not set up" (main
 *  starts nothing of it). The settings store drops an earlier build's
 *  unanswered value at load (migrateCodexAnswer), and every way of answering
 *  writes the answer with it, so a saved on or off here is an answer. */
export type CodexPreference = 'on' | 'off' | 'undecided'

export function codexPreference(s: ProviderChoiceView): CodexPreference {
  return s.codexEnabled === true ? 'on' : s.codexEnabled === false ? 'off' : 'undecided'
}

/** Codex is in use only once the saved setting turns it on. */
export function usesCodex(s: ProviderChoiceView): boolean {
  return codexPreference(s) === 'on'
}

/** The one assistant in use when only one is (usesClaude, usesCodex), for
 *  copy that names the assistants (the Feature Guide, the Agent Hub).
 *  Null when both are, and when neither is (a state setup never leaves), so
 *  that copy then reads as it does with both on. */
export type OnlyAssistant = 'claude' | 'codex' | null

export function onlyAssistantInUse(s: ProviderChoiceView): OnlyAssistant {
  const claude = usesClaude(s)
  const codex = usesCodex(s)
  if (claude && !codex) return 'claude'
  if (codex && !claude) return 'codex'
  return null
}

/** The harness id of each assistant in use, Claude Code's first: the id of the title bar's group for each (the pins are saved by
 *  it, and the bar draws the groups in this order). */
export function harnessesInUse(s: ProviderChoiceView): string[] {
  const out: string[] = []
  if (usesClaude(s)) out.push('claude')
  if (usesCodex(s)) out.push('codex')
  return out
}
