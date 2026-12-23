/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D19): the Index transcripts row of a config is a row of THIS COMPUTER for every assistant.
 *
 * The row sets whether a session's transcript is indexed for the Transcripts page. A session on another machine is never indexed
 * (src/main/logging/should-register-run.ts: no run is registered for a session started over ssh or through the helper, whose
 * transcript is on the machine), so a switch for it sets nothing. Claude Code's editor part drew the row for this computer only
 * (providers/claude/config-form.ts); Codex's drew it for both, so a Codex config for a machine had a switch that did nothing.
 *
 * What this holds: for each registered assistant the row is drawn on this computer and not on a machine, and the row agrees with the
 * rule that decides whether a run is indexed (a session on a machine: none; a local one: yes), so a third assistant whose editor part
 * says `both` fails here until a machine's transcripts exist. Until then (the list of what differs, tests/wp1/remote-parity.json, D19
 * and D25), the row stays out of a machine config.
 *
 * Red before the change: Codex's editor part said `'session-logs': 'both'`.
 */
import { describe, it, expect } from 'vitest'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { LOGGING_CONSENT_VERSION } from '../../../src/shared/logging-consent-version'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { rowsFor } from '../../../src/renderer/components/config-editor/places'
import { shouldRegisterRun } from '../../../src/main/logging/should-register-run'

composeRendererProviders()

const SETTINGS = { loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION }

describe('D19: the Index transcripts row is this computer\'s, for every assistant', () => {
  it.each([...PROVIDER_IDS])('%s: drawn on this computer, not on a machine', (id) => {
    expect(rowsFor(id, 'local').has('session-logs'), `${id} on this computer`).toBe(true)
    expect(rowsFor(id, 'machine').has('session-logs'), `${id} on a machine`).toBe(false)
  })

  it.each([...PROVIDER_IDS])('%s: the editor part says local, never both, while no transcript of a machine is indexed', (id) => {
    expect(tryGetRendererProvider(id)?.configForm?.rows['session-logs']).toBe('local')
  })

  it.each([...PROVIDER_IDS])('%s: the row is drawn where a run is indexed, and only there', (id) => {
    const indexedHere = shouldRegisterRun({ provider: id }, SETTINGS)
    const indexedOnAMachine = shouldRegisterRun({ provider: id, ssh: { host: 'machine' } }, SETTINGS)
    expect(rowsFor(id, 'local').has('session-logs')).toBe(indexedHere)
    expect(rowsFor(id, 'machine').has('session-logs')).toBe(indexedOnAMachine)
  })

  it('the other rows of the harness are as they were: Codex keeps its account row on both, the launch confirmation on this computer', () => {
    expect(rowsFor('codex', 'local').has('field-account')).toBe(true)
    expect(rowsFor('codex', 'machine').has('field-account')).toBe(true)
    expect(rowsFor('codex', 'local').has('account-confirm')).toBe(true)
    expect(rowsFor('codex', 'machine').has('account-confirm')).toBe(false)
    expect(rowsFor('claude', 'machine').has('session-auto-memory')).toBe(true)
  })
})
