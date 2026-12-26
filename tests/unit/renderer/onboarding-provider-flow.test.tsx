// @vitest-environment jsdom
/**
 * The pages an update opens (the harness): the release notes and, when main says it is due, the machines page; or, after
 * "yes" to the one-time "Do you use Codex?" page, its sign-in page alone. A computer the app was never used on has the one
 * short setup instead, and no page here.
 *
 * Drives the REAL harness; every page is a stand-in that shows its id, so what is under test is which pages the harness
 * walks and what each run stamps.
 *
 * Verifies:
 *   - the notes run is the notes, then the machines page only while it is due, and ends by stamping the notes as seen;
 *   - the sign-in page is a run of its own: no Back, stamps nothing, and the notes' run that follows does not show it
 *     again (#825), on the same root with nothing unmounted;
 *   - stepping aside for a terminal keeps the page and shows the way back, and each return is counted for the page.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/onboarding/WhatsNewV2Step', async () => ({ WhatsNewV2Step: (await import('./onboarding-flow-stubs')).stub('whatsNewV2') }))
vi.mock('../../../src/renderer/onboarding/MachinesMoveStep', async () => ({ MachinesMoveStep: (await import('./onboarding-flow-stubs')).stub('machinesMove') }))
vi.mock('../../../src/renderer/onboarding/CodexSetupStep', async () => ({ CodexSetupStep: (await import('./onboarding-flow-stubs')).CodexSetupStub }))
vi.mock('../../../src/renderer/onboarding/settle', () => ({ settleWhatsNewOnly: vi.fn() }))
;(globalThis as any).window.electronPlatform = 'win32'

const { OnboardingHarness, OnboardingRun } = await import('../../../src/renderer/onboarding/OnboardingHarness')
const { harnessRun } = await import('../../../src/renderer/onboarding/harness-run')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useUpgradeMoveStore } = await import('../../../src/renderer/stores/upgradeMoveStore')
const settle = await import('../../../src/renderer/onboarding/settle')

let container: HTMLDivElement
let root: Root
const onComplete = vi.fn()

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  onComplete.mockReset()
  vi.mocked(settle.settleWhatsNewOnly).mockClear()
  useUpgradeMoveStore.setState({ plan: null })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.0' } })
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const byTest = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const page = (): string => byTest('page')?.getAttribute('data-page') ?? '(none)'

async function mount(codexSetupOnly = false) {
  await act(async () => { root.render(<OnboardingHarness onComplete={onComplete} codexSetupOnly={codexSetupOnly} />) })
}

/** The harness as App mounts it (OnboardingRun, one instance per run), on the root that is already there: nothing unmounts between two runs. */
async function mountRun(run: ReturnType<typeof harnessRun>) {
  await act(async () => { root.render(<OnboardingRun run={run} codexSetupOnly={run.codexSetupOnly} onComplete={onComplete} />) })
}

async function next() {
  await act(async () => { byTest('stub-next')!.click() })
}

async function back() {
  await act(async () => { byTest('stub-back')!.click() })
}

describe('the notes run', () => {
  it('is the notes alone, and its button ends the run stamping them as seen', async () => {
    await mount()
    expect(page()).toBe('whatsNewV2')
    await next()
    expect(onComplete).toHaveBeenCalledWith()
    expect(settle.settleWhatsNewOnly).toHaveBeenCalledTimes(1)
  })

  it('carries the machines page while main says it is due, and Back returns to the notes', async () => {
    useUpgradeMoveStore.setState({ plan: { due: true, rows: [], left: [] } as never })
    await mount()
    await next()
    expect(page()).toBe('machinesMove')
    expect(onComplete).not.toHaveBeenCalled()
    await next()
    expect(onComplete).toHaveBeenCalledWith()
    expect(settle.settleWhatsNewOnly).toHaveBeenCalledTimes(1)
  })

  it('never holds the Codex sign-in page, whatever the assistants', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true, claudeEnabled: false } })
    await mount()
    await next()
    expect(page()).not.toBe('codexSetup')
    expect(onComplete).toHaveBeenCalledWith()
  })
})

describe('the Codex sign-in page after "yes"', () => {
  it('is that page alone, with no Back, and its Next ends the run stamping nothing', async () => {
    await mount(true)
    expect(page()).toBe('codexSetup')
    expect(byTest('stub-back')).toBeNull()
    await next()
    expect(onComplete).toHaveBeenCalledWith()
    expect(settle.settleWhatsNewOnly).not.toHaveBeenCalled()
  })

  it('with the release notes due: a run of its own, ahead of the sessions, and the notes run that follows does not show it again (#825)', async () => {
    // First run: the page alone (App's harnessRun gives it before the sessions come back), stamping nothing.
    await mountRun(harnessRun({ whatsNewOnly: true, codexSetupHandOff: true }))
    expect(page()).toBe('codexSetup')
    await next()
    expect(onComplete).toHaveBeenCalledWith()
    expect(settle.settleWhatsNewOnly).not.toHaveBeenCalled()
    onComplete.mockClear()
    // App clears the hand-off; the notes are still armed and nothing restores between them, so the same gate renders the
    // next run on the same root, with nothing unmounted.
    await mountRun(harnessRun({ whatsNewOnly: true, codexSetupHandOff: false }))
    expect(page()).toBe('whatsNewV2')
    await next()
    expect(onComplete).toHaveBeenCalledWith()
    expect(settle.settleWhatsNewOnly).toHaveBeenCalledTimes(1)
  })
})

describe('stepping aside for a terminal', () => {
  it('hides the pages, keeps the one the user left, and counts the return', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, codexEnabled: true } })
    await mount(true)
    expect(page()).toBe('codexSetup')
    const obRoot = container.querySelector('.ob-root') as HTMLElement
    expect(obRoot.style.display).toBe('')
    expect(byTest('onboarding-back-to-setup')).toBeNull()

    await act(async () => { byTest('stub-step-aside')!.click() })
    expect(obRoot.style.display).toBe('none')
    expect(byTest('onboarding-back-to-setup')).not.toBeNull()
    expect(byTest('page')!.getAttribute('data-returns')).toBe('0')

    await act(async () => { byTest('onboarding-back-to-setup-button')!.click() })
    expect(obRoot.style.display).toBe('')
    expect(byTest('onboarding-back-to-setup')).toBeNull()
    expect(page()).toBe('codexSetup')
    expect(byTest('page')!.getAttribute('data-returns')).toBe('1')
  })
})
