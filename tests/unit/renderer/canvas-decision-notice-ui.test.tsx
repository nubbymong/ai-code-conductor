// @vitest-environment jsdom
//
// 2.1.3-beta.31 (RC2; plan section 3.4, lane L7): the visible
// failure on the session's tab and on the Agent Canvas front page, and
// Resume's warning. A decision main's record lists as not reached is shown
// with the line and why, Send again (an ENDED one too) and Copy; Dismiss is
// offered only once the line is copied, and asks main to remove it. The tab
// wears a mark while any is listed. Resume, while this tab has a canvas in
// flight or a decision not reached, warns once that the conversation here
// does not know the picked canvas's plan, and runs only on "Resume anyway".
// Fix round 1 (review MAJOR 1): a decision on its way is shown too, with why it
// waits (gateway-off's words, S25); one offered has Copy and no Send again;
// the tab's mark is in the danger colour only when one did not get through;
// a Dismiss main refuses (one on its way it could not claim) says so.
// A closed tab (fix round 1, review MAJOR 3): its ENDED decision shows on the
// front page of the project's other tabs with Copy, and Dismiss after Copy by
// that tab's session id; no Send again; a session with a tab here is not
// shown as closed. Recheck MINOR 2: main lists a closed tab's decision only
// once its run is gone, after the close's push; the front page reads on every
// mount, and a push for a session with no tab here reads once more
// CLOSED_REREAD_MS later. Mutants: the late read dropped; the mount read gated
// on a first read again. Lane L12a: a front page already open reads again at
// about 2 s, 5 s and 15 s after the push, and stops once it lists the
// decision or the session's own read lists no ENDED one. Mutants: one late
// read only; no stop on the own read; no stop once listed; a failed own read
// taken as none left; a later push that does not set the times.
// Resume from the canvas button's queue popover (fix round 1, review MAJOR 4)
// warns the same way, read at click time.
// Mutants this must catch: Send again missing for an ENDED decision; Dismiss
// offered before Copy, or not calling main's remove; the front page without
// the notice; the tab without the mark; Resume running at once with a canvas
// in flight; Send again offered for one offered; the mark red for a decision
// merely on its way; a refused Dismiss that says nothing.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useCanvasStore } from '../../../src/renderer/stores/canvasStore'
import { useCanvasReviewStore } from '../../../src/renderer/stores/canvasReviewStore'
import { useCanvasTotalsStore } from '../../../src/renderer/stores/canvasTotalsStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { _resetCanvasDecisionNoticesForTest, CLOSED_REREAD_MS, useCanvasDecisionNoticeStore } from '../../../src/renderer/stores/canvasDecisionNoticeStore'
import type { CanvasLibraryRow, ResumableRow } from '../../../src/shared/canvas'
import { totalsFrom } from '../../helpers/canvas-totals-stand-in'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ExcalidrawPane', () => ({ default: () => <div data-testid="sketchpad" /> }))
vi.mock('../../../src/renderer/components/CanvasExplainedPage', () => ({ default: () => <div data-testid="explained-page" /> }))
vi.mock('../../../src/renderer/components/CanvasLibrary', () => ({ CanvasLibrary: () => <div data-testid="library" /> }))
// The tab bar's own collaborators, as its rename test mocks them.
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: CanvasEmptyState } = await import('../../../src/renderer/components/CanvasEmptyState')
const { CanvasDecisionTabMark } = await import('../../../src/renderer/components/CanvasDecisionNotices')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { default: CanvasQueuePopover } = await import('../../../src/renderer/components/CanvasQueuePopover')

const SID = 'session-1'
const CANVAS = '0123456789abcdef01234567'
const LINE = `Approved v3 · canvas ${CANVAS}`
const KEY = `${CANVAS}:v3:approved`

const noticesMock = vi.fn(async (_a: { sessionId: string }) => [] as unknown)
const sendAgainMock = vi.fn(async (_a: { sessionId: string; key: string }) => ({ sent: true }))
const dismissDecisionMock = vi.fn(async (_a: { sessionId: string; key: string }) => ({ dismissed: true }))
const closedMock = vi.fn(async (_a: { sessionId: string }) => [] as unknown)
let pushed: ((e: { sessionId: string }) => void) | null = null
const libraryListMock = vi.fn(async () => ({ rows: [] as CanvasLibraryRow[], truncated: false }))
const listResumablesMock = vi.fn(async () => [] as ResumableRow[])
const resumeMock = vi.fn(async () => ({ ok: true }) as { ok: boolean; reason?: string })
const writeText = vi.fn(async (_t: string) => {})

;(globalThis as any).window.electronAPI = {
  ...((globalThis as any).window?.electronAPI ?? {}),
  canvas: {
    libraryList: libraryListMock,
    listResumables: listResumablesMock,
    resume: resumeMock,
    dismiss: vi.fn(async () => ({ ok: true })),
    reclaim: vi.fn(async () => ({ ok: true, state: null })),
    listAll: vi.fn(async () => []),
    totals: totalsFrom(undefined, listResumablesMock),
    getState: vi.fn(async () => null),
    completeReopen: vi.fn(async () => ({ ok: true })),
    decisionNotices: noticesMock,
    decisionSendAgain: sendAgainMock,
    decisionDismiss: dismissDecisionMock,
    closedDecisionNotices: closedMock,
    onDecisionNoticesChanged: (cb: (e: { sessionId: string }) => void) => { pushed = cb; return () => {} },
  },
}
Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText }, configurable: true })

const ended = { key: KEY, line: LINE, reason: 'session-gone', ended: true, canvasId: CANVAS }

let container: HTMLDivElement
let root: Root
// A menu is drawn on the page (the one menu part), not in its trigger's box.
const testid = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve() })
}
async function show(node: React.ReactElement): Promise<void> {
  await act(async () => { root.render(node) })
  await settle()
}
async function click(el: Element | null): Promise<void> {
  expect(el, 'expected element to click').toBeTruthy()
  await act(async () => { el!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await settle()
}

let nowSpy: ReturnType<typeof vi.spyOn> | null = null
function passGuard(): void {
  const later = Date.now() + 60_000
  nowSpy?.mockRestore()
  nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => later)
}

beforeEach(() => {
  _resetCanvasDecisionNoticesForTest()
  pushed = null
  for (const m of [noticesMock, sendAgainMock, dismissDecisionMock, closedMock, libraryListMock, listResumablesMock, resumeMock, writeText]) m.mockClear()
  noticesMock.mockResolvedValue([])
  closedMock.mockResolvedValue([])
  libraryListMock.mockResolvedValue({ rows: [], truncated: false })
  listResumablesMock.mockResolvedValue([])
  useCanvasStore.getState().reset()
  useCanvasReviewStore.getState().reset()
  useCanvasTotalsStore.getState().reset()
  useSessionStore.setState({ sessions: [] as never })
  document.body.innerHTML = ''
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  nowSpy?.mockRestore()
  nowSpy = null
  act(() => root.unmount())
})

describe('the notice on the Agent Canvas front page', () => {
  it('an ENDED decision: its line and why, with Send again and Copy, and no Dismiss before Copy', async () => {
    noticesMock.mockResolvedValue([ended])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(noticesMock).toHaveBeenCalledWith({ sessionId: SID })
    const text = testid('canvas-decision-notice-text')!.textContent ?? ''
    expect(text).toContain(`The agent has not got "${LINE}": the session ended, or was restarted, before it got there.`)
    expect(text).toContain('Send again gives it to the session running in this tab now')
    expect(testid('canvas-decision-notice-send-again')).toBeTruthy()
    expect(testid('canvas-decision-notice-copy')).toBeTruthy()
    expect(testid('canvas-decision-notice-dismiss')).toBeNull()
  })

  it('Send again asks main for that decision, by its key, and says it was sent', async () => {
    noticesMock.mockResolvedValue([ended])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-decision-notice-send-again'))
    expect(sendAgainMock).toHaveBeenCalledWith({ sessionId: SID, key: KEY })
    expect(testid('canvas-decision-notice-sent')).toBeTruthy()
  })

  it('Copy puts the line on the clipboard; then Dismiss asks main to remove it, and the push clears the notice', async () => {
    noticesMock.mockResolvedValue([ended])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-decision-notice-copy'))
    expect(writeText).toHaveBeenCalledWith(LINE)
    await click(testid('canvas-decision-notice-dismiss'))
    expect(dismissDecisionMock).toHaveBeenCalledWith({ sessionId: SID, key: KEY })
    noticesMock.mockResolvedValue([])
    await act(async () => { pushed!({ sessionId: SID }) })
    await settle()
    expect(testid('canvas-decision-notice')).toBeNull()
  })

  it('one on its way: its route\'s words (the gateway off at the start, S25), Send again and Copy', async () => {
    noticesMock.mockResolvedValue([{ key: KEY, line: LINE, reason: 'gateway-off', ended: false, canvasId: CANVAS }])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    const text = testid('canvas-decision-notice-text')!.textContent ?? ''
    expect(text).toContain(`The agent has not got "${LINE}" yet: the app's hooks gateway was off when this tab started`)
    expect(text).toContain('turn the hooks gateway on and restart the tab')
    expect(testid('canvas-decision-notice')!.getAttribute('data-failed')).toBeNull()
    expect(testid('canvas-decision-notice-send-again')).toBeTruthy()
    expect(testid('canvas-decision-notice-copy')).toBeTruthy()
  })

  it('one offered (a reply that carries it is open): on its way, Copy, and no Send again', async () => {
    noticesMock.mockResolvedValue([{ key: KEY, line: LINE, ended: false, offered: true, canvasId: CANVAS }])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(testid('canvas-decision-notice-text')!.textContent).toContain('it is on its way: a reply that carries it to the agent is open now.')
    expect(testid('canvas-decision-notice-send-again')).toBeNull()
    expect(testid('canvas-decision-notice-copy')).toBeTruthy()
  })

  it('a Dismiss main refuses (one on its way it could not claim) stays, and says so', async () => {
    noticesMock.mockResolvedValue([{ key: KEY, line: LINE, ended: false, withHolder: true, canvasId: CANVAS }])
    dismissDecisionMock.mockResolvedValueOnce({ dismissed: false })
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-decision-notice-copy'))
    await click(testid('canvas-decision-notice-dismiss'))
    expect(dismissDecisionMock).toHaveBeenCalledWith({ sessionId: SID, key: KEY })
    expect(testid('canvas-decision-notice-kept')!.textContent).toContain('It could not be dismissed now')
  })

  it('nothing listed: no notice', async () => {
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(testid('canvas-decision-notices')).toBeNull()
  })
})

describe("a closed tab's decision on the front page", () => {
  const closed = { ...ended, sessionId: 'closed-session' }
  /** The closed session's own read (canvas:decisionNotices) lists its ENDED
   *  decision, as main's record does until the decision is dismissed. */
  const ownReadListsEnded = () => noticesMock.mockImplementation(async (a: { sessionId: string }) => (a.sessionId === 'closed-session' ? [ended] : []))

  it("its line and why, Copy, then Dismiss by the closed tab's session id; never Send again", async () => {
    closedMock.mockResolvedValue([closed])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(closedMock).toHaveBeenCalledWith({ sessionId: SID })
    expect(testid('canvas-closed-decision-notice-text')!.textContent).toContain(`A closed tab's agent did not get "${LINE}": its tab was closed before it got there.`)
    const row = testid('canvas-closed-decision-notice')!
    expect(row.querySelector('[data-testid="canvas-decision-notice-send-again"]')).toBeNull()
    expect(testid('canvas-closed-decision-notice-dismiss')).toBeNull()
    await click(testid('canvas-closed-decision-notice-copy'))
    expect(writeText).toHaveBeenCalledWith(LINE)
    await click(testid('canvas-closed-decision-notice-dismiss'))
    expect(dismissDecisionMock).toHaveBeenCalledWith({ sessionId: 'closed-session', key: KEY })
    // The push for that session (no tab here) reads the closed list again.
    closedMock.mockResolvedValue([])
    await act(async () => { pushed!({ sessionId: 'closed-session' }) })
    await settle()
    expect(testid('canvas-closed-decision-notice')).toBeNull()
  })

  it('a session with a tab here is not shown as closed', async () => {
    useSessionStore.setState({ sessions: [{ id: 'closed-session', label: 'Docs', workingDirectory: '/y', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' }] as never })
    closedMock.mockResolvedValue([closed])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(closedMock).toHaveBeenCalled()
    expect(testid('canvas-closed-decision-notice')).toBeNull()
  })

  // Recheck MINOR 2: a close pushes before the run's exit marks the session
  // gone in main, so main still answers it as running at the push.
  it('a push while the closed session still runs in main: the read at the push lists nothing, the read CLOSED_REREAD_MS later lists it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      // Lane L12a: the closed session's own read lists its ENDED decision, as
      // main's record does (it lists ENDED ones too), so it is waited for.
      ownReadListsEnded()
      closedMock.mockResolvedValue([])
      await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
      const atMount = closedMock.mock.calls.length
      expect(atMount, 'the front page read once').toBeGreaterThan(0)
      // The close's push: main answers the session as still running.
      await act(async () => { pushed!({ sessionId: 'closed-session' }) })
      await settle()
      expect(closedMock).toHaveBeenCalledTimes(atMount + 1)
      expect(testid('canvas-closed-decision-notice')).toBeNull()
      // The run's exit has marked it gone: the read after the wait lists it.
      closedMock.mockResolvedValue([closed])
      await act(async () => { await vi.advanceTimersByTimeAsync(CLOSED_REREAD_MS) })
      await settle()
      expect(closedMock).toHaveBeenCalledTimes(atMount + 2)
      expect(testid('canvas-closed-decision-notice-text')!.textContent).toContain(`A closed tab's agent did not get "${LINE}": its tab was closed before it got there.`)
    } finally {
      vi.useRealTimers()
    }
  })

  // Lane L12a (L7's fix round 2 left this): a held tab's exit, over the
  // helper connection, can mark the session gone in main more than 2 s after
  // the close's push. The front page already open reads again at about 2 s,
  // 5 s and 15 s after the push, and stops once it lists the decision or the
  // session's own read lists no ENDED decision of it.
  describe('a front page already open when the run ends more than 2 s after the push', () => {
    /** The push of the close, with the front page open and read once. */
    async function openThenPush(): Promise<number> {
      await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
      const atMount = closedMock.mock.calls.length
      expect(atMount, 'the front page read once').toBeGreaterThan(0)
      await act(async () => { pushed!({ sessionId: 'closed-session' }) })
      await settle()
      expect(closedMock, 'the read at the push').toHaveBeenCalledTimes(atMount + 1)
      return atMount
    }
    async function wait(ms: number): Promise<void> {
      await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      await settle()
    }

    beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
    afterEach(() => { vi.useRealTimers() })

    it('still running at the push and at 2 s, gone by 5 s: the open front page lists it without a remount, and reads no more once it does', async () => {
      ownReadListsEnded()
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(2_000)
      expect(closedMock, 'the read at 2 s').toHaveBeenCalledTimes(atMount + 2)
      expect(testid('canvas-closed-decision-notice')).toBeNull()
      // The run's exit has now marked the session gone in main.
      closedMock.mockResolvedValue([closed])
      await wait(3_000)
      expect(closedMock, 'the read at 5 s').toHaveBeenCalledTimes(atMount + 3)
      expect(testid('canvas-closed-decision-notice-text')!.textContent).toContain(`A closed tab's agent did not get "${LINE}": its tab was closed before it got there.`)
      // Listed: no read at 15 s.
      await wait(60_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 3)
    })

    it('still running at 5 s, gone by 15 s: the read at 15 s lists it', async () => {
      ownReadListsEnded()
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(5_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 3)
      expect(testid('canvas-closed-decision-notice')).toBeNull()
      closedMock.mockResolvedValue([closed])
      await wait(10_000)
      expect(closedMock, 'the read at 15 s').toHaveBeenCalledTimes(atMount + 4)
      expect(testid('canvas-closed-decision-notice')).not.toBeNull()
    })

    it('never listed: the reads at 2 s, 5 s and 15 s, then none', async () => {
      ownReadListsEnded()
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(15_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 4)
      await wait(120_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 4)
      expect(testid('canvas-closed-decision-notice')).toBeNull()
    })

    it("a push whose session's own read lists no ENDED decision (its last one dismissed, say): the read at the push and none after", async () => {
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(15_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 1)
    })

    it("a session's own read that failed says nothing: the reads go on", async () => {
      noticesMock.mockImplementation(async (a: { sessionId: string }) => {
        if (a.sessionId === 'closed-session') throw new Error('no answer')
        return []
      })
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(15_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 4)
    })

    it('two closes in a row: the later push sets the times, and each session is waited for until it is listed', async () => {
      noticesMock.mockImplementation(async (a: { sessionId: string }) => (a.sessionId === 'closed-session' || a.sessionId === 'closed-two' ? [ended] : []))
      closedMock.mockResolvedValue([])
      const atMount = await openThenPush()
      await wait(1_000)
      await act(async () => { pushed!({ sessionId: 'closed-two' }) })
      await settle()
      expect(closedMock).toHaveBeenCalledTimes(atMount + 2)
      // The first session is gone and listed; the second still runs.
      closedMock.mockResolvedValue([closed])
      await wait(1_500)
      expect(closedMock, 'no read 2 s after the first push').toHaveBeenCalledTimes(atMount + 2)
      await wait(500)
      expect(closedMock, '2 s after the later push').toHaveBeenCalledTimes(atMount + 3)
      expect(testid('canvas-closed-decision-notice')).not.toBeNull()
      // The second is still waited for: the reads at 5 s and 15 s after the later push.
      await wait(13_000)
      expect(closedMock).toHaveBeenCalledTimes(atMount + 5)
    })
  })

  it('a front page that read once reads again on its next mount: the closed session running at the first read, gone at the second, is listed', async () => {
    closedMock.mockResolvedValue([])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    const atFirst = closedMock.mock.calls.length
    expect(testid('canvas-closed-decision-notice')).toBeNull()
    await act(async () => { root.render(<div />) })
    closedMock.mockResolvedValue([closed])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    expect(closedMock).toHaveBeenCalledTimes(atFirst + 1)
    expect(testid('canvas-closed-decision-notice-text')!.textContent).toContain(`A closed tab's agent did not get "${LINE}"`)
  })
})

describe('the mark on the session\'s tab', () => {
  it('shown while a decision is listed, with words for its tooltip; gone when none is', async () => {
    noticesMock.mockResolvedValue([ended, { ...ended, key: `${CANVAS}:R2`, line: `Review R2 · 1 note · canvas ${CANVAS}`, reason: 'busy-timeout', ended: false }])
    await show(<CanvasDecisionTabMark sessionId={SID} />)
    const mark = testid('tab-canvas-decision-mark')!
    expect(mark.getAttribute('title')).toMatch(/^2 canvas decisions have not reached the agent\./)
    expect(mark.getAttribute('data-failed')).toBe('true')
    expect(mark.style.background).toContain('--status-danger')
    noticesMock.mockResolvedValue([])
    await act(async () => { await useCanvasDecisionNoticeStore.getState().refresh(SID) })
    await settle()
    expect(testid('tab-canvas-decision-mark')).toBeNull()
  })

  it('only decisions on their way: the warning colour, and words that say so', async () => {
    noticesMock.mockResolvedValue([{ key: KEY, line: LINE, reason: 'gateway-no-reply', ended: false, canvasId: CANVAS }])
    await show(<CanvasDecisionTabMark sessionId={SID} />)
    const mark = testid('tab-canvas-decision-mark')!
    expect(mark.getAttribute('data-failed')).toBeNull()
    expect(mark.style.background).toContain('--status-warning')
    expect(mark.getAttribute('title')).toMatch(/^A canvas decision is on its way to the agent\./)
  })
})

describe('the tab bar hosts the mark on the session\'s own tab', () => {
  it('the session with a decision not reached wears it; its neighbour does not', async () => {
    useSessionStore.setState({
      sessions: [
        { id: SID, label: 'Machines', workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' },
        { id: 'session-2', label: 'Docs', workingDirectory: '/y', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local' },
      ] as never,
      activeSessionId: SID,
    } as never)
    noticesMock.mockImplementation(async (a: { sessionId: string }) => (a.sessionId === SID ? [ended] : []))
    await show(<TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />)
    const marks = Array.from(container.querySelectorAll('[data-testid="tab-canvas-decision-mark"]'))
    expect(marks).toHaveLength(1)
    const tab = marks[0].closest('button')
    expect(tab?.textContent).toContain('Machines')
    noticesMock.mockReset()
  })
})

describe('Resume\'s warning', () => {
  const resRow: ResumableRow = { canvasId: 'r1', title: 'Login flow', kind: 'plan', noteCount: 0, lastRenderedAt: '2026-12-06T10:00:00Z', expectedOwnerSessionId: 'dead-session' }
  const inFlightRow = {
    canvasId: 'c1', anchorVersionId: 'v2', kind: 'mockup', title: 'Machines page', verdict: 'OPEN', archived: false, completed: false,
    audit: { when: '2026-12-06T10:00:00Z' }, versionLabel: 'v2', noteCount: 1, ownedByThisSession: true, readOnly: false,
    updatedAt: '2026-12-06T10:00:00Z', owed: 'v2 awaiting review',
  } as CanvasLibraryRow

  it('with a canvas in flight here: warns, says the conversation does not know the plan, and resumes only on Resume anyway', async () => {
    listResumablesMock.mockResolvedValue([resRow])
    libraryListMock.mockResolvedValue({ rows: [inFlightRow], truncated: false })
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-resume-action'))
    expect(resumeMock).not.toHaveBeenCalled()
    const warning = testid('canvas-resume-warning')!.textContent ?? ''
    expect(warning).toContain('This tab still has "Machines page" in flight.')
    expect(warning).toContain('the conversation running here does not know its plan')
    passGuard()
    await click(testid('canvas-resume-anyway'))
    expect(resumeMock).toHaveBeenCalledTimes(1)
  })

  it('a decision not reached counts as in flight; Cancel leaves everything as it was', async () => {
    listResumablesMock.mockResolvedValue([resRow])
    noticesMock.mockResolvedValue([ended])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-resume-action'))
    expect(testid('canvas-resume-warning')!.textContent).toContain('a decision that has not reached its agent')
    await click(testid('canvas-resume-cancel'))
    expect(testid('canvas-resume-warning')).toBeNull()
    expect(testid('canvas-resume-action')).toBeTruthy()
    expect(resumeMock).not.toHaveBeenCalled()
  })

  async function showQueue(): Promise<void> {
    await useCanvasTotalsStore.getState().refresh(SID)
    await show(<CanvasQueuePopover sessionId={SID} at={container} onClose={() => {}} />)
  }
  async function clickAndWait(el: Element | null): Promise<void> {
    await click(el)
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  }

  it("the canvas button's queue, with a canvas in flight here: warns, and resumes only on Resume anyway", async () => {
    listResumablesMock.mockResolvedValue([resRow])
    libraryListMock.mockResolvedValue({ rows: [inFlightRow], truncated: false })
    await showQueue()
    await clickAndWait(testid('canvas-queue-resume-action'))
    expect(resumeMock).not.toHaveBeenCalled()
    const warning = testid('canvas-queue-resume-warning')!.textContent ?? ''
    expect(warning).toContain('This tab still has "Machines page" in flight.')
    expect(warning).toContain('the conversation running here does not know its plan')
    passGuard()
    await clickAndWait(testid('canvas-queue-resume-anyway'))
    expect(resumeMock).toHaveBeenCalledTimes(1)
  })

  it("the canvas button's queue: a decision not reached warns too; Cancel leaves everything as it was", async () => {
    listResumablesMock.mockResolvedValue([resRow])
    noticesMock.mockResolvedValue([ended])
    await showQueue()
    await clickAndWait(testid('canvas-queue-resume-action'))
    expect(testid('canvas-queue-resume-warning')!.textContent).toContain('a decision that has not reached its agent')
    await clickAndWait(testid('canvas-queue-resume-cancel'))
    expect(testid('canvas-queue-resume-warning')).toBeNull()
    expect(resumeMock).not.toHaveBeenCalled()
  })

  it("the canvas button's queue, nothing in flight: Resume runs at once, as before", async () => {
    listResumablesMock.mockResolvedValue([resRow])
    await showQueue()
    await clickAndWait(testid('canvas-queue-resume-action'))
    expect(testid('canvas-queue-resume-warning')).toBeNull()
    expect(resumeMock).toHaveBeenCalledTimes(1)
  })

  it('nothing in flight: Resume runs at once, as before', async () => {
    listResumablesMock.mockResolvedValue([resRow])
    await show(<CanvasEmptyState sessionId={SID} onClose={() => {}} />)
    await click(testid('canvas-resume-action'))
    expect(testid('canvas-resume-warning')).toBeNull()
    expect(resumeMock).toHaveBeenCalledTimes(1)
  })
})
