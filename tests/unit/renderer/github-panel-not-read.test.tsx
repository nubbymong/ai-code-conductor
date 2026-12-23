// @vitest-environment jsdom
/**
 * The GitHub panel for a session that runs on another machine says Not read (PARI42
 * pull request 1, #828 and #829).
 *
 * Main answers notRead, and reads nothing, for such a session (github-remote-guard.test.ts).
 * The panel then shows Not read in place of the branch in its header, and in the Local
 * Git section, and asks no more: the section arms no poll. A session that runs here is
 * drawn and polled as before.
 *
 * The header and the section share ONE read of main (the panel's, one entry point), so
 * a later reading on the machine itself goes behind the same place.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const githubState: any = {
  panelVisible: true,
  sessionStates: {},
  syncStatus: {},
  repoData: {},
  togglePanel: vi.fn(),
  setPanelWidth: vi.fn(),
  setSectionCollapsed: vi.fn(),
}
const baseSession = { id: 'sess-1', workingDirectory: 'F:/repo', githubIntegration: { enabled: true, repoSlug: 'o/r' } }
const sessionState: { sessions: Array<Record<string, unknown>> } = { sessions: [baseSession] }

vi.mock('../../../src/renderer/stores/githubStore', () => {
  const useGitHubStore: any = (selector: (s: typeof githubState) => unknown) => selector(githubState)
  useGitHubStore.getState = () => githubState
  return { useGitHubStore }
})
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const useSessionStore: any = (selector: (s: typeof sessionState) => unknown) => selector(sessionState)
  useSessionStore.getState = () => sessionState
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))

const stubSection = (testid: string) => ({ default: () => React.createElement('div', { 'data-testid': testid }) })
// Session Context asks main for the session's context when it is mounted, and again every 20
// seconds, as the real section does: the stub asks the same way, so a section that stays
// mounted is a question to main that does not stop.
vi.mock('../../../src/renderer/components/github/sections/SessionContextSection', () => ({
  default: ({ sessionId }: { sessionId: string }) => {
    React.useEffect(() => {
      const ask = (): void => { void (globalThis as any).window.electronAPI.github.getSessionContext(sessionId) }
      ask()
      const t = setInterval(ask, 20_000)
      return () => clearInterval(t)
    }, [sessionId])
    return React.createElement('div', { 'data-testid': 's-context' })
  },
}))
vi.mock('../../../src/renderer/components/github/sections/ActivePRSection', () => stubSection('s-pr'))
vi.mock('../../../src/renderer/components/github/sections/CISection', () => stubSection('s-ci'))
vi.mock('../../../src/renderer/components/github/sections/ReviewsSection', () => stubSection('s-reviews'))
vi.mock('../../../src/renderer/components/github/sections/IssuesSection', () => stubSection('s-issues'))
vi.mock('../../../src/renderer/components/github/sections/NotificationsSection', () => stubSection('s-notifications'))

const { default: GitHubPanel } = await import('../../../src/renderer/components/github/GitHubPanel')
const { default: PanelHeader } = await import('../../../src/renderer/components/github/PanelHeader')

let container: HTMLDivElement
let root: Root
let getLocalGit: ReturnType<typeof vi.fn>
let getSessionContext: ReturnType<typeof vi.fn>

const HERE = { branch: 'feature-x', staged: [], unstaged: [], untracked: [], recentCommits: [], ahead: 0, behind: 0, stashCount: 0 }

beforeEach(() => {
  sessionState.sessions = [baseSession]
  githubState.syncStatus = {}
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  getLocalGit = vi.fn()
  getSessionContext = vi.fn().mockResolvedValue({ ok: true, data: null })
  ;(globalThis as any).window.electronAPI = { github: { getLocalGit, getSessionContext, syncNow: vi.fn() } }
  ;(globalThis as any).window.electronPlatform = 'win32'
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

async function mountPanel(): Promise<void> {
  await act(async () => {
    root.render(<GitHubPanel sessionId="sess-1" />)
    await vi.advanceTimersByTimeAsync(0)
  })
}
const advance = (ms: number): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const notReadInHeader = (): HTMLElement | null => container.querySelector('[data-testid="gh-header-not-read"]')
const localGitSection = (): HTMLElement | null => container.querySelector('section[data-section-id="localGit"]')

describe('the header: Not read in place of the branch', () => {
  const props = { syncState: 'idle' as const, onRefresh: () => {} }
  const mount = (p: object) => act(() => { root.render(<PanelHeader {...props} {...p} />) })

  it('says Not read when main did not read the session', () => {
    mount({ notRead: true })
    expect(notReadInHeader()?.textContent).toBe('Not read')
  })

  it('shows the branch, and no Not read, for a session that is read', () => {
    mount({ branch: 'feature-x' })
    expect(container.textContent).toContain('feature-x')
    expect(notReadInHeader()).toBeNull()
  })

  it('shows neither when there is no branch and nothing was refused', () => {
    mount({})
    expect(notReadInHeader()).toBeNull()
  })

  it('never shows a branch beside Not read: the branch of a session that was not read is not drawn', () => {
    mount({ notRead: true, branch: 'main' })
    expect(notReadInHeader()).not.toBeNull()
    expect(container.textContent).not.toContain('main')
  })
})

describe('the panel for a session that runs on another machine', () => {
  it('says Not read in the header and in the Local Git section', async () => {
    getLocalGit.mockResolvedValue({ ok: true, state: null, notRead: true })
    await mountPanel()
    expect(getLocalGit).toHaveBeenCalledWith('F:/repo', 'sess-1')
    expect(notReadInHeader()?.textContent).toBe('Not read')
    expect(localGitSection()?.textContent).toContain('Not read')
  })

  it('arms no poll: main is asked once, and not again however long the panel stays open', async () => {
    getLocalGit.mockResolvedValue({ ok: true, state: null, notRead: true })
    await mountPanel()
    await advance(10 * 60_000)
    expect(getLocalGit).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount(), 'no timer of the section is left').toBe(0)
  })

  it('stops asking when a later answer says the session now runs elsewhere', async () => {
    getLocalGit.mockResolvedValueOnce({ ok: true, state: HERE })
    getLocalGit.mockResolvedValue({ ok: true, state: null, notRead: true })
    await mountPanel()
    expect(notReadInHeader()).toBeNull()
    await advance(15_000)
    expect(notReadInHeader()?.textContent).toBe('Not read')
    await advance(10 * 60_000)
    expect(getLocalGit).toHaveBeenCalledTimes(2)
  })
})

describe('the panel for a session that runs here (a control)', () => {
  it('draws its local changes, with no Not read, and polls every 15 seconds as before', async () => {
    getLocalGit.mockResolvedValue({ ok: true, state: HERE })
    await mountPanel()
    expect(notReadInHeader()).toBeNull()
    expect(localGitSection()?.textContent).toContain('feature-x')
    expect(localGitSection()?.textContent).not.toContain('Not read')
    await advance(15_000)
    await advance(15_000)
    expect(getLocalGit.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(getLocalGit).toHaveBeenLastCalledWith('F:/repo', 'sess-1')
  })

  it('a poll that fails keeps the state it had and goes on polling', async () => {
    getLocalGit.mockResolvedValueOnce({ ok: true, state: HERE })
    getLocalGit.mockRejectedValueOnce(new Error('transient'))
    getLocalGit.mockResolvedValue({ ok: true, state: HERE })
    await mountPanel()
    await advance(15_000)
    expect(localGitSection()?.textContent).toContain('feature-x')
    await advance(15_000)
    expect(getLocalGit.mock.calls.length).toBeGreaterThanOrEqual(3)
  })
})

describe('a fresh tab on a machine, not yet known to main (its session file is written about a second after it opens)', () => {
  beforeEach(() => {
    sessionState.sessions = [{ ...baseSession, sessionType: 'ssh' }]
  })

  it('says Not read from its first draw and asks main nothing, though main would have read a folder of that name here', async () => {
    // What main answers for an id it does not know: it runs here, so the folder is read.
    getLocalGit.mockResolvedValue({ ok: true, state: HERE })
    await mountPanel()
    expect(getLocalGit).not.toHaveBeenCalled()
    expect(notReadInHeader()?.textContent).toBe('Not read')
    expect(localGitSection()?.textContent).toContain('Not read')
    expect(container.textContent).not.toContain('feature-x')
  })

  it('arms no poll however long the panel stays open', async () => {
    getLocalGit.mockResolvedValue({ ok: true, state: HERE })
    await mountPanel()
    await advance(10 * 60_000)
    expect(getLocalGit).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

/**
 * The panel's data is kept by repository, not by session: a session on this computer that
 * syncs the same repository fills the pull request, the checks, the reviews, the issues and
 * the sync state of that repository. A session that is not read must not draw them as its
 * own: they are another session's, for another branch.
 */
describe('a session that is not read draws nothing of what another session synced for the same repository', () => {
  const SECTIONS = [['sessionContext', 's-context'], ['activePR', 's-pr'], ['ci', 's-ci'], ['reviews', 's-reviews'], ['issues', 's-issues']] as const
  const sectionText = (id: string): string => container.querySelector(`section[data-section-id="${id}"]`)?.textContent ?? ''

  // asks: how often Session Context asks main for the context of this session. A tab whose own
  // type says it runs on a machine is known to be Not read from its first draw, so the section
  // is never mounted. For a session that main answered notRead for, the first draw is made
  // before main has answered, so the section asks that once and goes at the answer.
  describe.each([
    ['its own type says it runs on a machine (a fresh tab)', () => { sessionState.sessions = [{ ...baseSession, sessionType: 'ssh' }] }, 0],
    ['main answered notRead for it (the helper holds its tab)', () => { getLocalGit.mockResolvedValue({ ok: true, state: null, notRead: true }) }, 1],
  ] as const)('%s', (_label, setUp, asks) => {
    beforeEach(() => {
      setUp()
      githubState.syncStatus = { 'o/r': { state: 'synced', at: Date.now() - 5 * 60_000 } }
    })

    it.each(SECTIONS)('the %s section says Not read, and the section that draws the repository is not mounted', async (id, testid) => {
      await mountPanel()
      expect(container.querySelector(`[data-testid="${testid}"]`), `${testid} is not mounted`).toBeNull()
      expect(sectionText(id)).toContain('Not read')
    })

    it('Session Context asks main for nothing more however long the panel stays open (each ask loads the saved sessions)', async () => {
      await mountPanel()
      await advance(10 * 60_000)
      expect(getSessionContext).toHaveBeenCalledTimes(asks)
    })

    it('the header shows no sync of the repository, which is another session\'s', async () => {
      await mountPanel()
      expect(container.textContent).not.toMatch(/synced/)
      expect(container.textContent).toContain('idle')
    })
  })

  it('a session that is read draws its sections and its sync as before (a control)', async () => {
    getLocalGit.mockResolvedValue({ ok: true, state: HERE })
    githubState.syncStatus = { 'o/r': { state: 'synced', at: Date.now() - 5 * 60_000 } }
    await mountPanel()
    for (const [, testid] of SECTIONS) expect(container.querySelector(`[data-testid="${testid}"]`)).not.toBeNull()
    expect(container.textContent).toMatch(/synced/)
  })
})
