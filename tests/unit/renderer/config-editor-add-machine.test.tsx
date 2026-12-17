// @vitest-environment jsdom
//
// The config editor's Add machine (2.1.3-beta.39, lane CFG39 review round): it
// opens the Machines page on its Add panel with nothing in it, as the page's
// own Add machine button does, never on This computer. The editor closes
// first and asks through the one window event (useMachineFocus
// OPEN_MACHINES_EVENT, detail `add: true`); the app's one focus hook turns it
// into the request and the page opens the Add bar. Nothing connects or installs.
//
// Mutants this must catch: the request landing on This computer; the Add panel
// filled with a config; the detail dropped by the event's reader.
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { act } from 'react'
import { $, flush, install, mount, remoteState, unmount } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useMachineFocus, OPEN_MACHINES_EVENT, openMachinesDetailOf } = await import('../../../src/renderer/components/machines/useMachineFocus')

const ADD_LIST = [
  { target: 'ops@lab-host.lan:2222', host: 'lab-host.lan', user: 'ops', port: 2222, configs: [{ configId: 'cfg-lab', label: 'Lab host' }] },
]
const field = (id: string) => $(`machines-add-${id}`) as HTMLInputElement | null

function Root() {
  const [shown, setShown] = React.useState(false)
  const focus = useMachineFocus(() => setShown(true))
  return shown ? <MachinesPage active focusMachine={focus.focus} /> : <div data-testid="not-shown" />
}

afterEach(() => unmount())

describe('Add machine from the config editor', () => {
  it('the event reader keeps add, and only add: true', () => {
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { add: true } }))).toEqual({ add: true })
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { add: 'yes' } }))).toEqual({})
    expect(openMachinesDetailOf(new CustomEvent(OPEN_MACHINES_EVENT, { detail: {} }))).toEqual({})
  })

  it('opens the Add panel with nothing filled in, and connects to nothing', async () => {
    const f = install({ remote: remoteState([], { addMachines: ADD_LIST as never }) })
    await mount(<Root />)
    expect($('not-shown')).not.toBeNull()
    await act(async () => { window.dispatchEvent(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { add: true } })) })
    await flush(10)
    expect(field('host'), 'the Add panel is open').not.toBeNull()
    expect(field('host')?.value).toBe('')
    expect(field('user')?.value).toBe('')
    expect(f.remote.connect).not.toHaveBeenCalled()
    expect(f.remote.add).not.toHaveBeenCalled()
  })
})
