import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { usePasteHintStore, type TabNoticeInput } from '../../../src/renderer/stores/pasteHintStore'
import { PASTE_MAY_BE_SENT_NOTE, PASTE_NOTES } from '../../../src/shared/clipboard-paste'

// Unit 5 W2: per-session transient paste feedback. Since 2.1.3-beta.32
// (planning #553, lane L19) each tab's notice is drawn as its toast
// (components/TabToast.tsx): one at a time in a tab, the times of the
// approved mockup's NOTES table (5 s, "May already be sent" 7 s, a send 3.2 s),
// and a notice that needs an answer, or Disconnected, waits with no time.
const st = () => usePasteHintStore.getState()
const NEEDS: TabNoticeInput = { text: 'Review 1 not delivered', hint: ['agent busy'], tone: 'needs', ms: null, origin: 'broadcast', action: { label: 'Send again', run: () => {} } }
const SENT: TabNoticeInput = { text: 'Review 1 sent', tone: 'ok', ms: 3200, origin: 'broadcast' }

describe('pasteHintStore', () => {
  beforeEach(() => { vi.useFakeTimers(); usePasteHintStore.setState({ hints: {}, notices: {}, held: {} }) })
  afterEach(() => vi.useRealTimers())

  it('shows a hint then auto-clears after 5 s (the mockup\'s paste notice; it was 3 s)', () => {
    st().show('s1', 'no image')
    expect(st().hints.s1).toBe('no image')
    vi.advanceTimersByTime(4999)
    expect(st().hints.s1).toBe('no image')
    vi.advanceTimersByTime(1)
    expect(st().hints.s1).toBeUndefined()
    expect(st().notices.s1).toBeUndefined()
  })

  it('"May already be sent" stays 7 s', () => {
    st().show('s1', PASTE_MAY_BE_SENT_NOTE)
    vi.advanceTimersByTime(6999)
    expect(st().hints.s1).toBe(PASTE_MAY_BE_SENT_NOTE)
    vi.advanceTimersByTime(1)
    expect(st().hints.s1).toBeUndefined()
  })

  it('a note handed over as a sentence is kept as given, marked to be read by its words', () => {
    st().show('s1', PASTE_NOTES['not-available'])
    expect(st().notices.s1).toMatchObject({ text: PASTE_NOTES['not-available'], tone: 'info', ms: 5000, raw: true })
  })

  it('a newer hint resets the dismiss window (the old timer does not clear it)', () => {
    st().show('s1', 'a')
    vi.advanceTimersByTime(4000)
    st().show('s1', 'b')
    vi.advanceTimersByTime(4000)
    expect(st().hints.s1).toBe('b')
    vi.advanceTimersByTime(1000)
    expect(st().hints.s1).toBeUndefined()
  })

  it('a note given its own time stays up for that time', () => {
    st().show('s1', 'long note', 6000)
    vi.advanceTimersByTime(5500)
    expect(st().hints.s1).toBe('long note')
    vi.advanceTimersByTime(500)
    expect(st().hints.s1).toBeUndefined()
  })

  it('keeps hints independent per session', () => {
    st().show('s1', 'x')
    st().show('s2', 'y')
    expect(st().hints).toEqual({ s1: 'x', s2: 'y' })
  })

  it('one notice at a time in a tab: a newer one takes its place', () => {
    st().notify('s1', SENT)
    st().show('s1', 'no image')
    expect(st().notices.s1!.text).toBe('no image')
    expect(Object.keys(st().notices)).toEqual(['s1'])
  })

  it('a notice that needs an answer waits: no time, and a timed one shown over it gives way to it again', () => {
    st().notify('s1', NEEDS)
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    st().show('s1', 'no image')
    expect(st().notices.s1!.text).toBe('no image')
    vi.advanceTimersByTime(5000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
  })

  it('a newer word from the same giver answers the one that waits: "Review 1 sent" for "Review 1 not delivered"', () => {
    st().notify('s1', NEEDS)
    st().notify('s1', SENT)
    expect(st().held.s1).toBeUndefined()
    vi.advanceTimersByTime(3200)
    expect(st().notices.s1).toBeUndefined()
  })

  it('resolve: what its giver raised goes, shown or waiting', () => {
    st().notify('s1', { ...NEEDS, origin: 'prompt' })
    st().show('s1', 'no image')
    st().resolve('s1', 'prompt')
    expect(st().held.s1).toBeUndefined()
    expect(st().notices.s1!.text).toBe('no image')
    vi.advanceTimersByTime(5000)
    expect(st().notices.s1).toBeUndefined()
  })

  it('dismiss: the named notice goes for good; clear on a timed one brings back the one that waits', () => {
    st().notify('s1', NEEDS)
    const waiting = st().notices.s1!.key
    st().show('s1', 'no image')
    st().clear('s1')
    expect(st().notices.s1!.key).toBe(waiting)
    st().dismiss('s1', waiting)
    expect(st().notices.s1).toBeUndefined()
    expect(st().held.s1).toBeUndefined()
  })

  it('the pointer on a notice stops its time; it goes 2.2 s after the pointer leaves', () => {
    st().notify('s1', SENT)
    vi.advanceTimersByTime(1000)
    st().hold('s1')
    vi.advanceTimersByTime(10_000)
    expect(st().notices.s1!.text).toBe('Review 1 sent')
    st().release('s1')
    vi.advanceTimersByTime(2199)
    expect(st().notices.s1).toBeDefined()
    vi.advanceTimersByTime(1)
    expect(st().notices.s1).toBeUndefined()
  })

  it('a notice that waits has no time to release', () => {
    st().notify('s1', NEEDS)
    st().hold('s1')
    st().release('s1')
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
  })
})
