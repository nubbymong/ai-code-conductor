// @vitest-environment jsdom
//
// 2.1.3-beta.42 (lane MACP41, stage 8, #814): Copy command, through the real page. No row of the table that is drawn has a command as
// its place (the Linux ones that do, Connect and Containers, are never drawn as a row), so this file gives one machine's row a command
// in the words table, as a later table could, and shows the page copies exactly that text: nothing the machine printed is in it, the
// Check is not called, and the toast says Copied (or Not copied where the clipboard refuses).
//
// PURE: the real page over a fake window.electronAPI.machines and a fake clipboard.
import React from 'react'
import { describe, it, expect, afterEach, vi } from 'vitest'
import { $, $$, click, install, machine, mount, remoteState, unmount, visible } from './machines-harness'

const COMMAND = 'sudo systemctl mask sleep.target suspend.target'
vi.mock('../../../src/shared/machine-reason-words', async (original) => {
  const real = await original<typeof import('../../../src/shared/machine-reason-words')>()
  return { ...real, MACHINE_SETUP_WORDS: { ...real.MACHINE_SETUP_WORDS, 'linux.stay-awake': { ...real.MACHINE_SETUP_WORDS['linux.stay-awake'], places: [{ command: 'sudo systemctl mask sleep.target suspend.target' }] } } }
})

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')

const BOX = machine({ did: 'l'.repeat(32), label: 'build-box', target: 'carol@build.lan:22', setup: { system: 'linux', sleep: 'missing', sleepSeconds: 1800 } } as never)
const page = () => <MachinesPage active />
const open = async () => { await click($$('remote-machine')[0]) }
const copyButton = () => $$('machines-bar-setup-row')[0].querySelector('[data-testid="machines-bar-setup-copy"]')

afterEach(() => { unmount(); vi.restoreAllMocks() })

describe('Copy command through the page', () => {
  it('a row whose place is a command offers Copy command, and a press copies that text and nothing else', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const f = install({ remote: remoteState([BOX]) })
    await mount(page())
    await open()
    const row = $$('machines-bar-setup-row')[0]
    expect(visible(copyButton())).toBe('Copy command')
    expect(row.querySelector('[data-testid="machines-bar-setup-check"]')).toBeNull()
    expect(visible(row.querySelector('[data-testid="machines-bar-setup-command"]'))).toBe(COMMAND)
    await click(copyButton())
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(COMMAND)
    expect(visible($('machines-toast'))).toBe('Copied')
    expect(f.remote.check).not.toHaveBeenCalled()
    for (const k of ['remove', 'rename', 'endSession', 'accountSignOut', 'connect', 'add']) expect(f.remote[k], k).not.toHaveBeenCalled()
  })

  it('nothing the machine printed is in the copy: not its user, address, name or readings', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    install({ remote: remoteState([{ ...BOX, hostName: 'carol-laptop', os: 'Ubuntu 24.04 carol' } as never]) })
    await mount(page())
    await open()
    await click(copyButton())
    const [text] = write.mock.calls[0] as unknown as [string]
    expect(text).toBe(COMMAND)
    expect(text).not.toMatch(/carol|build\.lan|1800|30 min/)
  })

  // Review of stage 8, NIT 7: a refusal has its own word; "No answer" is what a machine that did not answer says.
  it('a clipboard that refuses says Not copied, and nothing else changes', async () => {
    const write = vi.fn(async () => { throw new Error('denied') })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const f = install({ remote: remoteState([BOX]) })
    await mount(page())
    await open()
    await click(copyButton())
    expect(visible($('machines-toast'))).toBe('Not copied')
    expect(f.remote.check).not.toHaveBeenCalled()
  })

  it('a door with no clipboard says Not copied too', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    install({ remote: remoteState([BOX]) })
    await mount(page())
    await open()
    await click(copyButton())
    expect(visible($('machines-toast'))).toBe('Not copied')
  })
})
