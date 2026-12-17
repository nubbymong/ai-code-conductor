/**
 * The Advanced Orchestration Preview's data, 2.1.3-beta.39: the eight chapters
 * and what each one shows are rebuilt from a chapter index alone, so a jump back
 * or forward is the same state as walking there. The round 5 build's own tests,
 * ported as they were: pure functions, no document needed.
 */
import { expect, test } from 'vitest'
import * as scenario from '../../../../src/renderer/components/orchestration-preview/scenario'
import { accounts, chapters, duties, hosts, models, people, roles, sessions, snapshot, states, taskIds, tasks } from '../../../../src/renderer/components/orchestration-preview/scenario'

test('preparation is visible before execution. Navigation restores every state', () => {
  expect(chapters.map((c) => c.label)).toEqual([
    'Plan',
    'Machines',
    'Assignments',
    'First gate',
    'Parallel work',
    'Handoffs',
    'Verification',
    'Status',
  ])
  const states = chapters.map((_, i) => snapshot(i))
  expect(
    states
      .slice()
      .reverse()
      .map((f) => snapshot(f.step))
      .reverse(),
  ).toEqual(states)
  expect(states.map((f) => f.live.length)).toEqual([0, 0, 0, 5, 5, 5, 5, 5])
  expect(states[2].planned).toHaveLength(5)
  for (const f of states.slice(0, 3)) {
    expect(f.approvals).toEqual([])
    expect(f.runner).toBe('Idle')
    expect(f.history.some((m) => m.kind === 'Approval')).toBe(false)
    for (const key of taskIds) expect(f.tasks[key].stage).toBe('Not started')
  }
})
test('the first human gate releases Leo’s Builder while the dashboard continues', () => {
  const gate = snapshot(3),
    parallel = snapshot(4)
  expect(gate.status.api).toBe('Waiting')
  expect(gate.tasks['2.1'].waiting).toEqual(['1.1'])
  expect(gate.approvals).toEqual(['1.1'])
  expect(gate.tasks['1.1'].checks).toBe(12)
  expect(gate.runner).toBe('12 checks passed')
  expect(gate.status.web).toBe('Working')
  expect(parallel.delivery).toBe('Acknowledged')
  expect(parallel.tasks['2.1'].waiting).toEqual([])
  expect(parallel.status.api).toBe('Working')
  expect(parallel.status.web).toBe('Working')
  expect(parallel.tasks['1.1'].approved).toBe(true)
  expect(snapshot(5).status.reviewer).toBe('Working')
  expect(snapshot(6).approvals).toEqual(['2.2'])
  expect(snapshot(7).merged).toBe(2)
  expect(snapshot(7).tasks['3.1'].waiting).toEqual(['2.1'])
})
test('a check never grants a merge. Every gate belongs to a different human', () => {
  expect(Object.keys(people)).toHaveLength(3)
  expect(Object.keys(hosts)).toHaveLength(4)
  expect(sessions.reviewer.account).not.toBe(sessions.web.account)
  expect(accounts[sessions.api.account].person).toBe('leo')
  expect(sessions.verifier.host).toBe('office')
  expect(sessions.verifier.tool).toBe('Hosted CI runner')
  for (const [i] of chapters.entries()) {
    const f = snapshot(i)
    for (const key of taskIds) {
      const task = tasks[key],
        progress = f.tasks[key]
      expect(task.approver).not.toBe(task.owner)
      if (progress.waiting.length) expect(progress.stage).toBe('Not started')
      if (progress.stage === 'Approve') expect(progress.holder).toBe(task.approver)
      if (progress.stage === 'Merged') {
        expect(progress.checks).toBeGreaterThan(0)
        expect(
          f.history.some((m) => m.task === key && m.state === 'Approved' && m.from === task.approver),
        ).toBe(true)
      }
      if (progress.holder && progress.holder in sessions)
        expect(f.work[progress.holder as keyof typeof f.work]).toBe(key)
    }
  }
  expect(snapshot(6).tasks['2.2'].approved).toBe(false)
  expect(snapshot(6).runner).toBe('9 checks passed')
})
test('shared memory and handoffs reveal only past events', () => {
  expect(snapshot(4).pinned).toBe(false)
  expect(snapshot(5).history.some((m) => m.from === 'leo' && m.to === 'maya')).toBe(true)
  expect(snapshot(5).pinned).toBe(true)
  expect(snapshot(6).history.some((m) => m.task === '2.2' && m.state === 'Approved')).toBe(false)
})

test('the Coordinator sends the starting assignments and holds the API until approval', () => {
  const sent = (i: number) =>
    snapshot(i)
      .history.filter((m) => m.from === 'coordinator' && m.kind === 'Handoff')
      .reverse()
      .map((m) => [m.to, m.task])
  expect(sent(2)).toEqual([])
  expect(sent(3)).toEqual([
    ['web', '1.1'],
    ['web', '2.2'],
  ])
  expect(sent(4)).toEqual([
    ['web', '1.1'],
    ['web', '2.2'],
    ['api', '2.1'],
  ])
})

test('the independent Reviewer handles the format before Jess gets the approval request', () => {
  const history = snapshot(3).history.slice().reverse()
  const note = history.find((m) => m.from === 'coordinator' && m.task === '2.2')!
  expect(note.body).toContain('the Reviewer')
  const report = history.find((m) => m.from === 'reviewer')!
  expect(note.time < report.time).toBe(true)
  expect(report.time < history.find((m) => m.to === 'jess')!.time).toBe(true)
})

test('compact walkthrough, consistent ownership and a single piece of shared feedback', () => {
  for (const c of chapters) {
    expect(c.lead.split(/\s+/).length).toBeLessThanOrEqual(15)
    expect(c).not.toHaveProperty('explain')
  }
  for (const s of Object.values(sessions)) expect(hosts[s.host].owner).toBe(accounts[s.account].person)
  const notes = snapshot(5).history.filter((m) => m.state === 'Pinned')
  expect(notes.map((m) => m.kind)).toEqual(['Note', 'Decision'])
  expect(notes[0]).toMatchObject({
    task: '3.1',
    from: 'leo',
    time: '09:29',
    pinnedAt: '09:30',
    pinnedBy: 'maya',
  })
  expect(snapshot(5).latest).toEqual(notes[0])
  expect(
    snapshot(6)
      .history.filter((m) => m.task === '2.2' && m.from !== 'coordinator')
      .map((m) => m.state)
      .reverse(),
  ).toEqual(['Acknowledged', '1 finding', 'Fixed', 'No findings', 'Requested'])
  expect(snapshot(7).activity.coordinator).toBe('Holding 3.1 · waiting on 2.1')
})

// ---------------------------------------------------------------------------
// What the app build changes in the round 5 data (2.1.3-beta.39).

test('the data holds harness ids, and no band: the app\'s one rule draws the band from the share', () => {
  for (const a of Object.values(accounts)) {
    expect(['claude', 'codex']).toContain(a.harness)
    expect(a).not.toHaveProperty('band')
    expect(Number.isInteger(a.usage) && Number.isInteger(a.reset)).toBe(true)
  }
  expect(Object.keys(models).sort()).toEqual(['claude', 'codex'])
  expect(Object.values(hosts).map((h) => h.kind)).toEqual(['windows', 'linux', 'macos', 'linux'])
  for (const h of Object.values(hosts)) expect(h).not.toHaveProperty('mark')
})

test('the Reviewer is independent of the Builder it checks, and the one label in the data says so', () => {
  expect(accounts[sessions.reviewer.account].harness).not.toBe(accounts[sessions.web.account].harness)
  expect(roles.Reviewer).toBe('Review · other harness')
})

test('role lines and the runner\'s are states, not sentences: the owner\'s rule for the app\'s screens', () => {
  for (const line of [...Object.values(roles), states.runnerRole]) {
    expect(line, line).toMatch(/ · /)
    expect(line, line).not.toMatch(/[.!?]$/)
  }
  expect(roles.Coordinator).toBe('Routes work · holds blocked work')
  expect(states.runnerRole).toBe('Runs checks · reports to Verifier')
})

test('a task carries no purpose sentence', () => {
  for (const key of taskIds) expect(tasks[key]).not.toHaveProperty('purpose')
})

test('owner duty cards carry no scope line; the approver\'s keeps hers, which nothing beside it repeats', () => {
  expect(duties.maya).not.toHaveProperty('scope')
  expect(duties.leo).not.toHaveProperty('scope')
  expect(duties.jess.scope).toBe('Independent review · passing checks')
})

test('the holder\'s weekly usage is a pill with its figure, never a sentence about the holder', () => {
  expect(scenario).not.toHaveProperty('holderInfo')
  expect(scenario.resetLabel('leoCodex')).toBe('Resets in 94 h')
})

test('the one pinned line of the approval rule comes from its own event, not a second typing of its time', () => {
  const rule = scenario.events.find((m) => m.kind === 'Decision')!
  expect(scenario.pinCaption(rule.from as 'maya', rule.time)).toBe('Pinned by Maya · 09:00')
  expect(scenario.rulePin).toBe(scenario.pinCaption(rule.from as 'maya', rule.time))
})
