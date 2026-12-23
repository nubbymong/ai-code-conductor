// @vitest-environment jsdom
// #871: beta.41's saved tabs file (tests/fixtures/update-from-beta41/, its own
// shape, from its code at the tag), read by this build: brought back at once by
// a higher version and not by its own, and each tab with no launched mode, no
// launched version and no yes to full access, as beta.41 wrote none of them.
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import type { SessionState } from '../../../src/shared/types'

;(globalThis as any).window.electronAPI = {
  session: { save: vi.fn(async () => true), clear: vi.fn(async () => true), load: vi.fn(), hasSaved: vi.fn() },
  logsdb: { getResumeTarget: async () => null },
  pty: { tabsRestored: () => {}, tabsComingBack: () => {} },
}

const { restoreSavedSessions, restoreOfferAtStart } = await import('../../../src/renderer/session-persistence')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useCommandBarStore } = await import('../../../src/renderer/stores/commandBarStore')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
composeRendererProviders()

const file = (): SessionState =>
  JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'update-from-beta41', 'session-state.json'), 'utf8')) as SessionState

describe('beta.41\'s saved tabs file', () => {
  it('a higher version brings it back at once; beta.41 itself would ask, as before', () => {
    for (const version of ['2.1.3-beta.42', '2.1.3-rc.1', '2.1.3']) expect(restoreOfferAtStart(file(), version).atOnce, version).toBe(true)
    expect(restoreOfferAtStart(file(), '2.1.3-beta.41').atOnce).toBe(false)
  })

  it('each tab comes back on its account, with no launched mode or version, and no yes to full access', async () => {
    useCommandBarStore.setState({ reconcile: vi.fn() })
    expect(await restoreSavedSessions(restoreOfferAtStart(file(), '2.1.3-beta.42').offer, { current: true }, {})).toBe(true)
    const tabs = useSessionStore.getState().sessions
    expect(tabs.map((s) => [s.id, s.provider, s.providerAccountId ?? s.profileId])).toEqual([
      ['abcdef0123456789abcdee21', 'codex', 'acct-b1'],
      ['abcdef0123456789abcdee22', 'claude', 'profile-abcd1234-0a1b2c'],
    ])
    for (const tab of tabs) {
      for (const absent of ['launchedCodexPreset', 'launchedCliVersion', 'rights']) expect(tab, `${tab.id} ${absent}`).not.toHaveProperty(absent)
    }
    // beta.41 wrote no mark: a Codex tab on Read only reads as a no (#852's rule for a record from before), a Claude Code tab has none.
    expect(tabs.map((s) => s.fullAccessGiven)).toEqual([false, undefined])
    expect(tabs[0].codexOptions).toEqual({ permissionsPreset: 'read-only' })
  })
})
