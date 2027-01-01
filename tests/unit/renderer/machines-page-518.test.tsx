// @vitest-environment jsdom
//
// Section 3.4 of the 2.1.3-beta.32 plan, row by row (lane L6;
// the owner's rule of 8 Dec 2026): the Machines page draws a state,
// then one to three words of action, and one reason line for a refusal,
// never main's own sentence. Each row of the section's two tables is a test
// here: the first, each spot of the page and what it is built to say; the
// second, each text main sends and the words the page draws in its place.
// (the held-row words, Go to tab and the account each session
// runs on carry on in the same rows.)
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { MachineReasonCode } from '../../../src/shared/machine-reason-words'
import { $, $$, click, flush, heldSession, install, machine, mount, pick, remoteState, thisStatus, tool, unmount, visible } from './machines-harness'
import '../../helpers/window-providers'

const showTab = vi.hoisted(() => vi.fn((_tab: unknown) => true))
vi.mock('../../../src/renderer/utils/heldTerminalTab', () => ({ showHeldTerminalTab: showTab }))

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { harnessesOf } = await import('../../../src/renderer/components/RemoteMachinesSection')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { MACHINE_REASON_WORDS, machineReasonText } = await import('../../../src/shared/machine-reason-words')
const { GO_TO_SESSION_EVENT } = await import('../../../src/renderer/lib/goToSession')

const page = () => <MachinesPage active />
const ONE = machine({ did: '1'.repeat(32), label: 'build-box', target: 'dev@build-box.lan:22' })
const toastText = () => visible($('machines-toast'))
const openThis = () => click($('machines-this-card'))
const openRemote = () => click($('remote-machine'))

beforeEach(() => {
  resetHostAccountsStore()
  useAccountProfilesStore.setState({ profiles: [] })
  showTab.mockClear()
})
afterEach(() => unmount())

describe('section 3.4, the spots of the page', () => {
  it('This computer\'s helper state: one word on the card and at the top of the bar; Failed one reason line', async () => {
    install({ status: thisStatus({ state: 'failed', detail: 'The helper gave no version.', detailCode: 'helper-no-version' }) })
    await mount(page())
    await openThis()
    expect(visible($('machines-state'))).toBe('Failed')
    expect(visible($('machines-bar-state'))).toBe('Failed')
    expect(visible($('machines-bar-problem'))).toBe('The helper gave no version')
  })

  it('Ready where the helper cannot outlive the app: Ready, and a Software row "Outlives the app: No"', async () => {
    install({ status: thisStatus({ outlivesApp: false }) })
    await mount(page())
    await openThis()
    expect(visible($('machines-bar-state'))).toBe('Ready')
    expect(visible($('machines-bar-outlives'))).toBe('Outlives the app No')
    expect($('machines-bar-problem')).toBeNull()
  })

  it('Reading, and a read that failed: Reading; Not read, one reason line, Refresh', async () => {
    let fail = false
    const f = install({ status: () => (fail ? Promise.reject(new Error('x')) : new Promise(() => {})) })
    await mount(page())
    expect(visible($('machines-state'))).toBe('Reading')
    fail = true
    await click($('machines-refresh'))
    expect(visible($('machines-state'))).toBe('Not read')
    await openThis()
    expect(visible($('machines-bar-problem'))).toBe('No answer Refresh')
    f.machines.status.mockImplementation(async () => thisStatus())
    await click($('machines-bar-refresh'))
    expect(visible($('machines-state'))).toBe('Ready')
  })

  it('This computer\'s empty list: No sessions; Not available while the helper is not ready', async () => {
    install()
    await mount(page())
    await openThis()
    expect(visible($('machines-bar-running-empty'))).toBe('No sessions')
    unmount()
    install({ status: thisStatus({ state: 'failed' }) })
    await mount(page())
    await openThis()
    expect(visible($('machines-bar-running-empty'))).toBe('Not available')
  })

  it('no other machines: No other machines, and Add a machine', async () => {
    install({ remote: remoteState([]) })
    await mount(page())
    expect(visible($('remote-none'))).toBe('No other machines')
    expect(($('remote-add') as HTMLButtonElement).disabled).toBe(false)
    expect(visible($('remote-add'))).toBe('Add a machine')
  })

  it('Add cannot work: a state and one reason line; Add is not offered', async () => {
    install({ remote: remoteState([], { available: false, bundledCode: 'remote-not-available' }) })
    await mount(page())
    expect(visible($('remote-not-available'))).toBe('Not available No folder for the machine list')
    expect(($('remote-add') as HTMLButtonElement).disabled).toBe(true)
  })

  it('Needs Check at the top of the bar: Needs Check, one short reason line, Check', async () => {
    install({ remote: remoteState([{ ...ONE, checked: false, lastCheckCode: 'other-helper' }]) })
    await mount(page())
    await openRemote()
    expect(visible($('machines-bar-needs-check'))).toBe('Needs Check Helper file differs from this build Check')
  })

  it('Unreachable at the top of the bar: Unreachable, Last seen and its time, Check', async () => {
    install({ remote: remoteState([{ ...ONE, reachable: false, lastSeen: new Date(2026, 11, 8, 8, 15).getTime() }]) })
    await mount(page())
    await openRemote()
    expect(visible($('machines-bar-needs-check'))).toMatch(/^Unreachable Last seen \S.* Check$/)
    expect($('machines-bar-needs-check-line')?.querySelector('[data-copy="data"]')).toBeTruthy()
  })

  it('a reachable machine\'s notes: a row in Software or Connection with a state', async () => {
    install({
      remote: remoteState([{ ...ONE, noClaudeNote: 'x', persistentCode: 'persistent-off', persistentTone: 'warn' }]),
      sessions: { machines: [{ did: ONE.did, ok: false, why: 'the list timed out', whyCode: 'sessions-not-listed' }] },
    })
    await mount(page())
    await openRemote()
    const claude = $('machines-bar-harness-claude')
    expect(claude?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Claude Code')
    expect(visible(claude)).toBe('Not found')
    expect(visible($('machines-bar-connection-persistent-off'))).toBe('SSH Persistent Off')
    expect(visible($('machines-bar-connection-sessions-not-listed'))).toBe('Sessions Not listed')
    expect($('machines-bar-connection-sessions-not-listed')?.querySelector('[title]')?.getAttribute('title')).toBe('the list timed out')
  })

  it('End: "End <name>?", End, Keep it', async () => {
    install({ status: thisStatus({}, [heldSession()]) })
    await mount(page())
    await openThis()
    await click(await pick($('machines-bar-running-menu'), 'end'))
    expect(visible($('machines-bar-running-question'))).toBe('End build watcher? End Keep it')
  })

  it('Remove: "Remove <name>?", how many accounts are signed in there, Remove, Keep it', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'A', accountEmail: '', active: true }, { id: 'p2', name: 'B', accountEmail: '', active: true }] as never })
    install({
      remote: remoteState([ONE]),
      accounts: { machines: [{ did: ONE.did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'signed-in-here', facts: null, folder: true }, { profileId: 'p2', state: 'signed-in-here', facts: null, folder: true }] }] },
    })
    await mount(page())
    await openRemote()
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(visible($('machines-remove-question'))).toBe('Remove build-box? 2 accounts signed in Remove Keep it')
  })

  it('Remove where another entry is the same computer: the question says the accounts stay signed in', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'A', accountEmail: '', active: true }, { id: 'p2', name: 'B', accountEmail: '', active: true }] as never })
    install({
      remote: remoteState([{ ...ONE, sameComputerListed: true }]),
      accounts: { machines: [{ did: ONE.did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'signed-in-here', facts: null, folder: true }, { profileId: 'p2', state: 'signed-in-here', facts: null, folder: true }] }] },
    })
    await mount(page())
    await openRemote()
    await click(await pick($('machines-bar-menu'), 'remove'))
    expect(visible($('machines-remove-question'))).toBe('Remove build-box? 2 accounts stay signed in Remove Keep it')
  })

  it('Remove when the machine does not answer: one reason line, Remove anyway, Keep it', async () => {
    const f = install({ remote: remoteState([ONE]) })
    f.remote.remove.mockImplementationOnce(async () => ({ ok: false, notAnswering: true, message: 'it did not answer' }))
    await mount(page())
    await openRemote()
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    expect(visible($('machines-remove-question'))).toBe('Unreachable: its helper stays there Remove anyway Keep it')
  })

  it('Sign out for the machine\'s own sign-in: the row reads Machine\'s own; "Sign out <account>?", Sign out, Keep it', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Own', accountEmail: '', active: true }] as never })
    install({ remote: remoteState([ONE]), accounts: { machines: [{ did: ONE.did, readAt: 1, ok: true, own: null, others: [], accounts: [{ profileId: 'p1', state: 'machine-own', facts: null, folder: false }] }] } })
    await mount(page())
    await click($('remote-machine-accounts'))
    expect(visible($('machines-bar-accounts-role'))).toBe('Machine\'s own')
    await click(await pick($('machines-bar-accounts-row-menu'), 'sign-out'))
    expect(visible($('machines-bar-accounts-question'))).toBe('Sign out Own? Sign out Keep it')
  })

  it('Hyper-V installed and stopped: Not running', async () => {
    install({ tools: [tool({ tool: 'hyper-v', running: false })] })
    await mount(page())
    await openThis()
    expect(visible($('machines-bar-tool-hyper-v'))).toBe('Hyper-V Not running')
  })

  it('This computer\'s Accounts: the count and rows, and Open Accounts; no sentence', async () => {
    useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'A', accountEmail: '', active: true }] as never })
    install()
    await mount(page())
    await click($('machines-this-accounts'))
    expect(visible($('machines-bar-accounts-count'))).toBe('1 signed in')
    expect(visible($('machines-bar-accounts-name'))).toBe('A')
    await click($('machines-bar-accounts-menu'))
    expect(visible($('machines-bar-accounts-menu-open-accounts'))).toBe('Open Accounts')
    expect(document.body.textContent).not.toMatch(/All are on this computer/)
  })

  it('how old the stamps are: "Checked <when>" in their hover', async () => {
    install({ remote: remoteState([{ ...ONE, tools: { at: Date.now() - 60_000, tools: [tool({ tool: 'docker' })] } }]) })
    await mount(page())
    expect($('remote-machine-tools')?.getAttribute('title')).toMatch(/^Checked \S/)
  })

  it('the notice after an action: one word ("Checked", "Removed"), or the one reason line when it failed', async () => {
    const f = install({ remote: remoteState([ONE]) })
    await mount(page())
    await openRemote()
    await click($('machines-bar-check'))
    expect(toastText()).toBe('Checked')
    f.remote.check.mockImplementationOnce(async () => ({ ok: false, message: 'Permission denied (publickey).' }))
    await click($('machines-bar-check'))
    expect(toastText()).toBe('Permission denied (publickey)')
    await click(await pick($('machines-bar-menu'), 'remove'))
    await click($('machines-remove-question-confirm'))
    expect(toastText()).toBe('Removed')
  })

  it('"How remote tabs work" goes from the page: no link, no menu, none of its points (the Feature Guide\'s Machines card carries it, L10)', async () => {
    const { REMOTE_ROUTE_POINTS } = await import('../../../src/shared/remote-machines')
    install({ remote: remoteState([ONE]) })
    await mount(page())
    const text = document.body.textContent ?? ''
    expect(text).not.toContain('How remote tabs work')
    expect(text).not.toContain('How it works')
    for (const p of REMOTE_ROUTE_POINTS) expect(text).not.toContain(p.slice(0, 40))
    expect($('remote-route-note')).toBeNull()
    expect($('remote-machines-menu')).toBeNull()
    expect(document.querySelector('[data-copy="help"]')).toBeNull()
  })
})

describe('section 3.4, main\'s texts and the words drawn in their place', () => {
  const lineOf = (code: MachineReasonCode) => machineReasonText(code)

  it('the list\'s own reasons: Not available or Not read, its line, and Refresh where it can help', async () => {
    const cases: Array<[MachineReasonCode, string]> = [
      ['remote-not-available', 'Not available No folder for the machine list'],
      ['remote-state-unread', 'Not read The machine list did not load Refresh'],
      ['no-host-helper', 'Not available No helper for other machines in this build'],
      ['changed-host-helper', 'Not available A helper file was changed: reinstall the app'],
    ]
    for (const [code, words] of cases) {
      // As main sends them: no remote sessions on this system, else a list with no helper or no read.
      install({ remote: remoteState([], { available: code !== 'remote-not-available', bundled: { ok: false, why: 'a sentence main once drew whole.' }, bundledCode: code }) })
      await mount(page())
      expect(visible($('remote-not-available')), code).toBe(words)
      expect(($('remote-add') as HTMLButtonElement).disabled, code).toBe(true)
      expect($('remote-none'), code).toBeNull()
      expect(document.body.textContent).not.toContain('a sentence main once drew whole')
      unmount()
    }
    // A list the page could not read at all reads the same.
    const f = install()
    f.remote.state.mockImplementation(async () => { throw new Error('x') })
    await mount(page())
    expect(visible($('remote-not-read'))).toBe('Not read The machine list did not load Refresh')
  })

  it('This computer\'s helper details: Not installed says it; the rest one line, a system error after it as data', async () => {
    const cases: Array<[Parameters<typeof thisStatus>[0], string | null]> = [
      [{ state: 'not-installed', detailCode: 'helper-not-installed', detail: 'The session helper is not installed on this computer.' }, null],
      [{ state: 'failed', detailCode: 'helper-no-version' }, 'The helper gave no version'],
      [{ state: 'failed', detailCode: 'helper-copy-differs' }, 'Helper copy differs: reinstall the app'],
      [{ state: 'failed', detailCode: 'helper-not-set-up', detailData: 'EACCES: permission denied' }, 'Not set up EACCES: permission denied'],
      [{ state: 'failed', detail: 'Something no code names.' }, 'Something no code names'],
    ]
    for (const [helper, words] of cases) {
      install({ status: thisStatus(helper) })
      await mount(page())
      await openThis()
      if (words === null) expect($('machines-bar-problem')).toBeNull()
      else expect(visible($('machines-bar-problem-line'))).toBe(words)
      unmount()
    }
  })

  it('the self-test\'s answers: Passed with its time, No answer, Failed with the checks\' names as data; Not available, with no action, while Off', async () => {
    // The time is the 24-hour clock the Services overlay writes (lane V2, review finding 20): "14:06" today,
    // "6 Dec 23:10" another day, never AM or PM. An hour ago is yesterday's date for the first hour after midnight.
    const answers: Array<[unknown, RegExp]> = [
      [{ ok: true, at: Date.now() - 3_600_000, detailCode: 'self-test-passed' }, /^Passed (\d{1,2} [A-Z][a-z]{2} )?\d{2}:\d{2}$/],
      // Three days ago is a date at any hour: the day and month, then the time.
      [{ ok: true, at: Date.now() - 3 * 86_400_000, detailCode: 'self-test-passed' }, /^Passed \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/],
      [{ ok: false, at: Date.now(), detailCode: 'self-test-no-answer' }, /^Failed \d{2}:\d{2} No answer$/],
      [{ ok: false, at: Date.now(), detailCode: 'self-test-failed', detailData: 'spawn, attach' }, /^Failed \d{2}:\d{2} spawn, attach$/],
    ]
    for (const [selfTest, words] of answers) {
      install({ status: thisStatus({ selfTest: selfTest as never }) })
      await mount(page())
      await openThis()
      expect(visible($('machines-self-test-result'))).toMatch(words)
      unmount()
    }
    install({ status: thisStatus({ state: 'not-installed' }) })
    await mount(page())
    await openThis()
    expect(visible($('machines-bar-self-test'))).toBe('Self-test Not available')
    expect($('machines-run-self-test')).toBeNull()
  })

  it('an action\'s refusal, in the toast: No longer held, Already in a tab, No answer, Resumes in its own tab, Updating: re-attach after, Refused', async () => {
    const f = install({ status: thisStatus({}, [heldSession({ attached: false, tabOpen: false })]) })
    await mount(page())
    await openThis()
    const codes: MachineReasonCode[] = ['not-held', 'already-showing', 'no-answer', 'resumes-in-tab', 'app-updating', 'refused']
    for (const code of codes) {
      f.machines.reattach.mockImplementationOnce(async () => ({ ok: false, message: 'a sentence main once drew whole.', messageCode: code }))
      await click(await pick($('machines-bar-running-menu'), 'reattach'))
      expect(toastText(), code).toBe(MACHINE_REASON_WORDS[code].line)
      expect(toastText()).not.toContain('sentence')
    }
  })

  it('another helper file there: Helper file differs from this build, at the top of the bar', async () => {
    install({ remote: remoteState([{ ...ONE, checked: false, lastCheckCode: 'other-helper' }]) })
    await mount(page())
    await openRemote()
    expect(visible($('machines-bar-needs-check-line'))).toBe('Helper file differs from this build')
  })

  it('no CLI build for the machine: a row for each assistant, Claude Code and Codex, each No build', async () => {
    const rows = harnessesOf({ noCliNote: 'x' })
    expect(rows.map((r) => r.name)).toEqual(['Claude Code', 'Codex'])
    expect(rows.filter((r) => r.provider === 'codex').map((r) => r.code)).toEqual(['no-cli-build'])
    expect(lineOf('no-cli-build')).toBeNull()
    expect(machineReasonText('no-cli-build', 'Codex')).toBe('Codex: No build')
    install({ remote: remoteState([{ ...ONE, noCliNote: 'x' }]) })
    await mount(page())
    await openRemote()
    expect(visible($('machines-bar-harness-claude'))).toBe('No build')
    expect(visible($('machines-bar-harness-codex'))).toBe('No build')
  })

  it('Claude Code not found: its row reads Not found; a WSL distribution: Sessions, End with WSL', async () => {
    install({ remote: remoteState([{ ...ONE, noClaudeNote: 'x', wslNote: 'x' }]) })
    await mount(page())
    await openRemote()
    expect(visible($('machines-bar-harness-claude'))).toBe('Not found')
    expect(visible($('machines-bar-connection-wsl'))).toBe('Sessions End with WSL')
  })

  it('any other text (a Check\'s message, an ssh error): the state\'s word, then the text as data on one line, the whole of it in the hover', async () => {
    const long = `ssh: connect to host build-box.lan port 22: ${'x'.repeat(500)}.`
    const f = install({ remote: remoteState([{ ...ONE, checked: false, lastCheck: { at: 1, ok: false, detail: 'Host key verification failed.' } }]) })
    f.remote.check.mockImplementationOnce(async () => ({ ok: false, message: long }))
    await mount(page())
    await openRemote()
    const line = $('machines-bar-needs-check-line')?.querySelector('[data-reason="data"]') as HTMLElement
    expect(line.textContent).toBe('Host key verification failed')
    expect(line.className).toContain('truncate')
    await click($('machines-bar-check'))
    const toastData = $('machines-toast')?.querySelector('[data-reason="data"]') as HTMLElement
    expect(toastData.textContent?.endsWith(String.fromCharCode(0x2026))).toBe(true)
    expect(toastData.getAttribute('title')).toBe(long)
    await flush()
  })
})

describe('the rows of This computer\'s Running list', () => {
  it('Go to tab brings forward the tab main names and the app holds', async () => {
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    useSessionStore.setState({ sessions: [{ id: 'tab-9', label: 'watcher', sessionType: 'local', workingDirectory: '', status: 'idle', createdAt: 1 } as never], activeSessionId: null })
    install({ status: thisStatus({}, [heldSession({ tabId: 'tab-9' })]) })
    const seen: unknown[] = []
    const on = (e: Event) => seen.push((e as CustomEvent).detail)
    window.addEventListener(GO_TO_SESSION_EVENT, on)
    await mount(page())
    await openThis()
    await click(await pick($('machines-bar-running-menu'), 'go-to-tab'))
    window.removeEventListener(GO_TO_SESSION_EVENT, on)
    expect(seen).toEqual([{ sessionId: 'tab-9', partner: false }])
    useSessionStore.setState({ sessions: [], activeSessionId: null })
  })
})

describe('a tab of an assistant this version does not have', () => {
  it('runs nothing: it is not listed as In a tab and not counted', async () => {
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    const tab = (id: string, provider: string) => ({ id, label: id, provider, sessionType: 'local', workingDirectory: '', status: 'idle', createdAt: 1 }) as never
    useSessionStore.setState({ sessions: [tab('tab-f', 'futureai'), tab('tab-c', 'claude')], activeSessionId: null })
    install({ status: thisStatus() })
    try {
      await mount(page())
      await openThis()
      expect($$('machines-bar-running-row').map((r) => r.dataset.key)).toEqual(['tab:tab-c'])
      expect(visible($('machines-bar-running-count'))).toBe('1')
    } finally {
      useSessionStore.setState({ sessions: [], activeSessionId: null })
    }
  })
})

// #928: the sign-in tab on this computer is never saved (transient), and is
// still a tab open here: This computer lists it, unlike an install's tab.
describe('a sign-in tab on this computer', () => {
  it('is listed as In a tab; a tab that runs an install is not', async () => {
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    const tab = (id: string, more: object) => ({ id, label: id, provider: 'claude', sessionType: 'local', shellOnly: true, transient: true, workingDirectory: '', status: 'idle', createdAt: 1, ...more }) as never
    useSessionStore.setState({ sessions: [tab('tab-install', {}), tab('tab-sign-in', { signInAgain: true, needsLogin: true, profileId: 'p1' })], activeSessionId: null })
    install({ status: thisStatus() })
    try {
      await mount(page())
      await openThis()
      expect($$('machines-bar-running-row').map((r) => r.dataset.key)).toEqual(['tab:tab-sign-in'])
    } finally {
      useSessionStore.setState({ sessions: [], activeSessionId: null })
    }
  })
})

// Fix round 3 of lane L10 (the independent recheck): a partner terminal's held row names the tab BESIDE
// it (its session's tab). The page used to hide every open tab a held row named, partner rows included,
// so with the partner terminals through the helper on and the sessions preview off, an agent tab whose
// partner terminal the helper holds had no row of its own and its account was not counted as in use.
describe('a partner terminal the helper holds does not hide its session\'s tab', () => {
  const tab = (over: Record<string, unknown>) => ({ sessionType: 'local', provider: 'claude', workingDirectory: '', status: 'idle', createdAt: 1, ...over }) as never

  it('lists the agent tab and its partner terminal, and counts the tab\'s account as in use; a tab the helper itself holds keeps one row', async () => {
    const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
    useAccountProfilesStore.setState({ profiles: [
      { id: 'p1', name: 'Work', accountEmail: '', active: true },
      { id: 'p2', name: 'Spare', accountEmail: '', active: true },
    ] as never })
    // tab-1: a Claude Code tab the helper does not hold, with its partner terminal held (named for the tab beside it).
    // tab-2: a Claude Code tab the helper holds as a session, with its partner terminal held too.
    useSessionStore.setState({ sessions: [tab({ id: 'tab-1', label: 'app', profileId: 'p1' }), tab({ id: 'tab-2', label: 'api', profileId: 'p2' })], activeSessionId: null })
    install({
      status: thisStatus({}, [
        heldSession({ id: 'held-a', kind: 'partner', label: 'app, partner terminal', tabId: 'tab-1' }),
        heldSession({ id: 'held-b', kind: 'claude', label: 'api', tabId: 'tab-2', accountId: 'p2' }),
        heldSession({ id: 'held-c', kind: 'partner', label: 'api, partner terminal', tabId: 'tab-2' }),
      ]),
    })
    try {
      await mount(page())
      await openThis()
      expect($$('machines-bar-running-name').map((n) => visible(n))).toEqual(['app, partner terminal', 'api', 'api, partner terminal', 'app'])
      expect($$('machines-bar-running-row').map((r) => r.dataset.key)).toEqual(['held:held-a', 'held:held-b', 'held:held-c', 'tab:tab-1'])
      // The tab's own row names its account; a partner terminal's row names none.
      const row = (key: string) => $$('machines-bar-running-row').find((r) => r.dataset.key === key)
      expect(visible(row('tab:tab-1')?.querySelector('[data-testid="machines-bar-running-account"]'))).toBe('Work')
      expect(row('held:held-a')?.querySelector('[data-testid="machines-bar-running-account"]')).toBeNull()
      // Each account is in use on the one session that runs on it.
      await click($('machines-this-accounts'))
      const inUse = (key: string) => visible($$('machines-bar-accounts-row').find((r) => r.dataset.key === key)?.querySelector('[data-testid="machines-bar-accounts-in-use"]'))
      expect(inUse('claude:p1')).toBe('1')
      expect(inUse('claude:p2')).toBe('1')
    } finally {
      useSessionStore.setState({ sessions: [], activeSessionId: null })
    }
  })
})
