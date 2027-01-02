// @vitest-environment jsdom
/**
 * The Restoring cover (2.1.3-beta.42, WAIT42 PR 7, #825): every session back behind one cover.
 *
 * The waiting part's cover (restoring-wait) says Restoring and how many sessions are back of how many, and, once any are kept, how many
 * ("2 kept"), with no seconds and no button. Under it the tray names the sessions, at most RESTORE_LIMITS.namesMax of them, in two to four
 * columns, each chip with the harness mark, its name, its machine, and at its end an empty place that turns to a green tick when it is back
 * (a kept one says why instead, in words). The list rule holds: a tick alone says it is back; nothing about the row is lit or coloured for it.
 * Not drawn until the run says so (its first 300 ms are the app as it is); no Escape, no focus taken; the app under it is inert (App's appCovered).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expectPart, startKit, type Kit } from './waiting-places-kit'
import { RestoringCover, RESTORING_WORDS, trayColumns, COVER_NAMES_MAX } from '../../../src/renderer/components/RestoringCover'
import { RESTORE_LIMITS, type Chip, type RestoreView } from '../../../src/renderer/lib/restore-run'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'

let kit: Kit

const tab = (id: string, label: string, over: Record<string, unknown> = {}) => ({
  id, label, workingDirectory: 'C:/work', color: '#89B4FA', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...over,
})
const view = (over: Partial<RestoreView> = {}): RestoreView => ({
  running: true, since: Date.now(), drawn: true, total: 3, back: 1, kept: 0, late: false,
  chips: [{ id: 'a', state: 'ready', word: null }, { id: 'b', state: 'starting', word: null }, { id: 'c', state: 'waiting', word: null }],
  more: 0, ...over,
})
const show = (v: RestoreView): Promise<void> => kit.draw(<RestoringCover view={v} />)
const q = (sel: string): HTMLElement | null => kit.q(sel)
const all = (sel: string): HTMLElement[] => [...kit.host.querySelectorAll<HTMLElement>(sel)]

beforeEach(() => {
  kit = startKit()
  useSessionStore.setState({
    sessions: [tab('a', 'web-app'), tab('b', 'api'), tab('c', 'docs'), tab('d', 'nightly-sync', { sessionType: 'ssh', sshConfig: { host: 'edge-box', port: 22, username: 'me' } })] as never,
    activeSessionId: 'a',
  })
})
afterEach(() => { kit.end() })

describe('when it is drawn', () => {
  it('nothing until the run says it is drawn (the first 300 ms are the app as it is)', async () => {
    await show(view({ drawn: false }))
    expect(kit.host.innerHTML).toBe('')
  })

  it('holds no native pane while it is not drawn (a run that ends first blinks none of them away), and holds them once it is', async () => {
    const held = (): number => usePaneOcclusionStore.getState().overlays
    await show(view({ drawn: false }))
    expect(held()).toBe(0)
    await show(view())
    expect(held()).toBeGreaterThan(0)
  })

  it('then it is the waiting part\'s cover, named restoring-wait, saying Restoring, over a dimmed window that takes the whole of it', async () => {
    await show(view())
    expectPart(kit.host, 'cover', 'Restoring', 'restoring-wait')
    expect(q('[data-testid="restoring-overlay"]')).not.toBeNull()
    expect(q('[data-testid="restoring-cover"]')).not.toBeNull()
  })

  it('has no button, no field and nothing to focus: the user waits, and the run ends by itself', async () => {
    await show(view())
    const cover = q('[data-testid="restoring-overlay"]')!
    expect(cover.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')).toHaveLength(0)
    expect(cover.contains(document.activeElement)).toBe(false)
  })

  it('takes no key: an Escape does nothing to it', async () => {
    await show(view())
    const before = kit.host.innerHTML
    await kit.tick(0)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await kit.tick(0)
    expect(kit.host.innerHTML).toBe(before)
    expect(q('[data-testid="restoring-wait"]')).not.toBeNull()
  })
})

describe('what it says', () => {
  it('how many are back of how many, as the part\'s own number, with the unit', async () => {
    await show(view({ total: 5, back: 2 }))
    const part = q('[data-testid="restoring-wait"]')!
    expect(part.querySelector('[data-wait-number]')?.textContent).toMatch(/2\s*of\s*5/)
    expect(part.textContent).toContain(RESTORING_WORDS.unit)
  })

  it('a note of how many are kept, once any are (no note while none is); no seconds are counted', async () => {
    await show(view())
    expect(q('[data-wait-note]')).toBeNull()
    await show(view({ kept: 2 }))
    expect(q('[data-wait-note]')?.textContent).toBe(`2 ${RESTORING_WORDS.kept}`)
    expect(q('[data-testid="restoring-wait"]')!.querySelector('.wt-sec')).toBeNull()
  })

  it('late after 5 s with nothing back: the part\'s late look; it ended whole: done; ended with some kept: working, at rest', async () => {
    await show(view({ late: true, back: 0, chips: [{ id: 'a', state: 'starting', word: null }] }))
    expect(q('[data-testid="restoring-wait"]')!.getAttribute('data-s')).toBe('late')
    await show(view({ running: false, back: 3, chips: [{ id: 'a', state: 'ready', word: null }] }))
    expect(q('[data-testid="restoring-wait"]')!.getAttribute('data-s')).toBe('done')
    expect(q('.rs-rest')).toBeNull()
    await show(view({ running: false, back: 2, kept: 1, chips: [{ id: 'a', state: 'ready', word: null }, { id: 'b', state: 'kept', word: 'No answer' }] }))
    expect(q('[data-testid="restoring-wait"]')!.getAttribute('data-s')).toBe('work')
    expect(q('.rs-rest')).not.toBeNull()
  })
})

describe('the tray', () => {
  it('names each session once, with its machine; a tab that is gone from the store draws nothing', async () => {
    const chips: Chip[] = [
      { id: 'a', state: 'ready', word: null }, { id: 'd', state: 'starting', word: null }, { id: 'gone', state: 'waiting', word: null },
    ]
    await show(view({ total: 3, chips }))
    const rows = all('[data-testid="restoring-chip"]')
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      expect.stringContaining('web-app'),
      expect.stringContaining('nightly-sync'),
    ])
    expect(rows[1].textContent).toContain('edge-box')
    expect(rows[0].textContent).toContain('This computer')
  })

  it('a session that is back says so by a tick alone: no coloured or lit row, no word', async () => {
    await show(view())
    const rows = all('[data-testid="restoring-chip"]')
    const back = rows.find((r) => r.getAttribute('data-st') === 'ready')!
    const other = rows.find((r) => r.getAttribute('data-st') === 'starting')!
    expect(back.hasAttribute('data-tick')).toBe(true)
    expect(other.hasAttribute('data-tick')).toBe(false)
    // The row is the same for both: only the end place changes (a green tick), never the row's background or border.
    expect(back.style.border).toBe(other.style.border)
    expect(back.style.background).toBe(other.style.background)
    expect(back.getAttribute('aria-label')).toMatch(/back$/)
    expect(other.getAttribute('aria-label')).toMatch(/on its way$/)
  })

  it('a kept session says why in words at the end of its row, and has no tick', async () => {
    await show(view({
      total: 3, back: 1, kept: 1,
      chips: [{ id: 'a', state: 'ready', word: null }, { id: 'd', state: 'kept', word: 'No answer' }],
    }))
    const kept = all('[data-testid="restoring-chip"]').find((r) => r.getAttribute('data-st') === 'kept')!
    expect(kept.querySelector('[data-testid="restoring-chip-why"]')?.textContent).toBe('No answer')
    expect(kept.hasAttribute('data-tick')).toBe(false)
    expect(kept.getAttribute('aria-label')).toMatch(/No answer$/)
  })

  it('past the names it can hold, "and N more" is said under them, and no more than the limit is drawn', async () => {
    const ids = Array.from({ length: COVER_NAMES_MAX }, (_, i) => `t${i}`)
    useSessionStore.setState({ sessions: ids.map((id, i) => tab(id, `tab ${i}`)) as never, activeSessionId: 't0' })
    await show(view({ total: COVER_NAMES_MAX + 6, back: 2, chips: ids.map((id) => ({ id, state: 'starting', word: null } as Chip)), more: 6 }))
    expect(all('[data-testid="restoring-chip"]')).toHaveLength(RESTORE_LIMITS.namesMax)
    expect(q('[data-testid="restoring-more"]')?.textContent).toBe(RESTORING_WORDS.more(6))
    await show(view({ more: 0 }))
    expect(q('[data-testid="restoring-more"]')).toBeNull()
  })

  it('columns follow how many are named: one alone, two to twelve in two, up to eighteen in three, past that four', () => {
    expect([0, 1, 2, 12, 13, 18, 19, 24].map(trayColumns)).toEqual([1, 1, 2, 2, 3, 3, 4, 4])
  })

  it('the tray is a list of sessions that a reader gets as one', async () => {
    await show(view())
    const tray = q('.rs-tray')!
    expect(tray.getAttribute('role')).toBe('list')
    expect(tray.getAttribute('data-cols')).toBe('2')
    expect(all('[data-testid="restoring-chip"]').every((r) => r.getAttribute('role') === 'listitem')).toBe(true)
  })
})

describe('the cover moves only as the splash does', () => {
  // Motion rule: working marks hold still; only the approved splash and the waiting part move. The cover adds no motion of its own: its light is
  // the waiting part's, started at the clock's place so the splash's mark docks onto it; once it ended with a kept one the light stops.
  const css = readFileSync(join(process.cwd(), 'src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
  const block = css.slice(css.indexOf('.rs-cover {'), css.indexOf('/* Reduced motion: the light stands still'))

  it('its rules set no animation but the light\'s phase, and the rest it stands in', () => {
    const declared = [...block.matchAll(/animation[a-z-]*\s*:\s*([^;]+);/g)].map((m) => m[0])
    expect(declared).toEqual(['animation-delay: var(--wt-phase, 0ms);', 'animation: none;'])
    expect(block).not.toMatch(/@keyframes/)
  })
})
