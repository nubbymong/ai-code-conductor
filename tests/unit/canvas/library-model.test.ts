// The Library MODEL, rule by rule (CANV39 PR 1): R1 to R20 of the plan, on
// hand-made records. Every id, path, title and name is made up.
//
// Each rule is a doc comment in src/main/canvas/library-model.ts that cites the
// stored field and the fact of the owner's own store it rests on; each has a
// test here. The same rules are proved on a read-only copy of the owner's store
// (library-model.real-store.test.ts, local) and on its anonymised fixture
// (library-model.fixture.test.ts, CI).
//
// Mutants this file must catch: the subject key without the version-token drop;
// the head by createdAt; a draft-only canvas counted visible; the privacy rule
// dropped; a No project canvas counted in the project; kind from the first
// version; This session counting rows; Today by calendar day; can-resume
// re-derived without the review debt.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import {
  ageLabelOf,
  cleanTitle,
  deriveLibraryModel,
  MAX_REVIEW_READS,
  subjectKeyOf,
} from '../../../src/main/canvas/library-model'
import { isResumeCandidate, reviewDebtOfSnapshot, sameWorkspace } from '../../../src/main/canvas/canvas-rules'
import type { CanvasModelRecord } from '../../../src/shared/canvas'
import {
  ASKING,
  DAY,
  GONE,
  HOUR,
  LIVE,
  ME,
  NOW,
  OTHER_PROJECT,
  PROJECT,
  allRows,
  canvas,
  iso,
  model,
  note,
  open,
  rejected,
  review,
  signed,
  ver,
} from './model-builders'

describe('R1 visible: a canvas with no shown version is never listed', () => {
  it('a canvas of drafts alone appears nowhere and is counted as draft only', () => {
    const drafts = canvas({ title: 'Only drafts', completed: null, versions: [ver('v1', { draft: true })] })
    const seen = signed('Seen', 2 * DAY)
    const m = model([drafts, seen])
    expect(allRows(m).map((r) => r.canvasId)).toEqual([seen.canvasId])
    expect(m.facts.draftOnly).toBe(1)
    expect(m.facts.visible).toBe(1)
    expect(m.signedOff.canvases).toBe(1)
  })

  it('a draft beside a shown version neither hides the canvas nor sets its kind or version', () => {
    const c = canvas({
      title: 'Plan first',
      versions: [ver('v1', { mode: 'plan', ago: 3 * DAY, verdict: 'approved' }), ver('v2', { mode: 'design', ago: DAY, draft: true })],
    })
    const row = allRows(model([c]))[0]
    expect(row.kind).toBe('plan')
    expect(row.versionLabel).toBe('v1')
  })

  it('a draft-only canvas of the asking session is not listed either', () => {
    const mine = canvas({ owner: ME, title: 'Mine, drafts', completed: null, versions: [ver('v1', { draft: true })] })
    const m = model([mine])
    expect(allRows(m)).toEqual([])
    expect(m.facts.draftOnly).toBe(1)
  })
})

describe('R2 private: another live session\'s unfinished canvas is withheld', () => {
  it('withheld while its owner is live, and its reviews are never read', () => {
    const held = open('Held', DAY, { owner: LIVE })
    const reads: string[] = []
    const m = model([held], { live: [LIVE], reviewOf: (id) => (reads.push(id), undefined) })
    expect(allRows(m)).toEqual([])
    expect(m.facts.heldByLiveSession).toBe(1)
    expect(reads).toEqual([])
  })

  it('the same canvas is a Paused row once its owner has ended', () => {
    const held = open('Held', DAY, { owner: LIVE })
    const m = model([held])
    expect(m.inProgress.items).toHaveLength(1)
    expect(m.inProgress.items[0].state.kind).toBe('paused')
    expect(m.facts.heldByLiveSession).toBe(0)
  })

  it('a live session\'s FINISHED canvas stays listed (view only)', () => {
    const done = signed('Done', 2 * DAY, { owner: LIVE })
    const m = model([done], { live: [LIVE] })
    expect(m.signedOff.canvases).toBe(1)
    expect(allRows(m)[0].viewOnly).toBe(true)
  })

  it('an oracle that cannot answer counts as live: fail closed', () => {
    const held = open('Held', DAY, { owner: GONE })
    const m = model([held], {
      isSessionLive: () => {
        throw new Error('registry down')
      },
    })
    expect(allRows(m)).toEqual([])
    expect(m.facts.heldByLiveSession).toBe(1)
  })

  it('the asking session\'s own unfinished canvas is never withheld', () => {
    const mine = open('Mine', DAY, { owner: ME })
    expect(model([mine]).inProgress.items).toHaveLength(1)
  })
})

describe('R3 project: cwd decides, a canvas with none is its own fold', () => {
  it('a canvas with no project is listed under No project and counted in none', () => {
    const floating = signed('Floating', 3 * DAY, { cwd: null })
    const inside = signed('Inside', 3 * DAY)
    const m = model([floating, inside])
    expect(m.noProject.canvases).toBe(1)
    expect(m.noProject.rows).toBe(1)
    expect(m.noProject.items[0].canvasId).toBe(floating.canvasId)
    expect(m.signedOff.canvases).toBe(1)
    expect(m.facts.visible).toBe(1)
    expect(m.inProgress.items).toEqual([])
  })

  it('another project\'s canvas is left out and counted', () => {
    const elsewhere = signed('Elsewhere', 3 * DAY, { cwd: OTHER_PROJECT })
    const m = model([elsewhere])
    expect(allRows(m)).toEqual([])
    expect(m.facts.excludedOtherProject).toBe(1)
  })

  it('the asking session\'s own canvas is never left out, wherever it was born', () => {
    const own = open('Own, elsewhere', DAY, { owner: ME, cwd: OTHER_PROJECT })
    const m = model([own])
    expect(m.inProgress.items.map((r) => r.canvasId)).toEqual([own.canvasId])
    expect(m.facts.excludedOtherProject).toBe(0)
  })

  it('the asking session\'s own canvas with no project belongs to its project', () => {
    const own = open('Own, no project', DAY, { owner: ME, cwd: null })
    const m = model([own])
    expect(m.inProgress.items).toHaveLength(1)
    expect(m.noProject.canvases).toBe(0)
  })

  it('a trailing separator is the same project', () => {
    const c = signed('Respelled', 3 * DAY, { cwd: `${PROJECT}\\` })
    expect(model([c]).signedOff.canvases).toBe(1)
  })

  it('a session with no project of its own sees no project scope (fail open)', () => {
    const c = signed('Anywhere', 3 * DAY, { cwd: OTHER_PROJECT })
    const m = model([c], { asking: { sessionId: ME } })
    expect(m.signedOff.canvases).toBe(1)
    expect(m.scope.projectName).toBeUndefined()
  })

  it('the scope names the project by its folder and keeps the full path', () => {
    const m = model([])
    expect(m.scope.projectName).toBe('alpha')
    expect(m.scope.projectPath).toBe(PROJECT)
  })
})

describe('R4 config: named once beside the project, on a row only when it differs', () => {
  const names: Record<string, string> = { 'cfg-a': 'Config One', 'cfg-b': 'Other config' }
  const configNameOf = (id: string) => names[id]

  it('the page names the asking session\'s config once, and a row of the same config names none', () => {
    const same = signed('Same', 3 * DAY)
    const m = model([same], { configNameOf })
    expect(m.scope.configName).toBe('Config One')
    expect(allRows(m)[0].configName).toBeUndefined()
  })

  it('a row of another config names it, a canvas with no stamp names none', () => {
    const other = signed('Other', 3 * DAY, { configId: 'cfg-b' })
    const unstamped = signed('Unstamped', 4 * DAY, { configId: null })
    const m = model([other, unstamped], { configNameOf })
    const rows = Object.fromEntries(allRows(m).map((r) => [r.canvasId, r.configName]))
    expect(rows[other.canvasId]).toBe('Other config')
    expect(rows[unstamped.canvasId]).toBeUndefined()
  })

  it('without a resolved name the stored session label names the config', () => {
    const labelled = signed('Labelled', 3 * DAY, { label: 'Tile name' })
    const m = model([labelled])
    expect(m.scope.configName).toBe('Tile name')
  })

  it('counts the configs of the project: no filter while there is one', () => {
    const a = signed('A', 3 * DAY)
    const b = signed('B', 3 * DAY, { configId: 'cfg-b' })
    expect(model([a]).configsInProject).toBe(1)
    expect(model([a, b]).configsInProject).toBe(2)
  })
})

describe('R5 owner: sessionId is the owner now, createdBy is who first rendered it', () => {
  it('This session counts the canvases whose owner is the asking session, not the ones it first rendered', () => {
    const owned = signed('Owned', 3 * DAY, { owner: ME })
    const created: CanvasModelRecord = { ...signed('Created here, moved on', 4 * DAY), createdBy: { sessionId: ME, at: iso(4 * DAY) } }
    const m = model([owned, created])
    expect(m.signedOff.thisSession).toEqual({ canvases: 1, rows: 1 })
    expect(allRows(m).find((r) => r.canvasId === created.canvasId)?.owned).toBe(false)
  })

  it('This session counts canvases, and rows only the rows that hold them', () => {
    const a1 = signed('Thread', 5 * DAY, { owner: ME })
    const a2 = signed('Thread v2', 3 * DAY, { owner: ME })
    const b = signed('Single', 4 * DAY, { owner: ME })
    const other = signed('Other', 2 * DAY)
    const m = model([a1, a2, b, other])
    expect(m.signedOff.thisSession).toEqual({ canvases: 3, rows: 2 })
  })
})

describe('R6 finished: completed present', () => {
  it('a completed canvas is signed off, by the user or by the agent on the user\'s word', () => {
    const byUser = signed('By user', 3 * DAY)
    const byAgent = signed('By agent', 4 * DAY, { completed: { ago: 4 * DAY - 1000, by: 'agent' } })
    const m = model([byUser, byAgent])
    const states = Object.fromEntries(allRows(m).map((r) => [r.canvasId, r.state]))
    expect(states[byUser.canvasId]).toMatchObject({ kind: 'signed-off', by: 'user', onRejection: false })
    expect(states[byAgent.canvasId]).toMatchObject({ kind: 'signed-off', by: 'agent' })
  })

  it('one filed from Paused says so', () => {
    const closed = canvas({
      title: 'Closed',
      completed: { ago: DAY, closedFrom: 'paused' },
      versions: [ver('v1', { ago: 5 * DAY, verdict: 'rejected' })],
    })
    const row = allRows(model([closed]))[0]
    expect(row.state).toMatchObject({ kind: 'signed-off', closedFrom: 'paused', onRejection: true })
  })

  it('one completed while its last verdict was a rejection reads on a rejection', () => {
    const c = canvas({ title: 'On a rejection', versions: [ver('v1', { ago: 5 * DAY, verdict: 'rejected' })], completed: { ago: DAY } })
    expect(allRows(model([c]))[0].state).toMatchObject({ kind: 'signed-off', onRejection: true })
  })
})

describe('R7 last activity: the newest parseable stamp', () => {
  it('a verdict stamped after a later render wins over the render', () => {
    const c = canvas({
      title: 'Late verdict',
      versions: [ver('v1', { ago: 6 * DAY, verdict: 'approved', verdictAgo: HOUR })],
      completed: { ago: 6 * DAY },
    })
    const row = allRows(model([c]))[0]
    expect(row.lastActivity).toBe(iso(HOUR))
    expect(row.age).toBe('1h')
  })

  it('completion counts, and a stamp that does not parse loses', () => {
    const c = canvas({
      title: 'Odd stamps',
      versions: [{ ...ver('v1', { ago: 6 * DAY, verdict: 'approved' }), createdAt: 'not a date' }],
      completed: { ago: 2 * HOUR },
    })
    expect(allRows(model([c]))[0].lastActivity).toBe(iso(2 * HOUR))
  })

  it('render stamps and, for an unfinished canvas, the rounds\' stamps count', () => {
    const c = open('Active round', 6 * DAY, { owner: ME, versions: [ver('v1', { ago: 6 * DAY, verdict: 'rejected' })] })
    const reviews = { [c.canvasId]: { reviews: [review({ id: 'R1', versionId: 'v1', submittedAt: iso(30 * 60_000) })], annotations: [] } }
    const row = allRows(model([c], { reviews }))[0]
    expect(row.lastActivity).toBe(iso(30 * 60_000))
  })
})

describe('R8 subject: canvases of one project that share a subject key', () => {
  it('case, a version token, a round token and punctuation do not split a subject', () => {
    expect(subjectKeyOf('Orders page')).toBe('orders page')
    for (const t of ['orders PAGE', 'Orders page v2', 'Orders page, round 3', 'Orders page r3', 'Orders page v1.5', '  ORDERS--page! ']) {
      expect(subjectKeyOf(t), t).toBe('orders page')
    }
  })

  it('"Plan (beta.26)" is not "Plan"', () => {
    expect(subjectKeyOf('Plan (beta.26)')).not.toBe(subjectKeyOf('Plan'))
  })

  it('a title that reduces to nothing is not a subject two canvases share', () => {
    const a = signed('v2', 3 * DAY)
    const b = signed('round 3', 4 * DAY)
    const m = model([a, b])
    expect(m.signedOff.rows).toBe(2)
  })

  it('joins into one row with each canvas as a part, newest first', () => {
    const first = signed('Orders page', 9 * DAY)
    const second = signed('orders page v2', 3 * DAY)
    const third = signed('Orders page, round 3', 5 * DAY)
    const m = model([first, second, third])
    expect(m.signedOff.canvases).toBe(3)
    expect(m.signedOff.rows).toBe(1)
    const row = allRows(m)[0]
    expect(row.threadCount).toBe(3)
    expect(row.canvasId).toBe(second.canvasId)
    expect(row.parts.map((p) => p.canvasId)).toEqual([second.canvasId, third.canvasId, first.canvasId])
    expect(m.facts.joinedSubjects).toBe(1)
    expect(m.facts.joinedCanvases).toBe(3)
  })

  it('the facts about joined subjects count every listed subject, whatever the query', () => {
    const first = signed('Thread', 5 * DAY)
    const second = signed('Thread', 3 * DAY)
    const other = signed('Something else', 4 * DAY)
    const everything = model([first, second, other])
    const searched = model([first, second, other], { query: 'something' })
    expect(allRows(searched).map((r) => r.canvasId)).toEqual([other.canvasId])
    expect(everything.facts.joinedSubjects).toBe(1)
    expect(everything.facts.joinedCanvases).toBe(2)
    expect(searched.facts.joinedSubjects).toBe(everything.facts.joinedSubjects)
    expect(searched.facts.joinedCanvases).toBe(everything.facts.joinedCanvases)
  })

  it('PINNED (R10 as written): this session\'s own unfinished canvas that is not the head sits inside the Signed off row', () => {
    // The plan says an unfinished canvas that is not its subject's head joins the
    // head's row and counts where the head counts, this session's own included.
    // Whether an owned Needs you canvas should rather lead its subject is an open
    // question for the designer and the owner (CONTEXT.d fragment, open points);
    // this pins what R10 says today so a change is a decision, not an accident.
    const older = open('Redone', 5 * DAY, { owner: ME })
    const newer = signed('Redone', DAY)
    const m = model([older, newer])
    expect(m.inProgress.items).toEqual([])
    expect(m.signedOff.rows).toBe(1)
    const row = allRows(m)[0]
    expect(row.canvasId).toBe(newer.canvasId)
    expect(row.parts.find((p) => p.canvasId === older.canvasId)).toMatchObject({ owned: true, state: { kind: 'needs-you' } })
  })

  it('the head is chosen by last activity, not by when the canvas was made', () => {
    const olderMadeButTouchedLast = canvas({
      title: 'Same subject',
      createdAgo: 10 * DAY,
      versions: [ver('v1', { ago: 10 * DAY, verdict: 'approved', verdictAgo: HOUR })],
      completed: { ago: 10 * DAY },
    })
    const newerMade = signed('Same subject', 2 * DAY)
    const row = allRows(model([newerMade, olderMadeButTouchedLast]))[0]
    expect(row.canvasId).toBe(olderMadeButTouchedLast.canvasId)
  })

  it('ties go to the smaller canvas id', () => {
    const b = signed('Tied', 3 * DAY, { id: 'cv-b' })
    const a = signed('Tied', 3 * DAY, { id: 'cv-a' })
    expect(allRows(model([b, a]))[0].canvasId).toBe('cv-a')
  })

  it('canvases of different projects are never one subject', () => {
    const here = signed('Shared title', 3 * DAY)
    const there = signed('Shared title', 3 * DAY, { cwd: OTHER_PROJECT })
    const m = model([here, there])
    expect(m.signedOff.canvases).toBe(1)
  })
})

describe('R9 In progress: a subject whose head is unfinished', () => {
  it('lists the row that needs you first, then the others the session holds, then Paused', () => {
    const needsYou = open('Needs you', 2 * HOUR, { owner: ME })
    const withAgent = rejected('With agent', 3 * HOUR, { owner: ME })
    const pausedNew = rejected('Paused new', 3 * DAY)
    const pausedOld = rejected('Paused old', 40 * DAY)
    const m = model([pausedOld, withAgent, pausedNew, needsYou])
    expect(m.inProgress.items.map((r) => r.canvasId)).toEqual([
      needsYou.canvasId,
      withAgent.canvasId,
      pausedNew.canvasId,
      pausedOld.canvasId,
    ])
    expect(m.inProgress.owned).toBe(2)
    expect(m.inProgress.paused).toBe(2)
  })

  it('Paused is not stored: it is an unfinished canvas whose session has ended', () => {
    const c = rejected('Was mine', 3 * DAY, { owner: 'sess-old' })
    const asLive = model([c], { live: ['sess-old'] })
    const asEnded = model([c])
    expect(asLive.inProgress.items).toEqual([])
    expect(asEnded.inProgress.items[0].state.kind).toBe('paused')
    expect(asEnded.inProgress.items[0].expectedOwnerSessionId).toBe('sess-old')
  })
})

describe('R10 joined history: an unfinished non-head joins the head\'s row', () => {
  it('a subject redone and approved in a newer canvas leaves its first canvas as history, not debt', () => {
    const first = rejected('Reports and Alerts', 4 * DAY)
    const second = signed('Reports and Alerts', DAY)
    const m = model([first, second])
    expect(m.inProgress.items).toEqual([])
    expect(m.signedOff.canvases).toBe(2)
    expect(m.signedOff.rows).toBe(1)
    const row = allRows(m)[0]
    expect(row.canvasId).toBe(second.canvasId)
    expect(row.parts.map((p) => [p.canvasId, p.state.kind])).toEqual([
      [second.canvasId, 'signed-off'],
      [first.canvasId, 'paused'],
    ])
    expect(row.parts[1].outcome).toBe('rejected')
    expect(row.parts[1].word).toBe('Rejected')
    expect(row.parts[0].word).toBe('Approved')
  })

  it('a part\'s word comes from its state: a signed-off canvas is Approved or Rejected, never Open', () => {
    const forced = canvas({
      title: 'Forced thread',
      createdAgo: 6 * DAY,
      versions: [ver('v1', { ago: 6 * DAY, verdict: 'dismissed' })],
    })
    const rejectedThenSigned = canvas({
      title: 'Forced thread',
      createdAgo: 4 * DAY,
      versions: [ver('v1', { ago: 4 * DAY, verdict: 'rejected' })],
    })
    const approved = signed('Forced thread', 2 * DAY)
    const row = allRows(model([forced, rejectedThenSigned, approved]))[0]
    expect(row.parts.map((p) => [p.canvasId, p.state.kind, p.word])).toEqual([
      [approved.canvasId, 'signed-off', 'Approved'],
      [rejectedThenSigned.canvasId, 'signed-off', 'Rejected'],
      [forced.canvasId, 'signed-off', 'Approved'],
    ])
  })

  it('an unfinished part is worded by what it came to: Open, Approved or Rejected', () => {
    const open1 = open('Unfinished thread', 8 * DAY, { owner: ME })
    const rejected1 = rejected('Unfinished thread', 6 * DAY)
    const approved1 = canvas({ title: 'Unfinished thread', createdAgo: 5 * DAY, completed: null, versions: [ver('v1', { ago: 5 * DAY, verdict: 'approved' })] })
    const head = signed('Unfinished thread', DAY)
    const row = allRows(model([open1, rejected1, approved1, head]))[0]
    const words = Object.fromEntries(row.parts.map((p) => [p.canvasId, p.word]))
    expect(words[open1.canvasId]).toBe('Open')
    expect(words[rejected1.canvasId]).toBe('Rejected')
    expect(words[approved1.canvasId]).toBe('Approved')
    expect(words[head.canvasId]).toBe('Approved')
  })

  it('counts where the head counts, and can still be taken over', () => {
    const first = rejected('Redone', 4 * DAY)
    const second = signed('Redone', DAY)
    const m = model([first, second])
    expect(m.facts.canResume).toBe(1)
    expect(m.facts.visible).toBe(2)
    expect(m.facts.viewOnly).toBe(1)
  })

  it('a head that is unfinished keeps its older finished canvases as parts of its In progress row', () => {
    const done = signed('Returning', 9 * DAY)
    const again = open('Returning', HOUR, { owner: ME })
    const m = model([done, again])
    expect(m.inProgress.items).toHaveLength(1)
    expect(m.inProgress.items[0].threadCount).toBe(2)
    expect(m.signedOff.canvases).toBe(0)
  })
})

describe('R11 Signed off: kinds, This session', () => {
  it('kind is each canvas\'s newest shown version, not its first', () => {
    const c = canvas({
      title: 'Mockup then plan',
      versions: [ver('v1', { ago: 5 * DAY, verdict: 'superseded' }), ver('v2', { mode: 'plan', ago: 3 * DAY, verdict: 'approved' })],
    })
    const m = model([c])
    expect(m.signedOff.kinds).toEqual({ mockups: 0, plans: 1, packs: 0 })
    expect(allRows(m)[0].kind).toBe('plan')
  })

  it('the kind counts are canvases, joined ones included, and a kind with none is zero', () => {
    const a = signed('One', 3 * DAY)
    const b = signed('One', 4 * DAY)
    const p = canvas({ title: 'Pack', versions: [ver('v1', { mode: 'uat', ago: 5 * DAY, verdict: 'approved' })] })
    const m = model([a, b, p])
    expect(m.signedOff.kinds).toEqual({ mockups: 2, plans: 0, packs: 1 })
    expect(m.signedOff.canvases).toBe(3)
    expect(m.signedOff.rows).toBe(2)
  })

  it('This session counts canvases, not rows: a joined row of two of mine is two', () => {
    const a = signed('Pair', 5 * DAY, { owner: ME })
    const b = signed('Pair', 3 * DAY, { owner: ME })
    const m = model([a, b])
    expect(m.signedOff.thisSession).toEqual({ canvases: 2, rows: 1 })
  })

  it('a session that owns none has no This session', () => {
    expect(model([signed('Not mine', 3 * DAY)]).signedOff.thisSession).toEqual({ canvases: 0, rows: 0 })
  })
})

describe('R12 date groups: Today is under 24 hours, not a calendar day', () => {
  const at = (title: string, ago: number, o = {}) => signed(title, ago, o)

  it('Today under 24 hours, Last 7 days under 7 days, then calendar months', () => {
    const records = [
      at('t1', HOUR),
      at('t2', 23 * HOUR),
      at('w1', 25 * HOUR),
      at('w2', 6 * DAY),
      at('dec', 8 * DAY), // 7 Dec
      at('nov', 25 * DAY), // 20 Nov
      at('old', 400 * DAY), // Nov 2025
    ]
    const m = model(records)
    expect(m.signedOff.groups.map((g) => [g.label, g.canvases, g.open])).toEqual([
      ['Today', 2, true],
      ['Last 7 days', 2, true],
      ['Earlier in December', 1, false],
      ['November', 1, false],
      ['November 2025', 1, false],
    ])
  })

  it('a canvas from 20 hours ago on the previous calendar day is still Today', () => {
    // 20 hours before 12:00 is 16:00 the day before.
    const m = model([at('late', 20 * HOUR)])
    expect(m.signedOff.groups.map((g) => g.label)).toEqual(['Today'])
  })

  it('the month is the calendar month in the given time zone', () => {
    // 30 Nov 23:30 UTC is already 1 Dec 12:30 in Auckland.
    const c = canvas({ title: 'Month edge', versions: [ver('v1', { ago: NOW - Date.parse('2026-11-30T23:30:00Z'), verdict: 'approved' })], completed: { ago: NOW - Date.parse('2026-11-30T23:30:00Z') } })
    expect(model([c]).signedOff.groups[0].label).toBe('November')
    expect(model([c], { timeZone: 'Pacific/Auckland' }).signedOff.groups[0].label).toBe('Earlier in December')
  })

  it('a stamp from the future is Today', () => {
    const c = canvas({ title: 'Future', versions: [ver('v1', { ago: -HOUR, verdict: 'approved', verdictAgo: -HOUR })], completed: { ago: -HOUR } })
    expect(model([c]).signedOff.groups[0].label).toBe('Today')
  })

  it('rows carry their group and the group counts canvases and rows', () => {
    const a = at('Thread', 3 * HOUR)
    const b = at('Thread', 4 * HOUR)
    const c = at('Alone', 5 * HOUR)
    const g = model([a, b, c]).signedOff.groups[0]
    expect(g.label).toBe('Today')
    expect(g.canvases).toBe(3)
    expect(g.rows).toBe(2)
    expect(g.items.every((r) => r.group === 'Today')).toBe(true)
  })

  it('past the cap, rows are counted not sent', () => {
    const many = Array.from({ length: 205 }, (_, i) => at(`Item n${i}`, 2 * DAY + i * 1000))
    const m = model(many)
    expect(m.signedOff.rows).toBe(205)
    expect(m.signedOff.groups.flatMap((g) => g.items)).toHaveLength(200)
    expect(m.signedOff.notShown).toBe(5)
  })
})

describe('R13 approved plan: one quiet line of its own', () => {
  const plan = (title: string, ago: number, verdict: 'approved' | 'rejected' = 'approved') =>
    canvas({ title, versions: [ver('v1', { mode: 'plan', ago, verdict })], completed: { ago } })

  it('the newest approved plan is taken out of its group and still counted', () => {
    const newest = plan('Newest plan', 3 * HOUR)
    const older = plan('Older plan', 2 * DAY)
    const mock = signed('A mockup', 5 * HOUR)
    const m = model([older, newest, mock])
    expect(m.approvedPlan?.canvasId).toBe(newest.canvasId)
    expect(m.signedOff.groups.flatMap((g) => g.items).map((r) => r.canvasId)).not.toContain(newest.canvasId)
    expect(m.signedOff.canvases).toBe(3)
    expect(m.signedOff.rows).toBe(3)
    expect(m.signedOff.kinds.plans).toBe(2)
    expect(m.signedOff.groups.find((g) => g.label === 'Today')?.canvases).toBe(1)
  })

  it('a plan closed on a rejection is not the approved plan', () => {
    const m = model([plan('Rejected plan', 3 * HOUR, 'rejected'), signed('A mockup', 5 * HOUR)])
    expect(m.approvedPlan).toBeNull()
  })

  it('a mockup is never the approved plan', () => {
    expect(model([signed('Only a mockup', HOUR)]).approvedPlan).toBeNull()
  })
})

/** Runs the describe it is called in under one platform. The project compare
 *  (`sameFsPath` in canvas-rules.ts) folds case on win32 and darwin only and
 *  reads `process.platform` at each call, so a case whose answer depends on case
 *  must say which platform it asserts on, or it passes on a Windows machine and
 *  fails on the Linux runner. */
function onPlatform(platform: NodeJS.Platform): void {
  let host: PropertyDescriptor | undefined
  beforeEach(() => {
    host = Object.getOwnPropertyDescriptor(process, 'platform')
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  })
  afterEach(() => {
    if (host) Object.defineProperty(process, 'platform', host)
  })
}

describe('R14 can resume: the store\'s own rule, imported', () => {
  // Case-folding platform: the record whose cwd differs from the asking project
  // only by case is the same project (listed), and with no config stamp it still
  // cannot resume (sameWorkspace compares exact case).
  onPlatform('win32')
  const asking = { cwd: ASKING.cwd, configId: ASKING.configId }
  const live = (s: string) => s === ME
  const debtOf = () => 'none' as const

  function expected(c: CanvasModelRecord): boolean {
    return (
      isResumeCandidate(c, ME, { isSessionLive: live, reviewDebt: debtOf }) &&
      sameWorkspace(asking, { cwd: c.cwd, configId: c.configId })
    )
  }

  it('equals isResumeCandidate plus sameWorkspace on the same records', () => {
    const records = [
      rejected('Same config', 3 * DAY),
      rejected('Other config', 3 * DAY, { configId: 'cfg-b' }),
      rejected('No stamp, same case', 3 * DAY, { configId: null }),
      rejected('No stamp, other case', 3 * DAY, { configId: null, cwd: 'C:\\WORK\\ALPHA' }),
      canvas({ title: 'Approved, not signed off', completed: null, versions: [ver('v1', { ago: 3 * DAY, verdict: 'approved' })] }),
      open('Mine', 3 * DAY, { owner: ME }),
    ]
    const m = model(records)
    const rows = Object.fromEntries(allRows(m).map((r) => [r.canvasId, r]))
    for (const c of records) {
      expect(rows[c.canvasId].canResume, c.title).toBe(expected(c))
    }
    expect(rows[records[0].canvasId].canResume).toBe(true)
    expect(rows[records[1].canvasId].canResume).toBe(false)
  })

  it('a canvas of another config is listed with no action', () => {
    const c = rejected('Other config', 3 * DAY, { configId: 'cfg-b' })
    const row = allRows(model([c]))[0]
    expect(row.state.kind).toBe('paused')
    expect(row.canResume).toBe(false)
  })

  it('a settled canvas is done, not resumable', () => {
    const c = canvas({ title: 'Settled', completed: null, versions: [ver('v1', { ago: 3 * DAY, verdict: 'approved' })] })
    expect(allRows(model([c]))[0].canResume).toBe(false)
  })

  it('the review debt keeps an approved canvas resumable while a note is open', () => {
    const c = canvas({ title: 'Approved with a note', completed: null, versions: [ver('v1', { ago: 3 * DAY, verdict: 'approved' })] })
    const snapshot = {
      reviews: [review({ id: 'R1', versionId: 'v1', status: 'submitted' })],
      annotations: [note({ id: 'a1', reviewId: 'R1', versionId: 'v1', state: 'open' })],
    }
    expect(reviewDebtOfSnapshot(snapshot).openNotes).toBe(1)
    const row = allRows(model([c], { reviews: { [c.canvasId]: snapshot } }))[0]
    expect(row.canResume).toBe(true)
    expect(row.state).toMatchObject({ kind: 'paused', was: 'with-agent' })
  })

  it('a review store that cannot be read is debt, not nothing', () => {
    const c = canvas({ title: 'Unreadable', completed: null, versions: [ver('v1', { ago: 3 * DAY, verdict: 'approved' })] })
    expect(allRows(model([c], { reviews: { [c.canvasId]: 'unreadable' } }))[0].canResume).toBe(true)
  })

  it('the row offers Resume against the owner it was listed with', () => {
    const c = rejected('Compare and set', 3 * DAY, { owner: 'sess-old' })
    expect(allRows(model([c]))[0].expectedOwnerSessionId).toBe('sess-old')
  })
})

describe('R14 can resume: a project that differs only by case, by platform', () => {
  const sameCase = () => rejected('No stamp, same case', 3 * DAY, { configId: null })
  const otherCase = () => rejected('No stamp, other case', 3 * DAY, { configId: null, cwd: 'C:\\WORK\\ALPHA' })

  describe('on linux, where the filesystem tells the two cases apart', () => {
    onPlatform('linux')

    it('the record is another project: left out of the Library and counted as excluded', () => {
      const same = sameCase()
      const other = otherCase()
      const m = model([same, other])
      const ids = allRows(m).map((r) => r.canvasId)
      expect(ids).toContain(same.canvasId)
      expect(ids).not.toContain(other.canvasId)
      expect(m.facts.excludedOtherProject).toBe(1)
    })

    it('a record in exactly the asking project\'s case is listed and counted nowhere else', () => {
      const m = model([sameCase()])
      expect(allRows(m).map((r) => r.title)).toEqual(['No stamp, same case'])
      expect(m.facts.excludedOtherProject).toBe(0)
    })
  })

  describe.each(['win32', 'darwin'] as const)('on %s, where the filesystem folds case', (platform) => {
    onPlatform(platform)

    it('the record is the same project: listed, counted nowhere as excluded, and not resumable with no config stamp', () => {
      const other = otherCase()
      const m = model([sameCase(), other])
      const row = allRows(m).find((r) => r.canvasId === other.canvasId)
      expect(row).toBeDefined()
      expect(row?.canResume).toBe(false)
      expect(m.facts.excludedOtherProject).toBe(0)
    })
  })
})

describe('R15 view only: completed and not the asking session\'s', () => {
  it('a finished canvas of another session is view only; the session\'s own is not', () => {
    const mine = signed('Mine', 3 * DAY, { owner: ME })
    const theirs = signed('Theirs', 4 * DAY)
    const m = model([mine, theirs])
    const rows = Object.fromEntries(allRows(m).map((r) => [r.canvasId, r.viewOnly]))
    expect(rows[mine.canvasId]).toBe(false)
    expect(rows[theirs.canvasId]).toBe(true)
    expect(m.facts.viewOnly).toBe(1)
  })

  it('a joined history canvas this session could resume opens read-only', () => {
    const first = rejected('Redone', 4 * DAY)
    const second = signed('Redone', DAY)
    const row = allRows(model([first, second]))[0]
    expect(row.parts.find((p) => p.canvasId === first.canvasId)?.viewOnly).toBe(true)
    expect(row.parts.find((p) => p.canvasId === first.canvasId)?.canResume).toBe(true)
  })

  it('a Paused head is acted on by Resume and is not read-only; only the joined history behind it is', () => {
    const alone = rejected('Paused alone', 3 * DAY)
    const row = allRows(model([alone]))[0]
    expect(row.canResume).toBe(true)
    expect(row.viewOnly).toBe(false)
    const older = rejected('Paused thread', 6 * DAY)
    const head = rejected('Paused thread', 3 * DAY)
    const joined = allRows(model([older, head]))[0]
    expect(joined.canvasId).toBe(head.canvasId)
    expect(joined.viewOnly).toBe(false)
    expect(joined.parts.map((p) => [p.canvasId, p.viewOnly])).toEqual([
      [head.canvasId, false],
      [older.canvasId, true],
    ])
  })

  it('a joined history canvas that is the session\'s own is not read-only', () => {
    const first = rejected('Redone', 4 * DAY, { owner: ME })
    const second = signed('Redone', DAY)
    const part = allRows(model([first, second]))[0].parts.find((p) => p.canvasId === first.canvasId)
    expect(part?.viewOnly).toBe(false)
    expect(part?.owned).toBe(true)
  })
})

describe('R16 state words: quiet by default', () => {
  it('an owned row says Needs you (amber) or With agent', () => {
    const m = model([open('Open', HOUR, { owner: ME }), rejected('Rejected', 2 * HOUR, { owner: ME })])
    expect(m.inProgress.items[0].word).toEqual({ word: 'Needs you', tone: 'attention' })
    expect(m.inProgress.items[1].word).toEqual({ word: 'With agent', tone: 'agent' })
  })

  it('a Paused row says nothing, unless its newest shown version is a plan with open questions', () => {
    const plain = rejected('Plain', 3 * DAY)
    const plan = canvas({
      title: 'Plan with questions',
      completed: null,
      versions: [ver('v1', { mode: 'plan', ago: 4 * DAY, verdict: 'rejected', openQuestions: 6 })],
    })
    const rows = Object.fromEntries(allRows(model([plain, plan])).map((r) => [r.canvasId, r.word]))
    expect(rows[plain.canvasId]).toBeNull()
    expect(rows[plan.canvasId]).toEqual({ word: '6 open', tone: 'attention' })
  })

  it('a Signed off row says nothing unless it was closed on a rejection', () => {
    const ok = signed('Fine', 3 * DAY)
    const bad = canvas({ title: 'Failed pack', versions: [ver('v1', { mode: 'uat', ago: 4 * DAY, verdict: 'rejected' })], completed: { ago: 3 * DAY } })
    const mock = canvas({ title: 'Rejected mockup', versions: [ver('v1', { ago: 5 * DAY, verdict: 'rejected' })], completed: { ago: 4 * DAY } })
    const rows = Object.fromEntries(allRows(model([ok, bad, mock])).map((r) => [r.canvasId, r.word]))
    expect(rows[ok.canvasId]).toBeNull()
    expect(rows[bad.canvasId]).toEqual({ word: 'Failed', tone: 'bad' })
    expect(rows[mock.canvasId]).toEqual({ word: 'Rejected', tone: 'bad' })
  })
})

describe('R17 title: cleaned, the full title kept', () => {
  it('format controls out, entities decoded once, a spaced em dash as a colon', () => {
    expect(cleanTitle('Check\u202Eout')).toBe('Checkout')
    expect(cleanTitle('Tom &amp; Jerry')).toBe('Tom & Jerry')
    expect(cleanTitle('&amp;lt; is not &lt;')).toBe('&lt; is not <')
    expect(cleanTitle('&quot;x&quot; &#39;y&#39; &gt;')).toBe('"x" \'y\' >')
    expect(cleanTitle('Accounts \u2014 identities')).toBe('Accounts: identities')
    expect(cleanTitle('Accounts\u2014identities')).toBe('Accounts\u2014identities')
  })

  it('the row carries the whole title, never a shortened one', () => {
    const long = 'A'.repeat(80)
    expect(allRows(model([signed(long, 3 * DAY)]))[0].title).toBe(long)
  })

  it('a canvas with no title reads Untitled, or its pack name', () => {
    const none = canvas({ title: null })
    const pack = canvas({ title: null, versions: [ver('v1', { mode: 'uat', ago: 3 * DAY, verdict: 'approved', packName: 'Checkout build' })] })
    const rows = Object.fromEntries(allRows(model([none, pack])).map((r) => [r.canvasId, r.title]))
    expect(rows[none.canvasId]).toBe('Untitled')
    expect(rows[pack.canvasId]).toBe('Checkout build')
  })
})

describe('R18 version: quiet at v1 and build 1', () => {
  it('vN, and brighter above 1', () => {
    const one = signed('One', 3 * DAY)
    const three = canvas({
      title: 'Three',
      versions: [ver('v1', { ago: 6 * DAY, verdict: 'superseded' }), ver('v2', { ago: 5 * DAY, verdict: 'superseded' }), ver('v3', { ago: 4 * DAY, verdict: 'approved' })],
    })
    const rows = Object.fromEntries(allRows(model([one, three])).map((r) => [r.canvasId, [r.versionLabel, r.versionUp]]))
    expect(rows[one.canvasId]).toEqual(['v1', false])
    expect(rows[three.canvasId]).toEqual(['v3', true])
  })

  it('build N for a test pack, its build label when the agent gave one', () => {
    const noLabel = canvas({ title: 'Pack', versions: [ver('v1', { mode: 'uat', ago: 3 * DAY, verdict: 'approved' })] })
    const labelled = canvas({ title: 'Pack two', versions: [ver('v2', { mode: 'uat', ago: 3 * DAY, verdict: 'approved', buildLabel: '7' })] })
    const rows = Object.fromEntries(allRows(model([noLabel, labelled])).map((r) => [r.canvasId, [r.versionLabel, r.versionUp]]))
    expect(rows[noLabel.canvasId]).toEqual(['build 1', false])
    expect(rows[labelled.canvasId]).toEqual(['build 7', true])
  })
})

describe('format controls in any label sent to the screen', () => {
  const BIDI = '\u202e'
  const ZERO_WIDTH = '\u200b'

  it('a test pack\'s build label is cleaned, as the title and the path are', () => {
    const pack = canvas({ title: 'Pack', versions: [ver('v1', { mode: 'uat', ago: 3 * DAY, verdict: 'approved', buildLabel: `7${BIDI}${ZERO_WIDTH}` })] })
    const row = allRows(model([pack]))[0]
    expect(row.versionLabel).toBe('build 7')
    expect(row.versionUp).toBe(true)
  })

  it('a config name, resolved or from the stored session label, is cleaned', () => {
    const other = signed('Other', 3 * DAY, { configId: 'cfg-b', label: `Tile${BIDI} name` })
    const resolved = model([other], { configNameOf: (id) => (id === 'cfg-b' ? `Alerts${BIDI}setup` : 'Config One') })
    expect(allRows(resolved)[0].configName).toBe('Alertssetup')
    const labelled = model([other])
    expect(allRows(labelled)[0].configName).toBe('Tile name')
    const asking = model([signed('Same', 3 * DAY, { label: `Mine${ZERO_WIDTH} tile` })])
    expect(asking.scope.configName).toBe('Mine tile')
  })
})

describe('R19 age', () => {
  it('now, hours, days, then a calendar date', () => {
    expect(ageLabelOf(NOW - 30 * 60_000, NOW, 'UTC')).toBe('now')
    expect(ageLabelOf(NOW - 3 * HOUR, NOW, 'UTC')).toBe('3h')
    expect(ageLabelOf(NOW - 23 * HOUR, NOW, 'UTC')).toBe('23h')
    expect(ageLabelOf(NOW - 25 * HOUR, NOW, 'UTC')).toBe('1d')
    expect(ageLabelOf(NOW - 6 * DAY, NOW, 'UTC')).toBe('6d')
    expect(ageLabelOf(NOW - 8 * DAY, NOW, 'UTC')).toBe('7 Dec')
  })
})

describe('R20 reviews are read only when they are needed', () => {
  it('a Library open reads the rounds of the unfinished canvases and no finished one', () => {
    const finished = Array.from({ length: 30 }, (_, i) => signed(`Finished n${i}`, 2 * DAY + i))
    const unfinished = [open('Open', HOUR, { owner: ME }), rejected('Rejected', 3 * DAY)]
    const reads: string[] = []
    model([...finished, ...unfinished], { reviewOf: (id) => (reads.push(id), undefined) })
    expect(reads.sort()).toEqual(unfinished.map((c) => c.canvasId).sort())
  })

  it('a query reads the rest, the asking session\'s own always and the others within the budget', () => {
    const others = Array.from({ length: MAX_REVIEW_READS + 20 }, (_, i) => signed(`Other ${i}`, 2 * DAY + i))
    const mine = Array.from({ length: 5 }, (_, i) => signed(`Mine ${i}`, 3 * DAY + i, { owner: ME }))
    const reads = new Set<string>()
    model([...others, ...mine], { query: 'zzz-no-such-word', reviewOf: (id) => (reads.add(id), undefined) })
    for (const c of mine) expect(reads.has(c.canvasId)).toBe(true)
    expect(reads.size).toBe(MAX_REVIEW_READS + mine.length)
  })

  it('a query finds a finished canvas by the text of its notes', () => {
    const a = signed('Alpha', 3 * DAY)
    const b = signed('Beta', 4 * DAY)
    const reviews = {
      [b.canvasId]: { reviews: [], annotations: [note({ id: 'a1', reviewId: 'R1', versionId: 'v1', note: 'the header wraps at 1280' })] },
    }
    const m = model([a, b], { query: 'WRAPS AT', reviews })
    expect(allRows(m).map((r) => r.canvasId)).toEqual([b.canvasId])
    expect(m.signedOff.canvases).toBe(1)
  })

  it('a query matches a title or a config name, and an empty query matches all', () => {
    const a = signed('Orders page', 3 * DAY)
    const b = signed('Machines', 4 * DAY, { configId: 'cfg-b' })
    const configNameOf = (id: string) => (id === 'cfg-b' ? 'Alerts setup' : 'Config One')
    expect(allRows(model([a, b], { query: 'orders' })).map((r) => r.canvasId)).toEqual([a.canvasId])
    expect(allRows(model([a, b], { query: 'alerts', configNameOf })).map((r) => r.canvasId)).toEqual([b.canvasId])
    expect(allRows(model([a, b], { query: '   ' }))).toHaveLength(2)
  })

  it('a query keeps a joined row when any of its canvases matches', () => {
    const first = signed('Thread', 5 * DAY)
    const second = signed('Thread', 3 * DAY)
    const reviews = { [first.canvasId]: { reviews: [], annotations: [note({ id: 'a1', reviewId: 'R1', versionId: 'v1', note: 'rare phrase' })] } }
    const m = model([first, second], { query: 'rare phrase', reviews })
    expect(allRows(m)).toHaveLength(1)
    expect(allRows(m)[0].threadCount).toBe(2)
  })
})

describe('the model at size', () => {
  it('derives a 2,000-canvas store within a time bound', () => {
    const records = Array.from({ length: 2000 }, (_, i) =>
      i % 9 === 0
        ? rejected(`Subject ${i % 400}`, (3 + (i % 200)) * DAY)
        : signed(`Subject ${i % 400}`, (1 + (i % 300)) * DAY, { owner: i % 7 === 0 ? ME : GONE }),
    )
    const started = performance.now()
    let reads = 0
    const m = deriveLibraryModel({
      records,
      reviewOf: () => (reads++, undefined),
      asking: ASKING,
      isSessionLive: (s) => s === ME,
      now: NOW,
      timeZone: 'UTC',
    })
    const took = performance.now() - started
    expect(m.facts.visible).toBe(2000)
    // R20 at size: the rounds of the unfinished canvases are read, never of the
    // other ~1,800. (Counted, not timed: a wall-clock bound flakes on a slow
    // runner. The generous ceiling below only catches something pathological.)
    const unfinished = records.filter((r) => !r.completed).length
    expect(reads).toBe(unfinished)
    expect(took).toBeLessThan(20_000)
  })
})

describe('every rule is written where it is applied, with the field and the fact it rests on', () => {
  // The plan: "Each rule below is a doc comment in the module citing the store
  // field and the data story fact it rests on." A rule with no such comment is a
  // rule nobody can check against the data, so each of R1 to R20 must be named in
  // a comment block that also says what it rests on.
  //
  // The rule is read as a SECTION, not as a block: a rule's heading is its name
  // followed by an upper-case word ("R2 PRIVATE"), and its section runs from that
  // heading to the next OTHER rule's heading or the end of the block. Two rules in
  // one block (R1, R2 and R3 share one) therefore cannot borrow each other's
  // "Rests on" line: a rule whose own field and fact were deleted goes red even
  // while a neighbour in the same block keeps its line.
  const source = fs.readFileSync(path.resolve(__dirname, '../../../src/main/canvas/library-model.ts'), 'utf8')
  const blocks = source.match(/\/\*[\s\S]*?\*\/|(?:^[ \t]*\/\/.*(?:\r?\n|$))+/gm) ?? []
  const sectionsOf = (n: number): string[] => {
    const own = new RegExp(`\\bR${n} [A-Z]{2,}`, 'g')
    const otherHeading = new RegExp(`\\bR(?!${n}\\b)\\d+ [A-Z]{2,}`)
    const out: string[] = []
    for (const b of blocks) {
      for (const m of b.matchAll(own)) {
        const rest = b.slice((m.index ?? 0) + m[0].length)
        const next = rest.search(otherHeading)
        out.push(next < 0 ? rest : rest.slice(0, next))
      }
    }
    return out
  }
  for (let n = 1; n <= 20; n++) {
    it(`R${n} has a comment that says what it rests on`, () => {
      const sections = sectionsOf(n)
      expect(sections.length, `R${n}: no comment block carries its heading`).toBeGreaterThan(0)
      const carrying = sections.filter((s) => /Rests on/.test(s))
      expect(carrying.length, `R${n}: its own section says nothing about what it rests on`).toBeGreaterThan(0)
    })
  }
})
