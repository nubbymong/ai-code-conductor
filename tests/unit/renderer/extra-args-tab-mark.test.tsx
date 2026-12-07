// @vitest-environment jsdom
/**
 * aicc_planning #544 part 2 (lane L16.3; plan S31, S34, S36): a Claude Code
 * session's extra CLI arguments on its tab and its sidebar row. A channel
 * wears a small monochrome inbound arrow, and the tooltip names it and says
 * what it can do; the other accepted options add tooltip lines; saved
 * arguments the rule refuses (so a start left them out) wear a slashed circle
 * that says why. A terminal, or another assistant's session, shows none.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore }
})

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
const { CHANNEL_TOOLTIP, LEFT_OUT_LEAD, RESTRICTED_LINE } = await import('../../../src/shared/extra-args-marks')
const { claudeExtraArgsProblem } = await import('../../../src/shared/extra-args')
const { DEFAULT_PROVIDER_ID, PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
/** An assistant other than Claude Code, by the registry, not by name. */
const OTHER_PROVIDER = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
import type { Session } from '../../../src/renderer/stores/sessionStore'

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'API Refactor', workingDirectory: '/x', model: 'opus',
    color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local',
    contextPercent: 47, ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const OWNERS = '--dangerously-load-development-channels server:agent-orchestration'

describe('the tab (S31, S34, S36)', () => {
  const renderTabs = (sessions: Session[]) => {
    useSessionStore.setState({ sessions, activeSessionId: sessions[0].id, renamingSessionId: null })
    act(() => { root.render(createElement(TabBar, { activeView: 'sessions', openPageTabs: [], onActivateSession: () => {}, onActivatePage: () => {}, onClosePage: () => {} } as never)) })
  }
  const tab = (label: string) => [...container.querySelectorAll('[data-testid="session-tab"]')].find((b) => b.getAttribute('aria-label') === label) as HTMLElement

  it('a channel: the inbound-arrow mark in the tab, monochrome, and the tooltip names the channel and what it can do', () => {
    renderTabs([makeSession({ id: 'a', label: 'Chan', extraArgs: OWNERS })])
    const t = tab('Chan')
    const mark = t.querySelector('[data-testid="tab-extra-args-mark-channel"]') as HTMLElement
    expect(mark).not.toBeNull()
    expect(mark.className).toContain('text-[var(--text-muted)]')
    expect(mark.getAttribute('style')).toBeNull()
    expect(mark.querySelector('svg')!.getAttribute('stroke')).toBe('currentColor')
    expect(mark.getAttribute('aria-label')).toBe(`Channels: server:agent-orchestration (development) ${CHANNEL_TOOLTIP}`)
    expect(t.getAttribute('title')).toBe(`Chan\n/x\nChannels: server:agent-orchestration (development)\n${CHANNEL_TOOLTIP}`)
  })
  it('the other accepted options: tooltip lines, no mark', () => {
    renderTabs([makeSession({ id: 'a', label: 'Agent', extraArgs: '--agent=reviewer --restricted --setting-sources=user' })])
    const t = tab('Agent')
    expect(t.querySelector('[data-testid^="tab-extra-args-mark"]')).toBeNull()
    // Review fix round (MAJOR): --restricted and --setting-sources say what
    // the app's own settings file still carries, never that only managed
    // settings apply.
    expect(t.getAttribute('title')).toBe([
      'Agent', '/x',
      'Runs as the agent reviewer, whose definition can set its own tools, model and permission mode.',
      RESTRICTED_LINE,
      'Reads settings only from: user.',
      'Your user settings and the hooks of your user, project and local settings files still apply: the app copies them into the settings file it gives the session, which Claude Code still reads.',
    ].join('\n'))
  })
  // Review fix round (MINOR): the tab reads its words on the machine its
  // launch runs on, as the door does: a drive path on a Mac or Linux machine
  // is left out at a start, so the tab says so; on Windows it is taken.
  it('a drive path: left out on a Mac or Linux computer, taken on Windows and on an SSH Windows machine', () => {
    const w = window as unknown as { electronPlatform?: string }
    const was = w.electronPlatform
    try {
      const drive = '--mcp-config=C:\\m.json'
      w.electronPlatform = 'linux'
      renderTabs([
        makeSession({ id: 'a', label: 'Here', extraArgs: drive }),
        makeSession({ id: 'b', label: 'Win', extraArgs: drive, sessionType: 'ssh', sshConfig: { host: 'h', port: 22, username: 'u', remoteOs: 'windows' } as never }),
      ])
      expect(tab('Here').querySelector('[data-testid="tab-extra-args-mark-left-out"]')!.getAttribute('aria-label')).toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem(drive, { host: 'posix' })}`)
      expect(tab('Win').querySelector('[data-testid^="tab-extra-args-mark"]')).toBeNull()
      w.electronPlatform = 'win32'
      renderTabs([makeSession({ id: 'a', label: 'Here', extraArgs: drive })])
      expect(tab('Here').querySelector('[data-testid^="tab-extra-args-mark"]')).toBeNull()
    } finally {
      w.electronPlatform = was
    }
  })
  it('saved arguments the rule refuses: the slashed-circle mark, and the tooltip says they were left out and why', () => {
    renderTabs([makeSession({ id: 'a', label: 'Old', extraArgs: '--restricted', permissionMode: 'bypassPermissions' })])
    const t = tab('Old')
    const why = `${LEFT_OUT_LEAD} ${claudeExtraArgsProblem('--restricted', { permissionMode: 'bypassPermissions' })}`
    expect(t.querySelector('[data-testid="tab-extra-args-mark-left-out"]')!.getAttribute('aria-label')).toBe(why)
    expect(t.getAttribute('title')).toBe(`Old\n/x\n${why}`)
  })
  it('a terminal, another assistant\'s session and a session without arguments show none', () => {
    renderTabs([
      makeSession({ id: 'a', label: 'Term', shellOnly: true, extraArgs: OWNERS }),
      makeSession({ id: 'b', label: 'Other', provider: OTHER_PROVIDER as never, extraArgs: OWNERS }),
      makeSession({ id: 'c', label: 'Plain' }),
    ])
    for (const label of ['Term', 'Other', 'Plain']) {
      expect(tab(label).querySelector('[data-testid^="tab-extra-args-mark"]'), label).toBeNull()
      expect(tab(label).getAttribute('title'), label).toBe(`${label}\n/x`)
    }
  })
})

describe('the sidebar row (S31, S34)', () => {
  const props = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const renderRow = (session: Session) => act(() => { root.render(createElement(SessionRow, { session, ...props } as never)) })

  it('wears the channel mark, saying the same', () => {
    renderRow(makeSession({ extraArgs: OWNERS }))
    const mark = container.querySelector('[data-testid="session-row-extra-args-mark-channel"]') as HTMLElement
    expect(mark.getAttribute('title')).toBe(`Channels: server:agent-orchestration (development) ${CHANNEL_TOOLTIP}`)
    expect(mark.className).toContain('text-[var(--text-secondary)]')
  })
  it('wears the left-out mark, saying why', () => {
    renderRow(makeSession({ extraArgs: '--model=x' }))
    expect(container.querySelector('[data-testid="session-row-extra-args-mark-left-out"]')!.getAttribute('title'))
      .toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem('--model=x')}`)
  })
  it('wears none for a terminal, or a session without a channel', () => {
    renderRow(makeSession({ shellOnly: true, extraArgs: OWNERS }))
    expect(container.querySelector('[data-testid^="session-row-extra-args-mark"]')).toBeNull()
    renderRow(makeSession({ extraArgs: '--agent=reviewer' }))
    expect(container.querySelector('[data-testid^="session-row-extra-args-mark"]')).toBeNull()
  })
})
