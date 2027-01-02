// @vitest-environment jsdom
/**
 * useOfferStanding (2.1.3-beta.43, WAIT42 PR 8, #825): the window's one question to the machines, as the renderer asks it. What it must catch: a
 * question asked for an offer with no session kept on a machine; an argument sent with it; asking that goes on after every machine has answered, after
 * a refusal, or after the offer was answered; a late reply changing the view; Checking said before one second has gone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useOfferStanding, OFFER_POLL_MS, OFFER_SLOW_MS, type OfferStandingView } from '../../../src/renderer/hooks/useOfferStanding'
import type { SessionState } from '../../../src/renderer/types/electron'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const kept = { id: 'a', label: 'a', sessionType: 'ssh', remoteVia: 'helper', remoteDid: '1'.repeat(32), sshConfig: { host: 'ridge', port: 22, username: 'dev', remotePath: '~', detachable: true } }
const offer = (sessions: unknown[]): SessionState => ({ sessions, activeSessionId: null, savedAt: 1 }) as SessionState

const offerStanding = vi.fn<(...a: unknown[]) => Promise<unknown>>()
let view: OfferStandingView
function Host({ of }: { of: SessionState | null }) {
  view = useOfferStanding(of)
  return null
}
let container: HTMLDivElement
let root: Root
const draw = async (of: SessionState | null): Promise<void> => { await act(async () => { root.render(<Host of={of} />) }) }
const tick = async (ms: number): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

beforeEach(() => {
  vi.useFakeTimers()
  offerStanding.mockReset()
  ;(window as any).electronAPI = { session: { offerStanding } }
  container = document.createElement('div')
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  vi.useRealTimers()
})

describe('the window\'s question to the machines', () => {
  it('is not asked for an offer with no session kept on a machine, nor with no offer', async () => {
    await draw(offer([{ id: 'l', label: 'l', sessionType: 'local' }]))
    await draw(null)
    await tick(5_000)
    expect(offerStanding).not.toHaveBeenCalled()
    expect(view).toEqual({ answers: {}, done: true, slow: false })
  })

  it('is asked with no argument until every machine has answered, and says Checking is due only after a second', async () => {
    offerStanding.mockResolvedValue({ answers: {}, done: false })
    await draw(offer([kept]))
    expect(offerStanding).toHaveBeenCalledTimes(1)
    expect(offerStanding.mock.calls[0]).toEqual([])
    await tick(OFFER_SLOW_MS - 1)
    expect(view.slow).toBe(false)
    await tick(1)
    expect(view).toMatchObject({ done: false, slow: true })
    offerStanding.mockResolvedValue({ answers: { a: 'held' }, done: true })
    await tick(OFFER_POLL_MS)
    expect(view).toMatchObject({ answers: { a: 'held' }, done: true })
    const asked = offerStanding.mock.calls.length
    await tick(10 * OFFER_POLL_MS)
    expect(offerStanding).toHaveBeenCalledTimes(asked)
  })

  it('a refusal ends the asking, and nothing is said to be checking', async () => {
    offerStanding.mockResolvedValue(null)
    await draw(offer([kept]))
    await tick(10 * OFFER_POLL_MS)
    expect(offerStanding).toHaveBeenCalledTimes(1)
    expect(view.done).toBe(true)
  })

  it('after the offer is answered nothing more is asked, and a late reply changes nothing', async () => {
    let reply: (v: unknown) => void = () => undefined
    offerStanding.mockImplementation(() => new Promise((r) => { reply = r }))
    await draw(offer([kept]))
    await draw(null)
    const before = view
    await act(async () => { reply({ answers: { a: 'ended' }, done: true }) })
    await tick(10 * OFFER_POLL_MS)
    expect(offerStanding).toHaveBeenCalledTimes(1)
    expect(view).toBe(before)
  })
})

// Recheck of PR 8 (MINOR): a machine that was not reached was never asked again while the window stood, so its sessions read Unreachable for as long
// as the user left the window there, however soon the machine came back. Main looks at it again after a minute (OFFER_RETRY_MS); the window asks.
describe('a machine that does not answer is asked again while the window stands', () => {
  const NO_ANSWER = { answers: { a: 'no-answer' }, done: true }
  /** Ticks until the question has been asked `calls` times, and says how long that took. */
  const until = async (calls: number): Promise<number> => {
    let gone = 0
    while (offerStanding.mock.calls.length < calls && gone < 90_000) { await tick(100); gone += 100 }
    return gone
  }

  it('once a minute, never sooner; the word stands while it is looked at, and goes when the machine answers', async () => {
    offerStanding.mockResolvedValue(NO_ANSWER)
    await draw(offer([kept]))
    expect(view).toMatchObject({ answers: { a: 'no-answer' }, done: true })
    // Main's next look is under way at the second ask: it says nothing of this session yet.
    offerStanding.mockReset()
    offerStanding.mockResolvedValue({ answers: {}, done: false })
    const gone = await until(1)
    expect(gone).toBeGreaterThanOrEqual(60_000)
    expect(gone).toBeLessThanOrEqual(62_000)
    expect(offerStanding.mock.calls[0]).toEqual([])
    expect(view, 'no flicker: what was heard stands').toMatchObject({ answers: { a: 'no-answer' }, done: true })
    offerStanding.mockResolvedValue({ answers: { a: 'held' }, done: true })
    await tick(OFFER_POLL_MS)
    expect(view.answers).toEqual({ a: 'held' })
    const asked = offerStanding.mock.calls.length
    await tick(5 * 60_000)
    expect(offerStanding, 'every machine has answered: nothing more is asked').toHaveBeenCalledTimes(asked)
  })

  it('an ended session is said to be ended, and the slow asking has no limit while the window stands', async () => {
    offerStanding.mockResolvedValue(NO_ANSWER)
    await draw(offer([kept]))
    await tick(200 * 61_000)
    expect(offerStanding.mock.calls.length).toBeGreaterThan(190)
    offerStanding.mockResolvedValue({ answers: { a: 'ended' }, done: true })
    await tick(61_000)
    expect(view.answers).toEqual({ a: 'ended' })
  })

  it('the word goes when the machine answers and says nothing of the session: its helper did not run', async () => {
    offerStanding.mockResolvedValue(NO_ANSWER)
    await draw(offer([kept]))
    expect(view.answers).toEqual({ a: 'no-answer' })
    offerStanding.mockReset()
    offerStanding.mockResolvedValue({ answers: {}, done: true })
    await tick(61_000)
    expect(view.answers).toEqual({})
    await tick(5 * 61_000)
    expect(offerStanding, 'every machine has answered: nothing more is asked').toHaveBeenCalledTimes(1)
  })

  it('each slow ask is followed at the fast pace, however many asks have gone before it', async () => {
    // Every look takes nine more fast asks than the slow one that started it: ten asks a minute, far past 120 in all.
    let asks = 0
    offerStanding.mockImplementation(async () => (asks++ % 10 === 0 ? NO_ANSWER : { answers: {}, done: false }))
    await draw(offer([kept]))
    await tick(20 * (61_000 + 9 * OFFER_POLL_MS))
    expect(offerStanding).toHaveBeenCalledTimes(1 + 20 * 10)
    await tick(61_000)
    expect(offerStanding).toHaveBeenCalledTimes(202)
    await tick(OFFER_POLL_MS)
    expect(offerStanding, 'fast again, as at the start').toHaveBeenCalledTimes(203)
  })

  it('nothing is asked once the window is answered, or gone', async () => {
    offerStanding.mockResolvedValue(NO_ANSWER)
    await draw(offer([kept]))
    await draw(null)
    await tick(5 * 61_000)
    expect(offerStanding).toHaveBeenCalledTimes(1)
    await draw(offer([kept]))
    expect(offerStanding).toHaveBeenCalledTimes(2)
    act(() => { root.unmount() })
    root = createRoot(container)
    await tick(5 * 61_000)
    expect(offerStanding).toHaveBeenCalledTimes(2)
  })
})

// Recheck of PR 8 (NIT): the fast asking has an end, and nothing held it.
describe('the fast asking ends', () => {
  it('a question never done is put 120 times and no more', async () => {
    offerStanding.mockResolvedValue({ answers: {}, done: false })
    await draw(offer([kept]))
    await tick(400 * OFFER_POLL_MS)
    expect(offerStanding).toHaveBeenCalledTimes(120)
    await tick(5 * 61_000)
    expect(offerStanding).toHaveBeenCalledTimes(120)
  })
})
