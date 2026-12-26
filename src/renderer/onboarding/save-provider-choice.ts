// WP2 commit 6e: saving which assistants the user runs. Kept apart from
// provider-choice.ts, which stays free of store imports.
import type { AccountsResult, ProviderId } from '../../shared/providers'
import { providerAccountActions, saveProviderSwitch, PERSIST_FAILED } from '../stores/providerAccountsStore'

// Main could not answer: it has no account list to decide with yet. Only
// that. Everything else is an answer and goes back to the caller as it is:
// a refusal (the last provider on, something in use), and `internal` too,
// an unexpected failure in main or a call that did not complete, which the
// user sees and can retry. Saving the setting over it would hide a failure
// main reported.
const NO_ANSWER: ReadonlySet<string> = new Set(['registry-unavailable'])

/**
 * One assistant switched on or off and saved, through the same path as the
 * Providers switch (main decides first, then the saved setting, which also
 * records that the question was answered: saveProviderSwitch). When main has no
 * account list yet (`registry-unavailable`), the setting is saved on its own,
 * so no page is ever stuck. Any other refusal (the last provider on, something
 * in use, `internal`) is returned and nothing is saved.
 */
export async function switchAssistant(providerId: ProviderId, enabled: boolean): Promise<AccountsResult> {
  const r = await providerAccountActions.switchProvider(providerId, enabled)
  if (r.ok) return r
  if (!NO_ANSWER.has(r.code)) return r
  return (await saveProviderSwitch(providerId, enabled)) ? { ok: true } : PERSIST_FAILED
}

/**
 * 2.1.3-beta.45: what leaving the setup's page of assistants saves. Every
 * assistant that is ready is switched on and every other one off, both as
 * answers, by the same rule for every package. On comes before off, because
 * main refuses to turn off the last provider that is on. With none ready there
 * is nothing to say and nothing is saved.
 */
export async function saveSwitchedOn(ids: readonly ProviderId[], ready: ReadonlySet<ProviderId>): Promise<AccountsResult> {
  if (ready.size === 0) return { ok: true }
  const order = [...ids.filter((id) => ready.has(id)), ...ids.filter((id) => !ready.has(id))]
  for (const id of order) {
    const r = await switchAssistant(id, ready.has(id))
    if (!r.ok) return r
  }
  return { ok: true }
}

/**
 * Save the one-time "Do you use Codex?" answer after an update
 * (codex-reconfirm-gate.ts): Codex alone. Claude Code is left as it is.
 */
export async function saveCodexAnswer(usesCodex: boolean): Promise<AccountsResult> {
  return switchAssistant('codex', usesCodex)
}
