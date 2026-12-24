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
