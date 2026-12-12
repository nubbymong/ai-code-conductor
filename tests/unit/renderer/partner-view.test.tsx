// @vitest-environment jsdom
/**
 * Command buttons v1 (approved 2026-12-11; PART 2.1): per session, ONE of the
 * agent, the session's machine's partner or this computer's partner is in
 * view, and a set of partners is open (shown once in this run). Not persisted;
 * a closed tab forgets both.
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import {
  partnerViewOf, showPartner, backToAgent, togglePartner, keepSessions, isPartnerOpen, usePartnerView,
  type PartnerViews, type PartnerView,
} from '../../../src/renderer/hooks/usePartnerView'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('the partner view, per session', () => {
  it('a session nobody touched is on its agent with nothing open', () => {
    expect(partnerViewOf({}, 's1')).toEqual({ view: 'agent', open: [] })
  })

  it('one view per session: showing one session\'s partner leaves another session alone', () => {
    let v: PartnerViews = {}
    v = showPartner(v, 's1', 'here')
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'here', open: ['here'] })
    expect(partnerViewOf(v, 's2')).toEqual({ view: 'agent', open: [] })
  })

  it('both partners open at once; the one shown last is in view, in the switch\'s order', () => {
    let v: PartnerViews = {}
    v = showPartner(v, 's1', 'here')
    v = showPartner(v, 's1', 'session')
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'session', open: ['session', 'here'] })
    v = showPartner(v, 's1', 'here')
    expect(partnerViewOf(v, 's1').view).toBe('here')
    expect(isPartnerOpen(v, 's1', 'session')).toBe(true)
    expect(isPartnerOpen(v, 's1', 'here')).toBe(true)
  })

  it('back to the agent keeps both open', () => {
    let v: PartnerViews = {}
    v = showPartner(showPartner(v, 's1', 'session'), 's1', 'here')
    v = backToAgent(v, 's1')
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'agent', open: ['session', 'here'] })
  })

  it('the tool\'s own press: a partner in view goes back; on the agent, it opens the place asked for', () => {
    let v: PartnerViews = {}
    v = togglePartner(v, 's1')
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'session', open: ['session'] })
    v = showPartner(v, 's1', 'here')
    v = togglePartner(v, 's1')
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'agent', open: ['session', 'here'] })
    v = togglePartner(v, 's1', 'here')
    expect(partnerViewOf(v, 's1').view).toBe('here')
  })

  it('closing the tab forgets both', () => {
    let v: PartnerViews = {}
    v = showPartner(showPartner(v, 's1', 'session'), 's1', 'here')
    v = showPartner(v, 's2', 'session')
    v = keepSessions(v, new Set(['s2']))
    expect(partnerViewOf(v, 's1')).toEqual({ view: 'agent', open: [] })
    expect(partnerViewOf(v, 's2').view).toBe('session')
  })

  it('a change that changes nothing keeps the same record (no re-render)', () => {
    const v = showPartner({}, 's1', 'session')
    expect(showPartner(v, 's1', 'session')).toBe(v)
    expect(keepSessions(v, new Set(['s1']))).toBe(v)
    const back = backToAgent(v, 's1')
    expect(backToAgent(back, 's1')).toBe(back)
  })
})

describe('usePartnerView', () => {
  it('keeps the record for the sessions open now, and forgets a closed tab', () => {
    let api: PartnerView | null = null
    function Probe({ ids }: { ids: string[] }) { api = usePartnerView(ids); return null }
    const host = document.createElement('div')
    const root = createRoot(host)
    act(() => { root.render(<Probe ids={['s1', 's2']} />) })
    act(() => { api!.show('s1', 'here'); api!.show('s2', 'session') })
    expect(api!.viewOf('s1')).toEqual({ view: 'here', open: ['here'] })
    act(() => { api!.back('s1') })
    expect(api!.viewOf('s1')).toEqual({ view: 'agent', open: ['here'] })
    act(() => { root.render(<Probe ids={['s2']} />) })
    expect(api!.viewOf('s1')).toEqual({ view: 'agent', open: [] })
    expect(api!.viewOf('s2').view).toBe('session')
    act(() => { root.unmount() })
  })
})
