// @vitest-environment jsdom
/**
 * 2.1.3-beta.32 (lane L15; planning #566 and #532; the approved "Notices and
 * dialogs" mockup v1): what the renderer shows of a tab's helper update and
 * re-attach, and the two dialogs, in the mockup's words, each kept to the
 * owner's rule (#565: a state and 1-3 word actions, no sentence) by the
 * section 5 no-sentence walker below.
 *
 * - main's word on an update: Updating helper (held-back screen, no time);
 *   updated: the tab's own Restart (the manual Check and Restart path) and
 *   nothing more said; failed: Helper update failed, one reason line, Retry
 *   (the tab's Restart); usual-path: the tab's Restart, no failure toast;
 * - the held-back screen: .34 and nearly grey while it re-attaches, .1 while
 *   it restarts, back to full on attach, no move with reduced motion;
 * - Update and restart (with its version) and Close the app: running and
 *   kept counts, a chip per tab or counts when many, Close all, Cancel and
 *   Keep running (focused);
 * - a re-attach whose session was gone: the tab's toast, Start new.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'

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
const { useTabLinkStore, heldBackStyle, HELD_BACK } = await import('../../../src/renderer/stores/tabLinkStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: KeepRunningDialog, KEEP_RUNNING_WORDS, CHIPS_MAX } = await import('../../../src/renderer/components/KeepRunningDialog')
const { sayReattachGone, REATTACH_GONE_WORDS } = await import('../../../src/renderer/components/ReattachGoneToast')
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

  it('updated: the tab\'s own Restart re-attaches it, and nothing more is said', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updating' }, deps())
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updated' }, deps())
    expect(restart.session).toHaveBeenCalledWith(TAB)
    expect(toastOf()).toBeUndefined()
    expect(useTabLinkStore.getState().links['tab-1']).toBe('attaching')
  })

  it('updated, with the app\'s own Restart: the manual Restart path, keeping the partner', () => {
    useSessionStore.setState({ sessions: [TAB] } as never)
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updated' })
    expect(restart.session).toHaveBeenCalledWith(TAB, undefined, { keepPartner: true })
    useSessionStore.setState({ sessions: [] } as never)
  })

  it('a partner terminal starts again alone', () => {
    helperUpdateNotice({ sessionId: `tab-1${PARTNER_PTY_SUFFIX}`, state: 'updated' }, deps())
    expect(restart.partner).toHaveBeenCalledWith(TAB)
    expect(restart.session).not.toHaveBeenCalled()
    expect(useTabLinkStore.getState().links[`tab-1${PARTNER_PTY_SUFFIX}`]).toBe('attaching')
  })

  it('failed: Helper update failed, one reason line by its code, and Retry, the tab\'s Restart', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'failed', unreachable: true }, deps())
    const t = toastOf()
    expect(t).toMatchObject({ text: 'Helper update failed', tone: 'error', ms: null, hint: ['Not reachable'] })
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

  it('usual-path: the tab starts again, and no failure is said here (the usual path\'s note says why)', () => {
    helperUpdateNotice({ sessionId: 'tab-1', state: 'updating' }, deps())
    helperUpdateNotice({ sessionId: 'tab-1', state: 'usual-path' }, deps())
    expect(restart.session).toHaveBeenCalledWith(TAB)
    expect(toastOf()).toBeUndefined()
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
    expect(tv).toMatch(/onData\(sessionId, \(\) => \{[\s\S]{0,120}useTabLinkStore\.getState\(\)\.set\(sessionId, null\)/)
    expect(tv).toMatch(/listenForHelperUpdates\(\)/)
  })
})

describe('Update and restart, and Close the app (the mockup\'s dialogs)', () => {
  const tabs = [
    { id: 'a', sessionType: 'local', provider: 'claude' },
    { id: 'b', sessionType: 'ssh', provider: 'claude', machineName: 'Rocky', sshConfig: { host: 'rocky.lan', detachable: true }, remoteVia: 'helper' },
  ] as never[]
  const render = (mode: 'close' | 'update', list = tabs) => {
    const on = { keep: vi.fn(), all: vi.fn(), cancel: vi.fn() }
    act(() => root.render(h(KeepRunningDialog, { mode, tabs: list, onKeepRunning: on.keep, onCloseAll: on.all, onCancel: on.cancel })))
    return on
  }

  it('Close the app: its title, running and kept, a chip per tab, and Close all, Cancel, Keep running (focused)', async () => {
    const on = render('close')
    await act(async () => { await Promise.resolve() })
    expect(container.querySelector('h2')?.textContent).toBe('Close the app')
    expect(container.querySelector('[data-testid="keep-running-summary"]')?.textContent).toBe('2 running1 kept')
    const chips = [...container.querySelectorAll('[role="listitem"]')].map((c) => c.getAttribute('aria-label'))
    expect(chips).toEqual(['Claude Code, Local', 'Claude Code, Rocky, kept'])
    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent)
    expect(buttons).toEqual(['Close all', 'Cancel', 'Keep running'])
    // CloseDialog's test ids, which the real-app checks press (tests/e2e/remote-app-machine.spec.ts E4).
    expect(container.querySelector('[data-testid="close-dialog"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="close-dialog-save"]')?.textContent).toBe('Keep running')
    expect(document.activeElement?.textContent).toBe('Keep running')
    act(() => (container.querySelector('[data-testid="close-dialog-save"]') as HTMLButtonElement).click())
    act(() => (container.querySelector('[data-testid="close-dialog-discard"]') as HTMLButtonElement).click())
    act(() => (container.querySelector('[data-testid="close-dialog-cancel"]') as HTMLButtonElement).click())
    expect([on.keep.mock.calls.length, on.all.mock.calls.length, on.cancel.mock.calls.length]).toEqual([1, 1, 1])
    expect(sentenceProblems(textsOf(container))).toEqual([])
  })

  it('Update and restart: its title with the version it installs', async () => {
    ;(window as any).electronAPI = { update: { getVersion: async () => '2.1.3-beta.33', sessionsKept: async () => ({ agents: 1, terminals: 0 }) } }
    render('update')
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve() })
    expect(container.querySelector('h2')?.textContent).toBe('Update and restart2.1.3-beta.33')
    expect(container.querySelector('[data-testid="keep-running-summary"]')?.textContent).toBe('2 running2 kept')
    expect([...container.querySelectorAll('[role="listitem"]')].map((c) => c.getAttribute('aria-label'))).toEqual(['Claude Code, Local, kept', 'Claude Code, Rocky, kept'])
    expect(sentenceProblems(textsOf(container))).toEqual([])
    delete (window as any).electronAPI
  })

  it('many tabs: counts by assistant and by machine', async () => {
    const many = Array.from({ length: CHIPS_MAX + 4 }, (_, i) => ({ id: `t${i}`, sessionType: 'local', provider: 'claude' })) as never[]
    render('close', many)
    await act(async () => { await Promise.resolve() })
    expect([...container.querySelectorAll('[role="listitem"]')].map((c) => c.textContent)).toEqual([`Claude Code, ${CHIPS_MAX + 4}`, `Local, ${CHIPS_MAX + 4}`])
    expect(sentenceProblems(textsOf(container))).toEqual([])
  })

  it('its words are the mockup\'s, and App mounts it in place of the dialog of sentences', () => {
    expect(KEEP_RUNNING_WORDS).toMatchObject({ update: 'Update and restart', close: 'Close the app', closeAll: 'Close all', cancel: 'Cancel', keepRunning: 'Keep running', running: 'running', kept: 'kept' })
    const app = src('src/renderer/App.tsx')
    expect(app).toMatch(/<KeepRunningDialog\s/)
    expect(app).not.toMatch(/<CloseDialog\s/)
  })
})

describe('a re-attach whose session was gone: the tab\'s toast', () => {
  it('Remote session ended, with Start new, once per run of the tab; no panel of sentences', () => {
    useSessionStore.setState({ sessions: [{ ...(TAB as object), sshRemoteReattachGone: true }] } as never)
    expect(sayReattachGone('tab-1')).toBe(true)
    expect(toastOf()).toMatchObject({ text: 'Remote session ended' })
    expect(toastOf().action?.label).toBe('Start new')
    expect(sayReattachGone('tab-1')).toBe(false)
    act(() => toastOf().action!.run())
    expect(restart.session).toHaveBeenCalledWith(expect.objectContaining({ id: 'tab-1' }), { sshReachedClaudeRunning: false, sshRemoteReattachGone: undefined })
    expect(sentenceProblems(Object.values(REATTACH_GONE_WORDS))).toEqual([])
    const app = src('src/renderer/App.tsx')
    expect(app).toMatch(/<ReattachGoneToast sessionId=\{session\.id\} \/>/)
    expect(app).not.toMatch(/SshReattachGoneNotice/)
    useSessionStore.setState({ sessions: [] } as never)
  })
})

describe('the walker itself fails on a sentence', () => {
  it('a full stop, a paragraph, and five words past one line are each a problem', () => {
    expect(sentenceProblems(['The session you left running on the host is gone.'])).toHaveLength(1)
    expect(sentenceProblems(['a\nb'])).toHaveLength(1)
    expect(sentenceProblems(['one two three four five six seven eight nine ten eleven twelve thirteen'])).toHaveLength(1)
    expect(sentenceProblems(['Helper update failed', 'Not reachable'])).toEqual([])
  })
})
