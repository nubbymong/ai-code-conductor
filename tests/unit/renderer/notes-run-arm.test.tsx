// @vitest-environment jsdom
/**
 * The notes run's arm (2.1.3-beta.42, #825): hooks/useNotesRunArm.
 *
 * The release notes come after the restored sessions, except while an upgrade's machines page is due: that page is part of the notes' run, so the
 * run stays ahead whole. Passing the page marks the plan done in the middle of the run, and App renders again meanwhile (the page moves configs).
 * Whether the run is ahead is therefore read once, when it is armed: a run that moved behind the restore would be unmounted where it stands.
 */
import React, { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useNotesRunArm } from '../../../src/renderer/hooks/useNotesRunArm'
import { harnessRun } from '../../../src/renderer/onboarding/setup-handoff'
import { pickBootGate, type BootGateState } from '../../../src/renderer/utils/bootGates'
import { useUpgradeMoveStore } from '../../../src/renderer/stores/upgradeMoveStore'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let arm: ReturnType<typeof useNotesRunArm>
let renderAgain: () => void = () => {}

function Probe() {
  const [, setN] = useState(0)
  renderAgain = () => setN((n) => n + 1)
  arm = useNotesRunArm()
  return null
}

/** The gate as App reads it: the notes run behind the sessions unless it is ahead, with a restore waiting. */
function gate(): string | null {
  const harness = harnessRun({ fullFlowDue: false, whatsNewOnly: arm.whatsNewOnly, codexSetupHandOff: false, machinesPageDue: arm.notesRunAhead })
  const state: BootGateState = {
    configLoaded: true, logsWipeBytes: 0, onboardingDue: harness.due, onboardingBehind: harness.kind === 'notes' && !harness.ahead, restoring: true,
    showTraining: false, showTrainingAll: false, showGitHubOnboarding: false, loggingConsentSeen: true, whatsNewDue: false, githubOnboardingDue: false,
  }
  return pickBootGate(state)
}

const machinesPage = (due: boolean) => useUpgradeMoveStore.setState({ plan: { due, rows: [], left: [] } as never })

beforeEach(() => {
  machinesPage(false)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => { root.render(<Probe />) })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('useNotesRunArm', () => {
  it('is not armed until asked, and behind the sessions when no machines page is due', () => {
    expect(arm.whatsNewOnly).toBe(false)
    act(() => arm.setWhatsNewOnly(true))
    expect([arm.whatsNewOnly, arm.notesRunAhead]).toEqual([true, false])
    expect(gate()).toBe('restoring')
  })

  it('armed with the machines page due, it stays ahead after the page is passed mid-run and App renders again', () => {
    machinesPage(true)
    act(() => arm.setWhatsNewOnly(true))
    expect(gate()).toBe('onboarding')
    act(() => { useUpgradeMoveStore.getState().passed() })
    act(() => renderAgain())
    expect(arm.notesRunAhead).toBe(true)
    expect(gate(), 'the run is not unmounted for the restore').toBe('onboarding')
  })

  it('the run ending disarms it, and the next arm reads the page afresh', () => {
    machinesPage(true)
    act(() => arm.setWhatsNewOnly(true))
    act(() => arm.setWhatsNewOnly(false))
    expect([arm.whatsNewOnly, arm.notesRunAhead]).toEqual([false, false])
    machinesPage(false)
    act(() => arm.setWhatsNewOnly(true))
    expect(arm.notesRunAhead).toBe(false)
  })
})
