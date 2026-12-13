/**
 * 2.1.3-beta.34 (lane UH; planning #532): the restore notice's question and
 * answer across the process line (src/shared/update-handover.ts). Main reads
 * the renderer's list of restored tabs through handoverTabsFrom, the renderer
 * reads main's answer through handoverOutcomesFrom: each keeps only what
 * reads, each tab once, at most HANDOVER_MAX_TABS.
 */
import { describe, it, expect } from 'vitest'
import { HANDOVER_MAX_TABS, HANDOVER_REASONS, handoverOutcomesFrom, handoverTabsFrom } from '../../../src/shared/update-handover'

describe('handoverTabsFrom (main reads the renderer\'s list)', () => {
  it('keeps each tab that reads, with its config, provider and mark only where they read', () => {
    expect(handoverTabsFrom([
      { id: 'tab1', where: 'local', terminal: false, provider: 'claude', extra: 'x' },
      { id: 'tab2', where: 'ssh', terminal: false, configId: 'cfgA1', provider: 'claude', marked: true },
      { id: 'tab3', where: 'ssh', terminal: true, configId: '../etc', provider: 'Not A Provider', marked: 'yes' },
    ])).toEqual([
      { id: 'tab1', where: 'local', terminal: false, provider: 'claude' },
      { id: 'tab2', where: 'ssh', terminal: false, configId: 'cfgA1', provider: 'claude', marked: true },
      { id: 'tab3', where: 'ssh', terminal: true },
    ])
  })

  // 2.1.3-beta.38 fix round 1: the window's question at its load names
  // `atStart` (main answers it kept only after a crash, never right after an
  // update); read only as true, as the mark is.
  it('keeps atStart only as true', () => {
    expect(handoverTabsFrom([
      { id: 'tab1', where: 'local', terminal: false, atStart: true },
      { id: 'tab2', where: 'local', terminal: false, atStart: 'yes' },
      { id: 'tab3', where: 'local', terminal: false, atStart: false },
    ])).toEqual([
      { id: 'tab1', where: 'local', terminal: false, atStart: true },
      { id: 'tab2', where: 'local', terminal: false },
      { id: 'tab3', where: 'local', terminal: false },
    ])
  })

  it('leaves out a tab that does not read, and names each tab once (the first wins)', () => {
    expect(handoverTabsFrom([
      null, 7, 'tab', [],
      { id: 'a/b', where: 'local', terminal: false },
      { id: '', where: 'local', terminal: false },
      { id: 'x'.repeat(129), where: 'local', terminal: false },
      { id: 'tab1', where: 'remote', terminal: false },
      { id: 'tab1', where: 'local', terminal: 'no' },
      { id: 'tab1', where: 'local', terminal: true },
      { id: 'tab1', where: 'ssh', terminal: false },
    ])).toEqual([{ id: 'tab1', where: 'local', terminal: true }])
  })

  it('anything but a list names no tab; a list past the limit is cut there', () => {
    for (const raw of [undefined, null, {}, 'tabs', 3]) expect(handoverTabsFrom(raw)).toEqual([])
    const many = Array.from({ length: HANDOVER_MAX_TABS + 5 }, (_, i) => ({ id: `t${i}`, where: 'local', terminal: false }))
    expect(handoverTabsFrom(many)).toHaveLength(HANDOVER_MAX_TABS)
  })
})

describe('handoverOutcomesFrom (the renderer reads main\'s answer)', () => {
  const asked = new Set(['a', 'b', 'c', 'd', 'e', 'f'])

  it('one outcome for each tab asked about; a wait keeps its reason', () => {
    expect(handoverOutcomesFrom([
      { id: 'a', outcome: 'kept' },
      { id: 'b', outcome: 'reattach' },
      { id: 'c', outcome: 'sshWaits', reason: 'machineNotAdded' },
      { id: 'd', outcome: 'terminal', reason: 'ignored' },
      { id: 'e', outcome: 'resume' },
      { id: 'f', outcome: 'stopped' },
    ], asked)).toEqual([
      { id: 'a', outcome: 'kept' },
      { id: 'b', outcome: 'reattach' },
      { id: 'c', outcome: 'sshWaits', reason: 'machineNotAdded' },
      { id: 'd', outcome: 'terminal' },
      { id: 'e', outcome: 'resume' },
      { id: 'f', outcome: 'stopped' },
    ])
  })

  // 2.1.3-beta.38 fix round 2 (recheck MINOR): a stop this start made by its
  // own rule carries its reason. Red before: the reason was dropped.
  it('a stop keeps the one reason a stop can carry (notKept); another reason is dropped and the stop kept', () => {
    expect(handoverOutcomesFrom([
      { id: 'a', outcome: 'stopped', reason: 'notKept' },
      { id: 'b', outcome: 'stopped', reason: 'machineNotAdded' },
      { id: 'c', outcome: 'stopped' },
    ], asked)).toEqual([
      { id: 'a', outcome: 'stopped', reason: 'notKept' },
      { id: 'b', outcome: 'stopped' },
      { id: 'c', outcome: 'stopped' },
    ])
  })

  it('every reason main can give reads, the machine\'s session helper no longer holding the session among them', () => {
    expect(HANDOVER_REASONS).toContain('sessionEnded')
    for (const reason of HANDOVER_REASONS) expect(handoverOutcomesFrom([{ id: 'a', outcome: 'sshWaits', reason }], asked)).toEqual([{ id: 'a', outcome: 'sshWaits', reason }])
  })

  it('leaves out a tab not asked about, an outcome or a reason it does not know, and a second answer for a tab', () => {
    expect(handoverOutcomesFrom([
      { id: 'z', outcome: 'kept' },
      { id: 'a', outcome: 'gone' },
      { id: 'b', outcome: 'sshWaits' },
      { id: 'b', outcome: 'sshWaits', reason: 'because' },
      { id: 'c', outcome: 'kept' },
      { id: 'c', outcome: 'stopped' },
      null, 'x',
    ], asked)).toEqual([{ id: 'c', outcome: 'kept' }])
    for (const raw of [undefined, null, {}, 'answer']) expect(handoverOutcomesFrom(raw, asked)).toEqual([])
  })

  // 2.1.3-beta.38 (the remote cutover, ADR-046; its fix round, review NIT 8):
  // the remote sessions switch is gone, so no reason names it. The answer is
  // worked out live by this build (main's update-handover.ts, from the tab's
  // standing now), never read from a record an earlier build wrote, so a wait
  // that names helperOff is one no main of this build gives: it is dropped,
  // as any reason the notice does not know.
  it('a wait that names helperOff, the switch an earlier build had, is dropped: the reason is not one of this build\'s', () => {
    expect(HANDOVER_REASONS as readonly string[]).not.toContain('helperOff')
    expect(handoverOutcomesFrom([
      { id: 'a', outcome: 'sshWaits', reason: 'helperOff' },
      { id: 'b', outcome: 'sshWaits', reason: 'machineNotAdded' },
    ], asked)).toEqual([{ id: 'b', outcome: 'sshWaits', reason: 'machineNotAdded' }])
  })
})
