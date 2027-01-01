// @vitest-environment jsdom
//
// A question on the Machines page belongs to the machine it was asked for
// (#979): Remove, Remove anyway and the one before a machine is left out of
// Transcripts. The bar of another machine never shows it, not for one drawing
// either, and never after a machine answered late.
//
// How a drawing is read: a Profiler around the page reports every commit,
// after the DOM has changed and before the effects that follow a drawing run.
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React, { Profiler } from 'react'
import { act } from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { $, $$, click, flush, install, machine, mount, pick, remoteState, unmount, visible } from './machines-harness'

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
    expect(visible($('machines-toast'))).toBe('Removed')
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
