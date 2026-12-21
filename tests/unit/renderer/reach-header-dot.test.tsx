// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane REACH41, PR 3, review round): the header of a tab of another machine says how its machine stands. A running kept tab
 * whose link dropped is no longer told `gaveup` (the machine's one owner of the tries tries it again, stores/reachStore.ts holds what main
 * says), so nothing set its link off and the header's dot stayed green for the whole outage. The header reads main's view of the tab and of
 * its machine, in the colours of the plan's words (section 5): Reconnecting and Checking amber, Unreachable red, Needs Check amber, a session
 * another connection took red (Disconnected), Ended and Launch not made a ring. A tab that waits holds its lamp and its line back as a link
 * that is off does. A tab that stands in none of main's lists is read as before, by its own link.
 *
 * Through the real SessionHeader with the real stores (the mocks are the theme and typography hooks and the GitHub config, which draw
 * nothing of this).
 *
 * Mutants this must catch (each red): the dot that never reads the view (green for the whole outage); Needs Check drawn red; a machine that
 * is out read for a tab that does not wait on it; Ended read green; a tab that never started (reported unreached) read amber.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({ default: () => null }))

import SessionHeader from '../../../src/renderer/components/SessionHeader'
import { applyReachView, _resetReachForTest } from '../../../src/renderer/stores/reachStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useTabLinkStore } from '../../../src/renderer/stores/tabLinkStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { EMPTY_REACH_VIEW, type ReachView, type ReachViewState } from '../../../src/shared/reach-view'

const DID = '0123456789abcdef0123456789abcdef'
const tab: any = {
  id: 's1', label: 'x', workingDirectory: '~/w', model: '', color: '#f00', status: 'idle', createdAt: 0, sessionType: 'ssh', provider: 'claude',
  remoteVia: 'helper', remoteDid: DID, sshConfig: { host: 'box', port: 22, username: 'dev', remotePath: '~' },
}
const other: any = { ...tab, id: 's2' }

let root: Root
let el: HTMLElement
const view = (o: Partial<ReachView>): ReachView => ({ ...EMPTY_REACH_VIEW, ...o })
const machineOf = (state: ReachViewState) => ({ did: DID, state, how: 'silent' as const, since: 1 })
const dotOf = (): string | null => el.querySelector('[data-testid="ssh-machine"]')!.getAttribute('data-s')
const lamp = (): string | null => el.querySelector('[data-testid="session-header-lamp"]')!.getAttribute('data-link')
const show = (session = tab): void => { act(() => { root.render(<SessionHeader session={session} />) }) }

beforeEach(() => {
  ;(window as any).electronAPI = { accountWeb: { status: async () => ({ ok: true, cli: { authenticated: false }, web: { status: 'none' } }) }, pty: {} }
  useSessionStore.setState({ sessions: [tab, other], activeSessionId: 's1' } as any)
  useHostAccountsStore.setState({ machines: [{ did: DID, target: 'dev@box:22', label: 'Box', host: 'box' }], loaded: true } as any)
  useTabLinkStore.setState({ links: {}, nothing: {} })
  _resetReachForTest()
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
})
afterEach(() => {
  act(() => { root.unmount() })
  el.remove()
})

describe('the header dot of a tab of another machine, by what main says of it and of its machine', () => {
  it('live, in none of main\'s lists: green, its lamp solid', () => {
    show()
    expect(dotOf()).toBe('ok')
    expect(lamp()).toBeNull()
  })

  it.each([
    ['reconnecting', 'warn'],
    ['checking', 'warn'],
    ['unreachable', 'down'],
    ['needs-check', 'warn'],
  ] as const)('a running tab that waits for its machine, which is %s: the dot is %s, never green, and its lamp is a ring', (state, dot) => {
    show()
    act(() => { applyReachView(view({ machines: [machineOf(state)], waiting: ['s1'] })) })
    expect(dotOf()).toBe(dot)
    expect(lamp()).toBe('off')
  })

  it('a session another connection took (Disconnected): red, and its lamp a ring', () => {
    show()
    act(() => { applyReachView(view({ taken: ['s1'] })) })
    expect(dotOf()).toBe('down')
    expect(lamp()).toBe('off')
  })

  it.each([['ended'], ['notMade']] as const)('a tab main lists as %s: a ring (hollow), never green', (list) => {
    show()
    act(() => { applyReachView(view({ [list]: ['s1'] })) })
    expect(dotOf()).toBe('off')
    expect(lamp()).toBe('off')
  })

  it('back: the tab leaves the lists and the dot is green again, its lamp solid', () => {
    show()
    act(() => { applyReachView(view({ machines: [machineOf('unreachable')], waiting: ['s1'] })) })
    expect(dotOf()).toBe('down')
    act(() => { applyReachView(view({})) })
    expect(dotOf()).toBe('ok')
    expect(lamp()).toBeNull()
  })

  it('a tab that does not wait is not read by its machine being out: another tab\'s outage changes nothing of its dot', () => {
    show(other)
    act(() => { applyReachView(view({ machines: [machineOf('unreachable')], waiting: ['s1'] })) })
    expect(dotOf()).toBe('ok')
    expect(lamp()).toBeNull()
  })

  it('a tab that never started because its machine was not reached keeps its red dot whatever the machine says of the tries (a start that waits)', () => {
    show()
    act(() => { useTabLinkStore.getState().noteNothing('s1', 'unreached') })
    act(() => { applyReachView(view({ machines: [machineOf('reconnecting')], waiting: ['s1'] })) })
    expect(dotOf()).toBe('down')
  })

  it('a tab that never started and waited, whose machine then needs a Check (it answered and refused): amber, as main says; unreachable stays red', () => {
    show()
    act(() => { useTabLinkStore.getState().noteNothing('s1', 'unreached') })
    act(() => { applyReachView(view({ machines: [machineOf('needs-check')], waiting: ['s1'] })) })
    expect(dotOf()).toBe('warn')
    act(() => { applyReachView(view({ machines: [machineOf('unreachable')], waiting: ['s1'] })) })
    expect(dotOf()).toBe('down')
  })
})
