// @vitest-environment jsdom
/**
 * A third, made-up assistant (tests/fixtures/third-harness/window.ts) in the window: its own name, mark and colour and
 * its own switch, from its descriptor alone. The one thing changed for it is the app's list of ids, opened to it.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import type { ProviderId } from '../../../src/shared/providers'
import { kiteDescriptor } from '../../fixtures/third-harness/window'

const h = vi.hoisted(() => ({
  /** The app's id list as the mock hands it out: one array, added to in place. */
  ids: [] as string[],
}))

vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  h.ids.push(...real.PROVIDER_IDS)
  const opened = (v: unknown): boolean => v === 'kite'
  return {
    ...real,
    PROVIDER_IDS: h.ids,
    isProviderId: (v: unknown) => opened(v) || real.isProviderId(v),
    unknownAssistantOf: (v: unknown) => (opened(v) ? undefined : real.unknownAssistantOf(v)),
    unavailableAssistantOf: (e: Parameters<typeof real.unavailableAssistantOf>[0]) => (opened(e?.provider) ? undefined : real.unavailableAssistantOf(e)),
  }
})

;(window as any).electronAPI = { firstSetup: { finished: async () => undefined } }
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const KITE = 'kite' as ProviderId
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { registerRendererProvider, tryGetRendererProvider, PALETTE_ACCENTS } = await import('../../../src/renderer/providers/core')
const { assistantName, assistantShortName } = await import('../../../src/renderer/provider-names')
const { ProviderMark, HarnessPill, harnessName } = await import('../../../src/renderer/components/sidebar/Badges')
const { sessionAgentName } = await import('../../../src/renderer/utils/sessionLaunch')
const { recentFilesHeading } = await import('../../../src/renderer/components/github/sections/recent-files-heading')
const { harnessTabs } = await import('../../../src/renderer/components/config-editor/harness')
const launch = await import('../../../src/renderer/hooks/useLaunchConfig')
const ask = await import('../../../src/renderer/lib/askConductorGate')
const choice = await import('../../../src/renderer/onboarding/provider-choice')
const accounts = await import('../../../src/renderer/stores/providerAccountsStore')
const { AgentHubExplainer } = await import('../../../src/renderer/components/agent-hub/AgentHubOnboarding')
const { finishShortSetup } = await import('../../../src/renderer/setup/finish')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')

beforeAll(() => {
  composeRendererProviders()
  h.ids.push('kite')
  registerRendererProvider(kiteDescriptor)
})

const markup = (node: React.ReactElement): string => renderToStaticMarkup(node)

describe('a third assistant in the window', () => {
  it('is called by its own name', () => {
    expect([assistantName(KITE), assistantShortName(KITE), harnessName(KITE), sessionAgentName(KITE)]).toEqual(['Kite', 'Kite', 'Kite', 'Kite'])
    expect(recentFilesHeading(KITE)).toBe('Kite recently edited:')
    expect(harnessTabs({}).map((t) => t.word)).toEqual(['Claude Code', 'Codex', 'Kite', 'Terminal'])
    expect(ask.askTabProviderOff(KITE)).toBe('The open Ask Conductor tab runs on Kite, which is off. Turn it on in Settings, Accounts, or close the tab and ask again.')
  })

  it('draws its own mark in its own colour, of the app palette', () => {
    const tile = markup(<ProviderMark providerId={KITE} />)
    expect(tile).toContain('bg-teal/20 text-teal')
    expect(tile).toContain('d="M8 1 14 8 8 15 2 8Z"')
    const pill = markup(<HarnessPill harness={KITE} label="Kite" />)
    expect(pill).toContain('--h:var(--color-teal)')
    expect(pill).toContain('d="M8 1 14 8 8 15 2 8Z"')
  })

  it('is drawn in whichever colour of the app palette its package names, and in peach if it names none of them', () => {
    const own = tryGetRendererProvider(KITE) as unknown as { accentToken: string }
    const was = own.accentToken
    try {
      for (const accent of PALETTE_ACCENTS) {
        own.accentToken = accent
        expect(markup(<ProviderMark providerId={KITE} />), accent).toContain(`bg-${accent}/20 text-${accent}`)
      }
      own.accentToken = 'chartreuse'
      expect(markup(<ProviderMark providerId={KITE} />)).toContain('bg-peach/20 text-peach')
    } finally {
      own.accentToken = was
    }
  })

  it('stands with the others where the Agent Hub says who runs an agent', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false, kiteEnabled: true } as any })
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(async () => { root.render(<AgentHubExplainer onDismiss={() => {}} />) })
    expect(container.textContent).toContain('Claude Code, Codex or Kite runs it, headless, in your project folder')
    act(() => { root.unmount() })
  })

  it('has its own two settings held back at the end of the setup while its look has not answered', async () => {
    const saves: Array<Record<string, unknown>> = []
    useAppMetaStore.setState({ update: () => {} } as any)
    const wrote = async (saved: Record<string, unknown>, unanswered: ProviderId[]) => {
      useSettingsStore.setState({
        settings: { ...DEFAULT_SETTINGS, codexAnswered: undefined, ...saved } as any,
        updateSettings: async (u: Record<string, unknown>) => { saves.push(u) },
      } as any)
      saves.length = 0
      await finishShortSetup('1.0.0', new Set(unanswered))
      const { loggingConsentSeen: _seen, loggingConsentVersion: _version, ...switches } = saves[0]
      return switches
    }
    const codexPair = { codexEnabled: false, codexAnswered: true }
    const kitePair = { kiteEnabled: false, kiteAnswered: true }
    expect(await wrote({}, [])).toStrictEqual({ ...codexPair, ...kitePair })
    expect(await wrote({}, [KITE])).toStrictEqual(codexPair)
    expect(await wrote({}, ['codex'])).toStrictEqual(kitePair)
    expect(await wrote({ kiteAnswered: true }, [])).toStrictEqual(codexPair)
  })

  it('goes by its own switch: not set up until it has one saved, then off or on', () => {
    const cfg = { provider: KITE }
    const said = (settings: Record<string, unknown>) => [
      launch.launchBlockedReason(cfg, settings as never),
      launch.launchBlockedTag(cfg, settings as never),
      launch.launchBlockedTabText(cfg, settings as never),
    ]
    expect(said({})).toEqual([
      'Kite is not set up yet. Set it up in Settings, Accounts to launch this config.',
      'Kite not set up',
      'Not started. Kite is not set up yet. Set it up in Settings, Accounts, then Restart this tab.',
    ])
    expect(said({ kiteEnabled: false })).toEqual([
      'Kite is off. Turn it on in Settings, Accounts to launch this config.',
      'Kite off',
      'Not started. Kite is off. Turn it on in Settings, Accounts, then Restart this tab.',
    ])
    for (const settings of [{ kiteEnabled: true }, { kiteEnabled: true, claudeEnabled: false, codexEnabled: false }]) {
      expect(launch.isConfigLaunchBlocked(cfg, settings as never)).toBe(false)
    }
    // A terminal-only config runs nothing of it.
    expect(launch.isConfigLaunchBlocked({ provider: KITE, shellOnly: true }, {})).toBe(false)
    // The others' switches are their own.
    expect(launch.isConfigLaunchBlocked({ provider: 'claude' }, { kiteEnabled: false } as never)).toBe(false)
    expect(choice.assistantPreference(KITE, {})).toBe('undecided')
    expect(choice.onlyAssistantInUse({ claudeEnabled: false, kiteEnabled: true } as never)).toBe('kite')
    expect(choice.harnessesInUse({ claudeEnabled: false, kiteEnabled: true } as never)).toEqual(['kite'])
    expect(ask.askProviderIsOn(KITE, { kiteEnabled: true } as never)).toBe(true)
    expect([accounts.enabledSettingOf(KITE), accounts.answeredSettingOf(KITE)]).toEqual(['kiteEnabled', 'kiteAnswered'])
    expect(accounts.providerNotSetUp({ providerId: KITE, preference: 'undecided' })).toBe(true)
  })
})
