/**
 * ADR-032 decision 9 (aicc_planning#459): the old SSH path's tool route in the
 * renderer. Main saves the picture and answers `fetch` with the saved file's
 * name; sendFetchRequestFor types the request naming that file for the host
 * fetch tool (never its path), and its Enter, as ONE write, at once, as
 * 2.1.3-beta.20 sent it. The tab's flow is not asked.
 *
 * History. This file began as 2.1.3-beta.18's fix round, item 1 (section
 * 3.2's host line, aicc_planning#431): in a Claude Code tab through the
 * session helper the request was typed and not sent (2 of 2). The measured
 * cause: Claude Code (2.1.332, its input tokenizer as read from its own
 * binary) makes a control character a key of its own only when the whole read
 * it arrives in is shorter than 64 characters (`F=e.length<64`), and a helper
 * tab hands each write to the holder as one frame, which the holder writes to
 * the program whole (helper/src/holder.rs), so the request and its CR (about
 * 175 characters) reached Claude Code as one read and the CR stayed in the
 * text. The fix gave a helper tab (ssh.getState answering `through-helper`)
 * the request, then its Enter as its own write 300 ms later.
 *
 * Since 2.1.3-beta.21 phase 5 (ADR-032, plan block 5.1) a helper tab gets no
 * fetch request: main's remote route sends its picture by file.put and
 * presses the CLI's own paste key. That branch was then reached only by Snap
 * on the path route behind the test switch, and was deleted with that route
 * in 2.1.3-beta.22, with its cases (and the request's old entry,
 * sendImageToSession, which took the saved file's path). A flow that reads
 * through the helper now gets the same one write as any other, so the branch
 * put back turns that case red, and the "at once" cases with it. The file was
 * named image-transfer-helper.test.ts until then; it was renamed in the same
 * beta for what it now holds.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const h = vi.hoisted(() => ({
  writeSessionInput: vi.fn(),
  getState: vi.fn(),
  onFlowState: vi.fn(),
}))
vi.mock('../../../src/renderer/components/terminal/tmuxWheelScroll', () => ({ writeSessionInput: h.writeSessionInput }))
const ssh = { getState: h.getState, onFlowState: h.onFlowState }
const api: { ssh?: typeof ssh } = { ssh }
;(globalThis as unknown as { window: unknown }).window = { electronAPI: api }

const { sendFetchRequestFor, composeFetchHostScreenshotPrompt } = await import('../../../src/renderer/utils/imageTransfer')

/** The saved file's name, as main's `fetch` answer names it (never its path). */
const FILE = 'clipboard-1795606094143-e7db9b91.jpg'
const ALT_V = 'I just pasted an image \u2014 please view it.'
const SNAP_REGION = 'I just snapped a region of my screen \u2014 please view it.'
const SNAP_WINDOW = 'I just captured a window from my screen \u2014 please view it.'
const requestFor = (sentence: string): string => composeFetchHostScreenshotPrompt(FILE, sentence)

const settle = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0) }

beforeEach(() => {
  vi.useFakeTimers()
  h.writeSessionInput.mockReset()
  h.getState.mockReset()
  h.onFlowState.mockReset()
  // A tab on the old SSH path, as main's flow answers it.
  h.getState.mockResolvedValue({ state: 'connected' })
  h.onFlowState.mockReturnValue(() => undefined)
  api.ssh = ssh
})
afterEach(() => {
  vi.useRealTimers()
})

describe('the old SSH path\'s request naming the saved file', () => {
  it.each([['Alt+V', ALT_V], ['Snap, Rectangle', SNAP_REGION], ['Snap, Window', SNAP_WINDOW]])('%s: the request and its Enter in one write, at once, naming the file and no path', (_name, sentence) => {
    sendFetchRequestFor('ss1', FILE, sentence)
    expect(h.writeSessionInput.mock.calls).toEqual([['ss1', `${requestFor(sentence)}\r`]])
    expect(String(h.writeSessionInput.mock.calls[0][1])).toContain(`filename="${FILE}"`)
    expect(String(h.writeSessionInput.mock.calls[0][1])).not.toMatch(/[\\/]/)
  })

  it.each([['connected'], ['claude-running'], ['connecting'], ['through-helper']])('whatever the tab\'s flow reads (%s): the same one write, byte for byte, and the flow is not asked', async (state) => {
    h.getState.mockResolvedValue({ state })
    sendFetchRequestFor('ss1', FILE, ALT_V)
    await settle()
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.writeSessionInput.mock.calls).toEqual([['ss1', `${requestFor(ALT_V)}\r`]])
    expect(h.getState).not.toHaveBeenCalled()
    expect(h.onFlowState).not.toHaveBeenCalled()
  })

  it('a preload with no ssh bridge: the one write, at once', () => {
    api.ssh = undefined
    sendFetchRequestFor('ss1', FILE, ALT_V)
    expect(h.writeSessionInput.mock.calls).toEqual([['ss1', `${requestFor(ALT_V)}\r`]])
  })
})

// Moved from image-transfer-line.test.ts (2.1.3-beta.18 section 4), which went
// with the image line in 2.1.3-beta.22: the tool route's sender still compares
// no provider.
describe('the sender reads no provider', () => {
  it('no \'claude\' or \'codex\' string in imageTransfer.ts', () => {
    const text = readFileSync(resolve(__dirname, '../../../src/renderer/utils/imageTransfer.ts'), 'utf8')
    expect(text.match(/(['"`])(claude|codex)\1/gi) ?? []).toEqual([])
  })
})
