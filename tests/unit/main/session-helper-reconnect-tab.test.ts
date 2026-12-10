/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2): the manager's
 * entry for the status line's Reconnect on a tab on this computer that the
 * session helper holds (SessionHelperManager.reconnectTab). It asks the
 * terminals of that tab, by its id, to attach again (HelperPty
 * reconnectByHand) and nothing else: no terminal of another tab is asked, a
 * tab started again while its earlier terminal still ends answers by its live
 * one, and a tab it does not hold answers gone. That a terminal attaches
 * again, and never ends or starts, is session-helper-flow.test.ts.
 *
 * PURE: the manager with no helper (its constructor reads nothing), its live
 * terminals stand-ins.
 *
 * Mutants this must catch: another tab's terminal asked; the first answer
 * taken when a later terminal of the tab would attach again; `linked` lost to
 * `gone`.
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('node-pty is not used in this file') } }))

const { SessionHelperManager } = await import('../../../src/main/session-helper/manager')

type Answer = 'started' | 'linked' | 'gone'

function manager(terminals: Array<{ label: string; answer: Answer }>) {
  const m = new SessionHelperManager({ platform: 'win32', root: 'Z:\\not-made', bundled: 'Z:\\not-made\\helper.exe' })
  const asked: string[] = []
  const live = (m as unknown as { live: Map<string, unknown> }).live
  terminals.forEach((t, i) => {
    live.set(`sid-${i}`, { label: t.label, reconnectByHand: () => { asked.push(`${t.label}#${i}`); return t.answer } })
  })
  return { m, asked }
}

describe('SessionHelperManager.reconnectTab', () => {
  it('asks only the tab\'s own terminal, and says what it did', () => {
    const { m, asked } = manager([{ label: 'tab-a', answer: 'linked' }, { label: 'tab-b', answer: 'started' }])
    expect(m.reconnectTab('tab-b')).toBe('started')
    expect(asked).toEqual(['tab-b#1'])
  })

  it('a tab started again: its earlier terminal still ending answers gone, its live one attaches again', () => {
    const { m } = manager([{ label: 'tab-a', answer: 'gone' }, { label: 'tab-a', answer: 'started' }])
    expect(m.reconnectTab('tab-a')).toBe('started')
  })

  it('a link that is up is said so, over an earlier terminal that is gone', () => {
    const { m } = manager([{ label: 'tab-a', answer: 'linked' }, { label: 'tab-a', answer: 'gone' }])
    expect(m.reconnectTab('tab-a')).toBe('linked')
  })

  it('a tab it holds no terminal of answers gone', () => {
    const { m, asked } = manager([{ label: 'tab-a', answer: 'started' }])
    expect(m.reconnectTab('tab-z')).toBe('gone')
    expect(asked).toEqual([])
  })
})
