// WP2 commit 6e: which assistants the user runs, as the saved settings say
// it. PURE (no store imports).
//
// Each registered package names its own switch (AssistantEnablement): the
// setting that holds it, and what no value means. The saved keys are the ones
// main reads: `claudeEnabled` absent means on (Claude-only users change
// nothing), `codexEnabled` is on only once the user has said so.
import type { ProviderId } from '../../shared/providers'
import { listRendererProviders, tryGetRendererProvider } from '../providers/core'

export interface ProviderChoiceView {
  claudeEnabled?: boolean
  codexEnabled?: boolean
}

/** An assistant's switch as the saved settings say it: on or off once the
 *  user answered, else what its package says no value means. "Not answered
 *  yet" ('undecided') every surface reads as "not set up" (main starts nothing
 *  of it). The settings store drops an earlier build's unanswered value at
 *  load (migrateCodexAnswer), and every way of answering writes the answer
 *  with it, so a saved on or off here is an answer. */
export type AssistantPreference = 'on' | 'off' | 'undecided'

/** The one read of an assistant's switch, by its id. An id with no package
 *  registered has no switch to read: not set up. */
export function assistantPreference(id: ProviderId, settings: object): AssistantPreference {
  const own = tryGetRendererProvider(id)?.enablement
  if (!own) return 'undecided'
  const saved = (settings as Record<string, unknown>)[own.settingsKey]
  return saved === true ? 'on' : saved === false ? 'off' : own.absent
}

/** Claude Code is in use unless the saved setting turns it off. */
export function usesClaude(s: ProviderChoiceView): boolean {
  return assistantPreference('claude', s) === 'on'
}

export type CodexPreference = AssistantPreference

export function codexPreference(s: ProviderChoiceView): CodexPreference {
  return assistantPreference('codex', s)
}

/** Codex is in use only once the saved setting turns it on. */
export function usesCodex(s: ProviderChoiceView): boolean {
  return codexPreference(s) === 'on'
}

/** The one assistant in use when only one is, for copy that names the
 *  assistants (the Agent Hub). Null when more than one is, and when none is (a
 *  state setup never leaves), so that copy then reads as it does with all on. */
export type OnlyAssistant = ProviderId | null

export function onlyAssistantInUse(s: ProviderChoiceView): OnlyAssistant {
  const inUse = listRendererProviders().filter((d) => assistantPreference(d.id, s) === 'on')
  return inUse.length === 1 ? inUse[0].id : null
}

/** The harness id of each assistant in use, Claude Code's first: the id of the title bar's group for each (the pins are saved by
 *  it, and the bar draws the groups in this order). */
export function harnessesInUse(s: ProviderChoiceView): string[] {
  const out: string[] = []
  if (usesClaude(s)) out.push('claude')
  if (usesCodex(s)) out.push('codex')
  return out
}
