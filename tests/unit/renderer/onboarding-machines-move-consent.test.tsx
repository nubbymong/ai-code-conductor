// @vitest-environment jsdom
/**
 * The second place the install consent is asked (2.1.3-beta.38, the upgrade
 * migration; helper threat model 3.9): the update flow's machines page draws
 * the Add panel's consent block as its own copy. This holds the copy to the
 * Add panel's as each renders it, for the same machine and the same
 * question: the line that asks, the Install, Cancel and Details buttons, and
 * the Details lines. A change to either that the other does not take fails
 * here, until the two share one part.
 */
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { $, click, mount, remoteState, type, unmount, install, machine } from './machines-harness'
import type { RemoteConnectAnswer } from '../../../src/shared/remote-machines'
import type { UpgradeMovePlan } from '../../../src/shared/upgrade/move-types'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { MachinesMoveStep } = await import('../../../src/renderer/onboarding/MachinesMoveStep')
const { useUpgradeMoveStore } = await import('../../../src/renderer/stores/upgradeMoveStore')

const TOKEN = 't'.repeat(32)
const ASK = { ok: true as const, token: TOKEN, target: 'ops@lab-host.lan:2222', details: ['Copies aicc-helper (1.2 MB) to ~/.aicc', 'Line two\nwith a break'] }
const SEEN = { target: 'ops@lab-host.lan:2222', hostName: 'lab-host', kind: 'linux' as const, os: 'Ubuntu 24.04', arch: 'x86-64' }
const ANSWER: RemoteConnectAnswer = { ok: true, kind: 'new', seen: SEEN as never, ask: ASK as never }
const PLAN: UpgradeMovePlan = {
  due: true,
  rows: [{ target: 'ops@lab-host.lan:2222', name: 'lab-host', configs: [{ configId: 'cfg-lab', label: 'Lab host' }], state: 'needsHelper', installConfig: 'cfg-lab' }],
  left: [],
}

/** The consent block as drawn: each of its parts' markup, its Details open. */
function consentParts(): Record<string, string> {
  const block = $('remote-consent')
  expect(block).not.toBeNull()
  const part = (id: string) => block!.querySelector(`[data-testid="${id}"]`)?.outerHTML ?? '(none)'
  return {
    again: part('remote-consent-again'),
    text: part('remote-consent-text'),
    buttons: part('remote-consent-buttons'),
    details: part('remote-consent-details'),
  }
}

afterEach(() => { unmount() })

describe('the install consent, asked in two places, is one block', () => {
  it('the machines page draws the Add panel\'s consent as the Add panel does, for the same machine and question', async () => {
    // The Add panel's, after Connect answered.
    const f = install({ remote: remoteState([machine()]) })
    f.remote.connect.mockImplementation(async () => ANSWER)
    await mount(<MachinesPage active />)
    await click($('remote-add'))
    await type($('machines-add-host'), 'lab-host.lan')
    await type($('machines-add-user'), 'ops')
    await type($('machines-add-port'), '2222')
    await click($('machines-add-submit'))
    await click($('remote-consent-details-toggle'))
    const addPanel = consentParts()
    unmount()

    // The update flow's page, after that machine's Install.
    ;(window as unknown as { electronAPI: unknown }).electronAPI = {
      machines: { remote: { prepare: async () => ASK, add: async () => ({ ok: true, message: '' }) } },
      upgradeMove: { plan: async () => PLAN, answer: async () => ({ kind: 'passed', ok: true }) },
      session: { save: async () => true },
    }
    useUpgradeMoveStore.setState({ plan: PLAN })
    await mount(<MachinesMoveStep onNext={() => {}} isLast />)
    await click($('machines-move-install'))
    await click($('remote-consent-details-toggle'))
    const page = consentParts()

    expect(addPanel.text).toContain('Install helper on')
    expect(addPanel.details).toContain('Line two with a break')
    expect(page).toEqual(addPanel)
  })
})
