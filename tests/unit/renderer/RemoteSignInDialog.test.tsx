// @vitest-environment jsdom
// The renderer's sign-in dialog (2.1.3-beta.26): main's
// questions one at a time, the answer sent back once (Sign in or Cancel),
// Keep only when ticked, and a question gone when its wait runs out.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import RemoteSignInDialog from '../../../src/renderer/components/RemoteSignInDialog'
import { useSplashUp } from '../../../src/renderer/lib/splash-hold'
import type { BootGate } from '../../../src/renderer/utils/bootGates'
import { readTab, wouldAskTab } from '../../../src/renderer/lib/restore-run-app'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import type { RemoteSignInAsk } from '../../../src/shared/remote-sign-in'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let push: (a: RemoteSignInAsk) => void = () => {}
const answer = vi.fn(async () => true)

const ASK = (id: string, over: Partial<RemoteSignInAsk> = {}): RemoteSignInAsk => ({ id: id.repeat(32).slice(0, 32), kind: 'passphrase', machine: 'dev@rocky.lan:2222', subject: '/home/dev/.ssh/id_ed25519', firstConnection: false, waitMs: 60_000, ...over })
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

function type(value: string) {
  const input = q('remote-sign-in-value') as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  answer.mockClear()
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    machines: { remote: { onSignInAsk: (cb: (a: RemoteSignInAsk) => void) => { push = cb; return () => { push = () => {} } }, signInAnswer: answer } },
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => { root.render(<RemoteSignInDialog />) })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('RemoteSignInDialog', () => {
  it('shows nothing until main asks; then the question, and Sign in sends the answer once, with Keep only when ticked', () => {
    expect(q('remote-sign-in')).toBeNull()
    act(() => push(ASK('a')))
    expect(q('remote-sign-in')?.textContent).toContain('asks for the passphrase of the key /home/dev/.ssh/id_ed25519')
    expect((q('remote-sign-in-send') as HTMLButtonElement).disabled).toBe(true)
    // What is held, and for how long, with Keep and without.
    expect(q('remote-sign-in-held')?.textContent).toBe('In memory only, never written to disk. Without Keep it serves only the steps of what you started here, for up to three minutes; with Keep a reconnect can use it until the app closes. Either way it is dropped at once if the machine refuses it.')
    act(() => type('secret words'))
    act(() => { (q('remote-sign-in-keep') as HTMLInputElement).click() })
    act(() => { q('remote-sign-in-send')?.click() })
    expect(answer).toHaveBeenCalledTimes(1)
    expect(answer).toHaveBeenCalledWith({ id: ASK('a').id, answer: 'secret words', keep: true })
    expect(q('remote-sign-in')).toBeNull()
  })

  it('a password an Add asks for is saved with the machine, and the line under it says so', () => {
    act(() => push(ASK('d', { kind: 'password', subject: 'dev@rocky.lan', firstConnection: true })))
    expect(q('remote-sign-in-held')?.textContent).toBe('If this password signs you in, adding the machine saves it on this computer. It is dropped at once if the machine refuses it.')
  })

  it('one at a time: Cancel sends no answer and no Keep, and the next question shows', () => {
    act(() => { push(ASK('b', { kind: 'password', subject: 'dev@rocky.lan', firstConnection: true })); push(ASK('c')) })
    expect(q('remote-sign-in')?.textContent).toContain('asks for the password of dev@rocky.lan')
    expect(q('remote-sign-in-first')).not.toBeNull()
    act(() => type('typed'))
    act(() => { (q('remote-sign-in-keep') as HTMLInputElement).click() })
    act(() => { q('remote-sign-in-cancel')?.click() })
    expect(answer).toHaveBeenCalledWith({ id: ASK('b').id, answer: null, keep: false })
    expect(q('remote-sign-in')?.textContent).toContain('passphrase')
    // Not kept from the last question: the field starts empty.
    expect((q('remote-sign-in-value') as HTMLInputElement).value).toBe('')
  })

  it('an answer ssh cannot take cannot be sent', () => {
    act(() => push(ASK('d')))
    act(() => type('x'.repeat(1025)))
    expect((q('remote-sign-in-send') as HTMLButtonElement).disabled).toBe(true)
    expect(q('remote-sign-in')?.textContent).toContain('longer than 1024 bytes')
  })

  // main's wait starts when it sends a question.
  it('a question queued behind another goes at its wait from when it arrived, as main\'s does, not from when it shows', () => {
    vi.useFakeTimers()
    try {
      act(() => { push(ASK('f', { waitMs: 100 })); push(ASK('g', { waitMs: 100, kind: 'password', subject: 'dev@rocky.lan' })) })
      act(() => { vi.advanceTimersByTime(80) })
      expect(q('remote-sign-in')?.textContent).toContain('passphrase of the key')
      act(() => { q('remote-sign-in-cancel')?.click() })
      // The second shows now, 80 ms into its wait: it goes 20 ms later, not 100.
      expect(q('remote-sign-in')?.textContent).toContain('password of dev@rocky.lan')
      act(() => { vi.advanceTimersByTime(25) })
      expect(q('remote-sign-in')).toBeNull()
      expect(answer).toHaveBeenCalledTimes(1)
      // One whose wait ran out while it was queued goes as soon as it reaches the head, with nothing sent.
      act(() => { push(ASK('h', { waitMs: 100 })); push(ASK('i', { waitMs: 50, kind: 'password', subject: 'dev@rocky.lan' })) })
      act(() => { vi.advanceTimersByTime(60) })
      expect(q('remote-sign-in')?.textContent).toContain('passphrase of the key')
      act(() => { q('remote-sign-in-cancel')?.click() })
      act(() => { vi.advanceTimersByTime(0) })
      expect(q('remote-sign-in')).toBeNull()
      expect(answer).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a question goes when its wait runs out, with nothing sent', async () => {
    vi.useFakeTimers()
    try {
      act(() => push(ASK('e', { waitMs: 50 })))
      expect(q('remote-sign-in')).not.toBeNull()
      act(() => { vi.advanceTimersByTime(60) })
      expect(q('remote-sign-in')).toBeNull()
      expect(answer).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

// 2.1.3-beta.42 (#825): a question main asks while sessions are restored behind the Restoring cover. The cover is over the app, so a dialog drawn
// then would be a password box nobody can see, holding the keyboard: it waits, and the run reads the open question as an ask for the tabs of that
// machine, which are kept with its word and not begun.
describe('RemoteSignInDialog under the Restoring cover', () => {
  const sshTab = (id: string, host: string, port: number) => ({
    id, label: id, workingDirectory: '~', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'ssh', provider: 'claude',
    sshConfig: { host, port, username: 'dev', remotePath: '~' },
  })
  beforeEach(() => {
    useSessionStore.setState({ sessions: [sshTab('t1', 'Rocky.lan', 2222), sshTab('t2', 'other.lan', 22)] as never, activeSessionId: 't1' })
    act(() => { root.render(<RemoteSignInDialog suppressed />) })
  })

  it('draws nothing while it is held, and shows the question once the cover has gone', () => {
    act(() => push(ASK('p', { kind: 'password', subject: 'dev@rocky.lan' })))
    expect(q('remote-sign-in')).toBeNull()
    act(() => { root.render(<RemoteSignInDialog />) })
    expect(q('remote-sign-in')?.textContent).toContain('asks for the password of dev@rocky.lan')
  })

  // The splash covers the window after the run too (it is over it until main says it is gone): App's own expression for this dialog, pinned in
  // restore-run-wiring.test.ts, is what is rendered here, with no restoring turn left.
  it('the run over and the splash still up: a waiting question is not drawn and takes no focus; the splash gone: drawn, and its field has the focus', async () => {
    let gone = false
    const waiting = new Set<() => void>()
    window.history.replaceState(null, '', '/?splash=1')
    try {
      ;(window.electronAPI as unknown as { splash: unknown }).splash = { gone: () => gone, onGone: (cb: () => void) => { waiting.add(cb); return () => { waiting.delete(cb) } } }
      const turnGate = null as BootGate | null
      const AsAppDraws = () => {
        const splashUp = useSplashUp()
        return <RemoteSignInDialog suppressed={splashUp || turnGate === 'restoring'} />
      }
      act(() => { root.render(<AsAppDraws />) })
      act(() => push(ASK('p', { kind: 'password', subject: 'dev@rocky.lan' })))
      expect(q('remote-sign-in')).toBeNull()
      expect(document.activeElement).toBe(document.body)
      await act(async () => { gone = true; for (const cb of [...waiting]) cb() })
      expect(q('remote-sign-in')).not.toBeNull()
      expect(document.activeElement).toBe(q('remote-sign-in-value'))
    } finally {
      window.history.replaceState(null, '', '/')
    }
  })

  it('the run reads a held question as an ask: the tab of that machine waits on the user and a next one is not begun; another machine is not', () => {
    act(() => push(ASK('p', { kind: 'password', subject: 'dev@rocky.lan' })))
    expect(readTab('t1')).toEqual({ asks: 'Password sign-in' })
    expect(wouldAskTab('t1')).toBe('Password sign-in')
    expect(readTab('t2')).toBe('pending')
    expect(wouldAskTab('t2')).toBeNull()
  })

  it('a key passphrase has its own word, a terminal-only tab of the machine is read too, and an answered question is no ask', () => {
    useSessionStore.setState({ sessions: [{ ...sshTab('t1', 'rocky.lan', 2222), shellOnly: true, provider: undefined }] as never })
    act(() => push(ASK('k')))
    expect(readTab('t1')).toEqual({ asks: 'Key passphrase' })
    expect(wouldAskTab('t1')).toBe('Key passphrase')
    act(() => { root.render(<RemoteSignInDialog />) })
    act(() => { q('remote-sign-in-cancel')?.click() })
    expect(readTab('t1')).toBe('pending')
    expect(wouldAskTab('t1')).toBeNull()
  })

  it('a question whose wait has run out is no ask any more, though it was never drawn', () => {
    vi.useFakeTimers()
    try {
      act(() => push(ASK('e', { waitMs: 5_000 })))
      expect(readTab('t1')).toEqual({ asks: 'Key passphrase' })
      vi.setSystemTime(Date.now() + 5_001)
      expect(readTab('t1')).toBe('pending')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the keyboard of the sign-in box', () => {
  it('stays in a field that is typed in when the box comes', () => {
    const field = document.createElement('input')
    document.body.appendChild(field)
    field.focus()
    act(() => push(ASK('a')))
    expect(q('remote-sign-in')).not.toBeNull()
    expect(document.activeElement).toBe(field)
    field.remove()
  })

  it('goes to the box\'s own field when no other field is typed in', () => {
    act(() => push(ASK('a')))
    expect(document.activeElement).toBe(q('remote-sign-in-value'))
  })
})
