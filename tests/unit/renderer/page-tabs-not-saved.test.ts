// @vitest-environment jsdom
/**
 * The page tab and its pins are not saved (2.1.3-beta.40, One page tab, PR 2).
 *
 * A restart opens with no page tab and no pin, exactly as every start did before
 * (the page tabs live in App's memory only), so nothing a user saved needs
 * moving: there are no earlier several-page tabs to place, and pins did not
 * exist. This is the guard that makes a later wish to save pages a deliberate
 * change with its own migration: the saved session state carries no page, the
 * settings hold no open or pinned page, and the model file writes to no store
 * and no file.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useSessionStore, type Session } from '../../../src/renderer/stores/sessionStore'
import { buildSessionState } from '../../../src/renderer/session-persistence'
import { DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { NO_PAGE_TABS, pageTabsReducer } from '../../../src/renderer/page-tabs'

const session = (id: string): Session => ({
  id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude',
} as Session)

/** A key that would hold a page tab or a pinned page (the config panel's own pin is another thing). */
const PAGE_KEY = /pageTab|pinnedPage|pinnedView|openPage|openView|activeView|^view$/i

describe('page tabs are not saved', () => {
  beforeEach(() => {
    useSessionStore.setState({ sessions: [session('s1'), session('s2')], activeSessionId: 's1', isRestoring: false })
  })

  it("buildSessionState's output carries no page field, with pages open and pinned", () => {
    // The tabs open in App when the state is built: a pinned page and a page tab.
    const open = [{ type: 'open', page: 'tokenomics' }, { type: 'pin', page: 'tokenomics' }, { type: 'open', page: 'logs' }] as const
    const pages = open.reduce(pageTabsReducer, NO_PAGE_TABS)
    expect(pages).toEqual({ page: 'logs', pinned: ['tokenomics'] })

    const saved = buildSessionState()
    expect(Object.keys(saved).filter((k) => PAGE_KEY.test(k))).toEqual([])
    // And nowhere in what is written: no page name, no pin.
    const text = JSON.stringify(saved)
    expect(text).not.toMatch(/tokenomics|"logs"|pinned/i)
  })

  it('the settings hold no open or pinned page', () => {
    expect(Object.keys(DEFAULT_SETTINGS).filter((k) => PAGE_KEY.test(k))).toEqual([])
  })

  it('the model writes nothing: it imports no store, no bridge and no file', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/page-tabs.ts'), 'utf8')
    expect(src).not.toMatch(/from '\.\/stores\/|electronAPI|localStorage|sessionStorage|node:fs/)
  })
})
