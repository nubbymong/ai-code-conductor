// @vitest-environment jsdom
// The dialogs a start can need before it starts (the account choice with two or
// more accounts, and the confirm for a sign-in already on this computer) wait
// while the Resume sessions window stands, as they wait under every other boot
// gate. 2.1.3-beta.43 (#825): the window covers the whole app, so a dialog drawn
// then would be drawn under it, where nobody can see it, and a key (Escape,
// Enter) would answer a question nobody read. It was the other way while the
// question was a small card beside a usable app (P3.5 VM finding V1: a session
// launched while it was up showed its dialog). No person can start a session
// while the window stands, so nothing is left unseen: what waits is asked once
// the window is answered, in the order it was asked, and a tab brought back
// before the window (after a crash) still gets its confirm then.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const gateState: any = { queue: [], restored: [], resolveChoice: vi.fn(), cancelChoice: vi.fn(), notNow: vi.fn() }
const profilesState: any = { profiles: [] }
const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {}, lastUsedAccountId: undefined, claudeEnabled: true, codexEnabled: true } }

vi.mock('../../../src/renderer/stores/accountGateStore', () => ({ useAccountGateStore: (sel: any) => sel(gateState) }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel(profilesState) }))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: Object.assign((sel: any) => sel(settingsState), { getState: () => settingsState }),
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark', getResolvedTheme: () => 'dark' }))

const { default: AccountLaunchGate } = await import('../../../src/renderer/components/AccountLaunchGate')
const { default: LaunchAckConfirm, LAUNCH_ACK_ARM_MS } = await import('../../../src/renderer/components/LaunchAckConfirm')
const { default: ResumeWindow } = await import('../../../src/renderer/components/ResumeWindow')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { launchDialogsSuppressed } = await import('../../../src/renderer/utils/bootGates')
type Gate = Parameters<typeof launchDialogsSuppressed>[0]

const EVERY_GATE: Gate[] = ['logsWipe', 'onboarding', 'training', 'guidedTour', 'guidedConfig', 'githubOnboarding', 'codexReconfirm', 'loggingConsent', 'restoring', 'resume', 'multiSpawnIntro', 'codexReplace', 'helloCodex']
const OFFER = [
  { id: 'a', label: 'A', workingDirectory: 'C:/w', color: '#89B4FA', sessionType: 'local', provider: 'claude' },
  { id: 'b', label: 'B', workingDirectory: 'C:/w', color: '#89B4FA', sessionType: 'local', provider: 'claude' },
] as never

let container: HTMLDivElement
let root: Root
let mono = 5_000
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  gateState.resolveChoice = vi.fn()
  gateState.cancelChoice = vi.fn()
  gateState.notNow = vi.fn()
  gateState.queue = []
  gateState.restored = []
  profilesState.profiles = [
    { id: 'primary', name: 'Work', accountEmail: 'work@example.com', isPrimary: true, active: true },
    { id: 'second', name: 'Home', accountEmail: 'home@example.com', isPrimary: false, active: true },
  ]
  useLaunchAckStore.setState({ queue: [] })
  mono = 5_000
  vi.spyOn(performance, 'now').mockImplementation(() => mono)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

const q = (testId: string): HTMLElement | null => document.querySelector(`[data-testid="${testId}"]`)
const click = (testId: string) => act(() => { (q(testId) as HTMLButtonElement).click() })
const press = async (key: string, el: Element | Window = window): Promise<void> => {
  await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
}

/** The app as App draws it at a turn: the Resume sessions window at its own turn, and the launch dialogs, held by the gate on screen. */
function App({ gate }: { gate: Gate }): React.ReactElement {
  return (
    <>
      {gate === 'resume' && <ResumeWindow sessions={OFFER} standing={{ answers: {}, done: true, slow: false }} onResume={() => {}} onDontOpen={() => {}} />}
      <AccountLaunchGate suppressed={launchDialogsSuppressed(gate)} />
      <LaunchAckConfirm suppressed={launchDialogsSuppressed(gate)} />
    </>
  )
}
const at = (gate: Gate) => act(async () => { root.render(<App gate={gate} />) })

const ask = (sessionId: string): { answer: boolean | null } => {
  const said: { answer: boolean | null } = { answer: null }
  act(() => {
    void useLaunchAckStore.getState()
      .request({ sessionId, sessionLabel: sessionId, accountName: "This computer's sign-in", email: 'alex@example.com', external: true, unknown: false })
      .then((v) => { said.answer = v })
  })
  return said
}

describe('which boot gates hold the launch dialogs back', () => {
  it('every gate, the Resume sessions window\'s too; with none on screen they show', () => {
    expect(launchDialogsSuppressed(null)).toBe(false)
    for (const gate of EVERY_GATE) expect(launchDialogsSuppressed(gate), String(gate)).toBe(true)
  })
})

describe('under the Resume sessions window', () => {
  it('neither dialog is drawn, and no key answers what cannot be seen', async () => {
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
    await at('resume')
    const said = ask('live')
    expect(q('resume-window')).not.toBeNull()
    expect(q('launch-ack-overlay')).toBeNull()
    expect(container.textContent).not.toContain('Start session')
    mono += LAUNCH_ACK_ARM_MS + 1
    await press('Escape')
    // A chip pressed (the window draws again), then Escape and Enter: still nothing of the dialogs.
    act(() => { (q('resume-chip') as HTMLButtonElement).click() })
    await press('Escape')
    await press('Enter', document.activeElement ?? window)
    expect(said.answer).toBeNull()
    expect(gateState.cancelChoice).not.toHaveBeenCalled()
    expect(gateState.notNow).not.toHaveBeenCalled()
    expect(gateState.resolveChoice).not.toHaveBeenCalled()
    expect(q('resume-window')).not.toBeNull()
  })

  it('they are asked once the window is answered, in their order', async () => {
    await at('resume')
    const first = ask('first')
    const second = ask('second')
    expect(q('launch-ack-overlay')).toBeNull()
    await at(null)
    expect(q('launch-ack-confirm')!.textContent).toContain('first')
    mono += LAUNCH_ACK_ARM_MS + 1
    click('launch-ack-launch')
    await act(async () => {})
    expect([first.answer, second.answer]).toEqual([true, null])
    expect(q('launch-ack-confirm')!.textContent).toContain('second')
    mono += LAUNCH_ACK_ARM_MS + 1
    await press('Escape')
    expect([first.answer, second.answer]).toEqual([true, false])
  })

  it('a tab brought back after a crash, asking before the window came, gets its confirm after it: a yes starts it', async () => {
    // Its view asked while the restore of the live tabs ran, so the question is waiting when the window is drawn.
    const said = ask('live')
    await at('restoring')
    expect(q('launch-ack-overlay')).toBeNull()
    await at('resume')
    expect(q('launch-ack-overlay')).toBeNull()
    // Answered with Resume: the chosen come back behind the cover, and then the question is asked.
    await at('restoring')
    expect(q('launch-ack-overlay')).toBeNull()
    await at(null)
    mono += LAUNCH_ACK_ARM_MS + 1
    click('launch-ack-launch')
    await act(async () => {})
    expect(said.answer).toBe(true)
  })

  it('the account choice waits the same, and Launch starts the session once the window is gone', async () => {
    gateState.queue = [{ sessionId: 's1', sessionLabel: 'web', currentProfileId: undefined, resolve: () => {} }]
    await at('resume')
    expect(container.textContent).not.toContain('Start session')
    await at(null)
    expect(container.textContent).toContain('Start session')
    click('account-launch-confirm')
    expect(gateState.resolveChoice).toHaveBeenCalledWith('primary')
    await at('multiSpawnIntro')
    expect(container.textContent).toBe('')
  })
})
