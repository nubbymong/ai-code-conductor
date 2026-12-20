// @vitest-environment jsdom
/**
 * The GitHub sign-in card (OAuthDeviceFlow): what happens to its device flow,
 * and where Tab goes while it shows.
 *
 *   - A card that goes mid sign-in (its Settings tab closed, the setup step
 *     left) cancels the flow, once. Main used to keep polling GitHub for the
 *     code until it expired, and a sign-in finished in the browser then saved,
 *     or replaced, an account with nothing on screen to say so.
 *   - A sign-in that succeeds is not cancelled, then or when the card goes.
 *     Cancel and Escape cancel it exactly once.
 *   - Under React StrictMode, which every development run uses, the rehearsal
 *     unmount cancels nothing and the card polls once. It used to start a
 *     second poll and then ignore the answer, so a sign-in that succeeded
 *     stayed on Waiting.
 *   - On the setup step the card is drawn inside the onboarding shell, and the
 *     shell's own Tab containment gives way to the card's: Tab goes round
 *     Copy, Cancel and Open GitHub, not out to the window controls behind it.
 *
 * The real card, the real setup step and the real shell, on a bridge of fakes.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '9.9.9-test'

const { default: OAuthDeviceFlow } = await import('../../../src/renderer/components/github/config/OAuthDeviceFlow')
const { GitHubStep } = await import('../../../src/renderer/onboarding/GitHubStep')
const { OnboardingShell } = await import('../../../src/renderer/onboarding/OnboardingShell')
const { useGitHubStore } = await import('../../../src/renderer/stores/githubStore')

type Answer = { ok: boolean; profileId?: string; error?: string }

const flowFor = (flowId: string) => ({ flowId, userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', interval: 5, expiresIn: 900 })

let answers: Map<string, (a: Answer) => void>
let github: {
  oauthPoll: ReturnType<typeof vi.fn>
  oauthCancel: ReturnType<typeof vi.fn>
  oauthStart: ReturnType<typeof vi.fn>
  ghcliDetect: ReturnType<typeof vi.fn>
}
let apiBefore: unknown
let platformBefore: unknown
let storeBefore: ReturnType<typeof useGitHubStore.getState>
let container: HTMLDivElement
let root: Root
let mounted: boolean

/** Calls for one flow only: a card another test left behind cancels its own flow, never this one. */
const polls = (flowId: string) => github.oauthPoll.mock.calls.filter(([id]) => id === flowId).length
const cancels = (flowId: string) => github.oauthCancel.mock.calls.filter(([id]) => id === flowId).length

beforeEach(() => {
  answers = new Map()
  github = {
    // Each poll waits until the test answers it, as main's long poll does.
    oauthPoll: vi.fn((flowId: string) => new Promise<Answer>((resolve) => { answers.set(flowId, resolve) })),
    oauthCancel: vi.fn().mockResolvedValue({ ok: true }),
    oauthStart: vi.fn().mockResolvedValue(flowFor('flow-setup')),
    ghcliDetect: vi.fn().mockResolvedValue({ ok: true, users: [] }),
  }
  const w = window as unknown as { electronAPI: Record<string, unknown>; electronPlatform?: unknown }
  apiBefore = w.electronAPI
  platformBefore = w.electronPlatform
  w.electronAPI = { ...w.electronAPI, github, shell: { openExternal: vi.fn() } }
  w.electronPlatform = 'win32'
  storeBefore = useGitHubStore.getState()
  useGitHubStore.setState({ config: null, profiles: [], loadConfig: vi.fn().mockResolvedValue(undefined) } as never)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  mounted = true
})

// Each test owns its timers. A card still up goes with the test, and the cancel
// it puts off by one turn goes out now, to this test's bridge, before the
// bridge is put back: nothing is left to fire inside the next test.
afterEach(async () => {
  if (mounted) act(() => { root.unmount() })
  container.remove()
  await turns()
  const w = window as unknown as { electronAPI: unknown; electronPlatform?: unknown }
  w.electronAPI = apiBefore
  w.electronPlatform = platformBefore
  useGitHubStore.setState(storeBefore as never)
})

const render = (el: React.ReactElement) => act(async () => { root.render(el) })
/** The card is gone: unmount everything, as closing its Settings tab does. */
const unmountAll = () => { act(() => { root.unmount() }); mounted = false }
/** Let a few turns of the event loop pass: promises, and anything put off by a turn. */
const turns = () => act(async () => { for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0)) })
const waiting = () => (document.body.textContent ?? '').includes('Waiting for you to complete auth in the browser')
const buttonNamed = (name: string) => [...document.body.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === name)!

/** Press a key where focus is, as the browser delivers it: bubbling and cancelable. Returns whether it was taken. */
function press(key: string, shiftKey = false): boolean {
  const target = (document.activeElement as HTMLElement | null) ?? document.body
  const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => { target.dispatchEvent(e) })
  return e.defaultPrevented
}

/** The card as its callers draw it: it goes when the sign-in is done or cancelled. */
function Host({ flowId, onDone, onCancel }: { flowId: string; onDone: () => void; onCancel: () => void }) {
  const [up, setUp] = React.useState(true)
  return up ? (
    <OAuthDeviceFlow
      flow={flowFor(flowId)}
      onDone={() => { onDone(); setUp(false) }}
      onCancel={() => { onCancel(); setUp(false) }}
    />
  ) : null
}

describe('the device flow: cancelled once when the card goes mid sign-in, never after a success', () => {
  it('the card goes mid sign-in (its Settings tab closed): the flow is cancelled, once', async () => {
    await render(<OAuthDeviceFlow flow={flowFor('flow-gone')} onDone={() => {}} onCancel={() => {}} />)
    await turns()
    expect(waiting(), 'the card is up, waiting on the browser').toBe(true)
    expect(cancels('flow-gone'), 'nothing is cancelled while the card shows').toBe(0)

    unmountAll()
    await turns()
    expect(cancels('flow-gone'), 'the flow nobody can finish here is cancelled').toBe(1)
    await turns()
    expect(cancels('flow-gone'), 'and only once').toBe(1)
  })

  it('a sign-in that succeeds is not cancelled, then or when the card goes', async () => {
    const onDone = vi.fn()
    await render(<Host flowId="flow-ok" onDone={onDone} onCancel={() => {}} />)
    await turns()
    await act(async () => { answers.get('flow-ok')!({ ok: true, profileId: 'p1' }) })
    await turns()
    expect(onDone, 'the sign-in is done').toHaveBeenCalledTimes(1)
    expect(waiting(), 'the card has gone').toBe(false)
    expect(cancels('flow-ok'), 'a finished sign-in is not cancelled').toBe(0)
  })

  it('Cancel cancels the flow once, and the card going after it sends nothing more', async () => {
    const onCancel = vi.fn()
    await render(<Host flowId="flow-cancel" onDone={() => {}} onCancel={onCancel} />)
    await turns()
    await act(async () => { buttonNamed('Cancel').click() })
    await turns()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(waiting(), 'the card has gone').toBe(false)
    expect(cancels('flow-cancel'), 'one cancel').toBe(1)
  })

  it('Escape cancels the flow once, and the card going after it sends nothing more', async () => {
    const onCancel = vi.fn()
    await render(<Host flowId="flow-escape" onDone={() => {}} onCancel={onCancel} />)
    await turns()
    press('Escape')
    await turns()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(waiting(), 'the card has gone').toBe(false)
    expect(cancels('flow-escape'), 'one cancel').toBe(1)
  })
})

describe('under React StrictMode, as the app runs in development', () => {
  it('the rehearsal unmount cancels nothing and the card polls once: a sign-in that succeeds reaches onDone, once, and is not cancelled', async () => {
    const onDone = vi.fn()
    await render(<React.StrictMode><Host flowId="flow-strict" onDone={onDone} onCancel={() => {}} /></React.StrictMode>)
    await turns()
    expect(polls('flow-strict'), 'one poll for the flow').toBe(1)
    expect(cancels('flow-strict'), 'the rehearsal does not cancel the live flow').toBe(0)
    expect(waiting(), 'the card is still waiting on the browser').toBe(true)

    await act(async () => { answers.get('flow-strict')!({ ok: true, profileId: 'p1' }) })
    await turns()
    expect(onDone, 'the success reaches onDone').toHaveBeenCalledTimes(1)
    expect(waiting(), 'the card has gone').toBe(false)
    expect(cancels('flow-strict'), 'and nothing is cancelled after it').toBe(0)
  })

  it('a card that goes mid sign-in still cancels the flow, once', async () => {
    await render(<React.StrictMode><OAuthDeviceFlow flow={flowFor('flow-strict-gone')} onDone={() => {}} onCancel={() => {}} /></React.StrictMode>)
    await turns()
    expect(cancels('flow-strict-gone')).toBe(0)
    unmountAll()
    await turns()
    expect(cancels('flow-strict-gone')).toBe(1)
  })
})

describe('on the setup step the card keeps Tab, inside the onboarding shell', () => {
  /** The setup step's GitHub page as onboarding draws it, with the sign-in started from it. */
  async function cardOnTheSetupStep() {
    await render(<OnboardingShell phase={1}><GitHubStep onNext={() => {}} onBack={() => {}} /></OnboardingShell>)
    await turns()
    // The button that starts it, not the sign-in method chooser above it.
    const start = [...document.body.querySelectorAll('button.run')].find((b) => (b.textContent ?? '').includes('Sign in with GitHub')) as HTMLButtonElement
    await act(async () => { start.click() })
    await turns()
    expect(document.body.textContent, 'the code card is up').toContain('ABCD-1234')
    expect(document.activeElement?.textContent, 'the card has focus on its own button').toBe('Open GitHub')
  }

  it('Tab from Open GitHub goes round to Copy, not out to the window controls behind the card', async () => {
    await cardOnTheSetupStep()
    expect(press('Tab'), 'the shell or the card takes the key').toBe(true)
    expect(document.activeElement?.textContent, 'focus is on the card\'s first control').toBe('Copy')
  })

  it('Shift+Tab from Copy goes round to Open GitHub; a Tab between the card\'s controls is the browser\'s own', async () => {
    await cardOnTheSetupStep()
    act(() => { buttonNamed('Copy').focus() })
    expect(press('Tab', true)).toBe(true)
    expect(document.activeElement?.textContent, 'focus is on the card\'s last control').toBe('Open GitHub')
    act(() => { buttonNamed('Cancel').focus() })
    expect(press('Tab'), 'Cancel to Open GitHub is the browser\'s own move').toBe(false)
  })
})

describe('the setup step\'s buttons while main answers: each draws the waiting part\'s line, at once, in place of its own words', () => {
  const lineOf = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const expectLine = (id: string, label: string) => {
    const wait = lineOf(id)
    expect(wait, id).not.toBeNull()
    expect(wait!.getAttribute('data-wait-form')).toBe('edge')
    expect(wait!.querySelector('.wt-light')).not.toBeNull()
    // The button says its own word beside the line (it changes with the press), so the line says none.
    expect(wait!.querySelector('output')).toBeNull()
    expect(wait!.closest('button')!.textContent).toContain(label)
  }
  const buttonStarting = (text: string) => [...document.body.querySelectorAll('button.run')].find((b) => (b.textContent ?? '').includes(text)) as HTMLButtonElement

  it('Sign in with GitHub: Starting', async () => {
    github.oauthStart.mockImplementation(() => new Promise(() => {}))
    await render(<OnboardingShell phase={1}><GitHubStep onNext={() => {}} onBack={() => {}} /></OnboardingShell>)
    await turns()
    await act(async () => { buttonStarting('Sign in with GitHub').click() })
    expectLine('gh-step-start-wait', 'Starting')
  })

  it('Use the GitHub CLI login: Connecting', async () => {
    github.ghcliDetect.mockResolvedValue({ ok: true, users: ['octo'] })
    ;(github as unknown as Record<string, unknown>).adoptGhCli = vi.fn(() => new Promise(() => {}))
    await render(<OnboardingShell phase={1}><GitHubStep onNext={() => {}} onBack={() => {}} /></OnboardingShell>)
    await turns()
    await act(async () => { buttonStarting('Use octo').click() })
    expectLine('gh-step-connect-wait', 'Connecting')
  })

  it('Verify & save: Verifying', async () => {
    ;(github as unknown as Record<string, unknown>).addPat = vi.fn(() => new Promise(() => {}))
    await render(<OnboardingShell phase={1}><GitHubStep onNext={() => {}} onBack={() => {}} /></OnboardingShell>)
    await turns()
    const pick = [...document.body.querySelectorAll('button.opt')].find((b) => (b.textContent ?? '').includes('Paste a token')) as HTMLButtonElement
    await act(async () => { pick.click() })
    const field = document.body.querySelector('input.gh-input') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'ghp_example')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { buttonStarting('Verify').click() })
    expectLine('gh-step-verify-wait', 'Verifying')
  })
})
