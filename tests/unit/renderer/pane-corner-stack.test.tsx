// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (lane UH recheck): the top-right corner of a tab's main
 * terminal pane is ONE column (components/PaneCornerStack.tsx). The Switch
 * Account cards (components/SwitchAccountChoice.tsx: the note on Claude
 * Code's account prompt, with Hide, and the end note, with Dismiss, Switch
 * back and Start a new conversation) and the restore notice after an update
 * (components/UpdateHandoverNotice.tsx) each used to park at `absolute top-2
 * right-2 z-30`, so with both up the notice, later in the page, painted over
 * the card and hid its actions.
 *
 * A DOM test cannot lay out boxes, so what is pinned is what makes the
 * overlap impossible: both cards up at once, as children of the one column
 * (a flex column with a gap), neither positioned on its own, the card first
 * and the notice below it, every action of both still there and working; and
 * App.tsx draws the two inside that column and nothing else at that corner.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(window as any).electronAPI = { ...((window as any).electronAPI ?? {}) }

const { PaneCornerStack } = await import('../../../src/renderer/components/PaneCornerStack')
const { SwitchAccountTabHost } = await import('../../../src/renderer/components/SwitchAccountChoice')
const UpdateHandoverNotice = (await import('../../../src/renderer/components/UpdateHandoverNotice')).default
const { useHandoverNoticeStore } = await import('../../../src/renderer/lib/update-handover')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { registerScreenReader } = await import('../../../src/renderer/components/terminal/screenRegistry')

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')

// Claude Code's account prompt, as its rows come off the screen.
const row = (text: string, dim = false) => ({ text, typed: dim ? '' : text })
const PROMPT = [
  row('\u2500'.repeat(80)),
  row(' This session belongs to another account'),
  row(''),
  row(' Started as    work-at-example'),
  row(' Logged in as  home-at-example'),
  row(''),
  row(' \u276f Exit Claude Code'),
  row('   Change login', true),
  row('   Copy to home-at-example and continue', true),
  row(''),
  row(' Enter to confirm \u00b7 Esc to exit'),
]

const claudeTab = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: 'claude-sonnet', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', ...over,
} as Session)
const sshTab = (id: string, label: string): Session => ({
  id, label, workingDirectory: '/work', model: 'claude-sonnet', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_001, sessionType: 'ssh', configId: 'cfg1', provider: 'claude',
} as Session)

describe('the pane\'s top-right corner column', () => {
  let container: HTMLDivElement
  let root: Root
  let unregister: () => void = () => {}
  const q = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  const stack = () => q('pane-corner-stack')!
  const stackChildren = () => Array.from(stack().children) as HTMLElement[]
  const tabs = (tab: Session) => [tab, sshTab('s1', 'nightly-sync')]
  // 2.1.3-beta.42 (#825): the notice says only what ended, so it takes a session that stopped.
  const showNotice = () => act(() => useHandoverNoticeStore.getState().show({
    outcomes: [{ id: 'sess-1', outcome: 'kept' }, { id: 's1', outcome: 'stopped' }],
  }))
  const draw = async () => {
    await act(async () => {
      root.render(
        <div className="relative">
          <PaneCornerStack>
            <SwitchAccountTabHost sessionId="sess-1" shown />
            <UpdateHandoverNotice />
          </PaneCornerStack>
        </div>,
      )
    })
  }

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    useAccountProfilesStore.setState({ profiles: [] } as never)
    useHandoverNoticeStore.setState({ report: null })
    useSessionStore.setState({ sessions: tabs(claudeTab()) as never, activeSessionId: 'sess-1' })
    unregister = registerScreenReader('sess-1', () => PROMPT)
  })
  afterEach(() => {
    unregister()
    act(() => root.unmount())
    container.remove()
    useHandoverNoticeStore.setState({ report: null })
  })

  it('the note on the account prompt and the restore notice are up together, in one flex column with a gap, neither positioned on its own, the note first', async () => {
    showNotice()
    await draw()
    const note = q('claude-account-prompt-note')!
    const notice = q('update-handover-notice')!
    expect(note).not.toBeNull()
    expect(notice).not.toBeNull()
    expect(stackChildren()).toEqual([note, notice])
    const classes = stack().className.split(/\s+/)
    for (const c of ['absolute', 'top-2', 'right-2', 'z-30', 'flex', 'flex-col', 'items-end', 'gap-2']) expect(classes).toContain(c)
    // The column lets clicks through beside and between the cards; each card takes its own.
    expect(classes).toContain('pointer-events-none')
    expect(classes).toContain('[&>*]:pointer-events-auto')
    for (const card of [note, notice]) {
      const own = card.className.split(/\s+/)
      expect(own).not.toContain('absolute')
      expect(own.filter((c) => /^(top|right|bottom|left|inset)-/.test(c))).toEqual([])
      // A card never grows past the column.
      expect(own).toContain('max-w-full')
    }
  })

  it('the end note and the restore notice are up together in the same column, every action of both there', async () => {
    showNotice()
    await draw()
    await act(async () => { useSessionStore.getState().updateSession('sess-1', { ptyExited: true }) })
    const end = q('claude-account-prompt-end')!
    const notice = q('update-handover-notice')!
    expect(end).not.toBeNull()
    expect(q('claude-account-prompt-note')).toBeNull()
    expect(stackChildren()).toEqual([end, notice])
    expect(end.className.split(/\s+/)).not.toContain('absolute')
    for (const id of ['claude-account-prompt-end-dismiss', 'claude-account-prompt-start-new']) expect(end.contains(q(id))).toBe(true)
    for (const id of ['update-handover-dismiss', 'update-handover-go-s1']) expect(notice.contains(q(id))).toBe(true)
    expect(q('update-handover-start-rest')).toBeNull()
  })

  it('Hide puts the note away and the notice stays, now at the corner; Dismiss puts the notice away and a note that comes later stands alone', async () => {
    showNotice()
    await draw()
    await act(async () => { q('claude-account-prompt-hide')!.click() })
    expect(q('claude-account-prompt-note')).toBeNull()
    expect(stackChildren()).toEqual([q('update-handover-notice')])
    await act(async () => { q('update-handover-dismiss')!.click() })
    expect(stackChildren()).toEqual([])
    // With no card up the column is empty: nothing at the corner to take a click.
    expect(stack().textContent).toBe('')
  })

  it('with only one of them up, it is the one child', async () => {
    await draw()
    expect(stackChildren()).toEqual([q('claude-account-prompt-note')])
    showNotice()
    await draw()
    expect(stackChildren().length).toBe(2)
  })
})

describe('what draws at the corner', () => {
  it('no card positions itself: the Switch Account cards and the restore notice carry no absolute, top or right class', () => {
    const choice = read('src/renderer/components/SwitchAccountChoice.tsx')
    const card = choice.match(/^const CARD = '([^']*)'/m)
    expect(card).not.toBeNull()
    expect(card![1]).not.toMatch(/\babsolute\b|\btop-|\bright-|\bz-30\b/)
    expect(card![1]).toContain('max-w-full')
    // Both cards in the host take the CARD classes, none a positioned class of their own.
    expect((choice.match(/className=\{CARD\}/g) ?? []).length).toBe(2)
    const notice = read('src/renderer/components/UpdateHandoverNotice.tsx')
    const cls = notice.match(/data-tone=\{n\.tone\}\n\s+className="([^"]*)"/)
    expect(cls).not.toBeNull()
    expect(cls![1]).not.toMatch(/\babsolute\b|\btop-|\bright-|\bz-30\b/)
    expect(cls![1]).toContain('max-w-full')
  })

  it('App: the host and the notice are drawn only inside PaneCornerStack, in the shown tab\'s main pane, the host first', () => {
    const app = read('src/renderer/App.tsx')
    expect(app).toContain("import { PaneCornerStack } from './components/PaneCornerStack'")
    expect(app.split('<PaneCornerStack>').length).toBe(2)
    expect(app.split('<SwitchAccountTabHost').length).toBe(2)
    expect(app.split('<UpdateHandoverNotice').length).toBe(2)
    const open = app.indexOf('<PaneCornerStack>')
    const close = app.indexOf('</PaneCornerStack>')
    const host = app.indexOf('<SwitchAccountTabHost')
    const notice = app.indexOf('{tabShown && <UpdateHandoverNotice />}')
    expect(open).toBeGreaterThan(app.indexOf('<TerminalView'))
    expect(host).toBeGreaterThan(open)
    expect(notice).toBeGreaterThan(host)
    expect(close).toBeGreaterThan(notice)
    // Still inside the same pane: nothing closes it between the terminal and the column's end.
    expect(app.slice(app.indexOf('<TerminalView'), close)).not.toContain('</PaneFade>')
  })
})
