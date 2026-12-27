// @vitest-environment jsdom
// 2.1.3-beta.45: the card of a tab whose machine is not set up has its own mark, never "ended": nothing ever started
// there, and a press on the tab's button sets it up.
import React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { cardStateOf } = await import('../../../src/renderer/components/sidebar/cardState')
const { CARD_STATE_SAY } = await import('../../../src/renderer/components/sidebar/Badges')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const SSH = { host: 'build.lan', port: 22, username: 'dev', remotePath: '/w' }
const CONFIG = { id: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: SSH }
const TAB = { id: 's1', configId: 'c1', label: 'API tests', sessionType: 'ssh', sshConfig: SSH, model: '', color: '', status: 'idle', createdAt: 1, ptyExited: true, provider: 'claude' }
const props = {
  isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
  renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
  onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
}

let box: HTMLDivElement
let root: Root
const draw = () => act(() => root.render(React.createElement(SessionRow, { ...(props as object), session: TAB } as never)))
const state = () => box.querySelector('[data-state]')!.getAttribute('data-state')

beforeEach(() => {
  useConfigStore.setState({ configs: [CONFIG] as never })
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
})
afterEach(() => { act(() => root.unmount()); box.remove() })

describe('a tab whose machine is not set up', () => {
  it('has the not-set-up mark, not ended, and says so to a reader', () => {
    useHostAccountsStore.setState({ machines: [], loaded: true, available: true })
    draw()
    expect(state()).toBe('notset')
    expect(box.textContent + box.innerHTML).toContain('not set up')
  })

  it('an ended tab of a machine that is set up reads ended; before the machines are read nothing is claimed', () => {
    useHostAccountsStore.setState({ machines: [{ did: 'm1', name: 'build', label: 'build', target: 'dev@build.lan:22' }] as never, loaded: true, available: true })
    draw()
    expect(state()).toBe('ended')
    useHostAccountsStore.setState({ machines: [], loaded: false, available: true })
    draw()
    expect(state()).toBe('ended')
  })

  it('an error or a lost link still says itself first', () => {
    const flags = { needsAttention: false, working: false, asleep: false, notSetUp: true }
    expect(cardStateOf({ status: 'error', ptyExited: true }, flags)).toBe('error')
    expect(cardStateOf({ status: 'idle', ptyExited: false }, flags)).toBe('idle')
    expect(CARD_STATE_SAY.notset).toBe('not set up')
  })
})
