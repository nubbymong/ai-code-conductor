// @vitest-environment jsdom
//
// WP1.38 layer 4: the surface that makes a missing account-isolation control
// visible. Without this component the preflight is write-only, and a session
// that started WITHOUT its control looks exactly like one that did.
//
// Two things are load-bearing here, and they are the two the component got
// wrong in turn:
//
//  1. "CLEARS once the newest launch is clean". The first version scanned every
//     retained report and kept the first occurrence of each finding id, which
//     answers "has anything ever gone wrong" rather than "is my account
//     isolation OK now" -- so a user who installed the CLI, or fixed their
//     JSON, kept being told to do the thing they had just done until fifty more
//     sessions pushed the stale report out of the ring buffer.
//
//  2. ONE PROFILE PER NOTICE. The version after that merged every account's
//     reports into one list and deduped by finding id, so a second account's
//     occurrence was not merely unattributed, it was INVISIBLE -- and the
//     detail text carried that other account's stripped settings keys and
//     ambient variable names across the boundary this panel defends
//     (adversarial review, MAJOR 5). The component now takes a `profileId`,
//     asks for that profile's reports alone, and renders per account row.
//
// nubbymong/aicc_planning#517: the row notice keeps only a refused or
// unchecked launch. What isolation changed (the `info` findings) is said once
// for the page, at its foot (AccountIsolationChanges), each change under the
// names of the accounts it is about. Its grouping keeps rule 2: findings are
// joined only when their id, title and detail are all the same, never by id.
//
// 2.1.3-beta.31 (owner, 2026-12-08: the Accounts page carries no paragraph of
// explanation): the notice is ONE short line in the account's details, in the
// right bar, and only for what the user must act on (a refused or unchecked
// launch): whether the session started, and What to do, a button that opens
// each finding whole with its action. A button, not a tooltip: a tooltip on a
// line of text reaches a mouse only, and what to do is the reason the line is
// there. The page has no foot, so nothing draws AccountIsolationChanges now.
// Rule 2 gains a case: the details move between accounts with the line
// mounted, so a reading is drawn only under the account it was read for, and
// the line the user opened for one account is closed for the next.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import {
  AccountIsolationChanges, AccountIsolationNotice, ALL_CLAUDE_ACCOUNTS, ISOLATION_DID_NOT_START, ISOLATION_STARTED_UNCHECKED,
  ISOLATION_WHAT_TO_DO,
} from '../../../src/renderer/components/settings/AccountIsolationNotice'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const P1 = 'p1'
const blocked = (id: string) => ({ id, severity: 'blocked' as const, title: `T ${id}`, detail: `D ${id}`, action: `A ${id}` })
/** The third severity (2026-09-22): the launch WENT AHEAD, but a check it
 *  should have made did not answer -- the project-settings gate on a network
 *  path, at its thread ceiling, or past its deadline. Shown as prominently as a
 *  refusal, because "started with its project settings unchecked" is exactly
 *  what a report that said nothing used to look like. */
const warning = (id: string) => ({ id, severity: 'warning' as const, title: `T ${id}`, detail: `D ${id}`, action: `A ${id}` })
const info = (id: string) => ({ id, severity: 'info' as const, title: `T ${id}`, detail: `D ${id}` })
/** A report as the main process hands it over: already scoped to ONE profile,
 *  and with no absolute home path on it -- that path carries the OS username
 *  and is deliberately not on the wire. */
const report = (profileId: string, at: number, findings: Array<{ severity: string }>) => ({
  profileId, sessionId: `s${at}`, at,
  preflight: { ok: !findings.some((f) => f.severity === 'blocked'), findings },
})

let lastRequestedProfileId: unknown
function mockApi(reports: unknown, opts: { throws?: boolean; absent?: boolean } = {}) {
  lastRequestedProfileId = undefined
  ;(globalThis as any).window.electronAPI = {
    accountProfiles: opts.absent ? {} : {
      managedLaunchReports: opts.throws
        ? vi.fn(() => Promise.reject(new Error('ipc down')))
        : vi.fn((profileId: unknown) => { lastRequestedProfileId = profileId; return Promise.resolve(reports) }),
    },
  }
}

let container: HTMLDivElement
let root: Root

async function mount(profileId = P1) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(createElement(AccountIsolationNotice, { profileId })) })
  // Drain the fetch promise chain the effect started.
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
}

const find = (id: string) => container.querySelector(`[data-testid="${id}"]`)

beforeEach(() => { vi.clearAllMocks() })
afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
})

const notice = (profileId = P1) => find(`account-isolation-notice-${profileId}`) as HTMLElement | null
/** The findings the line carries, by id, in its order. */
const findingIds = (profileId = P1) => notice(profileId)?.dataset.findings?.split(' ') ?? []
const drain = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
const lead = () => find('account-isolation-lead') as HTMLElement | null
const whatToDo = () => find('account-isolation-what-to-do') as HTMLButtonElement | null
/** Opens (or closes) the line's What to do. */
const toggle = () => act(async () => { whatToDo()!.click() })
/** Each finding the opened line shows, whole, in its order. */
const shown = () => [...container.querySelectorAll('[data-testid^="account-isolation-finding-"]')].map((li) => li.textContent)

describe('AccountIsolationNotice: one line in the account\'s details (2.1.3-beta.31)', () => {
  it("asks for ONE profile's reports, by id", async () => {
    // The scoping is done by the channel, not by filtering in the renderer, so
    // the absolute home path and another account's stripped key names never
    // cross the boundary in the first place.
    mockApi([report(P1, 2, [])])
    await mount()
    expect(lastRequestedProfileId).toBe(P1)
  })

  it('renders nothing when every recent launch was clean', async () => {
    mockApi([report(P1, 2, [])])
    await mount()
    expect(notice()).toBeNull()
  })

  it('renders nothing when the profile has no reports at all', async () => {
    mockApi([])
    await mount()
    expect(notice()).toBeNull()
  })

  it('a blocked finding: ONE short line that says the session did not start, and What to do', async () => {
    mockApi([report(P1, 2, [blocked('cli-below-floor')])])
    await mount()
    const line = notice()!
    expect(line).not.toBeNull()
    // One short line: whether it started, and the button. No title repeated
    // after the lead, no box, no list until it is asked for.
    expect(lead()!.textContent).toBe(ISOLATION_DID_NOT_START)
    expect(lead()!.getAttribute('role')).toBe('status')
    expect(whatToDo()!.textContent).toBe(ISOLATION_WHAT_TO_DO)
    expect(line.textContent).toBe(`${ISOLATION_DID_NOT_START}${ISOLATION_WHAT_TO_DO}`)
    expect(line.textContent).not.toContain('T cli-below-floor')
    expect(container.querySelectorAll('ul, li')).toHaveLength(0)
    expect(findingIds()).toEqual(['cli-below-floor'])
  })

  it('what to do is behind a button, never a mouse-only tooltip: a keyboard reaches it, and it says when it is open', async () => {
    mockApi([report(P1, 2, [blocked('cli-below-floor')])])
    await mount()
    // Nothing in the line is said only to a mouse.
    expect(container.querySelectorAll('[title]')).toHaveLength(0)
    const button = whatToDo()!
    expect(button.tagName).toBe('BUTTON')
    expect(button.getAttribute('type')).toBe('button')
    button.focus()
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.hasAttribute('aria-controls')).toBe(false)
    await toggle()
    // Open: the button names what it opened, and the finding is whole, with
    // what to do; the button reads the same open and closed.
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const list = find('account-isolation-findings')!
    expect(list.id).not.toBe('')
    expect(button.getAttribute('aria-controls')).toBe(list.id)
    expect(button.textContent).toBe(ISOLATION_WHAT_TO_DO)
    expect(shown()).toEqual(['T cli-below-floor. D cli-below-floor A cli-below-floor'])
    await toggle()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(find('account-isolation-findings')).toBeNull()
  })

  it('CLEARS once the newest launch for that profile is clean', async () => {
    // Newest first. A stale report must not keep the warning on screen after
    // the user has fixed the thing it complains about.
    mockApi([
      report(P1, 3, []),                                   // newest: fixed
      report(P1, 2, [blocked('cli-version-unverified')]),  // older: the complaint
      report(P1, 1, [blocked('settings-copy-refused')]),
    ])
    await mount()
    expect(notice()).toBeNull()
  })

  it('reports the newest launch even when it was not a PTY session', async () => {
    // Since the preflight moved into the launch choke point, a profile used
    // only for headless runs, insights or cloud agents produces reports too --
    // and those were the four paths that used to produce none at all
    // (adversarial review, MAJOR 9). The panel must not care which it was.
    mockApi([{ ...report(P1, 4, [blocked('cli-below-floor')]), sessionId: 'insights' }])
    await mount()
    expect(findingIds()).toEqual(['cli-below-floor'])
  })

  it('ignores the app\'s OWN probe when picking the newest launch', async () => {
    // This panel triggers an `auth status` probe from every account row's
    // mount. That probe is a real managed launch and records a real report --
    // newer than the session it is meant to describe, and carrying no project
    // directory. Answering with the newest report therefore meant OPENING the
    // panel replaced what the panel was about to show (adversarial review,
    // MAJOR).
    mockApi([
      { ...report(P1, 9, []), sessionId: 'auth-status', kind: 'probe' },
      { ...report(P1, 8, [blocked('cli-below-floor')]), sessionId: 's-real', kind: 'launch' },
    ])
    await mount()
    expect(findingIds(), 'the probe displaced the real launch').toEqual(['cli-below-floor'])
  })

  it('falls back to a probe when a profile has nothing else', async () => {
    // Showing nothing about a launch that did happen would be worse.
    mockApi([{ ...report(P1, 9, [blocked('cli-below-floor')]), sessionId: 'auth-status', kind: 'probe' }])
    await mount()
    expect(findingIds()).toEqual(['cli-below-floor'])
  })

  it('shows a WARNING as a refusal is shown, saying the session STARTED unchecked', async () => {
    // A launch that went ahead with its project settings unchecked is not an
    // `info`: a report that hid it read exactly like a project that carries
    // nothing, which is the silence the third severity exists to end. `ok` is
    // irrelevant here -- the preflight is `ok: true`, because nothing
    // BLOCKED, and the line must still appear.
    mockApi([report(P1, 2, [warning('project-settings-not-scanned')])])
    await mount()
    const line = notice()
    expect(line, 'a warning-only report rendered nothing').not.toBeNull()
    expect(findingIds()).toEqual(['project-settings-not-scanned'])
    expect(find('isolation-info-toggle')).toBeNull()
    expect(lead()!.textContent).toBe(ISOLATION_STARTED_UNCHECKED)
    expect(line!.textContent).not.toContain('did not start')
    await toggle()
    expect(shown()).toEqual(['T project-settings-not-scanned. D project-settings-not-scanned A project-settings-not-scanned'])
  })

  it('a BLOCKED finding says the session DID NOT START, even when a warning is beside it', async () => {
    // The lead is chosen by the worst severity present, not by which came
    // first: a refusal and an unchecked directory on one report must read as a
    // refusal, or the user is told the session started when it did not.
    mockApi([report(P1, 2, [warning('project-settings-not-scanned'), blocked('repository-settings-refused')])])
    await mount()
    const line = notice()!
    expect(lead()!.textContent).toBe(ISOLATION_DID_NOT_START)
    expect(line.textContent).not.toContain(ISOLATION_STARTED_UNCHECKED)
    expect(findingIds()).toEqual(['repository-settings-refused', 'project-settings-not-scanned'])
    // Each whole, with what to do, once opened, the refusal first.
    await toggle()
    expect(shown()).toEqual([
      'T repository-settings-refused. D repository-settings-refused A repository-settings-refused',
      'T project-settings-not-scanned. D project-settings-not-scanned A project-settings-not-scanned',
    ])
  })

  it('names each distinct finding id in the newest report once', async () => {
    mockApi([report(P1, 3, [blocked('cli-below-floor'), blocked('cli-below-floor'), blocked('host-control-missing')])])
    await mount()
    expect(findingIds()).toEqual(['cli-below-floor', 'host-control-missing'])
    expect(notice()!.textContent).toBe(`${ISOLATION_DID_NOT_START}${ISOLATION_WHAT_TO_DO}`)
    await toggle()
    expect(shown()).toEqual([
      'T cli-below-floor. D cli-below-floor A cli-below-floor',
      'T host-control-missing. D host-control-missing A host-control-missing',
    ])
  })

  it('a launch that checked nothing says nothing: an info-only report draws no line (#517)', async () => {
    // "This launch did not check the settings copy" has nothing to act on, and
    // neither has what isolation removed: no line, and no text at all.
    mockApi([report(P1, 2, [info('settings-copy-not-evaluated'), info('ambient-authority-stripped')])])
    await mount()
    expect(notice()).toBeNull()
    expect(find('isolation-info-toggle')).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('beside a refusal, an info finding stays off the line and out of its tooltip (#517)', async () => {
    mockApi([report(P1, 2, [blocked('cli-below-floor'), info('ambient-authority-stripped')])])
    await mount()
    expect(findingIds()).toEqual(['cli-below-floor'])
    expect(notice()!.textContent).toBe(`${ISOLATION_DID_NOT_START}${ISOLATION_WHAT_TO_DO}`)
    await toggle()
    expect(shown()).toEqual(['T cli-below-floor. D cli-below-floor A cli-below-floor'])
    expect(container.textContent).not.toContain('ambient-authority-stripped')
    expect(find('isolation-info-toggle')).toBeNull()
  })

  it('moved to another account, it never shows the first account\'s finding under the next, even before the next one\'s reports land', async () => {
    // The details stay mounted when they move from one account to another,
    // so the line does too: a finding of the account it showed before, drawn
    // under the next until that one's reports arrive, would put one
    // account's refusal under another's name (MAJOR 5).
    const P2 = 'p2'
    let landP2: (reports: unknown) => void = () => {}
    ;(globalThis as any).window.electronAPI = {
      accountProfiles: {
        managedLaunchReports: vi.fn((profileId: string) => (profileId === P1
          ? Promise.resolve([report(P1, 2, [blocked('cli-below-floor')])])
          : new Promise((resolve) => { landP2 = resolve }))),
      },
    }
    await mount(P1)
    expect(findingIds(P1)).toEqual(['cli-below-floor'])
    await act(async () => { root.render(createElement(AccountIsolationNotice, { profileId: P2 })) })
    await drain()
    expect(notice(P2)).toBeNull()
    expect(container.textContent).toBe('')
    await act(async () => { landP2([report(P2, 3, [])]) })
    await drain()
    expect(container.textContent).toBe('')
    // Back on the first, its own line again.
    await act(async () => { root.render(createElement(AccountIsolationNotice, { profileId: P1 })) })
    await drain()
    expect(findingIds(P1)).toEqual(['cli-below-floor'])
  })

  it('opened for one account, the line is closed for the next, and closed again when the details come back', async () => {
    // What to do of one account, left open while the details move on, would
    // read as the next account's (MAJOR 5).
    const P2 = 'p2'
    ;(globalThis as any).window.electronAPI = {
      accountProfiles: {
        managedLaunchReports: vi.fn((profileId: string) => Promise.resolve(profileId === P1
          ? [report(P1, 2, [blocked('cli-below-floor')])]
          : [report(P2, 3, [warning('project-settings-not-scanned')])])),
      },
    }
    await mount(P1)
    await toggle()
    expect(shown()).toEqual(['T cli-below-floor. D cli-below-floor A cli-below-floor'])
    await act(async () => { root.render(createElement(AccountIsolationNotice, { profileId: P2 })) })
    await drain()
    expect(findingIds(P2)).toEqual(['project-settings-not-scanned'])
    expect(whatToDo()!.getAttribute('aria-expanded')).toBe('false')
    expect(shown()).toEqual([])
    await act(async () => { root.render(createElement(AccountIsolationNotice, { profileId: P1 })) })
    await drain()
    expect(findingIds(P1)).toEqual(['cli-below-floor'])
    expect(whatToDo()!.getAttribute('aria-expanded')).toBe('false')
    expect(shown()).toEqual([])
  })

  it('survives an IPC failure without breaking the Accounts panel', async () => {
    mockApi(undefined, { throws: true })
    await mount()
    expect(notice()).toBeNull()
  })

  it('survives a preload that does not expose the channel at all', async () => {
    mockApi(undefined, { absent: true })
    await mount()
    expect(notice()).toBeNull()
  })
})

describe('AccountIsolationChanges: what isolation changed, once, at the foot (#517)', () => {
  const WORK = { profileId: 'p-work', name: 'Work' }
  const STUDIO = { profileId: 'p-studio', name: 'Studio' }
  const LAB = { profileId: 'p-lab', name: 'Lab' }
  const infoAs = (id: string, detail: string) => ({ id, severity: 'info' as const, title: `T ${id}`, detail })
  let calls: string[] = []
  /** Each profile's own reports; a profile named in `fails` rejects. */
  function mockEach(byProfile: Record<string, unknown>, fails: string[] = []) {
    calls = []
    ;(globalThis as any).window.electronAPI = {
      accountProfiles: {
        managedLaunchReports: vi.fn((profileId: string) => {
          calls.push(profileId)
          return fails.includes(profileId) ? Promise.reject(new Error('ipc down')) : Promise.resolve(byProfile[profileId] ?? [])
        }),
      },
    }
  }
  async function mountChanges(accounts: Array<{ profileId: string; name: string }>) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root.render(createElement(AccountIsolationChanges, { accounts })) })
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
  }
  const entries = () => [...container.querySelectorAll('li')].map((li) => ({
    who: li.querySelector('[data-testid="isolation-finding-accounts"]')!.textContent,
    text: li.lastElementChild!.textContent,
  }))

  it('keeps info findings behind one link rather than dropping them; the link reads the same open and closed', async () => {
    // The ambient strip is wide and changes how a session behaves relative to
    // the user's own shell; a change nobody can see is what this panel exists
    // to end. Quiet, not absent.
    mockEach({ [WORK.profileId]: [report(WORK.profileId, 2, [info('ambient-authority-stripped')])] })
    await mountChanges([WORK])
    const toggle = find('isolation-info-toggle') as HTMLButtonElement
    expect(toggle.textContent).toBe('What account isolation changed')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(find('isolation-finding-ambient-authority-stripped')).toBeNull()
    await act(async () => { toggle.click() })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent).toBe('What account isolation changed')
    expect(entries()).toEqual([{ who: 'Work', text: 'T ambient-authority-stripped. D ambient-authority-stripped' }])
    await act(async () => { toggle.click() })
    expect(find('isolation-finding-ambient-authority-stripped')).toBeNull()
  })

  // #517 UX review: the list opens downward at the very end of the page.
  // Opened with the page scrolled to its foot, only its first entry showed,
  // so it is brought into view; its sentences keep a readable measure.
  it('opening the list brings it into view, and its lines are at most 720 px wide', async () => {
    mockEach({ [WORK.profileId]: [report(WORK.profileId, 2, [info('ambient-authority-stripped')])] })
    const into = vi.fn()
    const had = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: into })
    try {
      await mountChanges([WORK])
      expect(into).not.toHaveBeenCalled()
      await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
      const list = find('accounts-isolation-changes-list')!
      expect(into).toHaveBeenCalledTimes(1)
      expect(into.mock.contexts[0]).toBe(list)
      expect(into).toHaveBeenCalledWith({ block: 'nearest' })
      expect(list.className.split(' ')).toContain('max-w-[720px]')
      // Closing it moves nothing.
      await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
      expect(into).toHaveBeenCalledTimes(1)
    } finally {
      if (had) Object.defineProperty(Element.prototype, 'scrollIntoView', had)
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('two accounts with the same finding id but different detail: two entries, each under its own name, never one', async () => {
    // The detail can name one account's own stripped keys: merged by id, one
    // account's detail would show under the other's name (MAJOR 5).
    mockEach({
      [WORK.profileId]: [report(WORK.profileId, 2, [infoAs('settings-keys-stripped', 'Removed apiKeyHelper.')])],
      [STUDIO.profileId]: [report(STUDIO.profileId, 2, [infoAs('settings-keys-stripped', 'Removed env.')])],
    })
    await mountChanges([WORK, STUDIO])
    await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
    expect(entries()).toEqual([
      { who: 'Work', text: 'T settings-keys-stripped. Removed apiKeyHelper.' },
      { who: 'Studio', text: 'T settings-keys-stripped. Removed env.' },
    ])
  })

  it('the same words: one entry naming each account in the page\'s order, or all of them', async () => {
    const shared = infoAs('ambient-authority-stripped', 'Removed 3 variables.')
    const some = infoAs('settings-keys-stripped', 'Removed env.')
    mockEach({
      [WORK.profileId]: [report(WORK.profileId, 2, [shared, some])],
      [STUDIO.profileId]: [report(STUDIO.profileId, 2, [shared])],
      [LAB.profileId]: [report(LAB.profileId, 2, [shared, some])],
    })
    await mountChanges([WORK, STUDIO, LAB])
    await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
    expect(entries()).toEqual([
      { who: ALL_CLAUDE_ACCOUNTS, text: 'T ambient-authority-stripped. Removed 3 variables.' },
      { who: 'Work and Lab', text: 'T settings-keys-stripped. Removed env.' },
    ])
    expect(ALL_CLAUDE_ACCOUNTS).toBe('All Claude Code accounts')
  })

  it('one account alone is named, never "All Claude Code accounts"', async () => {
    mockEach({ [WORK.profileId]: [report(WORK.profileId, 2, [info('ambient-authority-stripped')])] })
    await mountChanges([WORK])
    await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
    expect(entries().map((e) => e.who)).toEqual(['Work'])
  })

  it('asks each account for its own reports; one that fails leaves the others', async () => {
    mockEach({ [STUDIO.profileId]: [report(STUDIO.profileId, 2, [info('ambient-authority-stripped')])] }, [WORK.profileId])
    await mountChanges([WORK, STUDIO])
    expect([...calls].sort()).toEqual([STUDIO.profileId, WORK.profileId].sort())
    await act(async () => { (find('isolation-info-toggle') as HTMLButtonElement).click() })
    expect(entries().map((e) => e.who)).toEqual(['Studio'])
  })

  it('nothing at all when no account\'s newest launch changed anything; a refusal is the line\'s, not the foot\'s', async () => {
    mockEach({
      [WORK.profileId]: [report(WORK.profileId, 2, [])],
      [STUDIO.profileId]: [report(STUDIO.profileId, 2, [blocked('cli-below-floor')])],
    })
    await mountChanges([WORK, STUDIO])
    expect(find('accounts-isolation-changes')).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('the same accounts in another order ask for nothing again', async () => {
    mockEach({ [WORK.profileId]: [report(WORK.profileId, 2, [info('ambient-authority-stripped')])] })
    await mountChanges([WORK, STUDIO])
    expect(calls).toHaveLength(2)
    await act(async () => { root.render(createElement(AccountIsolationChanges, { accounts: [STUDIO, WORK] })) })
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect(calls).toHaveLength(2)
  })
})
