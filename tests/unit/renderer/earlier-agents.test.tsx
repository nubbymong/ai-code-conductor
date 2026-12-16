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
 *    shows Prompt, then Output (asked for once, when the row opens), then Error
 *    when there is one, and the buttons Copy prompt and Copy output.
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
import { act } from 'react'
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

const answer = (rows: unknown) => api.list.mockImplementation(() => Promise.resolve(rows))
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
const mount = async () => { await act(async () => { root.render(<EarlierAgents />) }); await flush() }
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const all = (id: string) => [...container.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
const click = async (el: Element | null) => { await act(async () => { (el as HTMLElement).click() }); await flush() }
const openDialog = async () => { await click(q('earlier-agents-open')) }
const openRow = async (n: number) => { await click(all('earlier-agent-row')[n]) }
const buttonNamed = (name: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLElement | undefined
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
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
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
    expect(texts(detail)).toEqual(['Prompt', 'Tidy the imports', 'Output', 'half way', 'Error', 'It stopped: exit 1', 'Copy prompt', 'Copy output'])
  })

  it('shows no Error when there is none', async () => {
    await mount()
    await openDialog()
    await openRow(0)
    const detail = q('earlier-agent-detail')!
    expect(texts(detail).filter((t) => t === 'Error')).toEqual([])
    expect(texts(detail).slice(0, 4)).toEqual(['Prompt', 'Write the docs\nand the index', 'Output', 'done\nline two  \n tabbed'])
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

  it('a clipboard that refuses leaves the dialog as it was', async () => {
    writeText.mockImplementation(() => Promise.reject(new Error('blocked')))
    await mount()
    await openDialog()
    await openRow(0)
    await click(buttonNamed('Copy output')!)
    expect(q('earlier-agents-dialog')).not.toBeNull()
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
      'Prompt', 'first [2J line\nsecond  line',
      'Output', 'a [0mb\nsecond line\n\n third',
      'Error', 'bad  thing\nnext',
      'Copy prompt', 'Copy output',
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
      'Earlier agents', 'Close', 'Completed', 'Failed', 'Cancelled', 'Stopped', 'Prompt', 'Output', 'Error', 'Copy prompt', 'Copy output',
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
    expect(source).not.toMatch(/from ['"][^'"]*stores\//)
    expect(source).not.toMatch(/electronAPI\.(config|fs|shell)\b/)
  })

  it('shows names and texts through stripSpoofableText', () => {
    expect(source).toMatch(/stripSpoofableText/)
  })
})
