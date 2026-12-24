// @vitest-environment jsdom
// UNKN43 (2.1.3-beta.43): how a tab and a config that name an assistant this version does not have are drawn: by their own saved name, with the
// one sentence, with the neutral mark, never as Claude Code or Codex. The made-up id below is one no version has.
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  accountWeb: { status: async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } }) },
  pty: {},
}

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
let mounted: Array<{ root: Root; el: HTMLDivElement }> = []
function render(node: React.ReactNode): { container: HTMLDivElement } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => root.render(node))
  mounted.push({ root, el })
  return { container: el }
}
function cleanup(): void {
  for (const m of mounted) { act(() => m.root.unmount()); m.el.remove() }
  mounted = []
}
const byTestId = (id: string): HTMLElement => document.querySelector(`[data-testid="${id}"]`) as HTMLElement

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))

const { default: ConfigRow } = await import('../../../src/renderer/components/sidebar/ConfigRow')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { configMenu } = await import('../../../src/renderer/components/sidebar/sidebarMenus')
const { default: AskConductorDock } = await import('../../../src/renderer/components/sidebar/AskConductorDock')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { default: SessionHeader } = await import('../../../src/renderer/components/SessionHeader')

const SENTENCE = 'This version of the app does not have futureai. Update the app to use this session.'
const session: any = {
  id: 'abcdef0123456789abcdef81', label: 'Parts bin', customName: 'Gearbox', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1, sessionType: 'local', provider: 'futureai', neverStarted: true,
}
const config: any = { id: 'c-f', label: 'Parts bin', workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'futureai', pinned: false }
const noop = () => {}

afterEach(cleanup)

describe('the pane App draws for a tab of it', () => {
  it('is the sentence in place of a terminal, shown only when the tab is in front; a Claude Code tab has none', async () => {
    const { unavailableTabPane } = await import('../../../src/renderer/components/UnavailableAssistantPane')
    expect(unavailableTabPane({ ...session, provider: 'claude' }, 'k', true)).toBeNull()
    const front = render(unavailableTabPane(session, 'k', true))
    expect(front.container.querySelector('[data-testid="unavailable-assistant-pane"]')?.textContent).toContain(SENTENCE)
    expect((front.container.firstElementChild as HTMLElement).style.display).toBe('flex')
    const behind = render(unavailableTabPane(session, 'k', false))
    expect((behind.container.firstElementChild as HTMLElement).style.display).toBe('none')
  })

  it('App asks for it before any terminal, and leaves the tab at that', () => {
    const app = readFileSync(join(process.cwd(), 'src/renderer/App.tsx'), 'utf8').replace(/\r\n/g, '\n')
    const map = app.slice(app.indexOf('{sessions.map((session) => {'), app.indexOf('<TerminalView'))
    expect(map).toContain('const unavailable = unavailableTabPane(session, tabViewKey(session), session.id === activeSessionId)')
    expect(map).toContain('if (unavailable) return unavailable')
  })
})

describe('the header of a tab of it', () => {
  it('shows its machine with a hollow dot, never green: it runs nothing', () => {
    const here = render(<SessionHeader session={session as never} />)
    expect(here.container.querySelector('[data-testid="local-machine"]')?.getAttribute('data-s')).toBe('off')
    const far = { ...session, id: 's-far', sessionType: 'ssh', sshConfig: { host: 'host.example', port: 22, username: 'sam', remotePath: '~' } }
    const there = render(<SessionHeader session={far as never} />)
    expect(there.container.querySelector('[data-testid="ssh-machine"]')?.getAttribute('data-s')).toBe('off')
  })

  it('offers no GitHub settings; a Claude Code tab\'s offers them', () => {
    const theirs = render(<SessionHeader session={session as never} />)
    expect(theirs.container.querySelector('[data-testid="session-group-github"]')).toBeNull()
    const ours = render(<SessionHeader session={{ ...session, id: 's-c', provider: 'claude', neverStarted: undefined } as never} />)
    expect(ours.container.querySelector('[data-testid="session-group-github"]')).not.toBeNull()
  })
})

describe('the Ask Conductor row beside a saved Ask tab of it', () => {
  it('does not read it as running or as Claude: it shows the assistant Ask starts on next', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true, askConductorProvider: 'codex' }, isLoaded: true })
    useSessionStore.setState({ sessions: [{ ...session, kind: 'ask' }] as never, activeSessionId: null })
    const { container } = render(<AskConductorDock onOpened={noop} isActive={false} />)
    expect(container.querySelector('[data-testid="type-badge-codex"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="type-badge-claude"]')).toBeNull()
    expect(container.querySelector('[aria-label="Running"]')).toBeNull()
    useSessionStore.setState({ sessions: [] })
  })

  it('shows Running for a Claude Code Ask tab that runs, with one of it saved before it', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false }, isLoaded: true })
    useSessionStore.setState({ sessions: [{ ...session, kind: 'ask' }, { ...session, id: 's-ours', kind: 'ask', provider: 'claude', neverStarted: undefined }] as never, activeSessionId: null })
    const { container } = render(<AskConductorDock onOpened={noop} isActive={false} />)
    expect(container.querySelector('[aria-label="Running"]')).not.toBeNull()
    useSessionStore.setState({ sessions: [] })
  })

  it('the Sidebar marks the row as open by the same find', () => {
    const sidebar = readFileSync(join(process.cwd(), 'src/renderer/components/Sidebar.tsx'), 'utf8')
    expect(sidebar).toContain('const askSession = findAskSession(allSessions)')
  })
})

describe('how an assistant this version does not have is drawn', () => {
  it("a config row: its own name, the sentence, the neutral mark, no Claude mark", () => {
    const { container } = render(<ConfigRow config={config} onLaunch={noop} onContextMenu={noop} />)
    expect(container.textContent).toContain('Parts bin')
    expect(container.querySelector('[data-testid="type-badge-claude"]')).toBeNull()
    expect(container.querySelector('[data-testid="type-badge-codex"]')).toBeNull()
    expect(container.querySelector('[data-testid="config-row-provider-off"]')?.getAttribute('title')).toBe(SENTENCE)
  })

  it("a tab's card: its own name, the sentence on it, no Claude mark, no working or needs-you", () => {
    const { container } = render(
      <SessionRow session={session} isActive={false} needsAttention={false} isRenaming={false} renameValue="" renameRef={{ current: null }}
        onRenameChange={noop} onRenameFinish={noop} onRenameCancel={noop} onClick={noop} onContextMenu={noop} />,
    )
    const card = container.querySelector('.session-card') as HTMLElement
    expect(card.textContent).toContain('Gearbox')
    expect(card.getAttribute('title')).toBe(SENTENCE)
    expect(card.getAttribute('data-kind')).toBe('futureai')
    expect(card.getAttribute('data-state')).not.toBe('working')
    expect(card.querySelector('[data-testid="context-meter-row"]')).toBeNull()
  })

  it('the tab itself says it, by its own name', async () => {
    const PANE = '../../../src/renderer/components/UnavailableAssistantPane'
    const { UnavailableAssistantPane } = await import(/* @vite-ignore */ PANE)
    render(<UnavailableAssistantPane session={session} />)
    expect(byTestId('unavailable-assistant-pane').textContent).toContain('Gearbox')
    expect(byTestId('unavailable-assistant-pane').textContent).toContain(SENTENCE)
  })

  it("its config's menu renames it in place; no editor opens for it", () => {
    const onEdit = vi.fn()
    const items = configMenu({
      running: false, renameOnly: true, pinned: false, groups: [], sections: [], startWhy: 'Not available', startHover: SENTENCE, naming: null,
      onStart: noop, onOpen: noop, onStartAnother: noop, onSelect: noop, onPin: noop, onEdit, onRename: noop, onNameRename: noop, onDuplicate: noop, onDelete: noop,
      onMoveToGroup: noop, onNameGroup: noop, onCreateGroup: noop, onMoveToSection: noop, onNameSection: noop, onCreateSection: noop, onStopNaming: noop,
    } as never) as Array<{ id?: string }>
    const ids = items.map((i) => i.id)
    expect(ids).toContain('rename')
    expect(ids).not.toContain('edit')
    expect(ids).toContain('delete')
  })
})
