// ONE STATE PER ROW (CANV39 PR 1): deriveRowState and rowWordOf.
//
// The owner, 15 Dec 2026: "There are so many states etc the last time we worked
// on this was a nightmare". The stores hold 45 state values in nine groups,
// derived in several places that each answer a part. A row has ONE state from
// ONE union, derived in ONE function, and every word a new screen shows comes
// from ONE exhaustive switch over it.
//
// What is here:
//  - one case per member of CanvasRowState, from hand-made records;
//  - one table case per row of the plan's inventory (1 to 45), asserting the
//    member or field it folds into;
//  - rowWordOf gives each member its word and tone, and a joined part its three;
//  - the row's needs-you equals the pane's (artifactPhaseOf) on one-run canvases;
//  - the three upstream unions the derivation folds (a note's state, a decision's
//    state, an artefact phase) are each folded through ONE exhaustive switch;
//  - a show-only canvas reads nothing-owed (shown), not empty;
//  - a rejection not signed off and a live round both read with-agent.
//
// What is NOT here: the QUEUE'S needs-you (the Canvas button counts the store's
// `awaitingReview` slot). A hand-made record cannot say what that slot holds, so
// a comparison here could only be circular; it is proved in
// canvas-state-transitions.test.ts, where the real store sets and clears the
// slot ("the Canvas button's count and the row's needs-you").
//
// Mutants this file must catch: one case deleted from a switch (typecheck red,
// proved by the deletion runs recorded in the CONTEXT.d fragment, one per
// switch); a show-only canvas read as not-listed; with-agent derived from the
// live round only (a rejection not signed off reads nothing-owed); a render
// waking a settled round (canvas-state-transitions.test.ts); a dismissed or
// superseded anchor read as Approved.

import { describe, it, expect } from 'vitest'
import { artifactPhaseOf, artifactRuns, type AnnotationState, type CanvasRowState } from '../../../src/shared/canvas'
import { deliveredOf, deriveRowState, noteBucketOf, rowWordOf, type ModelReviews } from '../../../src/main/canvas/library-model'
import { isDelivered, type DecisionState } from '../../../src/main/canvas/decision-inbox'
import { ASKING, DAY, GONE, HOUR, LIVE, ME, OTHER_PROJECT, canvas, iso, note, open, rejected, review, signed, ver } from './model-builders'

const live = (s: string) => s === ME
const stateOf = (record: ReturnType<typeof canvas>, reviews?: ModelReviews, decisions?: ReadonlyMap<string, DecisionState>): CanvasRowState =>
  deriveRowState(record, reviews, ASKING, live, decisions)

const snapshot = (reviews: ReturnType<typeof review>[], annotations: ReturnType<typeof note>[] = []): ModelReviews => ({ reviews, annotations })

describe('each member of CanvasRowState, from hand-made records', () => {
  it('needs-you: an open version, and the open question count the render stored', () => {
    expect(stateOf(open('Open', HOUR, { owner: ME }))).toEqual({ kind: 'needs-you', versionId: 'v1', openQuestions: 0 })
    const plan = canvas({
      owner: ME,
      title: 'Plan',
      completed: null,
      versions: [ver('v1', { mode: 'plan', ago: HOUR, openQuestions: 4 })],
    })
    expect(stateOf(plan)).toEqual({ kind: 'needs-you', versionId: 'v1', openQuestions: 4 })
  })

  it('with-agent: a live round with its open and answered notes; delivered false while the decision has not arrived', () => {
    const c = canvas({ owner: ME, title: 'Round', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'rejected' })] })
    const reviews = snapshot(
      [review({ id: 'R1', versionId: 'v1', status: 'submitted' })],
      [note({ id: 'a1', reviewId: 'R1', versionId: 'v1', state: 'open' }), note({ id: 'a2', reviewId: 'R1', versionId: 'v1', state: 'addressed' })],
    )
    expect(stateOf(c, reviews)).toEqual({ kind: 'with-agent', versionId: 'v1', openNotes: 1, answeredNotes: 1, delivered: true })
    expect(stateOf(c, reviews, new Map([['R1', 'waiting' as DecisionState]]))).toMatchObject({ kind: 'with-agent', delivered: false })
    expect(stateOf(c, reviews, new Map([['R1', 'typed' as DecisionState]]))).toMatchObject({ kind: 'with-agent', delivered: true })
  })

  it('nothing-owed: approved and not signed off, show-and-tell only, archived only', () => {
    const approved = canvas({ owner: ME, title: 'A', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved' })] })
    const shown = canvas({ owner: ME, title: 'S', completed: null, versions: [ver('v1', { ago: DAY, show: true })] })
    const archived = canvas({ owner: ME, title: 'R', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved', archived: true })] })
    expect(stateOf(approved)).toEqual({ kind: 'nothing-owed', versionId: 'v1', anchor: 'approved' })
    expect(stateOf(shown)).toEqual({ kind: 'nothing-owed', versionId: 'v1', anchor: 'shown' })
    expect(stateOf(archived)).toEqual({ kind: 'nothing-owed', versionId: 'v1', anchor: 'archived' })
  })

  it('paused: what it was, its open questions, and whether this session may Resume it', () => {
    expect(stateOf(open('Was needs you', DAY))).toEqual({ kind: 'paused', was: 'needs-you', openQuestions: 0, canResume: true })
    expect(stateOf(rejected('Was with agent', DAY))).toEqual({ kind: 'paused', was: 'with-agent', openQuestions: 0, canResume: true })
    const settled = canvas({ title: 'Was done', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved' })] })
    expect(stateOf(settled)).toEqual({ kind: 'paused', was: 'nothing-owed', openQuestions: 0, canResume: false })
    const plan = canvas({ title: 'Plan', completed: null, versions: [ver('v1', { mode: 'plan', ago: DAY, verdict: 'rejected', openQuestions: 6 })] })
    expect(stateOf(plan)).toMatchObject({ kind: 'paused', openQuestions: 6 })
    expect(stateOf(rejected('Other config', DAY, { configId: 'cfg-b' }))).toMatchObject({ kind: 'paused', canResume: false })
  })

  it('signed-off: by whom, closed from Paused, on a rejection, view only', () => {
    expect(stateOf(signed('Done', DAY))).toEqual({ kind: 'signed-off', by: 'user', onRejection: false, viewOnly: true })
    expect(stateOf(signed('Mine', DAY, { owner: ME }))).toMatchObject({ kind: 'signed-off', viewOnly: false })
    expect(stateOf(signed('Agent', DAY, { completed: { ago: DAY - 1, by: 'agent' } }))).toMatchObject({ by: 'agent' })
    const closed = canvas({ title: 'Closed', completed: { ago: HOUR, closedFrom: 'paused' }, versions: [ver('v1', { ago: DAY, verdict: 'rejected' })] })
    expect(stateOf(closed)).toEqual({ kind: 'signed-off', by: 'user', closedFrom: 'paused', onRejection: true, viewOnly: true })
  })

  it('not-listed: draft only, held by a live session, another project (never drawn)', () => {
    const draft = canvas({ title: 'D', completed: null, versions: [ver('v1', { draft: true })] })
    expect(stateOf(draft)).toEqual({ kind: 'not-listed', why: 'draft-only' })
    expect(stateOf(open('Held', HOUR, { owner: LIVE })).kind).toBe('paused')
    const heldLive = deriveRowState(open('Held', HOUR, { owner: LIVE }), undefined, ASKING, (s) => s === ME || s === LIVE)
    expect(heldLive).toEqual({ kind: 'not-listed', why: 'held-by-a-live-session' })
    expect(stateOf(signed('Elsewhere', DAY, { cwd: OTHER_PROJECT }))).toEqual({ kind: 'not-listed', why: 'other-project' })
  })
})

describe('rowWordOf: every member its word and tone, in one place', () => {
  it('needs-you and with-agent carry colour; the rest are quiet or say nothing', () => {
    expect(rowWordOf({ kind: 'needs-you', versionId: 'v1', openQuestions: 0 })).toEqual({ word: 'Needs you', tone: 'attention' })
    expect(rowWordOf({ kind: 'with-agent', versionId: 'v1', openNotes: 0, answeredNotes: 0, delivered: true })).toEqual({ word: 'With agent', tone: 'agent' })
    expect(rowWordOf({ kind: 'nothing-owed', versionId: 'v1', anchor: 'approved' })).toEqual({ word: 'Approved', tone: 'quiet' })
    expect(rowWordOf({ kind: 'nothing-owed', versionId: 'v1', anchor: 'shown' })).toEqual({ word: 'Shown', tone: 'quiet' })
    expect(rowWordOf({ kind: 'nothing-owed', versionId: 'v1', anchor: 'archived' })).toEqual({ word: 'Archived', tone: 'quiet' })
    expect(rowWordOf({ kind: 'nothing-owed', versionId: 'v1', anchor: 'closed' })).toEqual({ word: 'Closed', tone: 'quiet' })
    expect(rowWordOf({ kind: 'paused', was: 'with-agent', openQuestions: 0, canResume: true })).toBeNull()
    expect(rowWordOf({ kind: 'paused', was: 'with-agent', openQuestions: 6, canResume: true })).toEqual({ word: '6 open', tone: 'attention' })
    expect(rowWordOf({ kind: 'signed-off', by: 'user', onRejection: false, viewOnly: true })).toBeNull()
    expect(rowWordOf({ kind: 'signed-off', by: 'user', onRejection: true, viewOnly: true })).toEqual({ word: 'Rejected', tone: 'bad' })
    expect(rowWordOf({ kind: 'signed-off', by: 'user', onRejection: true, viewOnly: true }, 'pack')).toEqual({ word: 'Failed', tone: 'bad' })
    expect(rowWordOf({ kind: 'not-listed', why: 'draft-only' })).toBeNull()
  })
})

describe('only an approval is worded Approved: the anchor of a nothing-owed canvas', () => {
  const only = (verdict: 'approved' | 'dismissed' | 'superseded', by: 'user' | 'agent-chat' | 'system' = 'user') =>
    canvas({ owner: ME, title: 'Anchor', completed: null, versions: [ver('v1', { ago: DAY, verdict, by })] })

  it('an approval, by you or recorded from chat, reads Approved', () => {
    expect(stateOf(only('approved'))).toMatchObject({ kind: 'nothing-owed', anchor: 'approved' })
    expect(stateOf(only('approved', 'agent-chat'))).toMatchObject({ kind: 'nothing-owed', anchor: 'approved' })
  })

  it('a dismissed anchor (a canvas reopened after a forced Mark complete) reads Closed', () => {
    expect(stateOf(only('dismissed'))).toMatchObject({ kind: 'nothing-owed', anchor: 'closed' })
  })

  it('a superseded anchor (a version replaced by nothing that stayed) reads Closed', () => {
    expect(stateOf(only('superseded', 'system'))).toMatchObject({ kind: 'nothing-owed', anchor: 'closed' })
  })
})

describe('the row\'s needs-you is the pane\'s (artifactPhaseOf) on a one-run canvas', () => {
  // The pane's status reads artifactPhaseOf over the canvas's live run; the
  // model reads the open versions of every live run. On a canvas of one run the
  // two must say the same. (The queue, which counts a slot the store sets, is
  // compared in canvas-state-transitions.test.ts against the real store.)
  const phaseOfLastLiveRun = (c: ReturnType<typeof canvas>, reviews: ModelReviews) => {
    const runs = artifactRuns(c.versions).filter((r) => !r[0]?.archived)
    const snap = reviews && reviews !== 'unreadable' ? reviews : { reviews: [], annotations: [] }
    return artifactPhaseOf(runs[runs.length - 1], snap.reviews, snap.annotations).kind
  }

  const cases: Array<[string, ReturnType<typeof canvas>, ModelReviews, boolean]> = [
    ['an open version', open('Open', HOUR, { owner: ME }), undefined, true],
    ['a rejection with nothing sent', rejected('Rejected', HOUR, { owner: ME }), undefined, false],
    ['an approval', canvas({ owner: ME, title: 'A', completed: null, versions: [ver('v1', { ago: HOUR, verdict: 'approved' })] }), undefined, false],
    [
      'an open version with a live round beneath it',
      canvas({ owner: ME, title: 'B', completed: null, versions: [ver('v1', { ago: 3 * HOUR, verdict: 'superseded' }), ver('v2', { ago: HOUR })] }),
      snapshot([review({ id: 'R1', versionId: 'v1', status: 'submitted' })], [note({ id: 'a1', reviewId: 'R1', versionId: 'v1' })]),
      true,
    ],
  ]
  for (const [name, record, reviews, owed] of cases) {
    it(`${name}: needs-you is ${owed}`, () => {
      const isNeedsYou = stateOf(record, reviews).kind === 'needs-you'
      expect(isNeedsYou).toBe(owed)
      expect(isNeedsYou).toBe(phaseOfLastLiveRun(record, reviews) === 'needs-you')
    })
  }
})

describe('the three upstream unions the derivation folds are each folded through ONE exhaustive switch', () => {
  // A table keyed by the upstream union: a member added upstream is a type error
  // here as well as in the model's switch.
  const NOTE_BUCKETS: Record<AnnotationState, 'open' | 'answered' | 'closed'> = {
    open: 'open',
    addressed: 'answered',
    approved: 'closed',
    reannotated: 'closed',
    dismissed: 'closed',
    stale: 'closed',
    observation: 'closed',
  }
  for (const [state, bucket] of Object.entries(NOTE_BUCKETS) as Array<[AnnotationState, 'open' | 'answered' | 'closed']>) {
    it(`a note that is ${state} counts as ${bucket}`, () => {
      expect(noteBucketOf(state)).toBe(bucket)
    })
  }

  it('the model\'s note counts on a live round equal the phase\'s, whatever the notes\' states', () => {
    const c = canvas({ owner: ME, title: 'Counts', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'rejected' })] })
    const states = Object.keys(NOTE_BUCKETS) as AnnotationState[]
    const reviews = snapshot(
      [review({ id: 'R1', versionId: 'v1', status: 'submitted' })],
      states.flatMap((s, i) => [note({ id: `a${i}`, reviewId: 'R1', versionId: 'v1', state: s }), note({ id: `b${i}`, reviewId: 'R1', versionId: 'v1', state: s })]),
    )
    const phase = artifactPhaseOf(artifactRuns(c.versions)[0], (reviews as { reviews: never[] }).reviews, (reviews as { annotations: never[] }).annotations)
    expect(phase).toMatchObject({ kind: 'with-agent', openNotes: 2, addressedNotes: 2 })
    expect(stateOf(c, reviews)).toMatchObject({ kind: 'with-agent', openNotes: 2, answeredNotes: 2 })
  })

  for (const decision of ['waiting', 'offered', 'handed', 'typed', 'pulled'] as DecisionState[]) {
    it(`a decision that is ${decision}: the model's delivered is the inbox's own`, () => {
      expect(deliveredOf(decision)).toBe(isDelivered(decision))
    })
  }
})

describe('the two ways to owe the agent are one state', () => {
  it('a live round and a rejection not signed off both read with-agent', () => {
    const round = canvas({ owner: ME, title: 'Round', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved' })] })
    const roundState = stateOf(round, snapshot([review({ id: 'R1', versionId: 'v1', status: 'submitted' })], [note({ id: 'a1', reviewId: 'R1', versionId: 'v1' })]))
    const rejection = stateOf(rejected('Rejection', DAY, { owner: ME }))
    expect(roundState.kind).toBe('with-agent')
    expect(rejection.kind).toBe('with-agent')
  })

  it('a show-only canvas reads nothing-owed (shown), not empty and not unlisted', () => {
    const shown = canvas({ owner: ME, title: 'Shown', completed: null, versions: [ver('v1', { ago: DAY, show: true })] })
    expect(stateOf(shown)).toMatchObject({ kind: 'nothing-owed', anchor: 'shown' })
  })

  it('a rejection reworked by a later run of the same kind is no longer owed', () => {
    const c = canvas({
      owner: ME,
      title: 'Reworked',
      completed: null,
      versions: [ver('v1', { ago: 4 * DAY, verdict: 'rejected' }), ver('v2', { mode: 'plan', ago: 3 * DAY, verdict: 'approved' }), ver('v3', { ago: 2 * DAY, verdict: 'approved' })],
    })
    expect(stateOf(c)).toMatchObject({ kind: 'nothing-owed' })
  })
})

// ── The inventory: 45 state values, each folded ─────────────────────────────

type Check = () => void
const decided = (verdict: 'approved' | 'rejected') =>
  canvas({ owner: ME, title: 'Decided', completed: null, versions: [ver('v1', { ago: DAY, verdict })] })
const roundOf = (noteState: 'open' | 'addressed' | 'approved' | 'reannotated' | 'dismissed' | 'stale' | 'observation', status: 'draft' | 'submitted' | 'resolved' = 'submitted') =>
  snapshot([review({ id: 'R1', versionId: 'v1', status })], [note({ id: 'a1', reviewId: 'R1', versionId: 'v1', state: noteState })])

const INVENTORY: Array<[number, string, Check]> = [
  // CANVAS
  [1, 'Unfinished (no completed): needs-you, with-agent or nothing-owed, never signed-off', () => {
    for (const c of [open('a', HOUR, { owner: ME }), rejected('b', HOUR, { owner: ME }), decided('approved')]) {
      expect(['needs-you', 'with-agent', 'nothing-owed']).toContain(stateOf(c).kind)
    }
  }],
  [2, 'Signed off by you: signed-off by user', () => expect(stateOf(signed('x', DAY))).toMatchObject({ kind: 'signed-off', by: 'user' })],
  [3, 'Signed off by the agent on your word: signed-off by agent', () => expect(stateOf(signed('x', DAY, { completed: { ago: DAY - 1, by: 'agent' } }))).toMatchObject({ kind: 'signed-off', by: 'agent' })],
  [4, 'Waiting for your first look (awaitingReview): needs-you', () => {
    const c = { ...open('x', HOUR, { owner: ME }), awaitingReview: { versionId: 'v1', at: iso(HOUR) } }
    expect(stateOf(c).kind).toBe('needs-you')
  }],
  [5, 'Archived run: nothing-owed archived when unfinished, signed-off when finished', () => {
    const unfinished = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved', archived: true })] })
    expect(stateOf(unfinished)).toMatchObject({ kind: 'nothing-owed', anchor: 'archived' })
    const finished = canvas({ title: 'y', versions: [ver('v1', { ago: DAY, verdict: 'approved', archived: true })] })
    expect(stateOf(finished).kind).toBe('signed-off')
  }],
  // WHO HOLDS IT
  [6, 'This session\'s: the row is owned, its state is not paused', () => {
    const state = stateOf(open('x', HOUR, { owner: ME }))
    expect(state.kind).not.toBe('paused')
  }],
  [7, 'Held by another live session: not-listed (held-by-a-live-session)', () => {
    expect(deriveRowState(open('x', HOUR, { owner: LIVE }), undefined, ASKING, (s) => s === ME || s === LIVE)).toEqual({ kind: 'not-listed', why: 'held-by-a-live-session' })
  }],
  [8, 'Its session has ended (Paused): paused', () => expect(stateOf(open('x', HOUR)).kind).toBe('paused')],
  [9, 'View only: signed-off with viewOnly', () => expect(stateOf(signed('x', DAY))).toMatchObject({ viewOnly: true })],
  // VERSION
  [10, 'Draft: not-listed (draft-only) when nothing else was shown', () => {
    expect(stateOf(canvas({ title: 'x', completed: null, versions: [ver('v1', { draft: true })] }))).toEqual({ kind: 'not-listed', why: 'draft-only' })
  }],
  [11, 'Show-and-tell: nothing-owed (shown)', () => {
    expect(stateOf(canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: DAY, show: true })] }))).toMatchObject({ kind: 'nothing-owed', anchor: 'shown' })
  }],
  [12, 'Open: needs-you', () => expect(stateOf(open('x', HOUR, { owner: ME })).kind).toBe('needs-you')],
  [13, 'Open with questions: needs-you, the count is a field', () => {
    const c = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { mode: 'plan', ago: HOUR, openQuestions: 3 })] })
    expect(stateOf(c)).toMatchObject({ kind: 'needs-you', openQuestions: 3 })
  }],
  [14, 'Approved by you: nothing-owed (approved) when unfinished, signed-off when finished', () => {
    expect(stateOf(decided('approved'))).toMatchObject({ kind: 'nothing-owed', anchor: 'approved' })
    expect(stateOf(signed('x', DAY)).kind).toBe('signed-off')
  }],
  [15, 'Approved from chat (agent-chat): nothing-owed (approved)', () => {
    const c = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved', by: 'agent-chat' })] })
    expect(stateOf(c)).toMatchObject({ kind: 'nothing-owed', anchor: 'approved' })
  }],
  [16, 'Rejected: with-agent', () => expect(stateOf(decided('rejected')).kind).toBe('with-agent')],
  [17, 'Superseded: history, the row reads its anchor', () => {
    const c = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: 2 * DAY, verdict: 'superseded' }), ver('v2', { ago: HOUR })] })
    expect(stateOf(c)).toMatchObject({ kind: 'needs-you', versionId: 'v2' })
  }],
  [18, 'Withdrawn: history, the reopened version is the one that reads', () => {
    const c = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: 2 * DAY }), ver('v2', { ago: DAY, verdict: 'withdrawn' })] })
    expect(stateOf(c)).toMatchObject({ kind: 'needs-you', versionId: 'v1' })
  }],
  [19, 'Dismissed (closed unreviewed): history, nothing is owed, and it is not "Approved"', () => {
    const c = canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'dismissed' })] })
    expect(stateOf(c)).toEqual({ kind: 'nothing-owed', versionId: 'v1', anchor: 'closed' })
    // Nobody approved it: the word must not say so.
    expect(rowWordOf(stateOf(c))).toEqual({ word: 'Closed', tone: 'quiet' })
  }],
  // ROUND
  [20, 'Draft round: the composer only, the row is unchanged', () => {
    const c = decided('approved')
    expect(stateOf(c, roundOf('open', 'draft'))).toEqual(stateOf(c))
  }],
  [21, 'Live (submitted) round: with-agent', () => expect(stateOf(decided('approved'), roundOf('open')).kind).toBe('with-agent')],
  [22, 'Settled (resolved) round: nothing is owed', () => expect(stateOf(decided('approved'), roundOf('stale', 'resolved')).kind).toBe('nothing-owed')],
  // NOTE
  [23, 'Note open: counted on with-agent', () => expect(stateOf(decided('approved'), roundOf('open'))).toMatchObject({ openNotes: 1, answeredNotes: 0 })],
  [24, 'Note addressed (answered): counted on with-agent', () => expect(stateOf(decided('approved'), roundOf('addressed'))).toMatchObject({ openNotes: 0, answeredNotes: 1 })],
  [25, 'Note approved: closed, counts nowhere', () => expect(stateOf(decided('approved'), roundOf('approved', 'resolved')).kind).toBe('nothing-owed')],
  [26, 'Note reannotated: closed, counts nowhere', () => expect(stateOf(decided('approved'), roundOf('reannotated', 'resolved')).kind).toBe('nothing-owed')],
  [27, 'Note dismissed: closed, counts nowhere', () => expect(stateOf(decided('approved'), roundOf('dismissed', 'resolved')).kind).toBe('nothing-owed')],
  [28, 'Note stale: closed, counts nowhere', () => expect(stateOf(decided('approved'), roundOf('stale', 'resolved')).kind).toBe('nothing-owed')],
  [29, 'Note observation: closed, counts nowhere', () => expect(stateOf(decided('approved'), roundOf('observation', 'resolved')).kind).toBe('nothing-owed')],
  // ARTEFACT PHASE
  [30, 'needs-you phase: needs-you', () => {
    const c = open('x', HOUR, { owner: ME })
    expect(artifactPhaseOf(c.versions, [], []).kind).toBe('needs-you')
    expect(stateOf(c).kind).toBe('needs-you')
  }],
  [31, 'with-agent phase: with-agent', () => {
    const c = decided('approved')
    const reviews = roundOf('open')
    expect(artifactPhaseOf(c.versions, reviews && reviews !== 'unreadable' ? reviews.reviews : [], reviews && reviews !== 'unreadable' ? reviews.annotations : []).kind).toBe('with-agent')
    expect(stateOf(c, reviews).kind).toBe('with-agent')
  }],
  [32, 'settled phase: nothing-owed (approved), with-agent (rejected), signed-off (completed)', () => {
    expect(stateOf(decided('approved')).kind).toBe('nothing-owed')
    expect(stateOf(decided('rejected')).kind).toBe('with-agent')
    expect(stateOf(signed('x', DAY, { owner: ME })).kind).toBe('signed-off')
  }],
  [33, 'empty phase: draft-only is not-listed; show-only is nothing-owed (shown)', () => {
    expect(stateOf(canvas({ title: 'x', completed: null, versions: [ver('v1', { draft: true })] })).kind).toBe('not-listed')
    expect(stateOf(canvas({ owner: ME, title: 'x', completed: null, versions: [ver('v1', { ago: DAY, show: true })] })).kind).toBe('nothing-owed')
  }],
  // OWED
  [34, 'Needs you (a count): the rows that read needs-you', () => {
    const rows = [open('a', HOUR, { owner: ME }), rejected('b', HOUR, { owner: ME })].map((c) => stateOf(c).kind)
    expect(rows.filter((k) => k === 'needs-you')).toHaveLength(1)
  }],
  [35, 'With the agent (a count): the rows that read with-agent', () => {
    const rows = [rejected('a', HOUR, { owner: ME }), decided('approved')].map((c) => stateOf(c, c.title === 'a' ? undefined : roundOf('open')).kind)
    expect(rows.filter((k) => k === 'with-agent')).toHaveLength(2)
  }],
  // DECISION ON ITS WAY
  ...(['waiting', 'offered', 'handed', 'typed', 'pulled'] as DecisionState[]).map(
    (decision, i): [number, string, Check] => [
      36 + i,
      `Decision ${decision}: with-agent, delivered ${isDelivered(decision)}`,
      () => {
        const decisions = new Map([['R1', decision]])
        expect(stateOf(decided('rejected'), roundOf('open'), decisions)).toMatchObject({ kind: 'with-agent', delivered: isDelivered(decision) })
      },
    ],
  ),
  // RESUME ANSWER
  [41, 'can resume: paused with canResume', () => expect(stateOf(rejected('x', DAY))).toMatchObject({ kind: 'paused', canResume: true })],
  [42, 'owner live: not listed while unfinished', () => {
    expect(deriveRowState(rejected('x', DAY, { owner: LIVE }), undefined, ASKING, (s) => s === ME || s === LIVE).kind).toBe('not-listed')
  }],
  [43, 'owner moved since the list: no derived state, the row carries the owner it was listed with', () => {
    const c = rejected('x', DAY, { owner: 'sess-old' })
    expect(stateOf(c)).toMatchObject({ kind: 'paused' })
    // The token Resume compares against lives on the model's row (library-model.test.ts, R14).
  }],
  [44, 'completed meanwhile: signed-off, not resumable', () => {
    const state = stateOf(rejected('x', DAY, { completed: { ago: HOUR } }))
    expect(state.kind).toBe('signed-off')
  }],
  [45, 'gone: another project is not-listed; a settled canvas is paused with no Resume', () => {
    expect(stateOf(rejected('x', DAY, { cwd: OTHER_PROJECT })).kind).toBe('not-listed')
    expect(stateOf(canvas({ title: 'x', completed: null, versions: [ver('v1', { ago: DAY, verdict: 'approved' })] }))).toMatchObject({ kind: 'paused', canResume: false })
  }],
]

describe('the inventory: 45 state values fold into six row states', () => {
  it('covers every number 1 to 45 once', () => {
    expect(INVENTORY.map(([n]) => n).sort((a, b) => a - b)).toEqual(Array.from({ length: 45 }, (_, i) => i + 1))
  })
  for (const [n, name, check] of INVENTORY) {
    it(`${n}. ${name}`, check)
  }
})

void GONE
