// @vitest-environment jsdom
/**
 * 2.1.3-beta.35 (planning #579, review round 2): a local Claude Code start
 * whose token files could not be made started without the app's hooks and
 * tools, and main says so in the start's answer (`withoutAppTools`). The tab
 * says it in its toast as one state and one action (#565: no sentence):
 * Started without app tools, Restart, the tab's own Restart of its session.
 * Never in the log alone (the owner's rule for a fallback).
 *
 * Mutations to prove this can fail: TerminalView not raising it from the
 * start's answer; the toast with no Restart; Restart not restarting the tab.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const restart = vi.hoisted(() => ({ session: vi.fn((..._a: unknown[]) => true) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  restartSessionNow: restart.session,
  restartPartnerNow: vi.fn(),
  useRestartSession: () => ({ restart: vi.fn() }),
}))

const { sayStartedWithoutAppTools, startedWithoutAppTools, STARTED_WITHOUT_APP_TOOLS_WORDS, STARTED_WITHOUT_APP_TOOLS_ORIGIN } = await import('../../../src/renderer/utils/startedWithoutAppTools')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

const TAB = { id: 'tab-1', createdAt: 1, sessionType: 'local', provider: 'claude' } as never
const toastOf = (id = 'tab-1') => usePasteHintStore.getState().notices[id]

beforeEach(() => {
  restart.session.mockClear()
  usePasteHintStore.setState({ notices: {}, hints: {}, held: {}, queued: {} } as never)
  useSessionStore.setState({ sessions: [TAB] } as never)
})

describe('a start that went without the app\'s hooks and tools: its tab\'s toast', () => {
  it('reads main\'s answer: only a start that started something and says so', () => {
    expect(startedWithoutAppTools({ started: true, withoutAppTools: true })).toBe(true)
    expect(startedWithoutAppTools({ started: true, extraArgsLeftOut: 'x', withoutAppTools: true })).toBe(true)
    expect(startedWithoutAppTools({ started: true })).toBe(false)
    expect(startedWithoutAppTools({ started: false, withoutAppTools: true })).toBe(false)
    expect(startedWithoutAppTools(undefined)).toBe(false)
    expect(startedWithoutAppTools('withoutAppTools')).toBe(false)
  })

  it('says Started without app tools, with Restart, the tab\'s own Restart of its session; one state, no sentence', () => {
    expect(sayStartedWithoutAppTools('tab-1')).toBe(true)
    const n = toastOf()
    expect(n).toMatchObject({ text: 'Started without app tools', tone: 'error', origin: STARTED_WITHOUT_APP_TOOLS_ORIGIN, untilSeen: true, queue: true })
    expect(n.action?.label).toBe('Restart')
    expect(n.run, 'raised with the tab\'s run: its Restart resolves it').toBe('1/0/0')
    n.action!.run()
    expect(restart.session).toHaveBeenCalledWith(expect.objectContaining({ id: 'tab-1' }), undefined, { keepPartner: true })
    for (const w of Object.values(STARTED_WITHOUT_APP_TOOLS_WORDS)) {
      expect(w, 'no sentence').not.toMatch(/[.:;!?]/)
      expect(w.split(' ').length, w).toBeLessThanOrEqual(4)
    }
    expect(STARTED_WITHOUT_APP_TOOLS_WORDS.restart.split(' '), 'a one-word action').toHaveLength(1)
  })

  it('a tab no longer open is told nothing', () => {
    expect(sayStartedWithoutAppTools('gone')).toBe(false)
    expect(toastOf('gone')).toBeUndefined()
  })

  it('TerminalView raises it from the start\'s answer, beside the start\'s other notes', () => {
    const view = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/TerminalView.tsx'), 'utf8')
    expect(view).toMatch(/if \(!nothingStarted && startedWithoutAppTools\(result\)\) sayStartedWithoutAppTools\(sessionId\)/)
    expect(view.indexOf('sayStartedWithoutAppTools(sessionId)'), 'after the arguments left out').toBeGreaterThan(view.indexOf('if (leftOut) sayStartNote(sessionId, leftOut)'))
  })
})
