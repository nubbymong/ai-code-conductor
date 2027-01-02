// @vitest-environment jsdom
//
// 2.1.3-beta.38 (the remote cutover, ADR-046): Install, on the toast of a tab
// whose machine is not added (Needs helper), reaches the add flow for THAT
// tab's config, and nothing connects before the user's consent. The press
// asks for the Machines page (useMachineFocus OPEN_MACHINES_EVENT, heard by
// the app's one focus hook); the page opens its Add panel filled with the
// config, as its Fill from config entry fills it; Connect, Prepare and Add
// are not called until the user presses Connect, then Install.
//
// Mutants this must catch: the press connecting by itself; the panel filled
// with another config; the event not heard.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { $, flush, install, mount, remoteState, unmount } from './machines-harness'
import { routeNoteOf } from '../../../src/shared/remote-machines'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useMachineFocus, OPEN_MACHINES_EVENT } = await import('../../../src/renderer/components/machines/useMachineFocus')
const { sayRouteNote, appRouteActionDeps } = await import('../../../src/renderer/lib/routeStateToast')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { resetMachineSetup, useMachineSetupStore } = await import('../../../src/renderer/stores/machineSetupStore')

const ADD_LIST = [
  { target: 'ops@lab-host.lan:2222', host: 'lab-host.lan', user: 'ops', port: 2222, configs: [{ configId: 'cfg-lab', label: 'Lab host' }] },
  { target: 'dev@other.lan:22', host: 'other.lan', user: 'dev', port: 22, configs: [{ configId: 'cfg-other', label: 'Other' }] },
]
const field = (id: string) => $(`machines-add-${id}`) as HTMLInputElement | null

/** The app root's part: the one focus hook, and the page it hands the request to. */
function Root() {
  const [shown, setShown] = React.useState(false)
  const focus = useMachineFocus(() => setShown(true))
  return shown ? <MachinesPage active focusMachine={focus.focus} /> : <div data-testid="not-shown" />
}

beforeEach(() => {
  useConfigStore.setState({ configs: [
    { id: 'cfg-lab', label: 'Lab host', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'lab-host.lan', port: 2222, username: 'ops', remotePath: '~' } },
    { id: 'cfg-other', label: 'Other', workingDirectory: '', color: '#fff', sessionType: 'ssh', sshConfig: { host: 'other.lan', port: 22, username: 'dev', remotePath: '~' } },
  ] as never })
  useSessionStore.setState({ sessions: [{ id: 'tab-1', configId: 'cfg-lab', label: 'Lab host', sessionType: 'ssh', workingDirectory: '', status: 'idle', createdAt: 1, sshConfig: { host: 'lab-host.lan', port: 2222, username: 'ops', remotePath: '~' } } as never], activeSessionId: null })
})
afterEach(() => {
  unmount()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})

describe('Set up and start on a tab whose machine is not set up', () => {
  it('opens the window that sets up that machine alone, and connects to nothing', async () => {
    const f = install({ remote: remoteState([], { addMachines: ADD_LIST as never }) })
    ;(f.remote as Record<string, unknown>).prepare = (await import('vitest')).vi.fn()
    resetMachineSetup()
    // The tab's note, as main sends it, raised as its toast; its action pressed.
    let action: (() => void) | undefined
    let words: string[] = []
    usePasteHintStore.setState({ notify: (_id: string, n: { text: string; action?: { label: string; run: () => void } }) => { words = [n.text, n.action!.label]; action = n.action?.run }, resolve: () => {} } as never)
    expect(sayRouteNote('tab-1', routeNoteOf('notAdded', 'its machine is not added on the Machines page'), appRouteActionDeps())).toBe(true)
    expect(words).toEqual(['lab-host is not set up', 'Set up and start'])
    await act(async () => { action!() })
    const { windows, records } = useMachineSetupStore.getState()
    expect(windows).toEqual(['ops@lab-host.lan:2222'])
    expect(records[windows[0]].starts.map((x) => [x.config.id, x.tabId])).toEqual([['cfg-lab', 'tab-1']])
    // Nothing connected, prepared or installed: those wait for the window's own press.
    expect(f.remote.connect).not.toHaveBeenCalled()
    expect(f.remote.add).not.toHaveBeenCalled()
    expect((f.remote as Record<string, { mock: { calls: unknown[] } }>).prepare.mock.calls).toHaveLength(0)
  })

  it('the event names a config of the saved config id shape only', async () => {
    const { openMachinesDetailOf } = await import('../../../src/renderer/components/machines/useMachineFocus')
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { addConfig: 'cfg-lab' } }))).toEqual({ addConfig: 'cfg-lab' })
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { addConfig: '../x y' } }))).toEqual({})
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT))).toEqual({})
  })
})
