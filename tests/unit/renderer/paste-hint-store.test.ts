import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { usePasteHintStore, type TabNoticeInput } from '../../../src/renderer/stores/pasteHintStore'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'

// Unit 5 W2: per-session transient paste feedback. Since 2.1.3-beta.32
// (lane L19) each tab's notice is drawn as its toast
// (components/TabToast.tsx): one at a time in a tab, the times of the
// approved mockup's NOTES table (5 s, a send 3.2 s),
// and a notice that needs an answer, or Disconnected, waits with no time.
const st = () => usePasteHintStore.getState()
const NEEDS: TabNoticeInput = { text: 'Review 1 not delivered', hint: ['agent busy'], tone: 'needs', ms: null, origin: 'broadcast', action: { label: 'Send again', run: () => {} } }
const SENT: TabNoticeInput = { text: 'Review 1 sent', tone: 'ok', ms: 3200, origin: 'broadcast' }

describe('pasteHintStore', () => {
  beforeEach(() => { vi.useFakeTimers(); usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} }) })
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

  it('a note handed over as a sentence is kept as given, marked to be read by its words', () => {
    st().show('s1', PICTURE_ROWS['not-available'].note)
    expect(st().notices.s1).toMatchObject({ text: PICTURE_ROWS['not-available'].note, tone: 'info', ms: 5000, raw: true })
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

// Lane L19 recheck MINOR 2: a start's notes (once a bar above the terminal)
// are the tab's toast. One given while another is up waits its turn, so each
// is seen; its time starts only once the tab's toast draws it, as the bar
// stayed until it was read.
describe('pasteHintStore: a start\'s notes', () => {
  beforeEach(() => { vi.useFakeTimers(); usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} }) })
  afterEach(() => vi.useRealTimers())
  const START = (text: string, origin = 'start:s1'): TabNoticeInput => ({ text, raw: true, tone: 'info', ms: 7000, origin, queue: true, untilSeen: true })

  it('its time starts only once it is seen; then it goes after it', () => {
    st().notify('s1', START('one'))
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('one')
    st().seen('s1', st().notices.s1!.key)
    vi.advanceTimersByTime(6999)
    expect(st().notices.s1!.text).toBe('one')
    vi.advanceTimersByTime(1)
    expect(st().notices.s1).toBeUndefined()
  })

  it('seen again (a redraw) does not start its time again; a key not on show starts nothing', () => {
    st().notify('s1', START('one'))
    const key = st().notices.s1!.key
    st().seen('s1', key)
    vi.advanceTimersByTime(5000)
    st().seen('s1', key)
    st().seen('s1', key + 100)
    vi.advanceTimersByTime(2000)
    expect(st().notices.s1).toBeUndefined()
  })

  it('covered, then off the line for another word: back on show, its time waits until it is seen again', () => {
    st().notify('s1', START('one'))
    const key = st().notices.s1!.key
    st().seen('s1', key)
    vi.advanceTimersByTime(3000)
    st().cover('s1', key)
    st().show('s1', 'no image')
    expect(st().notices.s1!.text).toBe('no image')
    vi.advanceTimersByTime(5000)
    expect(st().notices.s1!.text).toBe('one')
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('one')
    st().seen('s1', key)
    vi.advanceTimersByTime(7000)
    expect(st().notices.s1).toBeUndefined()
  })

  it('a second one while the first is up waits its turn behind it, and comes on show when the first goes', () => {
    st().notify('s1', START('one'))
    st().notify('s1', START('two'))
    expect(st().notices.s1!.text).toBe('one')
    expect(st().queued.s1!.map((n) => n.text)).toEqual(['two'])
    st().seen('s1', st().notices.s1!.key)
    vi.advanceTimersByTime(7000)
    expect(st().notices.s1!.text).toBe('two')
    expect(st().queued.s1).toBeUndefined()
    // Its own time waits until it is seen in turn.
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('two')
    st().clear('s1')
    expect(st().notices.s1).toBeUndefined()
  })

  it('a start note with a time never covers a notice that needs an answer: it waits until that is answered', () => {
    st().notify('s1', NEEDS)
    st().notify('s1', START('one'))
    st().notify('s1', START('two'))
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    st().dismiss('s1', st().notices.s1!.key)
    expect(st().notices.s1!.text).toBe('one')
    st().clear('s1')
    expect(st().notices.s1!.text).toBe('two')
    st().clear('s1')
    expect(st().notices.s1).toBeUndefined()
  })

  it('one that needs an answer, arriving second, is on show at once; the start note waits, and then has its time', () => {
    st().notify('s1', START('one'))
    st().seen('s1', st().notices.s1!.key)
    vi.advanceTimersByTime(3000)
    st().notify('s1', NEEDS)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    vi.advanceTimersByTime(60_000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    st().dismiss('s1', st().notices.s1!.key)
    expect(st().notices.s1!.text).toBe('one')
    vi.advanceTimersByTime(6999)
    expect(st().notices.s1!.text).toBe('one')
    vi.advanceTimersByTime(1)
    expect(st().notices.s1).toBeUndefined()
  })

  it('one that needs an answer and asks to wait behind (an older count) still goes before a start note that is up', () => {
    st().notify('s1', START('one'))
    st().notify('s1', { ...NEEDS, behind: true })
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    st().dismiss('s1', st().notices.s1!.key)
    expect(st().notices.s1!.text).toBe('one')
  })

  it('a short note shown over one that needs an answer gives way to it, not to a start note that waits', () => {
    st().notify('s1', NEEDS)
    st().notify('s1', START('one'))
    st().show('s1', 'no image')
    expect(st().notices.s1!.text).toBe('no image')
    vi.advanceTimersByTime(5000)
    expect(st().notices.s1!.text).toBe('Review 1 not delivered')
    expect(st().queued.s1!.map((n) => n.text)).toEqual(['one'])
  })

  it('resolve of its giver takes it from the queue too; dismiss of a queued key takes that one only', () => {
    st().notify('s1', START('one', 'start:s1'))
    st().notify('s1', START('two', 'start:s1-partner'))
    st().notify('s1', START('three', 'start:s1'))
    st().dismiss('s1', st().queued.s1![0].key)
    expect(st().queued.s1!.map((n) => n.text)).toEqual(['three'])
    st().resolve('s1', 'start:s1')
    expect(st().notices.s1).toBeUndefined()
    expect(st().queued.s1).toBeUndefined()
  })
})
