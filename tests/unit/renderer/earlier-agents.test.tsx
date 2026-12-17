// @vitest-environment jsdom
/**
 * Earlier agents (2.1.3-beta.39, nothing lost): the one quiet entry on the
 * Cloud Agents page that lets a user who saved agents before cloud agents was
 * retired see every one of them and copy its prompt and output, read-only.
 *
 *  - No entry at all when the list is empty, when it cannot be read, and when
 *    the answer is not a list. With agents: "Earlier agents" and its count.
 *  - It opens a dialog of the shipped parts: a row is the name, the status
 *    word (Completed, Failed, Cancelled or Stopped) and the date; opening one
 *    shows Prompt, then Output (asked for when the row opens, and again when it
 *    is opened again if the first read failed), then Error when there is one.
 *    Each copy button sits on its block's label line, so it is in view whenever
 *    the block's top is: Copy prompt beside Prompt, Copy output beside Output.
 *  - A copy reads Copied for a moment, then the button's own words again.
 *  - Display only: names, prompts, outputs and errors have controls and bidi
 *    characters turned to spaces, line by line (newlines stay); the buttons
 *    copy the saved text exactly.
 *  - No sentence anywhere: the dialog's whole text is the closed list of its
 *    words, plus what the saved agents say themselves.
 *  - Nothing is started, stopped, removed or cleared: only the list and one
 *    output are ever asked for.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, Activity } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { EarlierAgentRow } from '../../../src/shared/types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: EarlierAgents } = await import('../../../src/renderer/components/EarlierAgents')

type Fn = ReturnType<typeof vi.fn>
const api = (window as any).electronAPI.cloudAgent as Record<string, Fn>

const DAY = 24 * 60 * 60_000
const NOW = Date.now()
/** The date as the Machines page writes "Last seen": "14 Nov", with its year in another year. */
const dateOf = (at: number) => {
  const sameYear = new Date(at).getFullYear() === new Date().getFullYear()
  return new Date(at).toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

const DOCS: EarlierAgentRow = { id: 'ca-done', name: 'Docs', prompt: 'Write the docs\r\nand the index', status: 'completed', at: NOW - 3 * DAY, hasOutput: true }
const TIDY: EarlierAgentRow = { id: 'ca-running', name: 'Nightly tidy', prompt: 'Tidy the imports', status: 'stopped', at: NOW - 40 * DAY, hasOutput: true, error: 'It stopped: exit 1' }
const OUTPUTS: Record<string, string> = { 'ca-done': 'done\r\nline two  \n\ttabbed', 'ca-running': 'half way' }

let container: HTMLDivElement
let root: Root
let writeText: Fn
let scrolled: Fn

const answer = (rows: unknown) => api.list.mockImplementation(() => Promise.resolve(rows))
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const mount = async () => { await act(async () => { root.render(<EarlierAgents />) }); await flush() }
// The dialog is drawn on the page itself (PagePortal), outside the box the entry stands in: read the whole page.
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const all = (id: string) => [...document.body.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).click() }); await flush() }
const openDialog = async () => { await click(q('earlier-agents-open')) }
const openRow = async (n: number) => { await click(all('earlier-agent-row')[n]) }
const buttonNamed = (name: string) => [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLElement | undefined
/** Every text node under the dialog, trimmed, empty ones left out. */
const texts = (el: Element): string[] => {
  const out: string[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent?.trim()) out.push(n.textContent)
  return out
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockClear?.()
  answer([DOCS, TIDY])
  api.getOutput.mockImplementation((id: string) => Promise.resolve(OUTPUTS[id] ?? ''))
  writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  scrolled = vi.fn()
  ;(Element.prototype as any).scrollIntoView = scrolled
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  vi.useRealTimers()
  act(() => { root.unmount() })
  container.remove()
  api.list.mockImplementation(() => Promise.resolve([]))
  api.getOutput.mockImplementation(() => Promise.resolve(''))
})

describe('the entry', () => {
  it('is not there for a user with no saved agent', async () => {
    answer([])
    await mount()
    expect(api.list).toHaveBeenCalledTimes(1)
    expect(container.innerHTML).toBe('')
  })

  it('is not there when the list cannot be read', async () => {
    api.list.mockImplementation(() => Promise.reject(new Error('no')))
    await mount()
    expect(container.innerHTML).toBe('')
  })

  it('is not there when the answer is not a list', async () => {
    for (const bad of [undefined, null, {}, 'text', 3]) {
      answer(bad)
      await mount()
      expect(container.innerHTML, String(bad)).toBe('')
      await act(async () => { root.render(null) })
    }
  })

  it('shows Earlier agents and its count for two agents, and nothing else', async () => {
    await mount()
    const entry = q('earlier-agents-open')!
    expect(entry.tagName).toBe('BUTTON')
    expect(texts(entry)).toEqual(['Earlier agents', '2'])
    expect(q('earlier-agents-count')!.textContent).toBe('2')
    expect(container.textContent).toBe('Earlier agents2')
    expect(q('earlier-agents-dialog')).toBeNull()
  })

  it('centres its two words in the button, the count on the words\' baseline inside', async () => {
    await mount()
    const entry = q('earlier-agents-open')!
    expect(entry.className).toMatch(/\bitems-center\b/)
    expect(entry.className).not.toMatch(/\bitems-baseline\b/)
    const inner = entry.firstElementChild as HTMLElement
    expect(inner.className).toMatch(/\bitems-baseline\b/)
    expect([...inner.children].map((c) => c.textContent)).toEqual(['Earlier agents', '2'])
  })

  it('asks for the list once and for nothing else until it is opened', async () => {
    await mount()
    expect(api.list).toHaveBeenCalledTimes(1)
    expect(api.list).toHaveBeenCalledWith()
    const asked = Object.entries(api).filter(([, f]) => f.mock.calls.length > 0).map(([name]) => name)
    expect(asked).toEqual(['list'])
  })
})

describe('the dialog', () => {
  it('opens titled Earlier agents, with a Close, and closes with it', async () => {
    await mount()
    await openDialog()
    const dialog = q('earlier-agents-dialog')!
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.querySelector('h2')!.textContent).toBe('Earlier agents')
    expect(dialog.getAttribute('aria-labelledby')).toBe(dialog.querySelector('h2')!.id)
    await click(buttonNamed('Close')!)
    expect(q('earlier-agents-dialog')).toBeNull()
  })

  it('is drawn on the page itself, outside the box the entry stands in: a size container would place it and clip it', async () => {
    await mount()
    await openDialog()
    const overlay = q('earlier-agents-overlay')!
    expect(container.contains(overlay)).toBe(false)
    expect(overlay.parentElement).toBe(document.body)
    expect(container.textContent).toBe('Earlier agents2')
  })

  it('closes with Escape', async () => {
    await mount()
    await openDialog()
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(q('earlier-agents-dialog')).toBeNull()
  })

  it('lists every agent in the order main gives, each as its name, status word and date', async () => {
    await mount()
    await openDialog()
    const rows = all('earlier-agent-row')
    expect(rows).toHaveLength(2)
    expect(texts(rows[0])).toEqual(['Docs', 'Completed', dateOf(DOCS.at)])
    expect(texts(rows[1])).toEqual(['Nightly tidy', 'Stopped', dateOf(TIDY.at)])
  })

  it('gives the status and the date a slot each, right-aligned, kept when an agent has no date', async () => {
    answer([DOCS, { ...TIDY, id: 'ca-nodate', at: 0 }])
    await mount()
    await openDialog()
    for (const row of all('earlier-agent-row')) {
      const slots = [...row.children] as HTMLElement[]
      expect(slots).toHaveLength(3)
      for (const slot of slots.slice(1)) expect(slot.className).toMatch(/\btext-right\b/)
      // The status keeps its own width; the date has a least width and never wraps, in any locale's format.
      expect(slots[1].className).toMatch(/\bw-\[68px\]/)
      expect(slots[2].className).toMatch(/\bmin-w-\[84px\]/)
      expect(slots[2].className).toMatch(/\bwhitespace-nowrap\b/)
      expect(slots[2].className).not.toMatch(/(^|\s)w-\[/)
    }
    const nodate = all('earlier-agent-row')[1]
    expect(nodate.children[2].textContent).toBe('')
    expect(texts(nodate)).toEqual(['Nightly tidy', 'Stopped'])
  })

  it('holds the whole name in its title, as shown, where the row cuts it', async () => {
    const long = 'A very long agent name that the row cuts with an ellipsis\u202e and shows nowhere else'
    answer([{ id: 'ca-long', name: long, prompt: 'p', status: 'completed', at: NOW, hasOutput: false }])
    await mount()
    await openDialog()
    const name = all('earlier-agent-row')[0].children[0] as HTMLElement
    // The bidi character is a space of its own, beside the one already there.
    expect(name.title).toBe('A very long agent name that the row cuts with an ellipsis  and shows nowhere else')
    expect(name.textContent).toBe(name.title)
  })

  it('keeps the panel\'s top edge where it is, so opening a row moves nothing above it', async () => {
    await mount()
    await openDialog()
    const overlay = q('earlier-agents-overlay')!
    expect(overlay.style.alignItems).toBe('flex-start')
    expect(overlay.style.paddingTop).not.toBe('')
    await openRow(1)
    expect(overlay.style.alignItems).toBe('flex-start')
  })

  it('writes each of the four status words', async () => {
    const at = NOW - DAY
    answer((['completed', 'failed', 'cancelled', 'stopped'] as const).map((status, i) => ({ id: `ca-${i}`, name: `A${i}`, prompt: '', status, at, hasOutput: false })))
    await mount()
    await openDialog()
    expect(all('earlier-agent-row').map((r) => texts(r)[1])).toEqual(['Completed', 'Failed', 'Cancelled', 'Stopped'])
  })

  it('shows no output, prompt or error until a row is opened', async () => {
    await mount()
    await openDialog()
    expect(q('earlier-agent-detail')).toBeNull()
    expect(api.getOutput).not.toHaveBeenCalled()
    expect(buttonNamed('Copy prompt')).toBeUndefined()
  })
})

describe('opening a row', () => {
  it('asks for that agent\'s output once, and shows Prompt, Output and Error in that order', async () => {
    await mount()
    await openDialog()
    await openRow(1)
    expect(api.getOutput).toHaveBeenCalledTimes(1)
    expect(api.getOutput).toHaveBeenCalledWith('ca-running')
    const detail = q('earlier-agent-detail')!
    expect(texts(detail)).toEqual(['Prompt', 'Copy prompt', 'Tidy the imports', 'Output', 'Copy output', 'half way', 'Error', 'It stopped: exit 1'])
  })

  it('puts each copy button on its block\'s label line, before the block, so it is in view when the block\'s top is', async () => {
    await mount()
    await openDialog()
    await openRow(1)
    const detail = q('earlier-agent-detail')!
    for (const [label, button, block] of [['Prompt', 'Copy prompt', 'Tidy the imports'], ['Output', 'Copy output', 'half way']]) {
      const head = [...detail.querySelectorAll('[data-testid="earlier-agent-part-head"]')].find((h) => h.textContent?.startsWith(label)) as HTMLElement
      expect(head, label).toBeTruthy()
      expect([...head.querySelectorAll('button')].map((b) => b.textContent)).toEqual([button])
      const pre = [...detail.querySelectorAll('pre')].find((p) => p.textContent === block)!
      expect(head.compareDocumentPosition(pre) & Node.DOCUMENT_POSITION_FOLLOWING, label).toBeTruthy()
      expect(head.parentElement, label).toBe(pre.parentElement)
    }
    // No button is left under the blocks: every one is on a label line.
    const buttons = [...detail.querySelectorAll('button')]
    expect(buttons).toHaveLength(2)
    expect(buttons.every((b) => b.closest('[data-testid="earlier-agent-part-head"]'))).toBe(true)
  })

  it('brings the opened row into view when it opens, and does not scroll when it closes', async () => {
    answer([{ ...TIDY, hasOutput: false }, DOCS])
    await mount()
    await openDialog()
    expect(scrolled).not.toHaveBeenCalled()
    await openRow(0)
    expect(scrolled).toHaveBeenCalledTimes(1)
    expect(scrolled.mock.contexts[0]).toBe(all('earlier-agent-item')[0])
    expect(scrolled.mock.calls[0][0]).toEqual({ block: 'nearest' })
    await openRow(0)
    expect(scrolled).toHaveBeenCalledTimes(1)
  })

  it('brings a row with an output into view on the click and again when the output is read, and not when it closes', async () => {
    await mount()
    await openDialog()
    await openRow(1)
    expect(scrolled).toHaveBeenCalledTimes(2)
    await openRow(1)
    expect(scrolled).toHaveBeenCalledTimes(2)
  })

  it('brings the open row into view again when its output arrives, so the block and Copy output are in view', async () => {
    let settle!: (v: string) => void
    api.getOutput.mockImplementationOnce(() => new Promise<string>((r) => { settle = r }))
    await mount()
    await openDialog()
    await openRow(1)
    // On the click: the row, with its output still being read.
    expect(scrolled).toHaveBeenCalledTimes(1)
    await act(async () => { settle('half way') })
    await flush()
    // The block has grown below the fold: the row is brought into view again, the nearest way.
    expect(scrolled).toHaveBeenCalledTimes(2)
    expect(scrolled.mock.contexts[1]).toBe(all('earlier-agent-item')[1])
    expect(scrolled.mock.calls[1][0]).toEqual({ block: 'nearest' })
  })

  it('does not scroll for the late answer of a row that is no longer open', async () => {
    let settle!: (v: string) => void
    api.getOutput.mockImplementationOnce(() => new Promise<string>((r) => { settle = r }))
    await mount()
    await openDialog()
    await openRow(0) // its output is pending
    await openRow(1) // the other row: its own output comes at once
    const settled = scrolled.mock.calls.length
    await act(async () => { settle('late output') })
    await flush()
    expect(scrolled).toHaveBeenCalledTimes(settled)
  })

  it('does not scroll for the late answer of a row that was closed', async () => {
    let settle!: (v: string) => void
    api.getOutput.mockImplementationOnce(() => new Promise<string>((r) => { settle = r }))
    await mount()
    await openDialog()
    await openRow(0)
    await openRow(0) // closed, its output still pending
    const settled = scrolled.mock.calls.length
    await act(async () => { settle('late output') })
    await flush()
    expect(scrolled).toHaveBeenCalledTimes(settled)
  })

  it('shows no Error when there is none', async () => {
    await mount()
    await openDialog()
    await openRow(0)
    const detail = q('earlier-agent-detail')!
    expect(texts(detail).filter((t) => t === 'Error')).toEqual([])
    expect(texts(detail).slice(0, 6)).toEqual(['Prompt', 'Copy prompt', 'Write the docs\nand the index', 'Output', 'Copy output', 'done\nline two  \n tabbed'])
  })

  it('does not ask again when the row is closed and opened, and asks for the next row\'s own', async () => {
    await mount()
    await openDialog()
    await openRow(0)
    await openRow(0)
    expect(q('earlier-agent-detail')).toBeNull()
    await openRow(0)
    expect(q('earlier-agent-detail')).not.toBeNull()
    expect(api.getOutput).toHaveBeenCalledTimes(1)
    await openRow(1)
    expect(api.getOutput.mock.calls).toEqual([['ca-done'], ['ca-running']])
    expect(all('earlier-agent-detail')).toHaveLength(1)
  })

  it('leaves out what an agent did not save: no Output, no Prompt, and no button for either', async () => {
    answer([{ id: 'ca-bare', name: 'Bare', prompt: '', status: 'failed', at: NOW, hasOutput: false, error: 'It failed' }])
    await mount()
    await openDialog()
    await openRow(0)
    expect(api.getOutput).not.toHaveBeenCalled()
    expect(texts(q('earlier-agent-detail')!)).toEqual(['Error', 'It failed'])
    expect(buttonNamed('Copy prompt')).toBeUndefined()
    expect(buttonNamed('Copy output')).toBeUndefined()
  })

  it('a failed read of the output shows the rest and does not break the dialog', async () => {
    api.getOutput.mockImplementation(() => Promise.reject(new Error('no')))
    await mount()
    await openDialog()
    await openRow(1)
    const detail = q('earlier-agent-detail')!
    expect(texts(detail)).toContain('Tidy the imports')
    expect(q('earlier-agents-dialog')).not.toBeNull()
  })

  it('an output that could not be read says Not read under its label, with no Copy output, and is asked for again when the row is opened again', async () => {
    api.getOutput.mockImplementationOnce(() => Promise.reject(new Error('locked')))
    await mount()
    await openDialog()
    await openRow(1)
    expect(texts(q('earlier-agent-detail')!)).toEqual(['Prompt', 'Copy prompt', 'Tidy the imports', 'Output', 'Not read', 'Error', 'It stopped: exit 1'])
    expect(buttonNamed('Copy output')).toBeUndefined()
    expect(api.getOutput).toHaveBeenCalledTimes(1)
    await openRow(1) // closes
    await openRow(1) // opens again: asks again
    expect(api.getOutput).toHaveBeenCalledTimes(2)
    expect(texts(q('earlier-agent-detail')!)).toEqual(['Prompt', 'Copy prompt', 'Tidy the imports', 'Output', 'Copy output', 'half way', 'Error', 'It stopped: exit 1'])
    // Read, it is kept: opened a third time it asks for nothing.
    await openRow(1)
    await openRow(1)
    expect(api.getOutput).toHaveBeenCalledTimes(2)
  })

  it('an output that comes back empty for an agent that saved one is Not read too, and asked for again', async () => {
    api.getOutput.mockImplementationOnce(() => Promise.resolve(''))
    await mount()
    await openDialog()
    await openRow(0)
    expect(texts(q('earlier-agent-detail')!)).toEqual(['Prompt', 'Copy prompt', 'Write the docs\nand the index', 'Output', 'Not read'])
    await openRow(0)
    await openRow(0)
    expect(api.getOutput).toHaveBeenCalledTimes(2)
    expect(texts(q('earlier-agent-detail')!)).toContain('Copy output')
  })

  it('says nothing about the output while it is still being read, and no second request goes out for a row closed and opened meanwhile', async () => {
    let settle!: (v: string) => void
    api.getOutput.mockImplementationOnce(() => new Promise<string>((r) => { settle = r }))
    await mount()
    await openDialog()
    await openRow(0)
    expect(texts(q('earlier-agent-detail')!)).toEqual(['Prompt', 'Copy prompt', 'Write the docs\nand the index'])
    await openRow(0)
    await openRow(0)
    expect(api.getOutput).toHaveBeenCalledTimes(1)
    await act(async () => { settle('late output') })
    await flush()
    expect(texts(q('earlier-agent-detail')!)).toContain('late output')
  })
})

describe('copying', () => {
  it('Copy prompt writes the saved prompt exactly, newlines and all', async () => {
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy prompt')!)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith('Write the docs\r\nand the index')
  })

  it('Copy output writes the saved output exactly, not what is shown', async () => {
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy output')!)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith('done\r\nline two  \n\ttabbed')
  })

  it('copies the saved text even where the shown text has controls turned to spaces', async () => {
    const prompt = 'run\u001b[31m now\u202e!'
    const output = 'a\u001b[0mb\nsecond\u202eline'
    answer([{ id: 'ca-x', name: 'X', prompt, status: 'completed', at: NOW, hasOutput: true }])
    api.getOutput.mockImplementation(() => Promise.resolve(output))
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy prompt')!)
    await click(buttonNamed('Copy output')!)
    expect(writeText.mock.calls).toEqual([[prompt], [output]])
  })

  it('the button reads Copied for 1.5 seconds and then its own words again, with no tick and a width that does not move', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    await openDialog()
    await openRow(0)
    const prompt = buttonNamed('Copy prompt')!
    const output = buttonNamed('Copy output')!
    expect(prompt.className).toMatch(/\bmin-w-\[\d+px\]/)
    expect(output.className).toMatch(/\bmin-w-\[\d+px\]/)
    await click(prompt)
    expect(prompt.textContent).toBe('Copied')
    expect(prompt.querySelector('svg')).toBeNull()
    expect(output.textContent).toBe('Copy output')
    expect(prompt.getAttribute('aria-live')).toBe('polite')
    await act(async () => { vi.advanceTimersByTime(1499) })
    expect(prompt.textContent).toBe('Copied')
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(prompt.textContent).toBe('Copy prompt')
    // The second button copies in its own turn and restarts the one clock.
    await click(output)
    expect(output.textContent).toBe('Copied')
    expect(prompt.textContent).toBe('Copy prompt')
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(output.textContent).toBe('Copy output')
  })

  it('leaves no timer pending when the row is closed or the dialog is', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy prompt')!)
    expect(vi.getTimerCount()).toBe(1)
    await openRow(0)
    expect(vi.getTimerCount()).toBe(0)
    await openRow(0)
    await click(buttonNamed('Copy prompt')!)
    expect(vi.getTimerCount()).toBe(1)
    await click(buttonNamed('Close')!)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a page hidden within the 1.5 seconds lets the clock go, and shows the button\'s own words when it is shown again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const page = (mode: 'visible' | 'hidden') => act(async () => { root.render(<Activity mode={mode}><EarlierAgents /></Activity>) })
    await page('visible'); await flush()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy prompt')!)
    expect(buttonNamed('Copied')).toBeDefined()
    await page('hidden')
    expect(vi.getTimerCount()).toBe(0)
    await page('visible'); await flush()
    expect(buttonNamed('Copied')).toBeUndefined()
    expect(buttonNamed('Copy prompt')).toBeDefined()
  })

  it('a list that comes back shorter than the open row\'s place at a show leaves the dialog standing, with no row open', async () => {
    const page = (mode: 'visible' | 'hidden') => act(async () => { root.render(<Activity mode={mode}><EarlierAgents /></Activity>) })
    await page('visible'); await flush()
    await openDialog()
    await openRow(1)
    expect(q('earlier-agent-detail')).not.toBeNull()
    // The saved folder changed while the page was away (a backup restored): one agent is left.
    answer([DOCS])
    await page('hidden')
    await page('visible'); await flush()
    expect(q('earlier-agents-dialog')).not.toBeNull()
    expect(all('earlier-agent-row')).toHaveLength(1)
    expect(q('earlier-agent-detail')).toBeNull()
    // And the dialog still works: the one row opens.
    await openRow(0)
    expect(q('earlier-agent-detail')).not.toBeNull()
  })

  it('a clipboard that refuses leaves the dialog as it was, and no Copied', async () => {
    writeText.mockImplementation(() => Promise.reject(new Error('blocked')))
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy output')!)
    expect(q('earlier-agents-dialog')).not.toBeNull()
    expect(buttonNamed('Copied')).toBeUndefined()
  })
})

describe('what is shown', () => {
  const NAME = 'Evil\u202Ename\u001b[31m'
  const PROMPT = 'first\u001b[2J line\nsecond\u202c line'
  const OUTPUT = 'a\u001b[0mb\r\nsecond\u202eline\n\n\u200bthird'
  const ERROR = 'bad\u0007 thing\nnext'

  const setup = async () => {
    answer([{ id: 'ca-evil', name: NAME, prompt: PROMPT, status: 'failed', at: NOW, hasOutput: true, error: ERROR }])
    api.getOutput.mockImplementation(() => Promise.resolve(OUTPUT))
    await mount()
    await openDialog()
    await openRow(0)
  }

  it('turns controls and bidi characters in a name to spaces', async () => {
    await setup()
    expect(texts(all('earlier-agent-row')[0])[0]).toBe('Evil name [31m')
  })

  it('turns them to spaces in a prompt, an output and an error, and keeps every newline', async () => {
    await setup()
    const detail = texts(q('earlier-agent-detail')!)
    expect(detail).toEqual([
      'Prompt', 'Copy prompt', 'first [2J line\nsecond  line',
      'Output', 'Copy output', 'a [0mb\nsecond line\n\n third',
      'Error', 'bad  thing\nnext',
    ])
    const shown = detail.join('')
    expect(shown).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200b]/)
  })

  it('does not cut a long line of an output', async () => {
    const long = 'x'.repeat(5000)
    api.getOutput.mockImplementation(() => Promise.resolve(long))
    answer([DOCS])
    await mount()
    await openDialog()
    await openRow(0)
    expect(texts(q('earlier-agent-detail')!)).toContain(long)
  })
})

describe('no sentence anywhere', () => {
  it('the dialog\'s whole text is the closed list of its words and what the agents say themselves', async () => {
    const words = new Set([
      'Earlier agents', 'Close', 'Completed', 'Failed', 'Cancelled', 'Stopped', 'Prompt', 'Output', 'Error', 'Copy prompt', 'Copy output', 'Copied', 'Not read',
      // What the saved agents say themselves: names, dates, prompts, outputs, errors.
      DOCS.name, TIDY.name, dateOf(DOCS.at), dateOf(TIDY.at), 'Write the docs\nand the index', 'Tidy the imports',
      'done\nline two  \n tabbed', 'half way', TIDY.error!,
    ])
    const strays = () => texts(q('earlier-agents-dialog')!).filter((t) => !words.has(t))
    await mount()
    await openDialog()
    expect(strays()).toEqual([])
    // Each row opened in turn, so every part has shown: the prompt and output, the error, both buttons.
    await openRow(0)
    expect(texts(q('earlier-agent-detail')!)).toContain('Copy output')
    expect(strays()).toEqual([])
    await openRow(1)
    expect(texts(q('earlier-agent-detail')!)).toContain('Error')
    expect(strays()).toEqual([])
    // Every button's text is in the closed list or is a row (a name, a status word and a date).
    const dialog = q('earlier-agents-dialog')!
    const buttons = [...dialog.querySelectorAll('button')].filter((b) => !b.closest('[data-testid="earlier-agent-row"]') && b.getAttribute('data-testid') !== 'earlier-agent-row')
    expect(buttons.map((b) => (b.textContent ?? '').trim()).sort()).toEqual(['Close', 'Copy output', 'Copy prompt'])
  })

  it('the entry is its two words and the count', async () => {
    await mount()
    expect(texts(q('earlier-agents-open')!)).toEqual(['Earlier agents', '2'])
  })
})

describe('it is display only', () => {
  const source = readFileSync(resolve(__dirname, '../../../src/renderer/components/EarlierAgents.tsx'), 'utf8')

  it('asks for nothing but the list and one output', () => {
    const asked = [...source.matchAll(/cloudAgent\.(\w+)/g)].map((m) => m[1])
    expect([...new Set(asked)].sort()).toEqual(['getOutput', 'list'])
  })

  it('uses no store of its own and no config bridge', () => {
    // The one import from stores/ is the page host's own hook (useOnChange), which holds no data.
    const fromStores = [...source.matchAll(/import \{([^}]*)\} from ['"][^'"]*stores\/([^'"]*)['"]/g)].map((m) => [m[2], m[1].trim()])
    expect(fromStores).toEqual([['paneOcclusionStore', 'useOnChange']])
    expect(source).not.toMatch(/\buse\w*Store\b/)
    expect(source).not.toMatch(/electronAPI\.(config|fs|shell)\b/)
  })

  it('shows names and texts through stripSpoofableText', () => {
    expect(source).toMatch(/stripSpoofableText/)
  })
})

describe('what the user texts claim about Stopped', () => {
  // An earlier version's own quit path could leave a running agent saved as Failed,
  // with its own error ("Agent was interrupted (app restart)" or an exit code), so
  // only what the reader does is certain: a record still saved as running or pending
  // reads Stopped. The texts say that, and not "an agent that was running when you updated".
  const root = resolve(__dirname, '../../..')
  const texts = {
    'src/renderer/changelog.ts': readFileSync(resolve(root, 'src/renderer/changelog.ts'), 'utf8'),
    'CHANGELOG.md': readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8'),
    'src/shared/app-knowledge.ts': readFileSync(resolve(root, 'src/shared/app-knowledge.ts'), 'utf8'),
    'docs/USER_GUIDE.md': readFileSync(resolve(root, 'docs/USER_GUIDE.md'), 'utf8').replace(/\s*\n\s*/g, ' '),
  }
  for (const [file, text] of Object.entries(texts)) {
    it(`${file} says an agent still saved as running reads Stopped, and does not say one that was running when you updated does`, () => {
      expect(text).toMatch(/an agent still saved as running reads Stopped/i)
      expect(text).not.toMatch(/(?:an agent that was running when you updated|agent that was running when you updated) reads Stopped/i)
    })
  }
})
