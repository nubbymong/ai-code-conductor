// @vitest-environment jsdom
/**
 * The detection of a repository takes the session's id beside its folder, from both
 * places that ask (PARI42 pull request 1, #828 and #829): the banner above a session
 * and the repository field of the session's GitHub settings.
 *
 * Main decides whether a session runs on another machine from its OWN records, by that
 * id: the folder alone cannot say whose it is, and a folder of the same name on this
 * computer would be read for a session that runs elsewhere. A call without the id is
 * refused by main, so a caller that forgot it would show no repository at all.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/session-persistence', () => ({ buildSessionState: () => ({}) }))

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: AutoDetectBanner } = await import('../../../src/renderer/components/github/AutoDetectBanner')
const { default: SessionGitHubConfig } = await import('../../../src/renderer/components/session/SessionGitHubConfig')

let container: HTMLDivElement
let root: Root
let repoDetect: ReturnType<typeof vi.fn>

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  repoDetect = vi.fn().mockResolvedValue({ ok: true, slug: 'octocat/hello' })
  ;(globalThis as any).window.electronAPI = { github: { repoDetect } }
  useSessionStore.setState({ sessions: [] })
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

async function flush(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('AutoDetectBanner: the session\'s id goes with the folder', () => {
  it('asks main for the folder AND the session', async () => {
    await act(async () => {
      root.render(<AutoDetectBanner sessionId="sess-1" cwd="F:/repo" onAccept={() => {}} onEdit={() => {}} onDismiss={() => {}} />)
      await flush()
    })
    expect(repoDetect).toHaveBeenCalledTimes(1)
    expect(repoDetect).toHaveBeenCalledWith('F:/repo', 'sess-1')
  })

  it('asks again for another session in the same folder: the id is part of what it detects', async () => {
    const mount = (id: string) => act(async () => {
      root.render(<AutoDetectBanner sessionId={id} cwd="F:/repo" onAccept={() => {}} onEdit={() => {}} onDismiss={() => {}} />)
      await flush()
    })
    await mount('sess-1')
    await mount('sess-2')
    expect(repoDetect.mock.calls).toEqual([['F:/repo', 'sess-1'], ['F:/repo', 'sess-2']])
  })

  it('draws nothing for a session main did not read (notRead): no repository is offered', async () => {
    repoDetect.mockResolvedValue({ ok: true, slug: null, notRead: true })
    await act(async () => {
      root.render(<AutoDetectBanner sessionId="sess-1" cwd="F:/repo" onAccept={() => {}} onEdit={() => {}} onDismiss={() => {}} />)
      await flush()
    })
    expect(container.innerHTML).toBe('')
  })
})

describe('SessionGitHubConfig: the repository field asks with the session\'s id', () => {
  it('asks main for the folder AND the session', async () => {
    await act(async () => {
      root.render(<SessionGitHubConfig sessionId="sess-1" cwd="F:/repo" initial={undefined} />)
      await flush()
    })
    expect(repoDetect).toHaveBeenCalledTimes(1)
    expect(repoDetect).toHaveBeenCalledWith('F:/repo', 'sess-1')
  })

  it('offers no detected repository for a session main did not read', async () => {
    repoDetect.mockResolvedValue({ ok: true, slug: null, notRead: true })
    await act(async () => {
      root.render(<SessionGitHubConfig sessionId="sess-1" cwd="F:/repo" initial={undefined} />)
      await flush()
    })
    expect(container.textContent ?? '').not.toContain('Detected')
  })
})

/**
 * A tab that was just opened on a machine is not yet in main's records: the session file
 * is written about a second later and the helper's record is set only when the terminal
 * has started. The window knows the tab's type from its first draw, so it does not ask
 * about such a tab at all (main's guard stays as it is: it never trusts the window to
 * serve anything, this only holds the question back).
 */
describe('a fresh tab on a machine, not yet known to main, is not asked about', () => {
  const put = (sessionType: 'local' | 'ssh'): void => {
    useSessionStore.setState({ sessions: [{ id: 'sess-1', sessionType, workingDirectory: 'F:/repo' } as never] })
  }

  it('the banner asks nothing and offers nothing, though the folder exists here', async () => {
    put('ssh')
    await act(async () => {
      root.render(<AutoDetectBanner sessionId="sess-1" cwd="F:/repo" onAccept={() => {}} onEdit={() => {}} onDismiss={() => {}} />)
      await flush()
    })
    expect(repoDetect).not.toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('the repository field of the GitHub settings asks nothing and offers no detected repository', async () => {
    put('ssh')
    await act(async () => {
      root.render(<SessionGitHubConfig sessionId="sess-1" cwd="F:/repo" initial={undefined} />)
      await flush()
    })
    expect(repoDetect).not.toHaveBeenCalled()
    expect(container.textContent ?? '').not.toContain('Detected')
  })

  it('a local tab, saved or not, still asks in both places (a control)', async () => {
    put('local')
    await act(async () => {
      root.render(<AutoDetectBanner sessionId="sess-1" cwd="F:/repo" onAccept={() => {}} onEdit={() => {}} onDismiss={() => {}} />)
      await flush()
    })
    expect(repoDetect).toHaveBeenCalledWith('F:/repo', 'sess-1')
    repoDetect.mockClear()
    await act(async () => {
      root.render(<SessionGitHubConfig sessionId="sess-1" cwd="F:/repo" initial={undefined} />)
      await flush()
    })
    expect(repoDetect).toHaveBeenCalledWith('F:/repo', 'sess-1')
  })
})
