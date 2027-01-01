// @vitest-environment jsdom
/**
 * 2.1.3-beta.32 (lane L15; the approved "Notices and
 * dialogs" mockup v1): what the renderer shows of a tab's helper update and
 * re-attach, and the two dialogs, in the mockup's words, each kept to the
 * owner's rule (#565: a state and 1-3 word actions, no sentence) by the
 * section 5 no-sentence walker below.
 *
 * - main's word on an update: Updating helper (held-back screen, no time);
 *   updated: the tab's own Restart (the manual Check and Restart path) and
 *   nothing more said; failed: Helper update failed, one reason line, Retry
 *   (the tab's Restart); 2.1.3-beta.38 (the remote cutover): no usual-path
 *   notice any more (a failed update says so with Retry for every tab);
 * - the held-back screen: .34 and nearly grey while it re-attaches, .1 while
 *   it restarts, back to full on attach, no move with reduced motion;
 * - Update and restart (with its version) and Close the app: running and
 *   kept counts, a chip per tab or counts when many, Close all, Cancel and
 *   Keep running (focused);
 * - a re-attach whose session was gone: the tab's toast, Start new;
 * - the review round (lane L15 review): each chip is the mockup's (harness
 *   logo, the session's name, the machine's own name from its record, never
 *   the config's; a kept one ticked with the kept mark,
 *   two abreast, 540 px; a Terminal only tab's harness is Terminal), counts
 *   as logos and numbers; a start that re-attaches holds the screen back,
 *   and the app's own Restart of a lost terminal reads Restarting.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '2.1.3-beta.32'

const restart = vi.hoisted(() => ({ session: vi.fn((..._a: unknown[]) => true), partner: vi.fn((..._a: unknown[]) => true) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  restartSessionNow: restart.session,
  restartPartnerNow: restart.partner,
  useRestartSession: () => ({ restart: vi.fn() }),
}))

const h = React.createElement
const { helperUpdateNotice, HELPER_UPDATE_WORDS, HELPER_UPDATE_ORIGIN } = await import('../../../src/renderer/utils/helperUpdate')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { runHolds, tabRunStamp } = await import('../../../src/renderer/components/TabToast')
const {
  useTabLinkStore, heldBackStyle, HELD_BACK, linkAtStart, markRestarting, EARLY_OUTPUT_GRACE_MS,
  noteStartIssued, isStartAwaited, noteOutputBeforeLanding, noteStartAnswered,
} = await import('../../../src/renderer/stores/tabLinkStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: KeepRunningDialog, KEEP_RUNNING_WORDS, CHIPS_MAX } = await import('../../../src/renderer/components/KeepRunningDialog')
const { PARTNER_PTY_SUFFIX } = await import('../../../src/shared/multi-spawn-rule')

const ROOT = path.resolve(__dirname, '../../..')
const src = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')

/**
 * The section 5 no-sentence walker (plan v3.3, #565): every piece of text a
 * surface shows, and every label and title it carries, is a state of at most
 * four words or one reason line (one line, at most 60 characters), and none
 * ends in a full stop.
 */
function sentenceProblems(texts: string[]): string[] {
  const out: string[] = []
  for (const raw of texts) {
    const t = raw.trim()
    if (!t) continue
    if (/[\r\n]/.test(t)) out.push(`more than one line: ${t}`)
    if (/[.!?]$/.test(t)) out.push(`ends like a sentence: ${t}`)
    const words = t.split(/\s+/).filter(Boolean).length
    if (words > 4 && t.length > 60) out.push(`more than four words and not one reason line: ${t}`)
  }
  return out
}
function textsOf(root: Element): string[] {
  const out: string[] = []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  // A leaf element's whole text is one piece (a count and its word are one state).
  const leaves = new Set<Element>()
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.parentElement) leaves.add(n.parentElement.closest('[role="listitem"], button, h2, [data-testid="keep-running-summary"] > span') ?? n.parentElement)
  for (const el of leaves) out.push(el.textContent ?? '')
  for (const el of root.querySelectorAll('[aria-label], [title]')) out.push(el.getAttribute('aria-label') ?? '', el.getAttribute('title') ?? '')
  return out
}

const TAB = { id: 'tab-1', createdAt: 1, sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'rocky.lan' } } as never
const deps = () => ({ getSession: (id: string) => (id === 'tab-1' ? TAB : undefined), restartSession: restart.session, restartPartner: restart.partner })
const toastOf = (id = 'tab-1') => usePasteHintStore.getState().notices[id]

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  restart.session.mockClear()
  restart.partner.mockClear()
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
  useTabLinkStore.setState({ links: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('main\'s word on a tab\'s helper update', () => {
  it('updating: the screen held back, and the state with no time on it', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updating' }, deps())
    expect(useTabLinkStore.getState().links['tab-1']).toBe('attaching')
    expect(toastOf()).toMatchObject({ text: 'Updating helper', tone: 'info', ms: null, origin: HELPER_UPDATE_ORIGIN })
    expect(restart.session).not.toHaveBeenCalled()
  })

  // 2.1.3-beta.40 (audit of the notices with no time, issue 811's sweep): main sends no word once a Restart or a
  // close ended the wait (helper-update.ts: "if (wait.ended) return"), so this notice, with no run and no Dismiss,
  // stayed up for good after the tab restarted by hand. Said on the run it was raised in, the tab's restart takes
  // it; a partner terminal's restart leaves the session terminal's wait standing.
  it('updating is said on the tab\'s session run: a Restart of the tab ends it, a partner terminal\'s restart does not', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updating' }, deps())
    const run = toastOf().run
    expect(run).toBe('1/0')
    const stampOf = (over: Record<string, unknown>) => tabRunStamp({ createdAt: 1, ...over } as never)
    expect(runHolds(run, stampOf({}))).toBe(true)
    expect(runHolds(run, stampOf({ partnerGeneration: 2 }))).toBe(true)
    expect(runHolds(run, stampOf({ createdAt: 2 }))).toBe(false)
    expect(runHolds(run, stampOf({ sessionGeneration: 1 }))).toBe(false)
  })

  it('updating, of a partner terminal, is said on the tab\'s whole run: the partner\'s own restart ends it too', () => {
    helperUpdateNotice({ sessionId: `tab-1${PARTNER_PTY_SUFFIX}`, state: 'updating' }, deps())
    const run = toastOf().run
    expect(run).toBe('1/0/0')
    expect(runHolds(run, tabRunStamp({ createdAt: 1 } as never))).toBe(true)
    expect(runHolds(run, tabRunStamp({ createdAt: 1, partnerGeneration: 1 } as never))).toBe(false)
  })

  it('updated: the tab\'s own Restart re-attaches it, and nothing more is said', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updating' }, deps())
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updated' }, deps())
    expect(restart.session).toHaveBeenCalledWith(TAB)
    expect(toastOf()).toBeUndefined()
    expect(useTabLinkStore.getState().links['tab-1']).toBe('attaching')
  })

  it('again (2.1.3-beta.39: the tab\'s tmux session was gone): the tab\'s own Restart starts it again, nothing is said, and no machine is read again', async () => {
    const load = vi.fn(async () => {})
    const was = useHostAccountsStore.getState().load
    useHostAccountsStore.setState({ load } as never)
    helperUpdateNotice({ sessionId: 'tab-1', state: 'again' }, deps())
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(restart.session).toHaveBeenCalledTimes(1)
    expect(restart.session).toHaveBeenCalledWith(TAB)
    expect(toastOf()).toBeUndefined()
    expect(useTabLinkStore.getState().links['tab-1']).toBe('attaching')
    expect(load).not.toHaveBeenCalled()
    useHostAccountsStore.setState({ load: was } as never)
  })

  it('again, with a tab already closed: nothing happens; a partner terminal starts again alone', () => {
    helperUpdateNotice({ sessionId: 'gone', state: 'again' }, deps())
    expect(restart.session).not.toHaveBeenCalled()
    helperUpdateNotice({ sessionId: `tab-1${PARTNER_PTY_SUFFIX}`, state: 'again' }, deps())
    expect(restart.partner).toHaveBeenCalledWith(TAB, 'session')
    expect(restart.session).not.toHaveBeenCalled()
  })

  it('updated: the machines every surface names are read again (the record changed), once', async () => {
    const load = vi.fn(async () => {})
    const was = useHostAccountsStore.getState().load
    useHostAccountsStore.setState({ load } as never)
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updated' }, deps())
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(load.mock.calls).toEqual([[{ force: true }]])
    useHostAccountsStore.setState({ load: was } as never)
  })

  it('updated, with the app\'s own Restart: the manual Restart path, keeping the partner', () => {
    useSessionStore.setState({ sessions: [TAB] } as never)
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updated' })
    expect(restart.session).toHaveBeenCalledWith(TAB, undefined, { keepPartner: true })
    useSessionStore.setState({ sessions: [] } as never)
  })

  it('a partner terminal starts again alone', () => {
    helperUpdateNotice({ sessionId: `tab-1${PARTNER_PTY_SUFFIX}`, state: 'updated' }, deps())
    expect(restart.partner).toHaveBeenCalledWith(TAB, 'session')
    expect(restart.session).not.toHaveBeenCalled()
    expect(useTabLinkStore.getState().links[`tab-1${PARTNER_PTY_SUFFIX}`]).toBe('attaching')
  })

  it('this computer\'s partner of a tab on another machine starts again alone, by its own place (Command buttons v1)', () => {
    helperUpdateNotice({ sessionId: 'tab-1-partner-here', state: 'updated' }, deps())
    expect(restart.partner).toHaveBeenCalledWith(TAB, 'here')
    expect(restart.session).not.toHaveBeenCalled()
  })

  it('failed: Helper update failed, one reason line by its code, and Retry, the tab\'s Restart', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'failed', unreachable: true }, deps())
    const t = toastOf()
    expect(t).toMatchObject({ text: 'Helper update failed', tone: 'error', ms: null, hint: ['Unreachable'] })
    expect(t.action?.label).toBe('Retry')
    expect(useTabLinkStore.getState().links['tab-1']).toBe('off')
    act(() => t.action!.run())
    expect(restart.session).toHaveBeenCalledWith(TAB)
    expect(useTabLinkStore.getState().links['tab-1']).toBe('attaching')
  })

  it('failed, with the machine\'s own words: one line, the whole of it to copy', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'failed', code: 'self-test-failed', data: 'frames' }, deps())
    expect(toastOf().hint).toEqual(['Self-test: Failed'])
    helperUpdateNotice({ sessionId: 'tab-1', state: 'failed', data: 'no space left on device' }, deps())
    expect(toastOf().hint).toEqual(['no space left on device'])
  })

  it('a tab already closed: nothing happens', () => {
    helperUpdateNotice({ sessionId: 'gone', state: 'updated' }, deps())
    expect(restart.session).not.toHaveBeenCalled()
  })

  it('the words keep the rule: a state and 1-3 word actions', () => {
    expect(HELPER_UPDATE_WORDS).toEqual({ updating: 'Updating helper', failed: 'Helper update failed', retry: 'Retry' })
    expect(sentenceProblems(Object.values(HELPER_UPDATE_WORDS))).toEqual([])
  })
})

describe('the held-back screen (the mockup\'s re-attaching)', () => {
  it('.34 and nearly grey while it re-attaches or its link is off, .1 while it restarts, full when live; a fade, no pulse', () => {
    expect(heldBackStyle('attaching', false)).toEqual({ opacity: 0.34, filter: 'saturate(0.2)', transition: `opacity ${HELD_BACK.fadeMs}ms ease, filter ${HELD_BACK.fadeMs}ms ease` })
    expect(heldBackStyle('off', false).opacity).toBe(0.34)
    expect(heldBackStyle('restarting', false).opacity).toBe(0.1)
    expect(heldBackStyle(undefined, false)).toMatchObject({ opacity: 1, filter: 'none' })
    expect(heldBackStyle('attaching', true).transition).toBe('none')
    expect(JSON.stringify(heldBackStyle('attaching', false))).not.toMatch(/animation|pulse/)
  })

  it('the terminal view takes it, and its first output after it starts again ends it', () => {
    const tv = src('src/renderer/components/TerminalView.tsx')
    expect(tv).toMatch(/\.\.\.heldBackStyle\(link, reducedMotion\)/)
    expect(tv).toMatch(/data-link=\{link \?\? 'live'\}/)
    expect(tv).toMatch(/onData\(sessionId, \(\) => \{[\s\S]{0,260}useTabLinkStore\.getState\(\)\.set\(sessionId, null\)/)
    // Restarting counts output only once its start came back, as the tab's record says, not this view's (lane V1 review, MINOR 1 and its recheck).
    expect(tv).toMatch(/onData\(sessionId, \(\) => \{\s*if \(link === 'restarting' && isStartAwaited\(sessionId\)\) \{ noteOutputBeforeLanding\(sessionId\); return \}/)
    expect(tv).toMatch(/exitHold\.begin\(\)\n\s*noteStartIssued\(sessionId, spawnToken\)/)
    expect(tv).toMatch(/else noteStartAnswered\(sessionId, spawnToken, true\)/)
    // The issuing view's answer lands the start even when that view is gone, for the view that took the session over.
    expect(tv).toMatch(/if \(!nothingStarted && isCurrentSpawn\(sessionId, spawnToken\)\) \{ markLive\(\); noteStartAnswered\(sessionId, spawnToken, true\) \}/)
    expect(tv).not.toMatch(/startLanded|outputBeforeLanding\.current/)
    expect(tv).toMatch(/listenForHelperUpdates\(\)/)
  })

  it('a start that attaches to a kept session holds the screen back; one already attaching or restarting stays so; any other start is live', () => {
    expect(linkAtStart(undefined, true)).toBe('attaching')
    expect(linkAtStart('off', true)).toBe('attaching')
    expect(linkAtStart(undefined, false)).toBeNull()
    expect(linkAtStart('off', false)).toBeNull()
    expect(linkAtStart('attaching', false)).toBe('attaching')
    expect(linkAtStart('restarting', true)).toBe('restarting')
  })

  it('the terminal view sets it at each start (a tab the helper keeps, or a reconnect), clears it when nothing started, and the app\'s own Restart of a lost terminal reads Restarting', () => {
    const tv = src('src/renderer/components/TerminalView.tsx')
    expect(tv).toMatch(/const reattaches = !!ssh && !shellOnly && \(session\?\.remoteVia === 'helper' \|\| sshWithReconnect\?\.reconnect === true\)\n\s*useTabLinkStore\.getState\(\)\.set\(sessionId, linkAtStart\(useTabLinkStore\.getState\(\)\.links\[sessionId\], reattaches\)\)\n\s*exitHold\.begin\(\)/)
    expect(tv).toMatch(/if \(nothingStarted\) useTabLinkStore\.getState\(\)\.set\(sessionId, null\)/)
    expect(tv).toMatch(/if \(lost\?\.restarting\) \{ useTabLinkStore\.getState\(\)\.set\(sessionId, 'restarting'\); markExited\(null, true\); return \}/)
  })

  // Lane V1 review (MINOR 1) and its recheck: which start a Restarting tab
  // waits on is the tab's record (not a view's), so a view that took the
  // session over reads the same answer as the one that issued it.
  describe('the start a Restarting tab waits on (by tab, not by view)', () => {
    const ID = 'start-tab'
    const link = () => useTabLinkStore.getState().links[ID]
    beforeEach(() => { vi.useFakeTimers(); useTabLinkStore.getState().set(ID, null) })
    afterEach(() => { useTabLinkStore.getState().set(ID, null); vi.useRealTimers() })

    it('a tab with no start issued awaits none, so output counts; an issued one is awaited until its answer', () => {
      expect(isStartAwaited(ID)).toBe(false)
      noteStartIssued(ID, 1)
      expect(isStartAwaited(ID)).toBe(true)
      noteStartAnswered(ID, 1, true)
      expect(isStartAwaited(ID)).toBe(false)
    })

    it('only the latest issued start answers it: the answer of one a Restart replaced is ignored', () => {
      noteStartIssued(ID, 1)
      noteStartIssued(ID, 2)
      noteStartAnswered(ID, 1, true)
      expect(isStartAwaited(ID)).toBe(true)
      noteStartAnswered(ID, 2, true)
      expect(isStartAwaited(ID)).toBe(false)
    })

    it('a start that started nothing is answered too, with no grace', () => {
      markRestarting(ID)
      noteStartIssued(ID, 1)
      noteOutputBeforeLanding(ID)
      noteStartAnswered(ID, 1, false)
      expect(isStartAwaited(ID)).toBe(false)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS * 2)
      expect(link()).toBe('restarting')
    })

    it('output set aside before the answer settles Restarting a grace after it; none set aside, no timer', () => {
      markRestarting(ID)
      noteStartIssued(ID, 1)
      noteOutputBeforeLanding(ID)
      noteStartAnswered(ID, 1, true)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS - 1)
      expect(link()).toBe('restarting')
      vi.advanceTimersByTime(1)
      expect(link()).toBeUndefined()
      markRestarting(ID)
      noteStartIssued(ID, 2)
      noteStartAnswered(ID, 2, true)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS * 2)
      expect(link()).toBe('restarting')
    })

    it('a live tab drops the start it awaited, and the grace running for it', () => {
      markRestarting(ID)
      noteStartIssued(ID, 1)
      noteOutputBeforeLanding(ID)
      noteStartAnswered(ID, 1, true)
      useTabLinkStore.getState().set(ID, null)
      markRestarting(ID)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS * 2)
      expect(link()).toBe('restarting')
      noteStartIssued(ID, 2)
      useTabLinkStore.getState().set(ID, null)
      expect(isStartAwaited(ID)).toBe(false)
    })

    it('a Restart pressed while the last start\'s grace runs does not end the new Restarting with it', () => {
      markRestarting(ID)
      noteStartIssued(ID, 1)
      noteOutputBeforeLanding(ID)
      noteStartAnswered(ID, 1, true)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS - 100)
      markRestarting(ID)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS)
      expect(link()).toBe('restarting')
    })

    it('a start issued while the last start\'s grace runs cancels it', () => {
      markRestarting(ID)
      noteStartIssued(ID, 1)
      noteOutputBeforeLanding(ID)
      noteStartAnswered(ID, 1, true)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS - 100)
      noteStartIssued(ID, 2)
      vi.advanceTimersByTime(EARLY_OUTPUT_GRACE_MS)
      expect(link()).toBe('restarting')
    })
  })

  // Lane L15, second review round (MINOR): the link is set before the spawn,
  // and only an output or a start that started nothing clears it.
  it('a spawn that throws clears the link set before it, before its failure line is written (the line would sit in a held-back screen)', () => {
    const tv = src('src/renderer/components/TerminalView.tsx')
    expect(tv).toMatch(/console\.error\('\[TerminalView\] pty\.spawn failed', err\)[\s\S]{0,700}?useTabLinkStore\.getState\(\)\.set\(sessionId, null\)\n\s*writeAppLine\(line\)\n\s*markNeverStarted\(\)/)
  })
})

describe('Update and restart, and Close the app (the mockup\'s dialogs)', () => {
  // A config named for its session ("Voice Harness"), on a machine whose own
  // name (its record's, as every surface reads it) is rocky-box.
  const MACHINES = [{ did: 'd'.repeat(32), name: 'rocky-box (ops@rocky.lan:22)', target: 'ops@rocky.lan:22', label: 'rocky-box' }]
  const tabs = [
    { id: 'a', sessionType: 'local', provider: 'claude', label: 'App Dev', identityColorKey: 'mauve' },
    { id: 'b', sessionType: 'ssh', provider: 'claude', label: 'Voice Harness', customName: 'Voice', machineName: 'Voice Harness', identityColorKey: 'pink', remoteDid: 'd'.repeat(32), sshConfig: { host: 'rocky.lan', port: 22, username: 'ops', detachable: true }, remoteVia: 'helper' },
  ] as never[]
  beforeEach(() => { useHostAccountsStore.setState({ machines: MACHINES, loaded: true } as never) })
  afterEach(() => { useHostAccountsStore.setState({ machines: [], loaded: false } as never) })
  const render = (mode: 'close' | 'update', list = tabs) => {
    const on = { keep: vi.fn(), all: vi.fn(), cancel: vi.fn() }
    act(() => root.render(h(KeepRunningDialog, { mode, tabs: list, onKeepRunning: on.keep, onCloseAll: on.all, onCancel: on.cancel })))
    return on
  }
  const chipsOf = () => [...container.querySelectorAll('[data-testid="keep-running-chip"]')] as HTMLElement[]

  it('Close the app: its title, running and kept, a chip per tab, and Close all, Cancel, Keep running (focused)', async () => {
    const on = render('close')
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('h2')?.textContent).toBe('Close the app')
    expect(container.querySelector('[data-testid="keep-running-summary"]')?.textContent).toBe('2 running1 kept')
    const chips = [...container.querySelectorAll('[role="listitem"]')].map((c) => c.getAttribute('aria-label'))
    expect(chips).toEqual(['App Dev, Claude Code, This computer', 'Voice, Claude Code, rocky-box, kept'])
    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['Close all', 'Cancel', 'Keep running'])
    // KeepRunningDialog's test ids, which the real-app checks press (tests/e2e/remote-app-machine.spec.ts E4).
    expect(container.querySelector('[data-testid="close-dialog"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="close-dialog-save"]')?.textContent).toBe('Keep running')
    expect(document.activeElement?.textContent).toBe('Keep running')
    act(() => (container.querySelector('[data-testid="close-dialog-save"]') as HTMLButtonElement).click())
    act(() => (container.querySelector('[data-testid="close-dialog-discard"]') as HTMLButtonElement).click())
    act(() => (container.querySelector('[data-testid="close-dialog-cancel"]') as HTMLButtonElement).click())
    expect([on.keep.mock.calls.length, on.all.mock.calls.length, on.cancel.mock.calls.length]).toEqual([1, 1, 1])
    expect(sentenceProblems(textsOf(container))).toEqual([])
  })

  // 2.1.3-beta.33 (lane V1, the Fable review of the released beta.32,
  // finding 22; the approved "Notices and dialogs" mockup v1, its .btn and
  // .btn--go): Close all and Cancel are bordered buttons and Keep running an
  // outlined one in the brand colour, not bare text and a filled button;
  // Close all takes the danger tint while pointed at or focused.
  it('Close the app: its footer is two bordered buttons and an outlined Keep running; Close all goes danger under the pointer or the keyboard', async () => {
    render('close')
    await act(async () => { await Promise.resolve() })
    const btn = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement
    const [all, cancel, keep] = ['close-dialog-discard', 'close-dialog-cancel', 'close-dialog-save'].map(btn)
    for (const b of [all, cancel, keep]) {
      expect(b.classList.contains('kr-btn'), b.textContent!).toBe(true)
      // No variant colour of its own over the stylesheet's (a filled brand
      // button, or bare text).
      expect(b.style.background, b.textContent!).toBe('')
      expect(b.style.backgroundColor, b.textContent!).toBe('')
      expect(b.style.color, b.textContent!).toBe('')
      expect(b.style.border, b.textContent!).toBe('')
    }
    // No inline style at all (the look is the stylesheet's alone), and the
    // dialog source draws no DialogButton whose colours it has to null out.
    for (const b of [all, cancel, keep]) expect(b.hasAttribute('style'), b.textContent!).toBe(false)
    expect(src('src/renderer/components/KeepRunningDialog.tsx')).not.toMatch(/<DialogButton|KR_BUTTON|background: undefined/)
    expect(keep.classList.contains('kr-btn--go')).toBe(true)
    expect(all.classList.contains('kr-btn--go')).toBe(false)
    expect(cancel.classList.contains('kr-btn--go')).toBe(false)
    expect(all.hasAttribute('data-danger')).toBe(false)
    act(() => { all.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(all.hasAttribute('data-danger')).toBe(true)
    act(() => { all.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })
    expect(all.hasAttribute('data-danger')).toBe(false)
    act(() => { all.focus() })
    expect(all.hasAttribute('data-danger')).toBe(true)
    act(() => { keep.focus() })
    expect(all.hasAttribute('data-danger')).toBe(false)
    // The look, as the mockup's: a border, a 6% fill; Keep running's brand
    // text, border at 46% and fill at 16%; the danger tint at 14%.
    const css = src('src/renderer/styles.css')
    const rule = (sel: string) => { const at = css.indexOf(`${sel} {`); expect(at, sel).toBeGreaterThan(-1); return css.slice(at, css.indexOf('}', at)) }
    expect(rule('.kr-btn')).toContain('border: 1px solid var(--border-strong)')
    expect(rule('.kr-btn')).toContain('color-mix(in srgb, var(--text-primary) 6%, var(--surface-raised))')
    expect(rule('.kr-btn--go')).toContain('color: var(--brand)')
    expect(rule('.kr-btn--go')).toContain('border-color: color-mix(in srgb, var(--brand) 46%, var(--surface-raised))')
    expect(rule('.kr-btn--go')).toContain('background-color: color-mix(in srgb, var(--brand) 16%, var(--surface-raised))')
    expect(rule('.kr-btn[data-danger]')).toContain('color: var(--status-danger)')
    expect(rule('.kr-btn[data-danger]')).toContain('color-mix(in srgb, var(--status-danger) 14%, var(--surface-raised))')
  })

  it('Update and restart: its title, and the version it installs on its right', async () => {
    ;(window as any).electronAPI = { update: { getVersion: async () => '2.1.3-beta.33', sessionsKept: async (q: { agents: string[] }) => ({ agents: q.agents.slice(0, 1), terminals: [] }) } }
    render('update')
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
    expect(container.querySelector('h2')?.textContent).toBe('Update and restart')
    expect(container.querySelector('[data-testid="keep-running-version"]')?.textContent).toBe('2.1.3-beta.33')
    expect(container.querySelector('[data-testid="keep-running-summary"]')?.textContent).toBe('2 running2 kept')
    expect([...container.querySelectorAll('[role="listitem"]')].map((c) => c.getAttribute('aria-label'))).toEqual(['App Dev, Claude Code, This computer, kept', 'Voice, Claude Code, rocky-box, kept'])
    expect(sentenceProblems(textsOf(container))).toEqual([])
    delete (window as any).electronAPI
  })

  it('each chip is the mockup\'s: the harness logo, the session\'s name, the machine\'s own name (never the config\'s), a tick when kept; one look for both, nothing lit; two abreast at 540 px', async () => {
    render('close')
    await act(async () => { await Promise.resolve() })
    const [local, remote] = chipsOf()
    expect(local.querySelector('[data-testid="keep-running-chip-name"]')?.textContent).toBe('App Dev')
    expect(local.querySelector('[data-testid="keep-running-chip-machine"]')?.textContent).toBe('This computer')
    expect(remote.querySelector('[data-testid="keep-running-chip-name"]')?.textContent).toBe('Voice')
    expect(remote.querySelector('[data-testid="keep-running-chip-machine"]')?.textContent).toBe('rocky-box')
    expect(container.textContent).not.toContain('Voice Harness')
    expect(container.textContent).not.toContain('rocky.lan')
    // The harness as its logo (the provider mark), its name only as a label.
    expect(remote.querySelector('[data-harness="claude"] [data-testid="provider-mark-claude"]')).not.toBeNull()
    expect(remote.querySelector('[data-harness="claude"]')?.getAttribute('aria-label')).toBe('Claude Code')
    expect(remote.textContent).not.toContain('Claude Code')
    // Kept: the tick. Nothing is lit: both chips have the one look, which differs only in the place at its end and in the session's own edge colour.
    const mark = remote.querySelector('[data-testid="keep-running-chip-kept"]') as HTMLElement
    expect(mark).not.toBeNull()
    expect(mark.getAttribute('data-mark')).toBe('tick')
    expect(mark.querySelector('svg path')?.getAttribute('d')).toBe('M3.2 8.6l3 3 6.4-7.2')
    expect(local.querySelector('[data-testid="keep-running-chip-kept"]')).toBeNull()
    expect(remote.hasAttribute('data-lit')).toBe(false)
    expect(remote.className).toBe('sc-chip')
    expect(local.className).toBe('sc-chip sc-chip--bare')
    for (const chip of [local, remote]) {
      expect(chip.style.border, 'no look of its own').toBe('')
      expect(chip.style.background).toBe('')
      expect(chip.style.boxShadow).toBe('')
      expect((chip.querySelector('[data-testid="keep-running-chip-name"]') as HTMLElement).style.color).toBe('var(--text-primary)')
      expect((chip.querySelector('[data-testid="keep-running-chip-machine"]') as HTMLElement).style.color).toBe('var(--text-secondary)')
    }
    expect(remote.style.getPropertyValue('--own')).not.toBe('')
    expect(remote.style.getPropertyValue('--own')).not.toBe(local.style.getPropertyValue('--own'))
    // The kept capsule is the mockup's green.
    expect((container.querySelector('[data-testid="keep-running-kept"]') as HTMLElement).style.color).toBe('var(--status-success)')
    // Two abreast in a 540 px dialog.
    expect(container.querySelector('[data-testid="keep-running-chips"]')?.className).toMatch(/\bgrid-cols-2\b/)
    expect(container.querySelector('[role="dialog"]')?.className).toMatch(/w-\[540px\]/)
    // Under Close all the tick fades.
    expect(mark.style.opacity).toBe('')
    act(() => { (container.querySelector('[data-testid="close-dialog-discard"]') as HTMLButtonElement).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect((remote.querySelector('[data-testid="keep-running-chip-kept"]') as HTMLElement).style.opacity).toBe('0.28')
    // The chip's look, and the place's, are the stylesheet's alone: one rule each, with no glow and no light in it.
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rules = css.slice(css.indexOf('.sc-chip {'), css.indexOf('.rs-tray {'))
    expect(rules).toContain('.sc-chip--bare { padding-right: 31px; }')
    expect(rules).not.toMatch(/radial-gradient|box-shadow: 0|data-lit/)
    expect(sentenceProblems(textsOf(container))).toEqual([])
  })

  it('a machine not added is named by the address its config reaches, and a Terminal only tab\'s harness is Terminal', async () => {
    useHostAccountsStore.setState({ machines: [] } as never)
    const list = [
      { id: 'x', sessionType: 'ssh', provider: 'claude', label: 'Lab', machineName: 'Lab config', sshConfig: { host: 'lab.example', port: 22, username: 'me' } },
      { id: 'y', sessionType: 'local', shellOnly: true, label: 'Shell' },
    ] as never[]
    render('close', list)
    await act(async () => { await Promise.resolve() })
    const [ssh, shell] = chipsOf()
    expect(ssh.querySelector('[data-testid="keep-running-chip-machine"]')?.textContent).toBe('lab.example')
    expect(shell.querySelector('[data-harness="terminal"]')?.getAttribute('aria-label')).toBe('Terminal')
    expect(shell.querySelector('[data-testid="harness-mark-terminal"]')).not.toBeNull()
    expect(shell.getAttribute('aria-label')).toBe('Shell, Terminal, This computer')
  })

  it('many tabs: counts by harness (its logo and a number) and by machine', async () => {
    const many = [
      ...Array.from({ length: CHIPS_MAX + 2 }, (_, i) => ({ id: `t${i}`, sessionType: 'local', provider: 'claude', label: `T${i}` })),
      { id: 'sh', sessionType: 'local', shellOnly: true, label: 'Shell' },
      { id: 'r', sessionType: 'ssh', provider: 'claude', label: 'R', remoteDid: 'd'.repeat(32), sshConfig: { host: 'rocky.lan', port: 22, username: 'ops' } },
    ] as never[]
    render('close', many)
    await act(async () => { await Promise.resolve() })
    expect(chipsOf()).toHaveLength(0)
    const items = [...container.querySelectorAll('[data-testid="keep-running-counts"] > [role="listitem"]')] as HTMLElement[]
    expect(items.map((c) => c.querySelector('[role="img"]')?.getAttribute('aria-label') ?? c.getAttribute('title'))).toEqual([`Claude Code, ${CHIPS_MAX + 3}`, 'Terminal, 1', `This computer, ${CHIPS_MAX + 3}`, 'rocky-box, 1'])
    // A harness count is its logo and a number, no word.
    expect(items[0].textContent).toBe(`${CHIPS_MAX + 3}`)
    expect(items[0].querySelector('[data-testid="provider-mark-claude"]')).not.toBeNull()
    expect(sentenceProblems(textsOf(container))).toEqual([])
  })

  it('its words are the mockup\'s, and App mounts it in place of the dialog of sentences', () => {
    expect(KEEP_RUNNING_WORDS).toMatchObject({ update: 'Update and restart', close: 'Close the app', closeAll: 'Close all', cancel: 'Cancel', keepRunning: 'Keep running', running: 'running', kept: 'kept' })
    const app = src('src/renderer/App.tsx')
    expect(app).toMatch(/<KeepRunningDialog\s/)
    expect(app).not.toMatch(/<CloseDialog\s/)
  })
})

describe('a re-attach whose session was gone: nothing probes a restored tab any more', () => {
  it('the toast, its flag and the restore probe are gone (2.1.3-beta.42): a tab whose machine does not hold its session says so itself, as the start that finds none', () => {
    const app = src('src/renderer/App.tsx')
    expect(app).not.toMatch(/ReattachGoneToast/)
    expect(fs.existsSync(path.join(ROOT, 'src/renderer/components/ReattachGoneToast.tsx'))).toBe(false)
    for (const file of ['src/renderer/session-persistence.ts', 'src/renderer/stores/sessionStore.ts', 'src/renderer/utils/closeDialogText.ts', 'src/renderer/lib/update-handover.ts']) {
      expect(src(file), file).not.toMatch(/sshRemoteReattachGone/)
    }
    expect(src('src/renderer/session-persistence.ts')).not.toMatch(/probeGoneSessions|pingAllDetachedHosts/)
  })
})

describe('the walker itself fails on a sentence', () => {
  it('a full stop, a paragraph, and five words past one line are each a problem', () => {
    expect(sentenceProblems(['The session you left running on the host is gone.'])).toHaveLength(1)
    expect(sentenceProblems(['a\nb'])).toHaveLength(1)
    expect(sentenceProblems(['one two three four five six seven eight nine ten eleven twelve thirteen'])).toHaveLength(1)
    expect(sentenceProblems(['Helper update failed', 'Unreachable'])).toEqual([])
  })
})
