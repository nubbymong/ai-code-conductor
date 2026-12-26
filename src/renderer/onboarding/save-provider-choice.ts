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
 * 2.1.3-beta.45: what the setup saves of who is on, on leaving its page of
 * assistants and once more at its end. Every assistant that is ready, or has an
 * install or a sign-in under way, is switched on, and every other one that has
 * answered off, both as answers, by the same rule for every package. Only an
 * answer switches one off: one whose look still runs, or could not be done, stays
 * as it was saved. On comes before off, because main refuses to turn off the
 * last provider that is on. One main will not turn off because something of it
 * runs stays as it is: one ready assistant is enough to go on. With none ready
 * there is nothing to say and nothing is saved.
 */
export async function saveSwitchedOn(ids: readonly ProviderId[], ready: ReadonlySet<ProviderId>, underWay: ReadonlySet<ProviderId> = new Set(), unanswered: ReadonlySet<ProviderId> = new Set()): Promise<AccountsResult> {
  if (ready.size === 0) return { ok: true }
  const on = (id: ProviderId) => ready.has(id) || underWay.has(id)
  const order = [...ids.filter(on), ...ids.filter((id) => !on(id) && !unanswered.has(id))]
  for (const id of order) {
    const r = await switchAssistant(id, on(id))
    if (!r.ok && !(r.code === 'consumers' && !on(id))) return r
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
