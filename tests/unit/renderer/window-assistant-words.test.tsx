// @vitest-environment jsdom
/**
 * What the window says of the two assistants, for every saved setting of their switches: each sentence, name, mark and
 * colour a page gives, read from the page's own function or drawing, with the expected words written out here by hand
 * and never built from the code under test.
 *
 * It composes the window's providers as the app does before anything is drawn.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ProviderId } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))

/** Any call of the bridge answers nothing; a subscription hands back its own end. */
function deepApi(name = ''): any {
  const own = new Map<string, unknown>()
  return new Proxy(function () {}, {
    get: (_t, key) => {
      if (key === 'then') return undefined
      const k = String(key)
      if (!own.has(k)) own.set(k, deepApi(k))
      return own.get(k)
    },
    apply: () => (/^on[A-Z]/.test(name) ? () => {} : Promise.resolve(undefined)),
  })
}
const api = deepApi()
const bridge: Record<string, unknown> = {
  logsWipe: { detect: async () => ({ present: false, totalBytes: 0 }) },
  firstSetup: { finished: async () => undefined },
  accountWeb: { status: async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } }) },
}
;(window as any).electronAPI = new Proxy(bridge, { get: (t, k) => (k in t ? t[k as string] : api[k as string]) })
;(window as any).electronPlatform = 'win32'

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { useTipsStore } = await import('../../../src/renderer/stores/tipsStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const launch = await import('../../../src/renderer/hooks/useLaunchConfig')
const ask = await import('../../../src/renderer/lib/askConductorGate')
const accounts = await import('../../../src/renderer/stores/providerAccountsStore')
const choice = await import('../../../src/renderer/onboarding/provider-choice')
const claudeOff = await import('../../../src/renderer/lib/claudeOff')
const { offOnPurpose } = await import('../../../src/renderer/setup/finish-rows')
const { finishShortSetup } = await import('../../../src/renderer/setup/finish')
const { recentFilesHeading } = await import('../../../src/renderer/components/github/sections/recent-files-heading')
const { sessionAgentName } = await import('../../../src/renderer/utils/sessionLaunch')
const { assistantName } = await import('../../../src/renderer/provider-names')
const { LiveCard } = await import('../../../src/renderer/setup/LiveCard')
const badges = await import('../../../src/renderer/components/sidebar/Badges')
const tabWhere = await import('../../../src/renderer/utils/tabWhere')
const heldRows = await import('../../../src/renderer/utils/heldRows')
const { harnessTabs } = await import('../../../src/renderer/components/config-editor/harness')
const { LogsSettings } = await import('../../../src/renderer/components/settings/LogsSettings')
const { AgentHubExplainer } = await import('../../../src/renderer/components/agent-hub/AgentHubOnboarding')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { default: SettingsPage } = await import('../../../src/renderer/components/SettingsPage')
const { default: TipCard } = await import('../../../src/renderer/components/TipCard')

const CSS = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')

type State = 'on' | 'off' | 'undecided'
interface Case { name: string; saved: Record<string, unknown>; state: State }

const CLAUDE_CASES: Case[] = [
  { name: 'absent', saved: {}, state: 'on' },
  { name: 'on', saved: { claudeEnabled: true }, state: 'on' },
  { name: 'off', saved: { claudeEnabled: false }, state: 'off' },
]
const CODEX_CASES: Case[] = [
  { name: 'absent', saved: {}, state: 'undecided' },
  { name: 'on', saved: { codexEnabled: true, codexAnswered: true }, state: 'on' },
  { name: 'off', saved: { codexEnabled: false, codexAnswered: true }, state: 'off' },
  // A value with no answer recorded is read as it stands (the store drops an earlier build's at load).
  { name: 'on with no answer recorded', saved: { codexEnabled: true }, state: 'on' },
  { name: 'not answered', saved: { codexAnswered: false }, state: 'undecided' },
]

/** [Claude Code's case, Codex's case, who the Agent Hub says runs an agent, whether the Status line tab says its
 *  settings apply to Codex too with a Claude Code session in front]. */
const BOTH_CASES: Array<[string, string, string, boolean]> = [
  ['absent', 'absent', 'Claude Code', false],
  ['absent', 'on', 'Claude Code or Codex', true],
  ['absent', 'off', 'Claude Code', false],
  ['absent', 'on with no answer recorded', 'Claude Code or Codex', true],
  ['absent', 'not answered', 'Claude Code', false],
  ['on', 'absent', 'Claude Code', false],
  ['on', 'on', 'Claude Code or Codex', true],
  ['on', 'off', 'Claude Code', false],
  ['on', 'on with no answer recorded', 'Claude Code or Codex', true],
  ['on', 'not answered', 'Claude Code', false],
  ['off', 'absent', 'Claude Code or Codex', false],
  ['off', 'on', 'Codex', true],
  ['off', 'off', 'Claude Code or Codex', false],
  ['off', 'on with no answer recorded', 'Codex', true],
  ['off', 'not answered', 'Claude Code or Codex', false],
]

const CLAUDE_BLOCKED = {
  reason: 'Claude Code is off. Turn it on in Settings, Accounts to launch this config.',
  tag: 'Claude Code off',
  tab: 'Not started. Claude Code is off. Turn it on in Settings, Accounts, then Restart this tab.',
}
const CODEX_BLOCKED = {
  off: {
    reason: 'Codex is off. Turn it on in Settings, Accounts to launch this config.',
    tag: 'Codex off',
    tab: 'Not started. Codex is off. Turn it on in Settings, Accounts, then Restart this tab.',
  },
  undecided: {
    reason: 'Codex is not set up yet. Set it up in Settings, Accounts to launch this config.',
    tag: 'Codex not set up',
    tab: 'Not started. Codex is not set up yet. Set it up in Settings, Accounts, then Restart this tab.',
  },
}
const ASK_TAB_OFF = {
  claude: 'The open Ask Conductor tab runs on Claude Code, which is off. Turn it on in Settings, Accounts, or close the tab and ask again.',
  codex: 'The open Ask Conductor tab runs on Codex, which is off. Turn it on in Settings, Accounts, or close the tab and ask again.',
}
const BANNER = 'These settings apply to Codex sessions too.'
const REACH = 'Claude Code only. Codex takes the mouse itself, unless its own /tui is set to Scrollback.'

let container: HTMLDivElement
let root: Root
const saves: Array<Record<string, unknown>> = []
const realUpdate = useSettingsStore.getState().updateSettings

function setSwitches(saved: Record<string, unknown>) {
  const base = { ...DEFAULT_SETTINGS } as Record<string, unknown>
  delete base.claudeEnabled
  delete base.codexEnabled
  delete base.codexAnswered
  useSettingsStore.setState({
    settings: { ...base, ...saved } as any,
    updateSettings: async (u: Record<string, unknown>) => { saves.push(u) },
  } as any)
}
const settingsNow = () => useSettingsStore.getState().settings

function session(over: Record<string, unknown> = {}): any {
  return { id: 's1', label: 'web', workingDirectory: '/x', model: '', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...over }
}
const draw = async (el: React.ReactElement) => { await act(async () => { root.render(el) }) }
const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

/** The colour a harness pill takes: its own `--h`, else the stylesheet's rule for its harness. */
function pillColour(pill: HTMLElement): string {
  const own = pill.style.getPropertyValue('--h').trim()
  if (own) return own
  const harness = pill.getAttribute('data-harness')
  const rule = new RegExp(`^\\[data-harness="${harness}"\\]\\s*\\{\\s*--h:\\s*([^;]+);`, 'm').exec(CSS)
  return rule ? rule[1].trim() : 'var(--h-other)'
}

beforeAll(() => { composeRendererProviders() })
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  saves.length = 0
  setSwitches({})
  useSessionStore.setState({ sessions: [], activeSessionId: null } as any)
  useActiveStore.setState({ activeIds: new Set<string>(), running: {} })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useSettingsStore.setState({ updateSettings: realUpdate } as any)
})

describe('names', () => {
  it('the one-word name on a card, a row and a terminal pane', () => {
    expect([badges.harnessName('claude'), badges.harnessName('codex'), badges.harnessName('shell'), badges.harnessName('gemini')])
      .toEqual(['Claude', 'Codex', 'Terminal', 'gemini'])
    expect([sessionAgentName('claude'), sessionAgentName('codex'), sessionAgentName(undefined), sessionAgentName('gemini' as ProviderId)])
      .toEqual(['Claude', 'Codex', 'Claude', 'Claude'])
    expect([recentFilesHeading('claude'), recentFilesHeading('codex'), recentFilesHeading(undefined)])
      .toEqual(['Claude recently edited:', 'Codex recently edited:', 'Claude recently edited:'])
  })

  it('the full name on a tab, a held row and the config editor', () => {
    const cli = (provider: string) => tabWhere.harnessName({ kind: 'cli', provider: provider as ProviderId })
    expect([cli('claude'), cli('codex'), tabWhere.harnessName({ kind: 'terminal' }), cli('gemini')]).toEqual(['Claude Code', 'Codex', 'Terminal', 'gemini'])
    expect([heldRows.agentName('claude'), heldRows.agentName('codex'), heldRows.agentName('plain'), heldRows.agentName('partner'), heldRows.agentName('gemini' as never)])
      .toEqual(['Claude Code', 'Codex', null, null, null])
    expect(harnessTabs(settingsNow()).map((t) => [t.key, t.word, t.glyph])).toEqual([
      ['claude', 'Claude Code', 'claude'],
      ['codex', 'Codex', 'codex'],
      ['terminal', 'Terminal', 'shell'],
    ])
  })

  it('Settings, General: an Index row for each assistant in use, named and marked', async () => {
    await draw(<LogsSettings settings={{ loggingEnabled: true }} inUse={['claude', 'codex']} save={() => {}} reveal={0} onRevealed={() => {}} />)
    for (const [id, name, tone] of [['claude', 'Claude Code', 'bg-peach/20 text-peach'], ['codex', 'Codex', 'bg-mauve/20 text-mauve']]) {
      const row = byId(`settings-logs-row-${id}`)!
      expect(row.textContent).toContain(`Index ${name}`)
      expect(byId(`settings-logs-switch-${id}`)!.getAttribute('aria-label')).toBe(`Index ${name}`)
      expect(row.querySelector(`[data-testid="provider-mark-${id}"]`)!.className).toContain(tone)
    }
  })

  it('a tip about one assistant is marked and titled with its full name', async () => {
    for (const [tip, id, name] of [['tip.dynamic-workflows', 'claude', 'Claude Code'], ['tip.codex-sessions', 'codex', 'Codex']]) {
      useTipsStore.setState({ tracking: { features: {}, tipsShown: {}, tipsDismissed: {}, tipsActed: {} }, currentTipId: tip, silencedUntilRestart: false, isLoaded: true })
      await draw(<TipCard onClose={() => {}} />)
      expect(byId(`provider-mark-${id}`)!.getAttribute('title')).toBe(name)
    }
  })

  it('Settings, General: which assistants a Terminal switch reaches, while one in use is not reached', async () => {
    for (const [saved, line] of [[{}, null], [{ codexEnabled: true, codexAnswered: true }, REACH]] as const) {
      setSwitches(saved)
      await draw(<SettingsPage key={JSON.stringify(saved)} initialTab="general" />)
      expect(byId('terminal-reach-classicTerminalCopyPaste')?.textContent ?? null).toBe(line)
    }
  })
})

describe('marks and colours', () => {
  it('the mark: peach for Claude Code, mauve for Codex, no tint when drawn alone', async () => {
    for (const [id, tone] of [['claude', 'bg-peach/20 text-peach'], ['codex', 'bg-mauve/20 text-mauve']] as const) {
      await draw(<badges.ProviderMark providerId={id} />)
      const mark = byId(`provider-mark-${id}`)!
      expect(mark.className).toBe(`inline-flex items-center justify-center shrink-0 ${tone}`)
      expect(mark.querySelector(`[data-harness-glyph="${id}"]`) ?? mark.querySelector('svg')).not.toBeNull()
      await draw(<badges.ProviderMark providerId={id} mono />)
      expect(byId(`provider-mark-${id}`)!.className.trim()).toBe('inline-flex items-center justify-center shrink-0')
    }
  })

  it('the harness pill takes the assistant colour of the app palette, which both themes define', async () => {
    for (const [harness, colour] of [['claude', 'var(--color-peach)'], ['codex', 'var(--color-mauve)'], ['shell', 'var(--color-sky)'], ['gemini', 'var(--h-other)']]) {
      await draw(<badges.HarnessPill harness={harness} label={harness} />)
      expect(pillColour(container.querySelector('.hpill') as HTMLElement), harness).toBe(colour)
    }
    expect(CSS.match(/--color-peach:/g)!.length).toBe(2)
    expect(CSS.match(/--color-mauve:/g)!.length).toBe(2)
  })

  it('the session card: its pill, and what its state pill says while working', async () => {
    const rowProps = {
      isActive: false, needsAttention: false, isRenaming: false, renameValue: '', renameRef: { current: null },
      onRenameChange: () => {}, onRenameFinish: () => {}, onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
    }
    for (const [over, harness, colour, says] of [
      [{}, 'claude', 'var(--color-peach)', 'Claude is working'],
      [{ provider: 'claude' }, 'claude', 'var(--color-peach)', 'Claude is working'],
      [{ provider: 'codex' }, 'codex', 'var(--color-mauve)', 'Codex is working'],
      [{ shellOnly: true }, 'shell', 'var(--color-sky)', null],
      [{ provider: 'gemini' }, 'gemini', 'var(--h-other)', null],
    ] as const) {
      useActiveStore.setState({ activeIds: new Set(['s1']), running: {} })
      await draw(<SessionRow key={JSON.stringify(over)} session={session(over)} {...rowProps} />)
      const pill = byId('harness-pill')!
      expect([pill.getAttribute('data-harness'), pillColour(pill)], harness).toEqual([harness, colour])
      expect(byId('working-badge')?.getAttribute('title') ?? null, harness).toBe(says)
    }
  })

  it('the session header marks a Codex session, and no Claude Code one, by name', async () => {
    for (const kind of [undefined, 'ask'] as const) {
      for (const [over, marked] of [[{}, false], [{ provider: 'claude' }, false], [{ provider: 'codex' }, true], [{ provider: 'codex', shellOnly: true }, kind === 'ask'], [{ provider: 'gemini' }, false]] as const) {
        await draw(<SessionHeader key={`${kind}${JSON.stringify(over)}`} session={session({ ...over, kind })} />)
        const label = `${kind} ${JSON.stringify(over)}`
        expect(byId('provider-mark-claude'), label).toBeNull()
        expect(byId('provider-mark-codex')?.getAttribute('title') ?? null, label).toBe(marked ? 'Codex' : null)
      }
    }
  })
})

describe('every setting of the two switches', () => {
  for (const claude of CLAUDE_CASES) {
    for (const codex of CODEX_CASES) {
      const both = BOTH_CASES.find(([a, b]) => a === claude.name && b === codex.name)!
      const [, , runner, noteWithClaudeInFront] = both
      describe(`Claude Code ${claude.name}, Codex ${codex.name}`, () => {
        const saved = { ...claude.saved, ...codex.saved }
        beforeEach(() => { setSwitches(saved) })

        it('what is in use', () => {
          const s = settingsNow()
          expect(choice.usesClaude(s)).toBe(claude.state === 'on')
          expect(choice.usesCodex(s)).toBe(codex.state === 'on')
          expect(choice.codexPreference(s)).toBe(codex.state)
          expect(claudeOff.isClaudeOff(s)).toBe(claude.state !== 'on')
          expect(choice.harnessesInUse(s)).toEqual([...(claude.state === 'on' ? ['claude'] : []), ...(codex.state === 'on' ? ['codex'] : [])])
          expect(accounts.savedOff(s, 'claude')).toBe(claude.state === 'off')
          expect(accounts.savedOff(s, 'codex')).toBe(codex.state === 'off')
          expect(offOnPurpose('claude', s)).toBe(claude.state === 'off')
          expect(offOnPurpose('codex', s)).toBe(codex.state === 'off')
          expect(ask.askProviderIsOn('claude', s)).toBe(claude.state === 'on')
          expect(ask.askProviderIsOn('codex', s)).toBe(codex.state === 'on')
        })

        it('what a config that cannot start says', () => {
          const s = settingsNow()
          const claudeWords = claude.state === 'on' ? null : CLAUDE_BLOCKED
          const codexWords = codex.state === 'on' ? null : CODEX_BLOCKED[codex.state]
          for (const [config, words] of [
            [{ provider: 'claude' as const }, claudeWords],
            [{}, claudeWords],
            // An empty name is no name (shared/providers/ids.ts): a Claude Code entry.
            [{ provider: '' as never }, claudeWords],
            [{ provider: 'claude' as const, shellOnly: true }, null],
            [{ shellOnly: true }, null],
            [{ provider: 'codex' as const }, codexWords],
            [{ provider: 'codex' as const, shellOnly: true }, codexWords],
          ] as const) {
            const label = JSON.stringify(config)
            expect(launch.isConfigLaunchBlocked(config, s), label).toBe(!!words)
            expect(launch.launchBlockedReason(config, s), label).toBe(words?.reason)
            if (words) {
              expect(launch.launchBlockedTag(config, s), label).toBe(words.tag)
              expect(launch.launchBlockedTabText(config, s), label).toBe(words.tab)
            }
          }
          expect(harnessTabs(s).map((t) => t.held)).toEqual([claudeWords?.reason, codexWords?.reason, undefined])
        })

        it('the Agent Hub and the Status line tab', async () => {
          await draw(<AgentHubExplainer onDismiss={() => {}} />)
          expect(container.textContent).toContain(`${runner} runs it, headless, in your project folder`)
          for (const [front, note] of [[null, noteWithClaudeInFront], ['claude', noteWithClaudeInFront], ['codex', true]] as const) {
            useSessionStore.setState({ sessions: front ? [session({ provider: front })] : [], activeSessionId: front ? 's1' : null } as any)
            await draw(<SettingsPage key={String(front)} initialTab="statusline" />)
            expect(byId('statusline-codex-note')?.textContent ?? null, String(front)).toBe(note ? BANNER : null)
            // The page's settings are Claude Code's own: no line says they reach it too.
            expect(byId('statusline-claude-note'), String(front)).toBeNull()
          }
        })

        it('what a switch and the end of the setup write', async () => {
          await accounts.saveProviderSwitch('claude', false)
          await accounts.saveProviderSwitch('codex', true)
          expect(saves).toEqual([{ claudeEnabled: false }, { codexEnabled: true, codexAnswered: true }])
          const answered = saved.codexAnswered === true
          for (const [unanswered, held] of [[[], false], [['claude'], false], [['codex'], true]] as const) {
            saves.length = 0
            useAppMetaStore.setState({ update: () => {} } as any)
            await finishShortSetup('1.0.0', new Set(unanswered as readonly ProviderId[]))
            expect(saves.length).toBe(1)
            expect('codexEnabled' in saves[0], String(unanswered)).toBe(!answered && !held)
          }
        })
      })
    }
  }

  it('what the end of the setup writes, for every saved value of the switches and the answer', async () => {
    useAppMetaStore.setState({ update: () => {} } as any)
    const VALUES = [undefined, true, false]
    // The assistants whose look has not answered when the setup ends.
    const LOOKS: ProviderId[][] = [[], ['claude'], ['codex'], ['claude', 'codex']]
    for (const claudeEnabled of VALUES) {
      for (const codexEnabled of VALUES) {
        for (const codexAnswered of VALUES) {
          for (const unanswered of LOOKS) {
            const saved = Object.fromEntries(Object.entries({ claudeEnabled, codexEnabled, codexAnswered }).filter(([, v]) => v !== undefined))
            setSwitches(saved)
            saves.length = 0
            await finishShortSetup('1.0.0', new Set(unanswered))
            const declined = codexAnswered === true || unanswered.includes('codex') ? {} : { codexEnabled: false, codexAnswered: true }
            expect(saves, JSON.stringify([saved, unanswered]))
              .toStrictEqual([{ loggingConsentSeen: true, loggingConsentVersion: expect.any(Number), ...declined }])
          }
        }
      }
    }
  })

  it('what the open Ask Conductor tab is told, and who can be not set up', () => {
    expect(ask.askTabProviderOff('claude')).toBe(ASK_TAB_OFF.claude)
    expect(ask.askTabProviderOff('codex')).toBe(ASK_TAB_OFF.codex)
    expect(accounts.providerNotSetUp({ providerId: 'claude', preference: 'undecided' } as never)).toBe(false)
    expect(accounts.providerNotSetUp({ providerId: 'codex', preference: 'undecided' } as never)).toBe(true)
    expect(accounts.providerNotSetUp({ providerId: 'codex', preference: 'on' } as never)).toBe(false)
  })
})

describe('an assistant with no package registered', () => {
  const GONE = 'gemini' as ProviderId

  it('goes by its own id, has no switch to read, and the recent files are headed as Claude Code\'s', () => {
    expect(assistantName(GONE)).toBe('gemini')
    expect(choice.assistantPreference(GONE, {})).toBe('undecided')
    expect(recentFilesHeading(GONE)).toBe('Claude recently edited:')
  })

  it('wears the peach tile as its mark', async () => {
    await draw(<badges.ProviderMark providerId={GONE} />)
    expect(byId('provider-mark-gemini')!.className).toBe('inline-flex items-center justify-center shrink-0 bg-peach/20 text-peach')
  })
})

describe('the model on a session card', () => {
  // The card of the update page (setup/LiveCard.tsx) reads what the sidebar's card reads, and draws it whatever the tab is.
  async function liveCard(over: Record<string, unknown>, harness: string) {
    useSessionStore.setState({ sessions: [session(over)], activeSessionId: null } as any)
    await draw(<LiveCard key={JSON.stringify(over)} s={{ id: 's1', name: 'web', color: '#89b4fa', harness, machine: 'box' }} machine="box" />)
    return { bare: byId('harness-pill')!.hasAttribute('data-bare'), model: byId('harness-model')?.textContent ?? null }
  }

  it('a terminal only tab shows the model its record holds, as written: no assistant is asked to name it', async () => {
    expect(await liveCard({ shellOnly: true, model: 'fable' }, 'shell')).toEqual({ bare: false, model: 'fable' })
  })

  it('an assistant with no package shows its logo alone for "default", and any other model as written', async () => {
    expect(await liveCard({ provider: 'gemini', model: 'default' }, 'gemini')).toEqual({ bare: true, model: null })
    expect(await liveCard({ provider: 'gemini', model: 'kite-large' }, 'gemini')).toEqual({ bare: false, model: 'kite-large' })
  })
})
