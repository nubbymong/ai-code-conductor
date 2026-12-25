// @vitest-environment jsdom
//
// A terminal whose width the app could not put right says so in its tab's own line (LEFT44 (b)), from the services
// picture, and the line goes by itself once the two agree. Made-up session ids.
import { describe, it, expect, beforeEach } from 'vitest'
import { sayWidthsOutOfStep, WIDTH_TOAST_ORIGIN } from '../../../src/renderer/components/statuses/useTitleStatusFeed'
import { usePasteHintStore } from '../../../src/renderer/stores/pasteHintStore'
import { partnerPtyIdOf } from '../../../src/shared/multi-spawn-rule'
import { hintText } from '../../../src/renderer/lib/tab-toast-words'

const A = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const B = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const shown = (id: string) => usePasteHintStore.getState().notices[id]
const line = (id: string) => { const n = shown(id); return n ? `${n.text} ${hintText(n.hint)}` : null }

beforeEach(() => { usePasteHintStore.setState({ notices: {}, hints: {}, held: {}, queued: {} }) })

describe('the tab says a width that is out of step', () => {
  it('each tab it names says it, and only until it is no longer named', () => {
    const said = new Set<string>()
    sayWidthsOutOfStep([A], said)
    expect(line(A)).toBe('This terminal\'s width is out of step. Restart puts it right.')
    expect(shown(A)).toMatchObject({ ms: null, origin: WIDTH_TOAST_ORIGIN })
    expect(shown(B)).toBeUndefined()
    sayWidthsOutOfStep([A], said)
    sayWidthsOutOfStep([B], said)
    expect(shown(A)).toBeUndefined()
    expect(line(B)).toContain('out of step')
    sayWidthsOutOfStep(undefined, said)
    expect(shown(B)).toBeUndefined()
    expect(said.size).toBe(0)
  })

  it('a second terminal of a tab is its tab\'s, and the two are one line', () => {
    const said = new Set<string>()
    sayWidthsOutOfStep([partnerPtyIdOf(A)], said)
    expect(line(A)).toContain('out of step')
    sayWidthsOutOfStep([A, partnerPtyIdOf(A)], said)
    sayWidthsOutOfStep([A], said)
    expect(line(A)).toContain('out of step')
    sayWidthsOutOfStep([], said)
    expect(shown(A)).toBeUndefined()
  })

  it('a line that needs an answer stays on top: this one waits behind it', () => {
    usePasteHintStore.getState().notify(A, { text: 'Disconnected', tone: 'error', ms: null, origin: 'lost' })
    const said = new Set<string>()
    sayWidthsOutOfStep([A], said)
    expect(shown(A)!.text).toBe('Disconnected')
    usePasteHintStore.getState().resolve(A, 'lost')
    expect(line(A)).toContain('out of step')
  })

  it('a timed note over it gives way to it again', () => {
    const said = new Set<string>()
    sayWidthsOutOfStep([A], said)
    usePasteHintStore.getState().notify(A, { text: 'Sent', tone: 'ok', ms: 5_000, origin: 'note' })
    usePasteHintStore.getState().clear(A)
    expect(line(A)).toContain('out of step')
  })
})
