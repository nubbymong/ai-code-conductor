// @vitest-environment jsdom
/**
 * The update flow's machines page (2.1.3-beta.38, the upgrade migration):
 * the rows as the plan gives them, Install as a press (PREPARE, the Add
 * panel's consent, then ADD), the other system's question asked again,
 * Install all asking each consent in turn, Skip, End, Continue recording
 * the unanswered rows and ending the run when last; every word a state with
 * no full stop or a one-to-three-word action; the sign-in dialog answerable
 * over the onboarding pages.
 */
import React from 'react'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { MachinesMoveStep } from '../../../src/renderer/onboarding/MachinesMoveStep'
import { useUpgradeMoveStore, upgradeMoveDue } from '../../../src/renderer/stores/upgradeMoveStore'
import { useDetachedRemotesStore } from '../../../src/renderer/stores/detachedRemotesStore'
import { containerLines, initialLeft, initialRows, installAllTargets, isActionWords, isStateWords, leftWords, notReachedTargets, rowWords } from '../../../src/renderer/onboarding/machines-move'
import { MOVE_ACTION_WORDS, MOVE_LEFT_STATES, MOVE_PAGE_WORDS, MOVE_ROW_STATES, refusedState } from '../../../src/shared/upgrade-move-words'
import { MACHINE_REASON_CODES } from '../../../src/shared/machine-reason-words'
import RemoteSignInDialog from '../../../src/renderer/components/RemoteSignInDialog'
import type { UpgradeMovePlan } from '../../../src/shared/upgrade/move-types'
import type { RemoteSignInAsk } from '../../../src/shared/remote-sign-in'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PLAN: UpgradeMovePlan = {
  due: true,
  rows: [
    { target: 'dev@linux1.example:22', name: 'dev@linux1.example', configs: [{ configId: 'cfg-a', label: 'Build' }, { configId: 'cfg-b', label: 'Logs' }], state: 'needsHelper', installConfig: 'cfg-a' },
    { target: 'dev@win2.example:22', name: 'dev@win2.example', configs: [{ configId: 'cfg-w', label: 'Win' }], state: 'needsHelper', installConfig: 'cfg-w' },
    { target: 'dev@mac1.example:22', name: 'dev@mac1.example', configs: [{ configId: 'cfg-m', label: 'Mac' }], state: 'added', did: 'f'.repeat(32) },
    { target: 'dev@bad host.example:22', name: 'dev@bad host.example', configs: [{ configId: 'cfg-x', label: 'Bad' }], state: 'refused', code: 'target-refused', data: 'the address holds a space' },
  ],
  left: [{ sessionId: 'tab-l1-left', configId: 'cfg-a', target: 'dev@linux1.example:22', name: 'dev@linux1.example', label: 'Build' }],
}

const ASK = (token: string, over: Record<string, unknown> = {}) => ({ ok: true as const, token, target: 'x', lead: [], details: ['One file into ~/.aicc'], ...over })

let host: HTMLDivElement
let root: Root
let onNext: ReturnType<typeof vi.fn>
const api = {
  prepare: vi.fn(async (configId: string) => ASK(`tok-${configId}`)),
  add: vi.fn(async (_token: string) => ({ ok: true, message: 'Added', did: 'a'.repeat(32) })),
  answer: vi.fn(async (_req: unknown) => ({ kind: 'passed', ok: true }) as unknown),
  save: vi.fn(async (_state: unknown) => true),
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const all = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[]
const row = (target: string) => q(`[data-testid="machines-move-row"][data-target="${target}"]`)!
const click = async (el: HTMLElement | null) => { await act(async () => { el!.click() }); await act(async () => { await Promise.resolve() }) }
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve() }) }

function mount(plan: UpgradeMovePlan = PLAN, isLast = true) {
  useUpgradeMoveStore.setState({ plan })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => { root.render(<MachinesMoveStep onNext={onNext as unknown as () => void} isLast={isLast} />) })
}

beforeEach(() => {
  onNext = vi.fn()
  api.prepare.mockClear(); api.add.mockClear(); api.answer.mockClear(); api.save.mockClear()
  useDetachedRemotesStore.setState({ entries: [] })
  api.prepare.mockImplementation(async (configId: string) => ASK(`tok-${configId}`))
  api.add.mockImplementation(async () => ({ ok: true, message: 'Added', did: 'a'.repeat(32) }))
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    machines: { remote: { prepare: api.prepare, add: api.add } },
    upgradeMove: { answer: api.answer, plan: async () => PLAN },
    session: { save: api.save },
  }
})
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

describe('the page', () => {
  it('a row per machine: its name, its configs as the quiet second part, its state and actions', () => {
    mount()
    expect(all('[data-testid="machines-move-row"]').map((r) => [r.dataset.target, r.dataset.state])).toEqual([
      ['dev@linux1.example:22', 'needsHelper'], ['dev@win2.example:22', 'needsHelper'], ['dev@mac1.example:22', 'added'], ['dev@bad host.example:22', 'refused'],
    ])
    const r = row('dev@linux1.example:22')
    expect(r.textContent).toContain('dev@linux1.example')
    expect(r.querySelector('[data-testid="machines-move-configs"]')!.textContent).toBe('Build, Logs')
    expect(r.querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Needs helper')
    expect(r.querySelector('[data-testid="machines-move-install"]')!.textContent).toBe('Install')
    expect(r.querySelector('[data-testid="machines-move-skip"]')!.textContent).toBe('Skip')
    expect(row('dev@mac1.example:22').querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Added')
    expect(row('dev@mac1.example:22').querySelector('button')).toBeNull()
    expect(row('dev@bad host.example:22').querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Not available')
    expect(row('dev@bad host.example:22').querySelector('button')).toBeNull()
    const left = q('[data-testid="machines-move-left-row"]')!
    expect(left.querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Under tmux')
    expect(left.querySelector('[data-testid="machines-move-end"]')!.textContent).toBe('End')
  })

  it('nothing reaches a machine until its Install; Install asks the consent as the Add panel does; only its Install adds', async () => {
    mount()
    expect(api.prepare).not.toHaveBeenCalled()
    await click(row('dev@linux1.example:22').querySelector('[data-testid="machines-move-install"]'))
    expect(api.prepare).toHaveBeenCalledWith('cfg-a')
    expect(api.add).not.toHaveBeenCalled()
    const consent = row('dev@linux1.example:22').querySelector('[data-testid="remote-consent-text"]')!
    expect(consent.textContent).toBe('Install helper on dev@linux1.example?')
    await click(row('dev@linux1.example:22').querySelector('[data-testid="remote-consent-install"]'))
    expect(api.add).toHaveBeenCalledWith('tok-cfg-a')
    expect(row('dev@linux1.example:22').dataset.state).toBe('added')
  })

  it('Cancel in the consent adds nothing; Skip reaches nothing', async () => {
    mount()
    await click(row('dev@linux1.example:22').querySelector('[data-testid="machines-move-install"]'))
    await click(row('dev@linux1.example:22').querySelector('[data-testid="remote-consent-cancel"]'))
    expect(api.add).not.toHaveBeenCalled()
    expect(row('dev@linux1.example:22').dataset.state).toBe('needsHelper')
    api.prepare.mockClear()
    await click(row('dev@win2.example:22').querySelector('[data-testid="machines-move-skip"]'))
    expect(row('dev@win2.example:22').dataset.state).toBe('skipped')
    expect(api.prepare).not.toHaveBeenCalled()
  })

  it('the other system: the question asked again, its reason above it, and that answer adds it', async () => {
    api.add.mockImplementationOnce(async () => ({ ok: false, message: 'other', messageCode: 'other-system', again: ASK('tok-again', { againCode: 'other-system', system: 'windows' }) }) as never)
    mount()
    await click(row('dev@win2.example:22').querySelector('[data-testid="machines-move-install"]'))
    await click(row('dev@win2.example:22').querySelector('[data-testid="remote-consent-install"]'))
    expect(row('dev@win2.example:22').querySelector('[data-testid="remote-consent-again"]')).not.toBeNull()
    await click(row('dev@win2.example:22').querySelector('[data-testid="remote-consent-install"]'))
    expect(api.add.mock.calls.map((c) => c[0])).toEqual(['tok-cfg-w', 'tok-again'])
    expect(row('dev@win2.example:22').dataset.state).toBe('added')
  })

  it('not reached: its state, its reason, Retry and Skip; Continue records it as not reached', async () => {
    api.add.mockImplementationOnce(async () => ({ ok: false, message: 'linux1.example could not be reached: ssh could not connect.' }) as never)
    mount()
    await click(row('dev@linux1.example:22').querySelector('[data-testid="machines-move-install"]'))
    await click(row('dev@linux1.example:22').querySelector('[data-testid="remote-consent-install"]'))
    const r = row('dev@linux1.example:22')
    expect(r.dataset.state).toBe('notReached')
    expect(r.querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Not reachable')
    expect(r.querySelector('[data-testid="machines-move-retry"]')!.textContent).toBe('Retry')
    expect(r.querySelector('[data-testid="machines-move-reason"]')).not.toBeNull()
    await click(q('[data-testid="machines-move-continue"]'))
    expect(api.answer).toHaveBeenCalledWith({ kind: 'pass', notReached: ['dev@linux1.example:22'] })
  })

  it('Install all asks each consent in turn, never two at once, and adds only on each Install', async () => {
    mount()
    await click(q('[data-testid="machines-move-install-all"]'))
    await settle()
    expect(api.prepare.mock.calls.map((c) => c[0])).toEqual(['cfg-a'])
    expect(all('[data-testid="remote-consent"]')).toHaveLength(1)
    expect(api.add).not.toHaveBeenCalled()
    await click(row('dev@linux1.example:22').querySelector('[data-testid="remote-consent-install"]'))
    await settle()
    expect(api.prepare.mock.calls.map((c) => c[0])).toEqual(['cfg-a', 'cfg-w'])
    expect(all('[data-testid="remote-consent"]')).toHaveLength(1)
    await click(row('dev@win2.example:22').querySelector('[data-testid="remote-consent-cancel"]'))
    await settle()
    expect(api.add.mock.calls.map((c) => c[0])).toEqual(['tok-cfg-a'])
    expect(row('dev@win2.example:22').dataset.state).toBe('needsHelper')
  })

  it('End ended: the entry leaves the left-running registry and the saved set, so its config moves to the helper', async () => {
    api.answer.mockImplementationOnce(async () => ({ kind: 'ended' }))
    useDetachedRemotesStore.setState({ entries: [{ sessionId: 'tab-l1-left', configId: 'cfg-a', host: 'linux1.example', username: 'dev', port: 22, mux: 'tmux', label: 'Build', detachedAt: 1 } as never] })
    mount()
    await click(q('[data-testid="machines-move-end"]'))
    expect(q('[data-testid="machines-move-left-row"]')!.dataset.state).toBe('ended')
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(api.save).toHaveBeenCalledTimes(1)
  })

  it('End ended before the registry was read: nothing saved (a save then would drop every entry)', async () => {
    api.answer.mockImplementationOnce(async () => ({ kind: 'ended' }))
    mount()
    await click(q('[data-testid="machines-move-end"]'))
    expect(api.save).not.toHaveBeenCalled()
  })

  it('End ends a session left under tmux; where sudo wants a password, the command to run there', async () => {
    api.answer.mockImplementationOnce(async () => ({ kind: 'needsSudo', command: "sudo docker exec web sh -c 'x'" }))
    mount()
    await click(q('[data-testid="machines-move-end"]'))
    expect(api.answer).toHaveBeenCalledWith({ kind: 'end', sessionId: 'tab-l1-left' })
    const left = q('[data-testid="machines-move-left-row"]')!
    expect(left.dataset.state).toBe('needsSudo')
    expect(left.querySelector('[data-testid="machines-move-sudo"]')!.textContent).toBe("sudo docker exec web sh -c 'x'")
  })

  it.each(['moved', 'refused'] as const)('End answered %s (nothing ran): Not available, and no End offered again', async (kind) => {
    api.answer.mockImplementationOnce(async () => ({ kind }))
    mount()
    await click(q('[data-testid="machines-move-end"]'))
    const left = q('[data-testid="machines-move-left-row"]')!
    expect(left.dataset.state).toBe('unavailable')
    expect(left.querySelector('[data-testid="machines-move-state"]')!.textContent).toBe('Not available')
    expect(left.querySelector('button')).toBeNull()
    expect(left.querySelector('[data-testid="machines-move-reason"]')).toBeNull()
  })

  it('Continue records the page (unanswered rows are skipped by main), is not due again, and ends the run when last', async () => {
    mount(PLAN, true)
    await click(q('[data-testid="machines-move-continue"]'))
    expect(api.answer).toHaveBeenCalledWith({ kind: 'pass', notReached: [] })
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(upgradeMoveDue()).toBe(false)
    expect(q('[data-testid="machines-move-continue"]')!.dataset.last).toBe('true')
  })

  it('no sentence on the page: every text is a state, an action, a name or data', () => {
    mount()
    const texts = all('[data-testid="machines-move-state"], button').map((e) => e.textContent ?? '')
    for (const t of texts) expect(isStateWords(t) || isActionWords(t), t).toBe(true)
    expect(q('h2')!.textContent).toBe(MOVE_PAGE_WORDS.heading)
    expect(document.body.textContent).not.toMatch(/\.\s[A-Z]/)
  })
})

describe('the closed maps', () => {
  it('every state reads as a state, every action as one to three words', () => {
    for (const s of [...Object.values(MOVE_ROW_STATES), ...Object.values(MOVE_LEFT_STATES)]) {
      expect(isStateWords(s.state), s.state).toBe(true)
    }
    for (const w of [...Object.values(MOVE_ACTION_WORDS), MOVE_PAGE_WORDS.installAll, MOVE_PAGE_WORDS.continue]) expect(isActionWords(w), w).toBe(true)
    for (const code of MACHINE_REASON_CODES) expect(isStateWords(refusedState(code)), code).toBe(true)
  })

  it('the states and actions as built', () => {
    expect(Object.fromEntries(Object.entries(MOVE_ROW_STATES).map(([k, v]) => [k, [v.state, ...v.actions.map((a) => MOVE_ACTION_WORDS[a])]]))).toEqual({
      needsHelper: ['Needs helper', 'Install', 'Skip'],
      installing: ['Installing'],
      added: ['Added'],
      notReached: ['Not reachable', 'Retry', 'Skip'],
      skipped: ['Skipped'],
    })
    expect(Object.fromEntries(Object.entries(MOVE_LEFT_STATES).map(([k, v]) => [k, [v.state, ...v.actions.map((a) => MOVE_ACTION_WORDS[a])]]))).toEqual({
      underTmux: ['Under tmux', 'End'],
      ending: ['Under tmux'],
      ended: ['Ended'],
      notReached: ['Not reachable', 'End'],
      needsSudo: ['Needs sudo'],
      unavailable: ['Not available'],
    })
  })

  it('the model: Install all\'s rows, Continue\'s not reached', () => {
    const rows = initialRows(PLAN)
    expect(installAllTargets(rows)).toEqual(['dev@linux1.example:22', 'dev@win2.example:22'])
    expect(notReachedTargets(rows)).toEqual([])
    expect(rowWords(rows[3])).toEqual({ state: 'Not available', actions: [] })
    expect(leftWords(initialLeft(PLAN)[0]).actions.map((a) => a.word)).toEqual(['End'])
  })
})

describe('the sign-in dialog over the onboarding pages', () => {
  it('opens above the pages (its layer over .ob-root\'s, read from the stylesheet) and is answerable there', () => {
    let push: (a: RemoteSignInAsk) => void = () => {}
    const answer = vi.fn(async () => true)
    ;(window as unknown as { electronAPI: unknown }).electronAPI = { machines: { remote: { onSignInAsk: (cb: (a: RemoteSignInAsk) => void) => { push = cb; return () => {} }, signInAnswer: answer } } }
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => { root.render(<RemoteSignInDialog />) })
    act(() => { push({ id: 'a'.repeat(32), kind: 'passphrase', machine: 'dev@linux1.example:22', subject: '/home/dev/.ssh/id_ed25519', firstConnection: false, waitMs: 60_000 } as RemoteSignInAsk) })
    const overlay = q('[data-testid="remote-sign-in"]')!
    // Its layer, read from its class, is above .ob-root's, read from the stylesheet:
    // raising the pages' layer, or lowering the dialog's, fails here.
    const dialogZ = Number(/(?:^|\s)z-\[(\d+)\](?:\s|$)/.exec(overlay.className)?.[1] ?? NaN)
    const css = readFileSync(resolve(__dirname, '../../../src/renderer/onboarding/onboarding.css'), 'utf8')
    const rootRule = /(?:^|\n)\.ob-root\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const pagesZ = Number(/z-index:\s*(\d+)/.exec(rootRule)?.[1] ?? NaN)
    expect(Number.isFinite(dialogZ) && Number.isFinite(pagesZ)).toBe(true)
    expect(dialogZ).toBeGreaterThan(pagesZ)
    expect(overlay.closest('[inert]')).toBeNull()
  })
})

// 2.1.3-beta.39 (containers under machines): a row lists the containers its configs name, one line each
// under the configs line, as "<row name> > <container>" (the approved row's parts: no new control, no
// sentence). Nothing else on the page changes; a row with none shows no line.
describe('a row lists its containers', () => {
  const WITH: UpgradeMovePlan = {
    due: true,
    rows: [
      { ...PLAN.rows[0], containers: ['ccc-test', 'web'] },
      { ...PLAN.rows[2], containers: ['maps-dev'] },
      PLAN.rows[1],
    ],
    left: [],
  }

  it('one line per container under its machine\'s row, each as the machine and the container with the one separator', () => {
    mount(WITH)
    const lines = (target: string) => [...row(target).querySelectorAll('[data-testid="machines-move-container"]')].map((e) => e.textContent)
    expect(lines('dev@linux1.example:22')).toEqual([`dev@linux1.example ${String.fromCharCode(0x203a)} ccc-test`, `dev@linux1.example ${String.fromCharCode(0x203a)} web`])
    expect(lines('dev@mac1.example:22')).toEqual([`dev@mac1.example ${String.fromCharCode(0x203a)} maps-dev`])
  })

  it('a row with none shows no line, and the lines are data (copied as they are)', () => {
    mount(WITH)
    expect(row('dev@win2.example:22').querySelectorAll('[data-testid="machines-move-container"]')).toHaveLength(0)
    for (const e of all('[data-testid="machines-move-container"]')) expect(e.getAttribute('data-copy')).toBe('data')
  })

  it('the row\'s state and actions are what they were: a container line adds no word and no control', () => {
    mount(WITH)
    const r = row('dev@linux1.example:22')
    expect(r.querySelector('[data-testid="machines-move-state"]')!.textContent).toBe(MOVE_ROW_STATES.needsHelper.state)
    expect(r.querySelectorAll('button')).toHaveLength(MOVE_ROW_STATES.needsHelper.actions.length)
  })

  it('the pure part: the lines of a row, none where it has none', () => {
    expect(containerLines({ ...PLAN.rows[0], containers: ['a', 'b'] })).toEqual([`dev@linux1.example ${String.fromCharCode(0x203a)} a`, `dev@linux1.example ${String.fromCharCode(0x203a)} b`])
    expect(containerLines(PLAN.rows[0])).toEqual([])
  })
})
