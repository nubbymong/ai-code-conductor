/**
 * 2.1.3-beta.44: the Index transcripts row of a config is drawn for this computer and for a machine, for every assistant.
 *
 * The row sets whether a session's transcript is indexed for the Transcripts page. From beta.44 the conversation of a tab on another
 * machine is copied here and indexed by the same rule as a local one (src/main/logging/should-register-run.ts), and a config's own
 * switch turns it off there too (src/main/logging/machine-conversations.ts). Until then the row was this computer's (PARI42 PR 7).
 *
 * What this holds: for each registered assistant the row is drawn on both, and it agrees with the rule that decides whether a run is
 * indexed, so a third assistant whose editor part says `local` fails here.
 *
 * Red before the change: both editor parts said `'session-logs': 'local'`.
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

describe('the Index transcripts row is drawn wherever a transcript is indexed', () => {
  it.each([...PROVIDER_IDS])('%s: drawn on this computer and on a machine', (id) => {
    expect(tryGetRendererProvider(id)?.configForm?.rows.find((r) => r.row === 'session-logs')?.where).toBe('both')
    expect(rowsFor(id, 'local').has('session-logs'), `${id} on this computer`).toBe(true)
    expect(rowsFor(id, 'machine').has('session-logs'), `${id} on a machine`).toBe(true)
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
