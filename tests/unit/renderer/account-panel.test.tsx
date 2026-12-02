// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import AccountPanel from '../../../src/renderer/components/github/config/AccountPanel'
import AccountsSection from '../../../src/renderer/components/github/config/AccountsSection'
import AddProfileModal from '../../../src/renderer/components/github/config/AddProfileModal'
import { useGitHubStore } from '../../../src/renderer/stores/githubStore'
import { useSessionStore, type Session } from '../../../src/renderer/stores/sessionStore'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import type {
  AuthProfile,
  Capability,
  GitHubAuthFeatureKey,
  GitHubConfig,
  ReauthResult,
} from '../../../src/shared/github-types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// electronAPI surface used by the panel: Test button (testProfile), the
// kind-aware re-auth (reauthProfile), the device-flow poll (oauthPoll), the
// cancel path (oauthCancel), and the external-link opener (shell.openExternal).
// The Renew dialog (AddProfileModal) looks for gh accounts as it opens
// (ghcliDetect).
const testProfileMock = vi.fn().mockResolvedValue({ ok: true, username: 'work-user' })
const ghcliDetectMock = vi.fn().mockResolvedValue({ ok: true, users: [] })
const reauthProfileMock = vi.fn<(id: string) => Promise<ReauthResult>>()
// Never-resolving by default so the device-flow modal stays mounted on "Waiting".
const oauthPollMock = vi.fn(() => new Promise<{ ok: boolean }>(() => {}))
const oauthCancelMock = vi.fn().mockResolvedValue({ ok: true })
const openExternalMock = vi.fn().mockResolvedValue(undefined)
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  github: {
    ...((globalThis as any).window?.electronAPI?.github ?? {}),
    testProfile: testProfileMock,
    reauthProfile: reauthProfileMock,
    oauthPoll: oauthPollMock,
    oauthCancel: oauthCancelMock,
    ghcliDetect: ghcliDetectMock,
  },
  shell: {
    ...((globalThis as any).window?.electronAPI?.shell ?? {}),
    openExternal: openExternalMock,
  },
}

function flush() {
  return act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

// Every card a test draws, until it is taken down. A test no longer unmounts its
// card as its last line: the afterEach below takes down whatever is still up, so
// a test that fails half way cannot leave a dialog or a key listener behind for
// the next one.
const drawn = new Set<{ unmount: () => void }>()

function render(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => {
    root.render(ui)
  })
  let up = true
  const card = {
    container,
    rerender: (next: React.ReactElement) => act(() => { root.render(next) }),
    // Safe to call twice: a test may take its card down itself, and afterEach still runs.
    unmount: () => {
      if (!up) return
      up = false
      drawn.delete(card)
      act(() => root.unmount())
      container.remove()
    },
  }
  drawn.add(card)
  return card
}

/** Let the timers a card put off run: a card that goes mid sign-in cancels its flow one turn of the event loop later. */
const letPutOffWorkRun = () => act(async () => { for (let i = 0; i < 2; i++) await new Promise((r) => setTimeout(r, 0)) })

const allOn: Record<GitHubAuthFeatureKey, boolean> = {
  activePR: true, ci: true, reviews: true, linkedIssues: true, notifications: true, aiCredits: true,
}

// Capabilities that cover all six auth features (pulls, actions, issues,
// notifications, plan). Profile 'a' is fully covered; profile 'b' is missing
// `plan` so aiCredits-on -> pending re-auth.
const FULL_CAPS: Capability[] = ['pulls', 'actions', 'issues', 'notifications', 'plan']
const CAPS_NO_PLAN: Capability[] = ['pulls', 'actions', 'issues', 'notifications']

function makeProfile(
  id: string,
  caps: Capability[],
  toggles?: Record<GitHubAuthFeatureKey, boolean>,
  kind: AuthProfile['kind'] = 'oauth',
): AuthProfile {
  return {
    id,
    kind,
    label: id === 'a' ? 'Work' : 'Personal',
    username: id === 'a' ? 'work-user' : 'personal-user',
    scopes: ['repo', 'workflow'],
    capabilities: caps,
    createdAt: 0,
    lastVerifiedAt: 0,
    expiryObservable: false,
    featureToggles: toggles,
  }
}

function makeConfig(profiles: AuthProfile[]): GitHubConfig {
  return {
    schemaVersion: 1,
    authProfiles: Object.fromEntries(profiles.map((p) => [p.id, p])),
    featureToggles: {
      activePR: true, ci: true, reviews: true, linkedIssues: true,
      notifications: true, localGit: true, sessionContext: true,
    },
    featureDefaults: {
      activePR: true, ci: true, reviews: true, linkedIssues: true,
      notifications: false, aiCredits: false,
    },
    appWideToggles: { localGit: true, sessionContext: true },
    syncIntervals: { activeSessionSec: 60, backgroundSec: 300, notificationsSec: 180 },
    enabledByDefault: false,
    transcriptScanningOptIn: false,
  }
}

function makeSession(id: string, label: string, authProfileId?: string): Session {
  return {
    id,
    label,
    workingDirectory: '/repo',
    model: 'opus',
    color: '#fff',
    status: 'idle',
    createdAt: 0,
    sessionType: 'local',
    githubIntegration: authProfileId
      ? { enabled: true, authProfileId, autoDetected: false }
      : undefined,
  }
}

function seedGitHub(
  config: GitHubConfig,
  actions?: {
    setProfileFeature?: ReturnType<typeof vi.fn>
    applyProfileToAll?: ReturnType<typeof vi.fn>
    removeProfile?: ReturnType<typeof vi.fn>
    renameProfile?: ReturnType<typeof vi.fn>
    loadConfig?: ReturnType<typeof vi.fn>
    loadAiUsage?: ReturnType<typeof vi.fn>
  },
) {
  useGitHubStore.setState({
    config,
    profiles: Object.values(config.authProfiles),
    setProfileFeature: actions?.setProfileFeature ?? vi.fn(),
    applyProfileToAll: actions?.applyProfileToAll ?? vi.fn(),
    removeProfile: actions?.removeProfile ?? vi.fn(),
    renameProfile: actions?.renameProfile ?? vi.fn(),
    loadConfig: actions?.loadConfig ?? vi.fn().mockResolvedValue(undefined),
    loadAiUsage: actions?.loadAiUsage ?? vi.fn().mockResolvedValue(undefined),
  } as never)
}

function seedSessions(sessions: Session[]) {
  useSessionStore.setState({ sessions } as never)
}

function switchFor(container: HTMLElement, label: string): HTMLElement {
  return container.querySelector(`[role="switch"][aria-label="${label}"]`) as HTMLElement
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined
}

function buttonContaining(root: ParentNode, text: string): HTMLButtonElement {
  const found = Array.from(root.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes(text))
  if (!found) throw new Error(`no button containing "${text}"`)
  return found as HTMLButtonElement
}

/** Press a key where focus is, as the browser delivers it: bubbling and cancelable. Returns whether it was taken. */
function press(key: string, shiftKey = false): boolean {
  const target = (document.activeElement as HTMLElement | null) ?? document.body
  const e = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => { target.dispatchEvent(e) })
  return e.defaultPrevented
}

/** Type into a field as React sees typing: the value, then an input event. */
function typeInto(input: HTMLInputElement, value: string): void {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setValue.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

// Each test owns its timers. The cards still up are taken down, then the work
// they put off runs, all before the next test clears the shared mocks below: a
// cancel left to fire later would land in the next test, after its beforeEach
// cleared oauthCancelMock, and satisfy a check on Cancel that Cancel never made.
afterEach(async () => {
  for (const card of [...drawn].reverse()) card.unmount()
  await letPutOffWorkRun()
})

beforeEach(async () => {
  useGitHubStore.setState({ config: null, profiles: [] } as never)
  useSessionStore.setState({ sessions: [] } as never)
  vi.restoreAllMocks()
  testProfileMock.mockClear().mockResolvedValue({ ok: true, username: 'work-user' })
  reauthProfileMock.mockReset()
  oauthPollMock.mockClear().mockImplementation(() => new Promise<{ ok: boolean }>(() => {}))
  oauthCancelMock.mockClear().mockResolvedValue({ ok: true })
  openExternalMock.mockClear().mockResolvedValue(undefined)
  ghcliDetectMock.mockClear().mockResolvedValue({ ok: true, users: [] })
  // The guard on the afterEach above: a turn of the event loop later, nothing
  // from an earlier test has landed in this one.
  await letPutOffWorkRun()
  expect(oauthCancelMock, 'a cancel left over from the test before has landed in this one').not.toHaveBeenCalled()
})

describe('AccountPanel', () => {
  it('single body, no Status/Features tabs: every feature row renders directly', () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]))
    const r = render(<AccountPanel profile={b} index={0} />)
    // No tab strip buttons.
    expect(buttonByText(r.container, 'Status & permissions')).toBeUndefined()
    expect(buttonByText(r.container, 'Features')).toBeUndefined()
    // All six feature labels render in one body with no tab click.
    for (const label of [
      'Active PR card', 'CI / Actions', 'Reviews & comments',
      'Linked issues', 'Notifications inbox', 'AI credits usage',
    ]) {
      expect(r.container.textContent).toContain(label)
    }
  })

  it('header shows the pending chip for an uncovered profile and not for a covered one', () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]))
    const rb = render(<AccountPanel profile={b} index={0} />)
    expect(rb.container.textContent).toContain('re-auth needed')
    expect(rb.container.textContent).toContain('AI credits usage')
    rb.unmount()

    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]))
    const ra = render(<AccountPanel profile={a} index={0} />)
    expect(ra.container.textContent).not.toContain('re-auth needed')
  })

  it('coverage hint per row: uncovered aiCredits shows "needs user", covered rows show "covered"', () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]))
    const r = render(<AccountPanel profile={b} index={0} />)
    const text = r.container.textContent ?? ''
    // aiCredits is uncovered (missingScopeForFeature -> 'user').
    expect(text).toContain('needs')
    expect(text).toContain('user')
    // The five covered features show the "covered" marker.
    expect(text).toContain('covered')
  })

  it('"Powers 5 of 6" and the bound live session show in the single body', () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]))
    seedSessions([
      makeSession('s1', 'fix the parser', 'b'),
      makeSession('s2', 'unrelated', undefined),
    ])
    const r = render(<AccountPanel profile={b} index={0} />)
    expect(r.container.textContent).toContain('Powers 5 of 6')
    expect(r.container.textContent).toContain('fix the parser')
  })

  it('"no live sessions right now" when none are bound', () => {
    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]))
    seedSessions([makeSession('s1', 'something', undefined)])
    const r = render(<AccountPanel profile={a} index={0} />)
    expect(r.container.textContent).toContain('no live sessions right now')
  })

  it('toggling a feature calls setProfileFeature with the inverse', () => {
    const setProfileFeature = vi.fn()
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]), { setProfileFeature })
    const r = render(<AccountPanel profile={b} index={0} />)
    const sw = switchFor(r.container, 'AI credits usage')
    expect(sw.getAttribute('aria-checked')).toBe('true')
    act(() => {
      sw.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(setProfileFeature).toHaveBeenCalledWith('b', 'aiCredits', false)
  })

  it('pending footer + oauth re-auth: ONE button calls reauthProfile and renders the device flow', async () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]))
    reauthProfileMock.mockResolvedValue({
      ok: true,
      plan: { kind: 'oauth', mode: 'private', scopes: ['user'] },
      flow: {
        flowId: 'f1',
        userCode: 'AB-CD',
        verificationUri: 'https://github.com/login/device',
        expiresIn: 900,
        interval: 5,
      },
    })
    const r = render(<AccountPanel profile={b} index={0} />)
    // Footer announces the re-auth count and offers exactly one re-auth button.
    const footerText = r.container.textContent ?? ''
    expect(footerText).toContain('need')
    expect(/re-authoriz/i.test(footerText)).toBe(true)
    const reauthBtn = buttonByText(r.container, 'Re-authorize this account')
    expect(reauthBtn).toBeTruthy()
    act(() => {
      reauthBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(reauthProfileMock).toHaveBeenCalledWith('b')
    // Device-flow modal mounted.
    const after = r.container.textContent ?? ''
    expect(after.includes('AB-CD') || after.includes('Sign in with GitHub')).toBe(true)
  })

  describe('focus around the re-sign-in card', () => {
    const oauthPlan = (): ReauthResult => ({
      ok: true,
      plan: { kind: 'oauth', mode: 'private', scopes: ['user'] },
      flow: { flowId: 'f1', userCode: 'AB-CD', verificationUri: 'https://github.com/login/device', expiresIn: 900, interval: 5 },
    })
    /** Focus the Re-authorize button and click it, as a keyboard or mouse user would; returns the button. */
    async function startFromItsButton(container: HTMLElement): Promise<HTMLButtonElement> {
      const reauth = buttonByText(container, 'Re-authorize this account')!
      act(() => { reauth.focus() })
      act(() => { reauth.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      await flush()
      expect(container.textContent, 'the code card is up').toContain('AB-CD')
      return reauth
    }

    it('the card takes focus on Open GitHub; cancelled, it gives focus back to the Re-authorize button', async () => {
      const b = makeProfile('b', CAPS_NO_PLAN, allOn)
      seedGitHub(makeConfig([b]))
      reauthProfileMock.mockResolvedValue(oauthPlan())
      const r = render(<AccountPanel profile={b} index={0} />)
      const reauth = await startFromItsButton(r.container)
      expect(document.activeElement?.textContent, 'the card has focus on its own button').toBe('Open GitHub')

      act(() => { buttonByText(r.container, 'Cancel')!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
      await flush()
      expect(oauthCancelMock, 'Cancel sends one cancel, for this flow').toHaveBeenCalledTimes(1)
      expect(oauthCancelMock).toHaveBeenCalledWith('f1')
      expect(r.container.textContent, 'the card has gone').not.toContain('AB-CD')
      expect(document.activeElement, 'focus is back on the button that started the sign-in').toBe(reauth)
    })

    it('a card that closes while its Settings tab is hidden (the sign-in done after Ctrl+1) gives no focus to the hidden button', async () => {
      let answer!: (res: { ok: boolean; profileId?: string }) => void
      oauthPollMock.mockImplementation(() => new Promise((res) => { answer = res }))
      const b = makeProfile('b', CAPS_NO_PLAN, allOn)
      seedGitHub(makeConfig([b]))
      reauthProfileMock.mockResolvedValue(oauthPlan())
      // Settings as App keeps it: hidden with display: none, and marked off screen.
      const settings = (shown: boolean) => (
        <div style={{ display: shown ? 'block' : 'none' }}>
          <TabOnScreen shown={shown}><AccountPanel profile={b} index={0} /></TabOnScreen>
        </div>
      )
      const r = render(settings(true))
      const reauth = await startFromItsButton(r.container)
      // Ctrl+1: Settings hides, and the browser takes focus off the hidden card, to the page body.
      r.rerender(settings(false))
      act(() => { (document.activeElement as HTMLElement).blur() })
      expect(document.activeElement).toBe(document.body)
      await act(async () => { answer({ ok: true, profileId: 'b' }) })
      await flush()
      expect(r.container.textContent, 'the card has gone').not.toContain('AB-CD')
      expect(document.activeElement, 'no focus is moved into the hidden tab').not.toBe(reauth)
    })

    it('under React StrictMode, as the app runs in development, the rehearsal unmount does not pull focus back off the card', async () => {
      const b = makeProfile('b', CAPS_NO_PLAN, allOn)
      seedGitHub(makeConfig([b]))
      reauthProfileMock.mockResolvedValue(oauthPlan())
      const r = render(<React.StrictMode><AccountPanel profile={b} index={0} /></React.StrictMode>)
      const reauth = await startFromItsButton(r.container)
      expect(document.activeElement, 'focus is not back on the button behind the card').not.toBe(reauth)
      expect(document.activeElement?.textContent, 'the card has focus on its own button').toBe('Open GitHub')
    })

    it('Tab stays in the card: from Open GitHub round to Copy, and Shift+Tab from Copy round to Open GitHub, never to the button behind it', async () => {
      const b = makeProfile('b', CAPS_NO_PLAN, allOn)
      seedGitHub(makeConfig([b]))
      reauthProfileMock.mockResolvedValue(oauthPlan())
      const r = render(<AccountPanel profile={b} index={0} />)
      const reauth = await startFromItsButton(r.container)
      expect(document.activeElement?.textContent).toBe('Open GitHub')
      expect(press('Tab'), 'the card takes the key').toBe(true)
      expect(document.activeElement?.textContent, 'round to the card\'s first control').toBe('Copy')
      expect(press('Tab', true), 'the card takes the key').toBe(true)
      expect(document.activeElement?.textContent, 'Shift+Tab round to its last control').toBe('Open GitHub')
      expect(document.activeElement, 'never the button behind the card').not.toBe(reauth)
    })
  })

  it('pat-classic re-auth shows inline instructions and NO device flow', async () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn, 'pat-classic')
    seedGitHub(makeConfig([b]))
    reauthProfileMock.mockResolvedValue({
      ok: true,
      plan: {
        kind: 'pat-classic',
        instruction: 'Edit this classic token and add the `user` scope, then re-save it here.',
        scopes: ['user'],
      },
    })
    const r = render(<AccountPanel profile={b} index={0} />)
    act(() => {
      buttonByText(r.container, 'Re-authorize this account')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    await flush()
    const text = r.container.textContent ?? ''
    // Driven by plan.instruction (contains 'user' + 'scope').
    expect(text).toContain('user')
    expect(text).toContain('scope')
    // No device flow.
    expect(text).not.toContain('Sign in with GitHub')
  })

  it('gh-cli re-auth renders the computed refresh command and NO device flow', async () => {
    const b = makeProfile('b', CAPS_NO_PLAN, allOn, 'gh-cli')
    seedGitHub(makeConfig([b]))
    reauthProfileMock.mockResolvedValue({
      ok: true,
      plan: {
        kind: 'gh-cli',
        command: 'gh auth refresh -h github.com -s user',
        scopes: ['user'],
      },
    })
    const r = render(<AccountPanel profile={b} index={0} />)
    act(() => {
      buttonByText(r.container, 'Re-authorize this account')!.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    })
    await flush()
    const text = r.container.textContent ?? ''
    // Driven by plan.command (the exact gh auth refresh line), no device flow.
    expect(text).toContain('gh auth refresh -h github.com -s user')
    expect(text).not.toContain('Sign in with GitHub')
  })

  it('"Apply to all accounts" calls applyProfileToAll and is absent with a single profile', () => {
    const applyProfileToAll = vi.fn()
    const a = makeProfile('a', FULL_CAPS, allOn)
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([a, b]), { applyProfileToAll })
    const r = render(<AccountPanel profile={a} index={0} />)
    const applyBtn = buttonByText(r.container, 'Apply to all accounts')
    expect(applyBtn).toBeTruthy()
    act(() => {
      applyBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(applyProfileToAll).toHaveBeenCalledWith('a')
    r.unmount()

    // single profile -> no Apply button
    seedGitHub(makeConfig([a]), { applyProfileToAll })
    const r2 = render(<AccountPanel profile={a} index={0} />)
    expect(buttonByText(r2.container, 'Apply to all accounts')).toBeUndefined()
  })

  it('marks a feature that differs across accounts and leaves agreeing ones unmarked', () => {
    // a: aiCredits ON; b: aiCredits OFF -> masterState('aiCredits') === 'mixed'.
    const a = makeProfile('a', FULL_CAPS, allOn)
    const b = makeProfile('b', FULL_CAPS, { ...allOn, aiCredits: false })
    seedGitHub(makeConfig([a, b]))
    const r = render(<AccountPanel profile={a} index={0} />)
    const differs = Array.from(r.container.querySelectorAll('*')).filter(
      (el) => el.childElementCount === 0 && el.textContent === 'differs across accounts',
    )
    expect(differs).toHaveLength(1)
    r.unmount()

    seedGitHub(makeConfig([makeProfile('a', FULL_CAPS, allOn), makeProfile('b', FULL_CAPS, allOn)]))
    const r2 = render(<AccountPanel profile={makeProfile('a', FULL_CAPS, allOn)} index={0} />)
    expect(r2.container.textContent).not.toContain('differs across accounts')
  })

  it('Test button calls testProfile and renders the result', async () => {
    testProfileMock.mockClear().mockResolvedValue({ ok: true, username: 'work-user' })
    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]))
    const r = render(<AccountPanel profile={a} index={0} />)
    act(() => {
      buttonByText(r.container, 'Test')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    expect(testProfileMock).toHaveBeenCalledWith('a')
    expect(r.container.textContent).toContain('work-user')
  })

  it('rename double-fire guard: Enter then blur fires renameProfile once', async () => {
    // commitRename runs on BOTH Enter (onKeyDown) and the blur it triggers; the
    // renamingRef guard must collapse the pair into a single IPC call.
    let resolveRename: () => void = () => {}
    const renameProfile = vi.fn().mockImplementation(
      () => new Promise<void>((res) => { resolveRename = res }),
    )
    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]), { renameProfile })
    const r = render(<AccountPanel profile={a} index={0} />)
    act(() => {
      buttonByText(r.container, 'Rename')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const input = r.container.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      // React delegates onBlur to the bubbling 'focusout' event, not 'blur'.
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(renameProfile).toHaveBeenCalledTimes(1)
    act(() => { resolveRename() })
    await flush()
  })

  it('Remove keeps the confirm() guard: confirm=false does not call removeProfile', () => {
    const removeProfile = vi.fn()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]), { removeProfile })
    const r = render(<AccountPanel profile={a} index={0} />)
    const removeBtn = buttonByText(r.container, 'Remove')
    act(() => {
      removeBtn!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(removeProfile).not.toHaveBeenCalled()
  })
})

// The add-account dialog's focus trap used to re-arm whenever it was handed a
// new onClose, and every caller passes an inline arrow: each re-render of the
// panel (its session list changes on every statusline update while a session
// works) took focus out of the field being typed in and put it on the dialog's
// Close button, where the next Enter or Space threw the typed token away.
describe('the Renew dialog keeps focus where the user put it while the panel re-renders', () => {
  const DAY_MS = 86_400_000

  /** The panel of a token that runs out in two days, with Renew pressed and a token being typed. */
  async function renewWithATokenTyped() {
    const b: AuthProfile = { ...makeProfile('b', FULL_CAPS, allOn, 'pat-fine-grained'), expiryObservable: true, expiresAt: Date.now() + 2 * DAY_MS }
    seedGitHub(makeConfig([b]))
    seedSessions([makeSession('s1', 'fix the parser', 'b')])
    const r = render(<AccountPanel profile={b} index={0} />)
    act(() => { buttonByText(r.container, 'Renew')!.click() })
    await flush()
    act(() => { buttonContaining(document.body, 'advanced auth options').click() })
    const token = document.body.querySelector<HTMLInputElement>('input[type="password"]')!
    act(() => { token.focus() })
    typeInto(token, 'typed-token-text')
    expect(document.activeElement, 'the user is in the token field').toBe(token)
    return { r, token }
  }

  it('statusline updates re-render the panel while a token is typed: focus stays in the token field and the token is kept', async () => {
    const { r, token } = await renewWithATokenTyped()
    // Two statusline updates: each gives the session list a new array, the
    // panel re-renders and hands the dialog a new onClose.
    act(() => { useSessionStore.setState({ sessions: [makeSession('s1', 'fix the parser', 'b')] } as never) })
    act(() => { useSessionStore.setState({ sessions: [makeSession('s1', 'fix the parser', 'b'), makeSession('s2', 'write the docs', 'b')] } as never) })
    expect(r.container.textContent, 'the panel did re-render with the new list').toContain('write the docs')
    expect(document.activeElement, 'focus stays in the token field, not on the dialog\'s Close button').toBe(token)
    expect(token.value, 'the typed token is kept').toBe('typed-token-text')

    expect(press('Escape'), 'Escape is taken').toBe(true)
    expect(document.body.querySelector('input[type="password"]'), 'and it still closes the dialog').toBeNull()
  })

  it('a parent that passes a new inline onClose: a re-render moves no focus off a later control, and Escape calls the onClose passed last', async () => {
    const closedWith = vi.fn()
    function Parent({ tick }: { tick: number }) {
      const [open, setOpen] = React.useState(true)
      return open ? <AddProfileModal onClose={() => { closedWith(tick); setOpen(false) }} /> : null
    }
    const r = render(<Parent tick={0} />)
    await flush()
    const later = buttonContaining(document.body, 'Include private repos')
    act(() => { later.focus() })
    r.rerender(<Parent tick={1} />)
    expect(document.activeElement, 'focus stays on the control the user is on').toBe(later)

    press('Escape')
    expect(closedWith, 'Escape closes the dialog once').toHaveBeenCalledTimes(1)
    expect(closedWith, 'through the onClose of the last render').toHaveBeenCalledWith(1)
  })
})

// A save that main refused has already left its reason in the store's
// saveError, which the settings page shows. The control that started the save
// has nothing more to do with it, and must not leave the rejection unhandled.
describe('AccountPanel: a refused save is not left as an unhandled rejection', () => {
  /** A store action that is refused, and what it was called with. A plain
   *  function, not vi.fn: a mock function watches the promise it returns,
   *  which would count as handling the rejection this is here to catch. */
  function refused() {
    const calls: unknown[][] = []
    const action = (...args: unknown[]): Promise<void> => {
      calls.push(args)
      return Promise.reject(new Error('the change was refused'))
    }
    return Object.assign(action, { calls })
  }

  /** Clicks, lets the process report any rejection nobody handled, and returns them. */
  async function unhandledAfterClick(target: HTMLElement): Promise<unknown[]> {
    const seen: unknown[] = []
    const note = (reason: unknown) => { seen.push(reason) }
    process.on('unhandledRejection', note)
    try {
      act(() => {
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      await flush()
      for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
    } finally {
      process.off('unhandledRejection', note)
    }
    return seen
  }

  it('a feature toggle', async () => {
    const setProfileFeature = refused()
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([b]), { setProfileFeature: setProfileFeature as never })
    const r = render(<AccountPanel profile={b} index={0} />)
    expect(await unhandledAfterClick(switchFor(r.container, 'AI credits usage'))).toEqual([])
    expect(setProfileFeature.calls).toEqual([['b', 'aiCredits', false]])
  })

  it('Apply to all accounts', async () => {
    const applyProfileToAll = refused()
    const a = makeProfile('a', FULL_CAPS, allOn)
    const b = makeProfile('b', CAPS_NO_PLAN, allOn)
    seedGitHub(makeConfig([a, b]), { applyProfileToAll: applyProfileToAll as never })
    const r = render(<AccountPanel profile={a} index={0} />)
    expect(await unhandledAfterClick(buttonByText(r.container, 'Apply to all accounts')!)).toEqual([])
    expect(applyProfileToAll.calls).toEqual([['a']])
  })

  it('Remove', async () => {
    const removeProfile = refused()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const a = makeProfile('a', FULL_CAPS, allOn)
    seedGitHub(makeConfig([a]), { removeProfile: removeProfile as never })
    const r = render(<AccountPanel profile={a} index={0} />)
    expect(await unhandledAfterClick(buttonByText(r.container, 'Remove')!)).toEqual([])
    expect(removeProfile.calls).toEqual([['a']])
  })
})

describe('AccountsSection', () => {
  it('renders the empty card when there are no profiles', () => {
    seedGitHub(makeConfig([]))
    seedSessions([])
    const r = render(<AccountsSection />)
    expect(r.container.textContent).toContain('No auth profiles yet')
    // and the primary add button
    expect(r.container.textContent).toContain('Sign in with GitHub')
  })

  it('renders one AccountPanel per profile', () => {
    seedGitHub(makeConfig([makeProfile('a', FULL_CAPS, allOn), makeProfile('b', CAPS_NO_PLAN, allOn)]))
    seedSessions([])
    const r = render(<AccountsSection />)
    expect(r.container.textContent).toContain('Work')
    expect(r.container.textContent).toContain('Personal')
  })
})
