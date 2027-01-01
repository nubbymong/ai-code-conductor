// @vitest-environment jsdom
//
// A question on the Machines page belongs to the machine it was asked for
// (#979): Remove, Remove anyway, the one before a machine is left out of
// Transcripts, and Sign out. The bar of another machine never shows it, not
// for one drawing either, and never after a machine answered late. Such a late
// answer is said, with the name of its machine.
//
// How a drawing is read: a Profiler around the page reports every commit,
// after the DOM has changed and before the effects that follow a drawing run.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React, { Activity, Profiler } from 'react'
import { act } from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { $, $$, click, flush, install, machine, mount, pick, remoteState, rerender, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const TWO = machine({ did: '2'.repeat(32), label: 'lab-pi', target: 'pi@lab-pi.lan:22' })
const card = (did: string) => $$('remote-machine').find((c) => c.dataset.did === did) ?? null
const question = () => { const q = $('machines-remove-question') ?? $('machines-transcripts-question'); return q ? String(visible(q)) : 'none' }
const openBar = () => String($('machines-bar')?.getAttribute('aria-label') ?? '')

/** What each drawing of the page showed as its question. */
let drawn: string[]
const page = () => <Profiler id="machines" onRender={() => { drawn.push(question()) }}><MachinesPage active /></Profiler>
/** The page as the app keeps it: left, its effects are let go; shown, they are set up again (PageHost). */
const kept = (active: boolean) => <Activity mode={active ? 'visible' : 'hidden'}><MachinesPage active={active} /></Activity>
/** Remove asked and confirmed on the first machine, which has not answered yet. */
async function removing(): Promise<void> {
  await click(card(ONE.did))
  await click(await pick($('machines-bar-menu'), 'remove'))
  await click($('machines-remove-question-confirm'))
}
/** A removal that answers when the test says so. */
function slowRemoval(f: ReturnType<typeof install>): (answer: object) => Promise<void> {
  let answer: (r: object) => void = () => {}
  f.remote.remove.mockImplementationOnce((() => new Promise((res) => { answer = res })) as never)
  return async (r) => { await act(async () => { answer(r) }); await flush() }
}

beforeEach(() => {
  drawn = []
  resetHostAccountsStore()
  useAccountProfilesStore.setState({ profiles: [] })
})
afterEach(() => unmount())

describe('a question on the Machines page stays with its machine', () => {
  it('Remove asked for one machine is never drawn on the bar of another', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(question()).toContain('Remove build-box?')
    drawn = []
    await click(card(TWO.did))
    expect(openBar()).toContain('lab-pi')
    expect([...new Set(drawn)]).toEqual(['none'])
  })

  it('the question before a machine is left out is never drawn on the bar of another', async () => {
    install({ remote: remoteState([ONE, TWO]) })
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'transcripts'))
    expect(question()).not.toBe('none')
    drawn = []
    await click(card(TWO.did))
    expect(openBar()).toContain('lab-pi')
    expect([...new Set(drawn)]).toEqual(['none'])
  })

  it('a machine that does not answer its removal, with another bar open by then: no question there, and the answer is said', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    await click(card(TWO.did))
    await answer({ ok: false, notAnswering: true, message: 'build-box.lan could not be reached' })
    expect(openBar()).toContain('lab-pi')
    expect(question()).toBe('none')
    expect(visible($('machines-toast'))).toContain('build-box.lan could not be reached')
    expect(f.remote.remove).toHaveBeenCalledTimes(1)
  })

  it('a machine removed while another bar is open leaves that bar open', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    await click(card(TWO.did))
    await answer({ ok: true, message: '' })
    expect(openBar()).toContain('lab-pi')
    expect(visible($('machines-toast'))).toBe('build-box Removed')
  })

  it('a machine that refuses its removal, with another bar open by then: the answer names its machine', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await removing()
    await click(card(TWO.did))
    await answer({ ok: false, message: 'A tab runs through the session helper on this machine. Close it first.' })
    expect(visible($('machines-toast'))).toMatch(/^build-box A tab runs through the session helper/)
  })

  for (const [what, open] of [['This computer', 'machines-this-card'], ['Add a machine', 'remote-add']] as const) {
    it(`a machine removed while ${what} is open: the answer names its machine`, async () => {
      const f = install({ remote: remoteState([ONE, TWO]) })
      const answer = slowRemoval(f)
      await mount(page())
      await removing()
      await click($(open))
      await answer({ ok: true, message: '' })
      expect(visible($('machines-toast'))).toBe('build-box Removed')
    })
  }

  it('with no bar open: the plain word for a removal, the machine\'s name for a refusal', async () => {
    for (const [said, toast] of [
      [{ ok: true, message: '' }, /^Removed$/],
      [{ ok: false, message: 'A tab runs through the session helper on this machine. Close it first.' }, /^build-box A tab runs/],
    ] as const) {
      const f = install({ remote: remoteState([ONE, TWO]) })
      const answer = slowRemoval(f)
      await mount(page())
      await removing()
      await click($('machines-bar-close'))
      expect(openBar()).toBe('')
      await answer(said)
      expect(visible($('machines-toast'))).toMatch(toast)
      unmount()
    }
  })

  it('a removal that ends while Add a machine is open leaves that open', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await removing()
    await click($('remote-add'))
    expect($('machines-add-form')).not.toBeNull()
    await answer({ ok: true, message: '' })
    expect($('machines-add-form')).not.toBeNull()
  })

  it('its own bar closed and opened again meanwhile: the question comes there', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await removing()
    await click(card(TWO.did))
    await click(card(ONE.did))
    await answer({ ok: false, notAnswering: true, message: 'build-box.lan could not be reached' })
    expect(question()).toBe('Unreachable: its helper stays there Remove anyway Keep it')
  })

  it('the page left while a machine is asked: what it did is said when the page is back', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(kept(true))
    await removing()
    await rerender(kept(false))
    await answer({ ok: false, notAnswering: true, message: 'build-box.lan could not be reached' })
    await rerender(kept(true))
    expect(question()).toBe('none')
    expect(visible($('machines-toast'))).toMatch(/^build-box build-box.lan could not be reached/)
  })

  it('another bar open and the page left: a removal that ends then names its machine when the page is back', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(kept(true))
    await removing()
    await click(card(TWO.did))
    await rerender(kept(false))
    await answer({ ok: true, message: '' })
    await rerender(kept(true))
    expect(openBar()).toContain('lab-pi')
    expect(visible($('machines-toast'))).toBe('build-box Removed')
  })

  it('a sign-out the machine must be asked about first, its own bar closed and opened again by then: it is said', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: '', active: true }] as never })
    const there = (did: string) => ({ did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'signed-in-here', facts: null, folder: true }] })
    const f = install({ remote: remoteState([ONE, TWO]), accounts: { machines: [there(ONE.did), there(TWO.did)] } })
    let answer: (r: object) => void = () => {}
    f.remote.accountSignOut.mockImplementationOnce((() => new Promise((res) => { answer = res })) as never)
    await mount(page())
    await click($$('remote-machine-accounts')[0])
    await click(await pick($('machines-bar-accounts-row-menu'), 'sign-out'))
    await click($$('remote-machine-accounts')[1])
    await click($$('remote-machine-accounts')[0])
    expect(openBar()).toContain('build-box')
    await act(async () => { answer({ ok: false, needsConfirm: 'machine-own', message: 'its own sign-in' }) })
    await flush()
    expect($('machines-bar-accounts-question')).toBeNull()
    expect(visible($('machines-toast'))).toBe('Not signed out')
  })

  it('a sign-out the machine must be asked about first, with another bar open by then: no question there, nothing signed out, and it is said', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Work', accountEmail: '', active: true }] as never })
    const there = (did: string) => ({ did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'signed-in-here', facts: null, folder: true }] })
    const f = install({ remote: remoteState([ONE, TWO]), accounts: { machines: [there(ONE.did), there(TWO.did)] } })
    let answer: (r: object) => void = () => {}
    f.remote.accountSignOut.mockImplementationOnce((() => new Promise((res) => { answer = res })) as never)
    await mount(page())
    await click($$('remote-machine-accounts')[0])
    expect(openBar()).toContain('build-box')
    await click(await pick($('machines-bar-accounts-row-menu'), 'sign-out'))
    await click($$('remote-machine-accounts')[1])
    expect(openBar()).toContain('lab-pi')
    await act(async () => { answer({ ok: false, needsConfirm: 'machine-own', message: 'its own sign-in' }) })
    await flush()
    expect($('machines-bar-accounts-question')).toBeNull()
    expect(visible($('machines-toast'))).toBe('build-box Not signed out')
    expect(f.remote.accountSignOut).toHaveBeenCalledTimes(1)
  })

  it('a name that is refused late is not put in the name field of the bar open by then', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    let answer: (r: object) => void = () => {}
    f.remote.rename.mockImplementationOnce((() => new Promise((res) => { answer = res })) as never)
    const field = () => $('machines-bar-name') as HTMLInputElement
    await mount(page())
    await click(card(ONE.did))
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(field(), 'lab-pi')
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { field().dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    expect(f.remote.rename).toHaveBeenCalledWith(ONE.did, 'lab-pi')
    await click(card(TWO.did))
    expect(field().value).toBe('lab-pi')
    await act(async () => { answer({ ok: false, message: 'that name is taken' }) })
    await flush()
    expect(field().value).toBe('lab-pi')
  })

  it('on its own bar it still asks: Remove anyway then removes that machine', async () => {
    const f = install({ remote: remoteState([ONE, TWO]) })
    const answer = slowRemoval(f)
    await mount(page())
    await click(card(ONE.did))
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    await answer({ ok: false, notAnswering: true, message: 'build-box.lan could not be reached' })
    expect(question()).toBe('Unreachable: its helper stays there Remove anyway Keep it')
    await click($('machines-remove-question-confirm'))
    expect(f.remote.remove).toHaveBeenLastCalledWith(ONE.did, { forget: true })
    expect(openBar()).toBe('')
  })
})
