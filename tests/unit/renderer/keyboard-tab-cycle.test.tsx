// @vitest-environment jsdom
/**
 * Ctrl+Tab / Ctrl+Shift+Tab / Ctrl+1-9 cycle the WHOLE main strip — session
 * tabs AND the page tabs (a pinned page, the page tab) — in the order the
 * TabBar draws them: sessions first, then the pinned pages, then the page tab
 * (tabs() of page-tabs.ts). Proves the unified-tab navigation, not
 * sessions-only cycling. Ctrl+W closes the page on screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { ViewType } from '../../../src/renderer/types/views'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Onboarding gate: keep it not-due so the shortcut handler doesn't early-return.
vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
// A session tab's Ctrl+W asks to close it (the End-vs-Leave-running choice); only that it asked is read here.
const { requestCloseSession } = vi.hoisted(() => ({ requestCloseSession: vi.fn() }))
vi.mock('../../../src/renderer/stores/sshCloseStore', () => ({ requestCloseSession }))
// Alt+V path pulls image transfer; unused here, mock so imports stay light.

const { useKeyboardShortcuts } = await import('../../../src/renderer/hooks/useKeyboardShortcuts')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePaneOcclusionStore } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { DEFAULT_SHORTCUTS } = await import('../../../src/renderer/utils/shortcuts')
const { markResumeWindowUp } = await import('../../../src/renderer/lib/resume-window-up')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function makeSession(id: string): Session {
  return { id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' } as Session
}

// Host renders the hook and exposes the active tab (view + active session) so
// the test can read where each keystroke landed. setView actually updates state
// so the next keystroke sees the new view (the effect rebinds on view change).
let currentView: ViewType = 'sessions'
const closePageTab = vi.fn()
function Host({ openPageTabs }: { openPageTabs: ViewType[] }) {
  const [view, setView] = useState<ViewType>('sessions')
  currentView = view
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  useKeyboardShortcuts(activeSessionId, () => {}, setView, view, openPageTabs as never, closePageTab)
  return null
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  currentView = 'sessions'
  closePageTab.mockClear()
  useSessionStore.setState({ sessions: [makeSession('s1'), makeSession('s2')], activeSessionId: 's1', renamingSessionId: null })
  useSettingsStore.setState({ settings: { keyboardShortcuts: DEFAULT_SHORTCUTS } as any })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // A pinned page and the page tab.
  act(() => { root.render(<Host openPageTabs={['insights', 'tokenomics']} />) })
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

function press(key: string, mods: { ctrl?: boolean; shift?: boolean } = {}) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: mods.ctrl ?? true, shiftKey: mods.shift ?? false, bubbles: true }))
  })
}
const activeTab = () => (currentView === 'sessions' ? `session:${useSessionStore.getState().activeSessionId}` : `page:${currentView}`)

// 2.1.3-beta.43 (WAIT42 PR 8, #825): the window covers the shell, so what is under it is left alone.
describe('under the Resume sessions window', () => {
  it('no shortcut acts: not a tab switch, not Ctrl+W; with the window gone they act again', () => {
    requestCloseSession.mockClear()
    const gone = markResumeWindowUp()
    press('Tab')
    press('3')
    press('w')
    expect(activeTab()).toBe('session:s1')
    expect(requestCloseSession).not.toHaveBeenCalled()
    gone()
    press('Tab')
    expect(activeTab()).toBe('session:s2')
  })
})

describe('unified tab keyboard cycling', () => {
  it('Ctrl+Tab cycles sessions, then the pinned page, then the page tab, and wraps', () => {
    expect(activeTab()).toBe('session:s1')
    press('Tab')
    expect(activeTab()).toBe('session:s2')
    press('Tab')
    expect(activeTab()).toBe('page:insights')
    press('Tab')
    expect(activeTab()).toBe('page:tokenomics')
    press('Tab')
    expect(activeTab()).toBe('session:s1') // wrapped past the page tab
  })

  it('Ctrl+Shift+Tab cycles backwards into the page tab', () => {
    expect(activeTab()).toBe('session:s1')
    press('Tab', { ctrl: true, shift: true })
    expect(activeTab()).toBe('page:tokenomics') // one step back from the first tab
  })

  it('Ctrl+3 jumps to the third tab (the pinned page), Ctrl+4 to the fourth (the page tab)', () => {
    press('3')
    expect(activeTab()).toBe('page:insights')
    press('4')
    expect(activeTab()).toBe('page:tokenomics')
  })

  it('Ctrl+W on the page tab closes that page, and on a session tab closes no page', () => {
    press('w')
    expect(closePageTab).not.toHaveBeenCalled()
    expect(requestCloseSession).toHaveBeenCalledWith('s1')
    press('4')
    expect(activeTab()).toBe('page:tokenomics')
    press('w')
    expect(closePageTab).toHaveBeenCalledTimes(1)
    expect(closePageTab).toHaveBeenCalledWith('tokenomics')
    // On a pinned page it closes that one.
    press('3')
    press('w')
    expect(closePageTab).toHaveBeenLastCalledWith('insights')
  })
})

// The chords are never held back by an overlay. A page that is hidden takes what
// it drew on the body with it (PortalOnScreen's PageLayer, stores/
// paneOcclusionStore.ts; page-host-layers.test.tsx), so no dialog is left on
// screen hearing nothing, and Ctrl+Tab and Ctrl+1-9 work under every other
// overlay as they always did: an in-page drawer, the expanded walkthrough, a
// session's dialog.
describe('the tab chords while an overlay holds the count', () => {
  it('Ctrl+Tab, Ctrl+Shift+Tab and Ctrl+2 change the tab', () => {
    const release = usePaneOcclusionStore.getState().acquireOverlay()
    const chord = (key: string, shiftKey = false) => {
      const ev = new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey, bubbles: true, cancelable: true })
      act(() => { window.dispatchEvent(ev) })
      return ev.defaultPrevented
    }
    try {
      expect(activeTab()).toBe('session:s1')
      expect(chord('Tab')).toBe(true)
      expect(activeTab()).toBe('session:s2')
      expect(chord('Tab', true)).toBe(true)
      expect(activeTab()).toBe('session:s1')
      expect(chord('2')).toBe(true)
      expect(activeTab()).toBe('session:s2')
    } finally {
      release()
    }
  })
})
