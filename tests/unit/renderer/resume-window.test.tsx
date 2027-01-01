// @vitest-environment jsdom
/**
 * The Resume sessions window (2.1.3-beta.43, WAIT42 PR 8, #825; the approved design "Restoring sessions v3").
 *
 * At a start with saved sessions to offer, every one is a ticked chip: Running (its machine keeps it: the shared rule keptOnMachine) or Saved
 * (every other), under one capsule that counts them; the group words only where both kinds are there. A press takes a tick away; Resume brings the
 * ticked ones back, Don't open none. No Cancel, no refresh, no count of the chosen, no sentence; Escape does nothing; the keyboard starts on Resume
 * and stays inside; a key held down from before the window opened presses nothing. It never waits for a machine: what a machine says arrives beside
 * the chips (Checking after a second, Unreachable; an ended session is Saved).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startKit, type Kit } from './waiting-places-kit'
import ResumeWindow, { RESUME_WORDS } from '../../../src/renderer/components/ResumeWindow'
import { shownGate } from '../../../src/renderer/lib/splash-hold'
import { resumeWindowUp } from '../../../src/renderer/lib/resume-window-up'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import type { OfferStandingView } from '../../../src/renderer/hooks/useOfferStanding'
import type { SavedSession } from '../../../src/shared/types'
import '../../helpers/window-providers'

const DID = 'a'.repeat(32)
const local = (id: string, label: string, over: Partial<SavedSession> = {}): SavedSession => ({
  id, label, workingDirectory: 'C:/work', color: '#89B4FA', sessionType: 'local', provider: 'claude', ...over,
})
const kept = (id: string, label: string, over: Partial<SavedSession> = {}): SavedSession => ({
  id, label, workingDirectory: '~', color: '#89B4FA', sessionType: 'ssh', provider: 'claude', remoteVia: 'helper', remoteDid: DID, machineName: 'ridge',
  sshConfig: { host: 'ridge.lan', port: 22, username: 'u', remotePath: '~', detachable: true } as SavedSession['sshConfig'], ...over,
})
/** Marked as kept by its machine, but its own Connection says SSH: it ended with the app. */
const ssh = (id: string, label: string): SavedSession => kept(id, label, { sshConfig: { host: 'ridge.lan', port: 22, username: 'u', remotePath: '~', detachable: false } as SavedSession['sshConfig'] })

const SIX = [kept('r1', 'Docs Site'), kept('r2', 'Map Tiles'), kept('r3', 'Notes App'), local('s1', 'Web Shop'), local('s2', 'Parser'), local('s3', 'Build Farm')]

const NONE: OfferStandingView = { answers: {}, done: true, slow: false }

let kit: Kit
const onResume = vi.fn()
const onDontOpen = vi.fn()

const draw = (sessions: SavedSession[] = SIX, standing: OfferStandingView = NONE): Promise<void> =>
  kit.draw(<ResumeWindow sessions={sessions} standing={standing} onResume={onResume} onDontOpen={onDontOpen} />)

const q = <T extends Element = HTMLElement>(sel: string): T | null => kit.q(sel) as T | null
const all = <T extends Element = HTMLElement>(sel: string): T[] => [...document.querySelectorAll<T>(sel)]
const chips = (): HTMLButtonElement[] => all<HTMLButtonElement>('[data-testid="resume-chip"]')
const chip = (name: string): HTMLButtonElement => {
  const found = chips().find((c) => c.querySelector('[data-testid="resume-chip-name"]')?.textContent === name)
  if (!found) throw new Error(`no chip named ${name}`)
  return found
}
const resume = (): HTMLButtonElement => q<HTMLButtonElement>('[data-testid="resume-window-resume"]')!
const dontOpen = (): HTMLButtonElement => q<HTMLButtonElement>('[data-testid="resume-sessions-dont-open"]')!
const capsule = (): string => q('[data-testid="resume-summary"]')!.textContent!.replace(/\s+/g, ' ').trim()
/** The groups as they are drawn: each one's word (or none) and its chips' names, in order. */
const groups = (): Array<[string | null, string[]]> => all('[data-testid="resume-group"]').map((g) => [
  g.querySelector('[data-testid="resume-group-word"]')?.textContent ?? null,
  [...g.querySelectorAll('[data-testid="resume-chip-name"]')].map((n) => n.textContent ?? ''),
])
const press = (el: Element): Promise<void> => act(async () => { (el as HTMLElement).click() })
const key = (el: Element | Window, k: string, over: KeyboardEventInit = {}): boolean => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...over })
  act(() => { el.dispatchEvent(e) })
  return e.defaultPrevented
}

beforeEach(() => {
  kit = startKit()
  onResume.mockReset()
  onDontOpen.mockReset()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true } })
  useHostAccountsStore.setState({ machines: [] } as never)
})
afterEach(() => { kit.end() })

describe('the two groups, from the saved tab alone', () => {
  it('Running is what its machine keeps (keptOnMachine); everything else is Saved, in tab order inside each', async () => {
    await draw([local('s1', 'Web Shop'), kept('r1', 'Docs Site'), local('t1', 'Shell', { shellOnly: true }), ssh('x1', 'Old Link'), kept('r2', 'Map Tiles')])
    expect(groups()).toEqual([
      [RESUME_WORDS.runningGroup, ['Docs Site', 'Map Tiles']],
      [RESUME_WORDS.savedGroup, ['Web Shop', 'Shell', 'Old Link']],
    ])
  })

  it('a group is named by its word to a reader, and each chip is a checkbox', async () => {
    await draw()
    for (const g of all('[data-testid="resume-group"]')) {
      expect(g.getAttribute('role')).toBe('group')
      const word = g.querySelector('[data-testid="resume-group-word"]')!.textContent
      expect(g.getAttribute('aria-label')).toBe(word)
    }
    for (const c of chips()) expect([c.getAttribute('role'), c.getAttribute('aria-checked')]).toEqual(['checkbox', 'true'])
  })

  it('one kind alone: no group word, and no empty group', async () => {
    await draw([local('s1', 'Web Shop'), local('s2', 'Parser')])
    expect(groups()).toEqual([[null, ['Web Shop', 'Parser']]])
    expect(q('[data-testid="resume-group-word"]')).toBeNull()
    await draw([kept('r1', 'Docs Site')])
    expect(groups()).toEqual([[null, ['Docs Site']]])
  })

  it('a chip carries the harness mark, the name, the machine as the user named it (This computer here) and a tick', async () => {
    await draw([kept('r1', 'Docs Site'), local('s1', 'Web Shop', { customName: 'Shop' })])
    expect(chip('Docs Site').querySelector('[data-testid="resume-chip-machine"]')!.textContent).toBe('ridge.lan')
    expect(chip('Shop').querySelector('[data-testid="resume-chip-machine"]')!.textContent).toBe('This computer')
    for (const c of chips()) {
      expect(c.querySelector('[data-testid="harness-pill"]')).not.toBeNull()
      expect(c.querySelector('.sc-mark')!.getAttribute('data-mark')).toBe('tick')
      expect(c.className).toContain('sc-chip')
      // No lit chip: the look is the shared one's, nothing inline but the session's own edge colour.
      expect(c.style.background).toBe('')
      expect(c.style.boxShadow).toBe('')
      expect(c.style.borderColor).toBe('')
    }
  })

  it('every name of twenty-four is there', async () => {
    const many = Array.from({ length: 24 }, (_, i) => local(`s${i}`, `Session ${i}`))
    await draw(many)
    expect(chips().map((c) => c.querySelector('[data-testid="resume-chip-name"]')!.textContent)).toEqual(many.map((s) => s.label))
  })
})

describe('the capsule and the window', () => {
  it('is named Resume sessions and counts the kinds, neither green', async () => {
    await draw()
    const dialog = q('[role="dialog"]')!
    expect(q(`#${dialog.getAttribute('aria-labelledby')}`)!.textContent).toBe('Resume sessions')
    expect(capsule()).toBe('3 running3 saved')
    expect(q('[data-testid="resume-summary"] svg')).toBeNull()
  })

  it('says one part for one kind', async () => {
    await draw([local('s1', 'Web Shop'), local('s2', 'Parser')])
    expect(capsule()).toBe('2 saved')
  })

  it('has no Cancel, no refresh, no count of the chosen and no sentence', async () => {
    await draw()
    const panel = q('[role="dialog"]')!
    const buttons = [...panel.querySelectorAll('button:not([role="checkbox"])')].map((b) => b.textContent)
    expect(buttons).toEqual(["Don't open", 'Resume'])
    expect(panel.textContent).not.toMatch(/Refresh|Cancel|previous|resumable|of 6/i)
  })

  it('keeps the test id on Don\'t open, and its hover says what it does', async () => {
    await draw()
    expect(dontOpen().textContent).toBe("Don't open")
    expect(dontOpen().getAttribute('title')).toBe('Opens none. Nothing is ended or deleted')
  })

  it('takes the native panes away while it stands, as a modal window does', () => {
    const src = readFileSync(join(__dirname, '../../../src/renderer/components/ResumeWindow.tsx'), 'utf8')
    expect(src).toContain('useOccludesNativePanes()')
  })
})

describe('the ticks', () => {
  it('a press takes a tick away and gives it back, and only the ticked ones are resumed', async () => {
    await draw()
    await press(chip('Web Shop'))
    expect(chip('Web Shop').getAttribute('aria-checked')).toBe('false')
    expect(chip('Web Shop').querySelector('.sc-mark')!.getAttribute('data-mark')).toBe('outline')
    await press(chip('Web Shop'))
    expect(chip('Web Shop').getAttribute('aria-checked')).toBe('true')
    await press(chip('Docs Site'))
    await press(resume())
    expect(onResume).toHaveBeenCalledTimes(1)
    expect([...onResume.mock.calls[0][0]].sort()).toEqual(['r2', 'r3', 's1', 's2', 's3'])
  })

  it('a tick alone says chosen: no chip is lit, ticked or not', async () => {
    await draw()
    await press(chip('Web Shop'))
    for (const c of chips()) {
      expect(c.className).toBe('sc-chip')
      expect(c.hasAttribute('data-lit')).toBe(false)
      expect(c.style.background).toBe('')
    }
    // Nor by a rule of the stylesheet that reads the chip's state.
    expect(readFileSync('src/renderer/styles.css', 'utf8')).not.toMatch(/\.sc-chip[^{,]*\[aria-checked/)
  })

  it('with none chosen Resume is off; Don\'t open is the way on', async () => {
    await draw([local('s1', 'Web Shop')])
    await press(chip('Web Shop'))
    expect(resume().disabled).toBe(true)
    await press(resume())
    expect(onResume).not.toHaveBeenCalled()
    await press(dontOpen())
    expect(onDontOpen).toHaveBeenCalledTimes(1)
  })

  it('pointing at Don\'t open fades every tick, and so does the keyboard on it', async () => {
    await draw()
    const faded = (): number => all('.sc-mark[data-mark="tick"]').filter((m) => (m as HTMLElement).style.opacity === '0.28').length
    expect(faded()).toBe(0)
    await act(async () => { dontOpen().dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(faded()).toBe(6)
    await act(async () => { dontOpen().dispatchEvent(new MouseEvent('mouseout', { bubbles: true })) })
    expect(faded()).toBe(0)
    await act(async () => { dontOpen().focus() })
    expect(faded()).toBe(6)
  })

  it('a chip\'s hover says what will happen to it, ticked and not', async () => {
    await draw([kept('r1', 'Docs Site'), local('s1', 'Web Shop'), local('t1', 'Shell', { shellOnly: true })])
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, attaches')
    expect(chip('Web Shop').title).toBe('Claude Code, This computer, opens its conversation')
    expect(chip('Shell').title).toBe('Terminal, This computer, opens')
    for (const c of chips()) await press(c)
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, stays running')
    expect(chip('Web Shop').title).toBe('Claude Code, This computer, stays in history')
    expect(chip('Shell').title).toBe('Terminal, This computer, stays closed')
    expect(chip('Web Shop').getAttribute('aria-label')).toBe('Web Shop, Claude Code, This computer, stays in history')
  })
})

describe('keys', () => {
  it('the keyboard starts on Resume', async () => {
    await draw()
    expect(document.activeElement).toBe(resume())
  })

  it('takes it from a terminal that had it as the window opened', async () => {
    const terminal = document.createElement('textarea')
    document.body.appendChild(terminal)
    try {
      terminal.focus()
      expect(document.activeElement).toBe(terminal)
      await draw()
      expect(document.activeElement).toBe(resume())
    } finally { terminal.remove() }
  })

  it('a key held down from before the window opened presses nothing (an auto-repeat is not a press)', async () => {
    await draw()
    expect(key(resume(), 'Enter', { repeat: true })).toBe(true)
    expect(key(resume(), ' ', { repeat: true })).toBe(true)
    expect(key(chip('Parser'), 'Enter', { repeat: true })).toBe(true)
    // A press of its own is not touched.
    expect(key(resume(), 'Enter')).toBe(false)
  })

  it('Escape does nothing: nothing is thrown away by habit', async () => {
    await draw()
    expect(key(window, 'Escape')).toBe(true)
    expect(onResume).not.toHaveBeenCalled()
    expect(onDontOpen).not.toHaveBeenCalled()
    expect(q('[role="dialog"]')).not.toBeNull()
  })

  it('Tab stays inside the window', async () => {
    await draw()
    resume().focus()
    expect(key(window, 'Tab')).toBe(true)
    expect(document.activeElement).toBe(chips()[0])
    expect(key(window, 'Tab', { shiftKey: true })).toBe(true)
    expect(document.activeElement).toBe(resume())
  })
})

describe('what a machine says, beside its name', () => {
  const ssix = [kept('r1', 'Docs Site'), kept('r2', 'Map Tiles'), local('s1', 'Web Shop')]
  const state = (name: string): string | null => chip(name).querySelector('[data-testid="resume-chip-state"]')?.textContent ?? null

  it('says nothing for a second, then Checking, on the sessions not yet answered', async () => {
    await draw(ssix, { answers: {}, done: false, slow: false })
    expect(all('[data-testid="resume-chip-state"]')).toHaveLength(0)
    await draw(ssix, { answers: { r2: 'held' }, done: false, slow: true })
    expect(state('Docs Site')).toBe('Checking')
    expect(state('Map Tiles')).toBeNull()
    expect(state('Web Shop')).toBeNull()
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, Checking, attaches')
  })

  it('a machine that did not answer is Unreachable in the warning colour; the session stays Running, ticked, and can be left out', async () => {
    await draw(ssix, { answers: { r1: 'no-answer' }, done: true, slow: true })
    expect(state('Docs Site')).toBe('Unreachable')
    expect(chip('Docs Site').querySelector('[data-testid="resume-chip-state"]')!.className).toContain('sc-state--warn')
    expect(groups()[0][1]).toContain('Docs Site')
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, No answer, attaches')
    await press(chip('Docs Site'))
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, No answer, stays running')
  })

  it('an ended session is Saved, the counts follow, and no word is drawn: its hover says it ended there', async () => {
    await draw(ssix, { answers: { r1: 'ended', r2: 'held' }, done: true, slow: false })
    expect(groups()).toEqual([[RESUME_WORDS.runningGroup, ['Map Tiles']], [RESUME_WORDS.savedGroup, ['Docs Site', 'Web Shop']]])
    expect(capsule()).toBe('1 running2 saved')
    expect(state('Docs Site')).toBeNull()
    expect(chip('Docs Site').title).toBe('Claude Code, ridge.lan, ended there, opens its conversation')
  })

  it('an answered session is as it was: held says nothing', async () => {
    await draw(ssix, { answers: { r1: 'held', r2: 'held' }, done: true, slow: true })
    expect(all('[data-testid="resume-chip-state"]')).toHaveLength(0)
  })
})

describe('a session that will reopen as Not started', () => {
  it('wears the launch rule\'s own word where the state word stands, with the tab\'s text in the hover', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false } })
    await draw([local('s1', 'Codex Lab', { provider: 'codex' }), local('s2', 'Web Shop')])
    expect(chip('Codex Lab').querySelector('[data-testid="resume-chip-state"]')!.textContent).toBe('Codex off')
    expect(chip('Codex Lab').title).toContain('Not started')
    expect(chip('Codex Lab').getAttribute('aria-checked')).toBe('true')
    expect(chip('Web Shop').querySelector('[data-testid="resume-chip-state"]')).toBeNull()
  })
})

// Recheck of PR 8 (MINOR): the word beside This computer cut the session's own name. The words This computer say the least on such a chip, so they
// go from it, and the hover and the label keep them. Another machine's name stays whole.
describe('a chip that carries a word has room for the name', () => {
  const machineOf = (name: string): string | null => chip(name).querySelector('[data-testid="resume-chip-machine"]')?.textContent ?? null

  it('this computer: the words go from the chip, the hover and the label keep them', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false } })
    await draw([local('s1', 'Codex Lab', { provider: 'codex' }), local('s2', 'Web Shop')])
    expect(machineOf('Codex Lab')).toBeNull()
    expect(chip('Codex Lab').textContent).not.toContain('This computer')
    expect(chip('Codex Lab').title).toContain('This computer')
    expect(chip('Codex Lab').getAttribute('aria-label')).toContain('This computer')
    // A chip with no word is as it was.
    expect(machineOf('Web Shop')).toBe('This computer')
  })

  it('the name of another machine stays whole beside the word', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: false } })
    await draw([kept('r1', 'Docs Site'), ssh('x1', 'Old Link'), local('s1', 'Codex Lab', { provider: 'codex' }), { ...ssh('x2', 'Far Codex'), provider: 'codex' }], { answers: { r1: 'no-answer' }, done: true, slow: true })
    expect(machineOf('Docs Site')).toBe('ridge.lan')
    expect(machineOf('Far Codex')).toBe('ridge.lan')
    expect(machineOf('Old Link')).toBe('ridge.lan')
  })
})

describe('when it opens', () => {
  it('only at splash-gone: while the splash is up the resume turn draws nothing', () => {
    expect(shownGate('resume', true)).toBeNull()
    expect(shownGate('resume', false)).toBe('resume')
  })

  it('says it is up while it is drawn, so the global shortcuts leave what is under it alone, and says it has gone after', async () => {
    expect(resumeWindowUp()).toBe(false)
    await draw()
    expect(resumeWindowUp()).toBe(true)
    kit.end()
    expect(resumeWindowUp()).toBe(false)
    kit = startKit()
  })

  it('App draws it on the drawn resume turn, with the app behind it inert, so no terminal under it can take a key', () => {
    const app = readFileSync(join(__dirname, '../../../src/renderer/App.tsx'), 'utf8')
    expect(app).toMatch(/bootGate === 'resume' && <ResumeWindow/)
    expect(app).toMatch(/const appCovered = [^\n]*bootGate === 'resume'/)
  })
})
