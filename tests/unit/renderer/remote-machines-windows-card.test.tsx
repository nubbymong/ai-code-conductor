// @vitest-environment jsdom
//
// A Windows machine on the Machines page: 2.1.3-beta.30 (plan lane L5, step
// L5.6; screens S3 and S4 v2), redrawn by 2.1.3-beta.32 (lane L6, the
// approved mockup "Accounts and Machines" v3, and the owner's rule of 8 Dec
// 2026, #565: a state and one to three words, never a sentence).
//
// - S3, a Windows machine's card: the Windows mark, its name, its system and
//   architecture as facts. Its address, helper, assistants and whether SSH
//   Persistent tabs are kept there are the bar's: "SSH Persistent" with Kept
//   (quiet) or Off (in the warning colour), main's own sentence as the hover.
//   Remove asks "Remove <name>?", the same on every system.
// - S4, a Windows machine being added: Add connects first and reads the
//   machine, then asks "Install helper on <name>?"; Details lists what goes
//   there, a data line each. An install main asks again for, once the
//   machine turned out to be another system, says so in one reason line
//   before the question, and Install sends the new question's token.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import type { RemoteConnectAnswer, RemoteMachineView } from '../../../src/shared/remote-machines'
import { $, $$, click, install, machine, mount, pick, remoteState, type, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')

const KEPT = 'SSH Persistent tabs are kept here after a disconnect, until you end them.'
const NOT_KEPT = 'SSH Persistent tabs are not kept here (no re-attach).'
const DID = 'd'.repeat(32)
const TOKEN = 'c'.repeat(32)
const AGAIN_TOKEN = 'e'.repeat(32)
const windowsMachine = (over: Partial<RemoteMachineView> = {}): RemoteMachineView => machine({
  did: DID, label: 'surface-dev', name: 'surface-dev (dev@surface-dev:22)', target: 'dev@surface-dev:22', helperVersion: '0.4.1', claudeVersion: '2.1.332',
  kind: 'windows', os: 'Windows 11 24H2', arch: 'arm64', shell: 'PowerShell 7', persistentCode: 'persistent-kept', persistentNote: KEPT, persistentTone: 'none', ...over,
})
const DETAILS = ['The session helper, Windows x86-64 (3.4 MB) or Windows arm64 (3.2 MB), whichever the machine says it is, and its two console files, conpty.dll and OpenConsole.exe.', 'The folder is under AppData\\Local there.']
const CONNECTED: RemoteConnectAnswer = {
  ok: true, kind: 'new',
  seen: { target: 'dev@render-box:22', hostName: 'render-box', kind: 'windows', os: 'Windows 11 24H2', arch: 'x86-64' } as never,
  ask: { ok: true, token: TOKEN, target: 'dev@render-box:22', system: 'windows', details: DETAILS } as never,
}
const page = () => <MachinesPage active />

afterEach(() => unmount())

describe('S3: a Windows machine\'s card and bar', () => {
  it('the Windows mark, its name and its system with the architecture; no sentence about its shell on the card', async () => {
    install({ remote: remoteState([windowsMachine()]) })
    await mount(page())
    const card = $('remote-machine')!
    expect(card.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-kind')).toBe('windows')
    expect(visible($('remote-machine-name'))).toBe('surface-dev')
    expect(visible($('remote-machine-facts'))).toBe('Windows 11 24H2 arm64')
    expect(visible($('remote-machine-state'))).toBe('Reachable')
    expect(card.textContent).not.toMatch(/shell|PowerShell|kept here/i)
  })

  it('its bar: the address, the helper and Claude Code\'s versions, SSH Persistent Kept, quiet, main\'s sentence its hover', async () => {
    install({ remote: remoteState([windowsMachine()]) })
    await mount(page())
    await click($('remote-machine'))
    expect(visible($('machines-bar-address'))).toBe('Address dev@surface-dev')
    expect(visible($('machines-bar-helper'))).toBe('Helper 0.4.1')
    expect(visible($('machines-bar-harness-claude'))).toBe('2.1.332')
    const kept = $('machines-bar-connection-persistent-kept')!
    expect(visible(kept)).toBe('SSH Persistent Kept')
    const line = kept.querySelector('[data-reason="code"]') as HTMLElement
    expect(line.getAttribute('title')).toBe(KEPT)
    expect(line.style.color).toBe('')
  })

  it('not kept there: SSH Persistent Off, in the warning colour, main\'s sentence its hover', async () => {
    install({ remote: remoteState([windowsMachine({ persistentCode: 'persistent-off', persistentNote: NOT_KEPT, persistentTone: 'warn' })]) })
    await mount(page())
    await click($('remote-machine'))
    const off = $('machines-bar-connection-persistent-off')!
    expect(visible(off)).toBe('SSH Persistent Off')
    const line = off.querySelector('[data-reason="code"]') as HTMLElement
    expect(line.getAttribute('title')).toBe(NOT_KEPT)
    expect(line.style.color).toBe('var(--status-warning)')
  })

  it('Remove asks the same on Windows as anywhere: "Remove <name>?"; one that does not answer, its one line and Remove anyway', async () => {
    const f = install({ remote: remoteState([windowsMachine()]) })
    f.remote.remove.mockImplementationOnce(async () => ({ ok: false, notAnswering: true, message: 'surface-dev did not answer, so the folder AppData\\Local\\aicc stays there.' }))
    await mount(page())
    await click($('remote-machine'))
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(visible($('machines-remove-question'))).toBe('Remove surface-dev? Remove Keep it')
    await click($('machines-remove-question-confirm'))
    expect(visible($('machines-remove-question'))).toBe('Not reachable: its helper stays there Remove anyway Keep it')
    expect(document.body.textContent).not.toContain('AppData')
  })
})

describe('S4: a Windows machine being added', () => {
  async function toQuestion(): Promise<ReturnType<typeof install>> {
    const f = install({ remote: remoteState([]) })
    f.remote.connect.mockImplementation(async () => CONNECTED)
    await mount(page())
    await click($('remote-add'))
    await type($('machines-add-host'), 'render-box')
    await type($('machines-add-user'), 'dev')
    await click($('machines-add-submit'))
    return f
  }

  it('Add reads the machine first, then asks to install there, by its own name; Details lists what goes there, a data line each', async () => {
    const f = await toQuestion()
    expect(f.remote.add).not.toHaveBeenCalled()
    expect(visible($('remote-consent-text'))).toBe('Install helper on render-box?')
    expect($('remote-consent-again')).toBeNull()
    expect($('remote-consent-details')).toBeNull()
    await click($('remote-consent-details-toggle'))
    const lines = $$('remote-consent-details').flatMap((ul) => [...ul.querySelectorAll('li')])
    expect(lines.map((l) => l.getAttribute('title'))).toEqual(DETAILS)
    expect(lines.map((l) => l.textContent)).toEqual(DETAILS.map((d) => d.replace(/\.$/, '')))
  })

  it('asked again for another system: one reason line before the question; Install sends the new token; no notice until it is added', async () => {
    const f = await toQuestion()
    f.remote.add.mockImplementation(async (t: string) => (t === TOKEN
      ? { ok: false, message: 'render-box is a Windows machine, so different files go there. Nothing was installed yet.', again: { ok: true, token: AGAIN_TOKEN, target: 'dev@render-box:22', system: 'windows', details: [DETAILS[0]], againCode: 'other-system' } }
      : { ok: true, message: 'Added render-box.', did: DID }))
    await click($('remote-consent-install'))
    expect(visible($('remote-consent-again'))).toBe('Nothing installed yet')
    expect(visible($('remote-consent-text'))).toBe('Install helper on render-box?')
    expect(visible($('machines-toast'))).toBe('')
    expect(document.body.textContent).not.toContain('different files go there')
    await click($('remote-consent-install'))
    expect(f.remote.add).toHaveBeenLastCalledWith(AGAIN_TOKEN)
    expect(visible($('machines-toast'))).toBe('Added')
  })
})
