// @vitest-environment jsdom
//
// 2.1.3-beta.44: a machine can be left out of Transcripts and Tokenomics, by a switch in its bar and a tick in its bar's menu.
// Leaving it out asks first, with Keep it taking the focus; ticking it again asks nothing. Every machine here is made up.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { $, click, install, machine, mount, remoteState, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')

const DID = 'a'.repeat(32)
const OTHER = 'b'.repeat(32)
const BOX = machine({ did: DID, label: 'build-box' } as never)
const saved: string[][] = []
const leftOut = () => useSettingsStore.getState().settings.transcriptsMachinesOff
const switchOf = () => $('machines-bar-transcripts') as HTMLElement
const checked = () => switchOf().getAttribute('aria-checked')
const menuItem = async () => { await click($('machines-bar-menu')); return $('machines-bar-menu-menu')!.querySelector('[data-testid="machines-bar-menu-transcripts"]') as HTMLElement }

const open = async () => {
  install({ remote: remoteState([BOX]) })
  await mount(<MachinesPage active />)
  await click($('remote-machine'))
}

beforeEach(() => {
  resetHostAccountsStore()
  _resetReachForTest()
  saved.length = 0
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, transcriptsMachinesOff: [OTHER] },
    updateSettings: vi.fn(async (u) => { saved.push([...(u.transcriptsMachinesOff ?? [])]); useSettingsStore.setState((x) => ({ settings: { ...x.settings, ...u } })) }),
  }))
})
afterEach(() => { unmount(); vi.restoreAllMocks() })

describe('leaving a machine out of Transcripts and Tokenomics', () => {
  it('a machine is read until it is left out: the switch and the tick are on', async () => {
    await open()
    expect(checked()).toBe('true')
    expect((await menuItem()).getAttribute('aria-checked')).toBe('true')
  })

  it('turning it off asks first, and Keep it changes nothing', async () => {
    await open()
    await click(switchOf())
    const q = $('machines-transcripts-question') as HTMLElement
    expect(visible(q.querySelector('[data-testid="machines-transcripts-question-line"]') as HTMLElement)).toBe('Its transcripts and usage are removed from this computer. build-box keeps its own.')
    expect([...q.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Stop reading', 'Keep it'])
    expect(saved).toEqual([])
    expect(document.activeElement?.textContent).toBe('Keep it')
    await click(document.activeElement)
    expect($('machines-transcripts-question')).toBeNull()
    expect(checked()).toBe('true')
    expect(saved).toEqual([])
  })

  it('confirming saves it beside the machines already left out; ticking it again asks nothing', async () => {
    await open()
    await click(await menuItem())
    await click([...($('machines-transcripts-question') as HTMLElement).querySelectorAll('button')].find((b) => b.textContent === 'Stop reading'))
    expect(leftOut()).toEqual([OTHER, DID])
    expect($('machines-transcripts-question')).toBeNull()
    expect(checked()).toBe('false')
    await click(switchOf())
    expect($('machines-transcripts-question')).toBeNull()
    expect(leftOut()).toEqual([OTHER])
    expect(checked()).toBe('true')
    expect(saved).toEqual([[OTHER, DID], [OTHER]])
  })
})
