// @vitest-environment jsdom
/**
 * UAT R2 Task B: when the GitHub panel is minimised (either because the
 * session has no integration configured, or the user has collapsed it via
 * Ctrl+/), it must NOT render a thin vertical rail. It drew a floating logo
 * button (FAB) over the terminal's top-right corner instead.
 *
 * 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 24, and the
 * approved mockup v8): GitHub is never a round button over the terminal's
 * corner. The tab header's GitHub group shows and hides the panel, and opens
 * Configure for a session that is not connected (session-header.test.tsx);
 * the panel itself draws nothing until it is connected and shown, and Ctrl+/
 * still toggles it.
 *
 * Uses React.createElement (not JSX) so the file stays a *.test.ts under the
 * vitest include glob.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const togglePanel = vi.fn()

let githubState: any = {
  panelVisible: true,
  sessionStates: {},
  syncStatus: {},
  repoData: {},
  togglePanel,
  setPanelWidth: vi.fn(),
}

let sessionState: { sessions: any[] } = { sessions: [] }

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

vi.mock('../../../src/renderer/stores/tipsStore', () => ({
  trackUsage: vi.fn(),
}))

vi.mock('../../../src/renderer/hooks/useFocusTrap', () => ({
  useFocusTrap: () => {},
}))

// Section components + the setup config form pull in heavy deps; stub them so
// the panel renders in isolation. The collapsed states never mount the
// sections, but the expanded branch references them.
vi.mock('../../../src/renderer/components/session/SessionGitHubConfig', () => ({
  default: () => React.createElement('div', { 'data-testid': 'gh-config' }),
}))

const stubSection = (testid: string) => ({ default: () => React.createElement('div', { 'data-testid': testid }) })
vi.mock('../../../src/renderer/components/github/sections/SessionContextSection', () => stubSection('s-context'))
vi.mock('../../../src/renderer/components/github/sections/ActivePRSection', () => stubSection('s-pr'))
vi.mock('../../../src/renderer/components/github/sections/CISection', () => stubSection('s-ci'))
vi.mock('../../../src/renderer/components/github/sections/ReviewsSection', () => stubSection('s-reviews'))
vi.mock('../../../src/renderer/components/github/sections/IssuesSection', () => stubSection('s-issues'))
vi.mock('../../../src/renderer/components/github/sections/LocalGitSection', () => stubSection('s-localgit'))
vi.mock('../../../src/renderer/components/github/sections/NotificationsSection', () => stubSection('s-notifications'))

const { default: GitHubPanel } = await import('../../../src/renderer/components/github/GitHubPanel')

let container: HTMLDivElement
let root: Root

const SESSION_ID = 'sess-1'

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  togglePanel.mockReset()
  ;(globalThis as any).window.electronPlatform = 'win32'
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function render(): void {
  act(() => {
    root.render(React.createElement(GitHubPanel, { sessionId: SESSION_ID }))
  })
}

function fabButton(): HTMLButtonElement | null {
  return container.querySelector('button[data-testid="gh-fab"]') as HTMLButtonElement | null
}

describe('GitHubPanel: no floating button, no rail (lane V3)', () => {
  it('integration NOT configured: draws nothing at all, no FAB and no rail', () => {
    sessionState = { sessions: [{ id: SESSION_ID, githubIntegration: { enabled: false } }] }
    githubState = { ...githubState, panelVisible: true }
    render()

    expect(container.querySelector('aside')).toBeNull()
    expect(fabButton()).toBeNull()
    expect(container.querySelector('button')).toBeNull()
    expect(container.innerHTML).toBe('')
  })

  it('integration configured but collapsed: draws nothing at all', () => {
    sessionState = { sessions: [{ id: SESSION_ID, githubIntegration: { enabled: true, repoSlug: 'o/r' } }] }
    githubState = { ...githubState, panelVisible: false }
    render()

    expect(container.querySelector('aside')).toBeNull()
    expect(fabButton()).toBeNull()
    expect(container.innerHTML).toBe('')
  })

  it('Ctrl+/ still toggles the panel, from anywhere, connected or not', () => {
    sessionState = { sessions: [{ id: SESSION_ID, githubIntegration: { enabled: true, repoSlug: 'o/r' } }] }
    githubState = { ...githubState, panelVisible: false }
    render()

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true })) })
    expect(togglePanel).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('integration configured AND visible: renders the full panel aside, no FAB', () => {
    sessionState = { sessions: [{ id: SESSION_ID, githubIntegration: { enabled: true, repoSlug: 'o/r' } }] }
    githubState = { ...githubState, panelVisible: true }
    render()

    expect(container.querySelector('aside[aria-label="GitHub panel"]')).not.toBeNull()
    expect(fabButton()).toBeNull()
  })
})
