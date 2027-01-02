// scripts/canvas-store-tools.mjs (CANV39 PR 1): the AS-OF VIEW of a copy of the
// canvas store and the ANONYMISER that turns it into the committed fixture.
//
// Everything here runs on a SYNTHETIC store of canaries: made-up titles, paths,
// names and ids that stand for the owner's. The canaries are what must never
// come out of the anonymiser; the real store never enters this file.
//
// The two checks the anonymiser runs on its own output, both before a byte is
// written, and each with a case here that goes red when it is switched off:
//   NEGATIVE: nothing of the source survives (a title word of four letters or
//     more, a path segment, a config name, a session label, an account label, a
//     pack name, a build label, a session, conversation, config, canvas or
//     profile id, a note or verdict text);
//   POSITIVE: every word in every free-text field of the output is a word the
//     anonymiser minted or a fixed structural token, and every id is in the
//     store's shape. It catches what the negative check cannot name: a short
//     word the source never listed as a canary.
//
// Mutants this file must catch: the as-of view keeping a verdict stamped after
// the cut; the anonymiser passing one title word through; the positive check
// skipped.

import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  anonymiseStore,
  asOfView,
  leakCheck,
  main,
  positiveCheck,
  readStoreCopy,
  runAnonymise,
} from '../../../scripts/canvas-store-tools.mjs'
import { subjectKeyOf } from '../../../src/main/canvas/library-model'
import { sameProjectDir, sameProjectDirExactCase } from '../../../src/main/canvas/canvas-rules'
import { CANVAS_ID_RE, CANVAS_CONFIG_ID_RE } from '../../../src/shared/canvas'

// ── A synthetic store of canaries ───────────────────────────────────────────

const AS_OF = '2026-12-15T12:00:00Z'
const T = (iso: string) => iso
const CANARY = {
  titles: ['Zebra Quasar Dashboard', 'Moonlight & Harbour', 'Plan (beta.26)', 'Plan', 'Walrus Telemetry Pack'],
  words: ['zebra', 'quasar', 'dashboard', 'moonlight', 'harbour', 'walrus', 'telemetry', 'cinnamon', 'lantern', 'gazelle', 'tangerine'],
  paths: ['C:\\Users\\canaryuser\\projects\\Moonbase', 'C:\\Users\\canaryuser\\projects\\moonbase\\', 'D:\\Quokka\\Orchard'],
  configs: ['Canary Configuration', 'Walnut Setup'],
  accounts: ['canary.person@example.invalid', 'Pistachio Account'],
  ids: ['a1b2c3d4e5f60718293a4b5c', 'b2c3d4e5f60718293a4b5c6d', 'c3d4e5f60718293a4b5c6d7e', 'd4e5f60718293a4b5c6d7e8f', 'cfg-canary-one', 'cfg-canary-two', '9f8e7d6c-5b4a-3210-fedc-ba9876543210', 'profile-canary-xyz'],
  notes: ['the Gazelle header wraps at nineteen hundred pixels', 'Tangerine buttons need a lantern'],
  packNames: ['Cinnamon Regression Pack'],
  buildLabels: ['canary-build-7'],
  distRoots: ['C:\\Users\\canaryuser\\builds\\Quokka-dist'],
}

const S1 = 'a1b2c3d4e5f60718293a4b5c'
const S2 = 'b2c3d4e5f60718293a4b5c6d'
const S3 = 'c3d4e5f60718293a4b5c6d7e'
const stamp = (sessionId: string, at: string, label?: string, account?: string) => ({ sessionId, ...(label ? { sessionLabel: label } : {}), ...(account ? { account } : {}), at })

function syntheticStore() {
  const canvases = [
    // 1. Signed off, a title with a version token and an entity, project A.
    {
      id: 'd4e5f60718293a4b5c6d7e8f',
      canvas: {
        canvasId: 'd4e5f60718293a4b5c6d7e8f',
        sessionId: S1,
        createdAt: T('2026-12-01T09:00:00Z'),
        cwd: CANARY.paths[0],
        conversationUuid: '9f8e7d6c-5b4a-3210-fedc-ba9876543210',
        title: 'Zebra Quasar Dashboard v2',
        versions: [
          { id: 'v1', mode: 'design', createdAt: T('2026-12-01T09:00:00Z'), source: { mode: 'design', entry: 'index.html' }, verdict: { state: 'superseded', by: 'system', at: T('2026-12-01T10:00:00Z') }, renderedBy: stamp(S1, T('2026-12-01T09:00:00Z'), CANARY.configs[0], CANARY.accounts[0]) },
          { id: 'v2', mode: 'design', createdAt: T('2026-12-01T10:00:00Z'), source: { mode: 'design', entry: 'index.html' }, verdict: { state: 'approved', by: 'user', at: T('2026-12-01T11:00:00Z'), note: 'Gazelle approved, lantern kept' } },
        ],
        activeVersionId: 'v2',
        nextVersion: 3,
        completed: { at: T('2026-12-01T11:05:00Z'), by: 'user' },
        createdBy: stamp(S1, T('2026-12-01T09:00:00Z'), CANARY.configs[0], CANARY.accounts[0]),
        configId: 'cfg-canary-one',
        profileId: 'profile-canary-xyz',
        mac: 'deadbeefcafe',
      },
      reviews: null,
    },
    // 2. The same subject (case, round token), project A in another case, config two.
    {
      id: 'e5f60718293a4b5c6d7e8f90',
      canvas: {
        canvasId: 'e5f60718293a4b5c6d7e8f90',
        sessionId: S2,
        createdAt: T('2026-12-02T09:00:00Z'),
        cwd: CANARY.paths[1],
        title: 'zebra quasar dashboard, round 3',
        versions: [{ id: 'v1', mode: 'plan', createdAt: T('2026-12-02T09:00:00Z'), source: { mode: 'design', entry: 'index.html' }, openQuestions: 4, verdict: { state: 'rejected', by: 'user', at: T('2026-12-02T10:00:00Z'), note: 'Tangerine layout is wrong' } }],
        activeVersionId: 'v1',
        nextVersion: 2,
        createdBy: stamp(S3, T('2026-12-02T09:00:00Z'), CANARY.configs[1], CANARY.accounts[1]),
        configId: 'cfg-canary-two',
        mac: 'deadbeefcaf0',
      },
      reviews: {
        canvasId: 'e5f60718293a4b5c6d7e8f90',
        sessionId: S2,
        nextReview: 2,
        nextAnnotation: 2,
        reviews: [{ id: 'R1', canvas: { sessionId: S2, canvasId: 'e5f60718293a4b5c6d7e8f90' }, versionId: 'v1', annotationIds: ['a1'], status: 'submitted', createdAt: T('2026-12-02T09:30:00Z'), submittedAt: T('2026-12-02T09:40:00Z'), decision: 'reject' }],
        annotations: [{ id: 'a1', reviewId: 'R1', scope: 'general', note: CANARY.notes[0], versionId: 'v1', state: 'open' }],
      },
    },
    // 3. A title with an entity and a spaced em dash; no project; a test pack.
    {
      id: 'f60718293a4b5c6d7e8f9a0b',
      canvas: {
        canvasId: 'f60718293a4b5c6d7e8f9a0b',
        sessionId: S3,
        createdAt: T('2026-12-03T09:00:00Z'),
        title: 'Moonlight &amp; Harbour \u2014 Overview',
        versions: [{ id: 'v1', mode: 'uat', createdAt: T('2026-12-03T09:00:00Z'), source: { mode: 'uat', distRoot: CANARY.distRoots[0], entry: 'index.html', buildLabel: CANARY.buildLabels[0] }, packName: CANARY.packNames[0] }],
        activeVersionId: 'v1',
        nextVersion: 2,
        createdBy: stamp(S3, T('2026-12-03T09:00:00Z'), CANARY.configs[1]),
        mac: 'deadbeefcaf1',
      },
      reviews: null,
    },
    // 4. Another project; a version, a verdict, a review and a completion AFTER the as-of cut.
    {
      id: '0718293a4b5c6d7e8f9a0b1c',
      canvas: {
        canvasId: '0718293a4b5c6d7e8f9a0b1c',
        sessionId: S1,
        createdAt: T('2026-12-10T09:00:00Z'),
        cwd: CANARY.paths[2],
        title: 'Plan (beta.26)',
        versions: [
          { id: 'v1', mode: 'plan', createdAt: T('2026-12-10T09:00:00Z'), source: { mode: 'design', entry: 'index.html' }, verdict: { state: 'approved', by: 'user', at: T('2026-12-15T13:00:00Z') }, priorVerdicts: [{ state: 'rejected', by: 'user', at: T('2026-12-14T10:00:00Z'), note: CANARY.notes[1] }] },
          { id: 'v2', mode: 'plan', createdAt: T('2026-12-15T12:30:00Z'), source: { mode: 'design', entry: 'index.html' } },
        ],
        activeVersionId: 'v2',
        nextVersion: 3,
        completed: { at: T('2026-12-15T13:30:00Z'), by: 'user' },
        createdBy: stamp(S1, T('2026-12-10T09:00:00Z'), CANARY.configs[0]),
        configId: 'cfg-canary-one',
        mac: 'deadbeefcaf2',
      },
      reviews: {
        canvasId: '0718293a4b5c6d7e8f9a0b1c',
        sessionId: S1,
        nextReview: 4,
        nextAnnotation: 4,
        reviews: [
          { id: 'R1', canvas: { sessionId: S1, canvasId: '0718293a4b5c6d7e8f9a0b1c' }, versionId: 'v1', annotationIds: ['a1'], status: 'resolved', createdAt: T('2026-12-11T09:00:00Z'), submittedAt: T('2026-12-11T09:10:00Z'), decision: 'reject', settled: { at: T('2026-12-15T13:00:00Z'), by: 'decision', versionId: 'v1' } },
          { id: 'R2', canvas: { sessionId: S1, canvasId: '0718293a4b5c6d7e8f9a0b1c' }, versionId: 'v1', annotationIds: ['a2'], status: 'submitted', createdAt: T('2026-12-12T09:00:00Z'), submittedAt: T('2026-12-15T12:45:00Z'), decision: 'reject' },
          { id: 'R3', canvas: { sessionId: S1, canvasId: '0718293a4b5c6d7e8f9a0b1c' }, versionId: 'v2', annotationIds: ['a3'], status: 'draft', createdAt: T('2026-12-15T12:50:00Z') },
        ],
        annotations: [
          { id: 'a1', reviewId: 'R1', scope: 'general', note: CANARY.notes[0], versionId: 'v1', state: 'stale', closedBy: 'decision', settledBy: { versionId: 'v1', reviewId: 'R1' }, closedFrom: 'open' },
          { id: 'a2', reviewId: 'R2', scope: 'general', note: CANARY.notes[1], versionId: 'v1', state: 'open' },
          { id: 'a3', reviewId: 'R3', scope: 'general', note: 'Walrus draft note', versionId: 'v2', state: 'open' },
        ],
      },
    },
    // 5. Created after the cut.
    {
      id: '293a4b5c6d7e8f9a0b1c2d3e',
      canvas: {
        canvasId: '293a4b5c6d7e8f9a0b1c2d3e',
        sessionId: S2,
        createdAt: T('2026-12-15T14:00:00Z'),
        cwd: CANARY.paths[0],
        title: 'Plan',
        versions: [{ id: 'v1', mode: 'design', createdAt: T('2026-12-15T14:00:00Z'), source: { mode: 'design', entry: 'index.html' } }],
        activeVersionId: 'v1',
        nextVersion: 2,
        mac: 'deadbeefcaf3',
      },
      reviews: null,
    },
  ]
  return { canvases, inbox: false, unreadable: 0 }
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
let seed = 1
const random = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
beforeEach(() => {
  seed = 7
})

const byId = (store: { canvases: Array<{ id: string; canvas: any; reviews: any }> }, id: string) => store.canvases.find((c) => c.id === id)

// ═══ THE AS-OF VIEW ═════════════════════════════════════════════════════════

describe('asOfView: the store as it stood at a moment, one cut each', () => {
  const view = () => asOfView(clone(syntheticStore()), AS_OF)

  it('does not change what is already earlier than the moment', () => {
    const { store } = view()
    const before = syntheticStore()
    expect(byId(store, 'd4e5f60718293a4b5c6d7e8f')).toEqual(byId(before, 'd4e5f60718293a4b5c6d7e8f'))
    expect(byId(store, 'e5f60718293a4b5c6d7e8f90')).toEqual(byId(before, 'e5f60718293a4b5c6d7e8f90'))
  })

  it('drops a canvas created after the moment', () => {
    const { store, cuts } = view()
    expect(byId(store, '293a4b5c6d7e8f9a0b1c2d3e')).toBeUndefined()
    expect(store.canvases).toHaveLength(4)
    expect(cuts.canvases).toBe(1)
  })

  it('drops a version created after the moment and points the canvas at the last one left', () => {
    const { store, cuts } = view()
    const c = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.canvas
    expect(c.versions.map((v: { id: string }) => v.id)).toEqual(['v1'])
    expect(c.activeVersionId).toBe('v1')
    expect(cuts.versions).toBe(1)
  })

  it('removes a verdict stamped after the moment, so the version is open again', () => {
    const { store, cuts } = view()
    const v1 = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.canvas.versions[0]
    expect(v1.verdict).toBeUndefined()
    expect(cuts.verdicts).toBe(1)
  })

  it('keeps a prior verdict from before the moment and drops none else', () => {
    const { store, cuts } = view()
    const v1 = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.canvas.versions[0]
    expect(v1.priorVerdicts).toHaveLength(1)
    expect(cuts.priorVerdicts).toBe(0)
  })

  it('removes a completion stamped after the moment', () => {
    const { store, cuts } = view()
    expect(byId(store, '0718293a4b5c6d7e8f9a0b1c')!.canvas.completed).toBeUndefined()
    expect(byId(store, 'd4e5f60718293a4b5c6d7e8f')!.canvas.completed).toBeDefined()
    expect(cuts.completions).toBe(1)
  })

  it('puts a round settled after the moment back to submitted, and its notes back to what they were', () => {
    const { store, cuts } = view()
    const r = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.reviews
    const r1 = r.reviews.find((x: { id: string }) => x.id === 'R1')
    expect(r1.status).toBe('submitted')
    expect(r1.settled).toBeUndefined()
    const a1 = r.annotations.find((x: { id: string }) => x.id === 'a1')
    expect(a1.state).toBe('open')
    expect(a1.closedBy).toBeUndefined()
    expect(a1.settledBy).toBeUndefined()
    expect(cuts.settlements).toBe(1)
  })

  it('puts a round submitted after the moment back to a draft, with no decision', () => {
    const { store, cuts } = view()
    const r2 = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.reviews.reviews.find((x: { id: string }) => x.id === 'R2')
    expect(r2.status).toBe('draft')
    expect(r2.submittedAt).toBeUndefined()
    expect(r2.decision).toBeUndefined()
    expect(cuts.submissions).toBe(1)
  })

  it('drops a round created after the moment, with its notes', () => {
    const { store, cuts } = view()
    const r = byId(store, '0718293a4b5c6d7e8f9a0b1c')!.reviews
    // R3 was created at 12:50, after the 12:00 moment; it names a version cut as well.
    expect(r.reviews.map((x: { id: string }) => x.id)).not.toContain('R3')
    expect(r.annotations.map((x: { id: string }) => x.id)).not.toContain('a3')
    expect(cuts.reviews).toBe(1)
    expect(cuts.notes).toBe(1)
  })

  it('reports what a copy cannot undo', () => {
    const { residuals } = view()
    expect(residuals.length).toBeGreaterThanOrEqual(4)
    for (const r of residuals) expect(typeof r).toBe('string')
  })

  it('does not mutate the store it was given', () => {
    const input = clone(syntheticStore())
    const frozen = clone(input)
    asOfView(input, AS_OF)
    expect(input).toEqual(frozen)
  })
})

// ═══ THE ANONYMISER ═════════════════════════════════════════════════════════

describe('anonymiseStore: keeps every count and word structure, mints ids, leaves no canary', () => {
  const run = () => {
    const source = asOfView(clone(syntheticStore()), AS_OF).store
    return { source, ...anonymiseStore(clone(source), { asOf: AS_OF, random }) }
  }

  it('keeps the counts: canvases, versions, completions, kinds, verdicts, notes', () => {
    const { source, fixture } = run()
    const sum = (store: any, pick: (c: any) => number) => store.canvases.reduce((n: number, c: any) => n + pick(c), 0)
    const countOf = (store: any) => ({
      canvases: store.canvases.length,
      versions: sum(store, (c) => c.canvas.versions.length),
      completed: sum(store, (c) => (c.canvas.completed ? 1 : 0)),
      verdicts: sum(store, (c) => c.canvas.versions.filter((v: any) => v.verdict).length),
      modes: JSON.stringify(store.canvases.flatMap((c: any) => c.canvas.versions.map((v: any) => v.mode)).sort()),
      reviews: sum(store, (c) => c.reviews?.reviews.length ?? 0),
      notes: sum(store, (c) => c.reviews?.annotations.length ?? 0),
      openQuestions: sum(store, (c) => c.canvas.versions.reduce((n: number, v: any) => n + (v.openQuestions ?? 0), 0)),
    })
    expect(countOf(fixture)).toEqual(countOf(source))
  })

  it('keeps every stamp as it was', () => {
    const { source, fixture } = run()
    const stamps = (store: any) =>
      store.canvases.flatMap((c: any) => [c.canvas.createdAt, c.canvas.completed?.at, ...c.canvas.versions.flatMap((v: any) => [v.createdAt, v.verdict?.at])]).filter(Boolean)
    expect(stamps(fixture)).toEqual(stamps(source))
  })

  it('keeps the word structure of every title: lengths, cases, punctuation, entities and tokens', () => {
    const { source, fixture } = run()
    const shape = (title: string) =>
      title
        .split(/(\p{L}+|\d+)/u)
        .filter((s) => s !== '')
        .map((s) => (/^\p{L}+$/u.test(s) ? `W${s.length}${s === s.toUpperCase() ? 'U' : s[0] === s[0].toUpperCase() ? 'C' : 'l'}` : /^\d+$/.test(s) ? `D${s.length}` : s))
    const titles = (store: any) => store.canvases.map((c: any) => c.canvas.title)
    const before = titles(source)
    const after = titles(fixture)
    for (let i = 0; i < before.length; i++) {
      // The structural tokens stay what they were: v2, round 3, &amp;.
      const structural = (t: string) => t.replace(/\bv\d+\b|\b(?:round|r)\s*\d+\b|&amp;/gi, '#')
      expect(shape(structural(after[i])), before[i]).toEqual(shape(structural(before[i])))
    }
    expect(after[0]).toMatch(/\bv2$/)
    expect(after[1]).toMatch(/, round 3$/)
    expect(after[2]).toContain('&amp;')
    expect(after[2]).toContain('\u2014')
  })

  it('keeps which titles are one subject and which are not', () => {
    const { source, fixture } = run()
    const titles = (store: any) => store.canvases.map((c: any) => c.canvas.title)
    const a = titles(source)
    const b = titles(fixture)
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        expect(subjectKeyOf(b[i]) === subjectKeyOf(b[j]), `${i}/${j}`).toBe(subjectKeyOf(a[i]) === subjectKeyOf(a[j]))
      }
    }
    // "Plan (beta.26)" and "Plan" stay two subjects.
    expect(subjectKeyOf(b[3])).not.toBe(subjectKeyOf(b[4] ?? 'x'))
  })

  it('keeps which paths are one project, and which differ only in case', () => {
    const { source, fixture } = run()
    const cwds = (store: any) => store.canvases.map((c: any) => c.canvas.cwd).filter(Boolean)
    const a = cwds(source)
    const b = cwds(fixture)
    for (let i = 0; i < a.length; i++) {
      expect(b[i]).toMatch(/^C:\\work\\[a-z]+\\?$/i)
      for (let j = 0; j < a.length; j++) {
        expect(sameProjectDir(b[i], b[j]), `${i}/${j}`).toBe(sameProjectDir(a[i], a[j]))
        expect(sameProjectDirExactCase(b[i], b[j]), `${i}/${j} exact`).toBe(sameProjectDirExactCase(a[i], a[j]))
      }
    }
  })

  it('keeps who owns what: owner, creator and config relations', () => {
    const { source, fixture } = run()
    const rel = (store: any) => store.canvases.map((c: any) => [c.canvas.sessionId === c.canvas.createdBy?.sessionId, c.canvas.configId ?? null].map(String).join('|')).map((s: string) => s.split('|')[0])
    expect(rel(fixture)).toEqual(rel(source))
    const owners = (store: any) => new Set(store.canvases.map((c: any) => c.canvas.sessionId)).size
    expect(owners(fixture)).toBe(owners(source))
    const configs = (store: any) => new Set(store.canvases.map((c: any) => c.canvas.configId).filter(Boolean)).size
    expect(configs(fixture)).toBe(configs(source))
    // Two canvases of one config keep one config; none of another.
    const cfg = (store: any) => store.canvases.map((c: any) => c.canvas.configId)
    expect(cfg(fixture)[0] === cfg(fixture)[2]).toBe(cfg(source)[0] === cfg(source)[2])
  })

  it('mints ids in the shapes the store reads, never the originals', () => {
    const { fixture } = run()
    for (const c of fixture.canvases) {
      expect(c.id).toMatch(/^[0-9a-f]{24}$/)
      expect(CANVAS_ID_RE.test(c.canvas.canvasId)).toBe(true)
      expect(c.canvas.canvasId).toBe(c.id)
      expect(c.canvas.sessionId).toMatch(/^[A-Za-z0-9_-]{1,128}$/)
      if (c.canvas.configId) expect(CANVAS_CONFIG_ID_RE.test(c.canvas.configId)).toBe(true)
      if (c.reviews) {
        expect(c.reviews.canvasId).toBe(c.id)
        expect(c.reviews.sessionId).toBe(c.canvas.sessionId)
        for (const r of c.reviews.reviews) expect(r.canvas).toEqual({ sessionId: c.canvas.sessionId, canvasId: c.id })
      }
    }
    const ids = fixture.canvases.map((c: any) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('names configs Config A, B, and accounts Account A, B', () => {
    const { fixture } = run()
    const labels = new Set<string>()
    const accounts = new Set<string>()
    for (const c of fixture.canvases) {
      if (c.canvas.createdBy?.sessionLabel) labels.add(c.canvas.createdBy.sessionLabel)
      if (c.canvas.createdBy?.account) accounts.add(c.canvas.createdBy.account)
    }
    expect([...labels].sort()).toEqual(['Config A', 'Config B'])
    expect([...accounts].sort()).toEqual(['Account A', 'Account B'])
  })

  it('leaves no canary anywhere in the output, in any case', () => {
    const { fixture } = run()
    const text = JSON.stringify(fixture).toLowerCase()
    const canaries = [
      ...CANARY.words,
      ...CANARY.paths.flatMap((p) => p.split(/[\\/]/).filter((s) => s.length >= 3)),
      ...CANARY.configs,
      ...CANARY.accounts,
      ...CANARY.ids,
      ...CANARY.notes,
      ...CANARY.packNames,
      ...CANARY.buildLabels,
      'canaryuser',
      'deadbeef',
    ]
    for (const c of canaries) expect(text.includes(c.toLowerCase()), c).toBe(false)
  })

  it('drops what is not on the allowlist, and counts it', () => {
    const { fixture, dropped } = run()
    expect(JSON.stringify(fixture)).not.toContain('"mac"')
    expect(JSON.stringify(fixture)).not.toContain('profileId')
    expect(JSON.stringify(fixture)).not.toContain('conversationUuid')
    expect(dropped.mac).toBeGreaterThan(0)
    expect(dropped.profileId).toBe(1)
    expect(dropped.conversationUuid).toBe(1)
  })

  it('lists the words it minted, so a reader can check them', () => {
    const { fixture, minted } = run()
    expect(minted.length).toBeGreaterThan(5)
    expect(fixture.words).toEqual([...minted].sort())
    for (const w of minted) expect(w).toMatch(/^[a-z]+$/)
  })

  it('is stable: the same words map to the same pseudo-words, case aside', () => {
    const { fixture } = run()
    const t = fixture.canvases.map((c: any) => c.canvas.title as string)
    const first = t[0].toLowerCase().split(/[^a-z]+/).filter(Boolean)
    const second = t[1].toLowerCase().split(/[^a-z]+/).filter(Boolean)
    // "Zebra Quasar Dashboard v2" and "zebra quasar dashboard, round 3".
    expect(first.slice(0, 3)).toEqual(second.slice(0, 3))
  })
})

describe('positiveCheck: the positive check alone, on a fixture file', () => {
  it('finds nothing on the anonymiser\'s output, and kinds (never values) on a tampered one', () => {
    const source = asOfView(clone(syntheticStore()), AS_OF).store
    const { fixture } = anonymiseStore(clone(source), { asOf: AS_OF, random })
    expect(positiveCheck(fixture)).toEqual([])
    fixture.canvases[0].canvas.title = 'a real title'
    fixture.canvases[1].canvas.sessionId = 'not an id!'
    const problems = positiveCheck(fixture)
    expect(problems.length).toBeGreaterThanOrEqual(2)
    for (const p of problems) expect(p).toMatch(/^[a-z-]+$/)
  })
})

describe('leakCheck: the negative and the positive check', () => {
  const good = () => {
    const source = asOfView(clone(syntheticStore()), AS_OF).store
    const result = anonymiseStore(clone(source), { asOf: AS_OF, random })
    return { source, result }
  }

  it('passes the anonymiser\'s own output', () => {
    const { source, result } = good()
    expect(leakCheck(source, result)).toEqual({ ok: true, problems: [] })
  })

  const injections: Array<[string, (fx: any) => void, string]> = [
    ['one title word', (fx) => (fx.canvases[0].canvas.title = 'Zebra'), 'title-word'],
    ['one title in full', (fx) => (fx.canvases[2].canvas.title = 'Moonlight & Harbour'), 'title-word'],
    ['one path segment', (fx) => (fx.canvases[0].canvas.cwd = 'C:\\work\\Moonbase'), 'path-segment'],
    ['one config name', (fx) => (fx.canvases[0].canvas.createdBy.sessionLabel = 'Canary Configuration'), 'config-name'],
    ['one account label', (fx) => (fx.canvases[0].canvas.createdBy.account = 'Pistachio Account'), 'account-label'],
    ['one session id', (fx) => (fx.canvases[0].canvas.sessionId = 'a1b2c3d4e5f60718293a4b5c'), 'id'],
    ['one canvas id', (fx) => (fx.canvases[0].id = 'd4e5f60718293a4b5c6d7e8f'), 'id'],
    ['one config id', (fx) => (fx.canvases[0].canvas.configId = 'cfg-canary-one'), 'id'],
    ['one note', (fx) => (fx.canvases[1].reviews.annotations[0].note = 'the Gazelle header wraps at nineteen hundred pixels'), 'note-text'],
    ['one verdict text', (fx) => (fx.canvases[0].canvas.versions[1].verdict.note = 'Gazelle approved, lantern kept'), 'note-text'],
    ['one pack name', (fx) => (fx.canvases[2].canvas.versions[0].packName = 'Cinnamon Regression Pack'), 'pack-name'],
    ['one build label', (fx) => (fx.canvases[2].canvas.versions[0].source.buildLabel = 'canary-build-7'), 'build-label'],
  ]
  for (const [name, inject, kind] of injections) {
    it(`NEGATIVE: ${name} that survives is caught (${kind})`, () => {
      const { source, result } = good()
      inject(result.fixture)
      const check = leakCheck(source, result)
      expect(check.ok).toBe(false)
      expect(check.problems.map((p: { check: string; kind: string }) => `${p.check}:${p.kind}`)).toContain(`negative:${kind}`)
      // A problem names the kind and the count, never the value it found.
      expect(JSON.stringify(check.problems).toLowerCase()).not.toMatch(/zebra|gazelle|canary|moonbase|pistachio|cinnamon/)
    })
  }

  it('POSITIVE: a word the anonymiser never minted is caught, even one too short for the negative check', () => {
    const { source, result } = good()
    result.fixture.canvases[1].reviews.annotations[0].note = 'the box is bad'
    const check = leakCheck(source, result)
    expect(check.ok).toBe(false)
    expect(check.problems.some((p: { check: string }) => p.check === 'positive')).toBe(true)
    expect(check.problems.some((p: { check: string }) => p.check === 'negative')).toBe(false)
  })

  it('POSITIVE: an id outside the store\'s shapes is caught', () => {
    const { source, result } = good()
    result.fixture.canvases[0].canvas.sessionId = 'not an id!'
    expect(leakCheck(source, result).problems.some((p: { check: string }) => p.check === 'positive')).toBe(true)
  })

  it('POSITIVE: a field that is not on the allowlist is caught', () => {
    const { source, result } = good()
    result.fixture.canvases[0].canvas.somethingNew = 'x'
    expect(leakCheck(source, result).problems.some((p: { check: string }) => p.check === 'positive')).toBe(true)
  })
})

// ═══ THE COMMAND: readStoreCopy, runAnonymise, main ═════════════════════════

describe('the command', () => {
  const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-store-tools-'))
  const REPO = path.join(ROOT, 'repo')
  const OUT_DIR = path.join(REPO, 'tests', 'fixtures', 'canvas-library')
  const COPY = path.join(ROOT, 'safe', 'store-copy')

  function writeCopy(dir: string, store = syntheticStore()) {
    fs.rmSync(dir, { recursive: true, force: true })
    for (const c of store.canvases) {
      fs.mkdirSync(path.join(dir, c.id), { recursive: true })
      fs.writeFileSync(path.join(dir, c.id, 'canvas.json'), JSON.stringify(c.canvas))
      if (c.reviews) fs.writeFileSync(path.join(dir, c.id, 'reviews.json'), JSON.stringify(c.reviews))
    }
    fs.writeFileSync(path.join(dir, 'decision-inbox.json'), '{}')
  }

  beforeEach(() => {
    fs.rmSync(REPO, { recursive: true, force: true })
    fs.mkdirSync(OUT_DIR, { recursive: true })
    writeCopy(COPY)
  })
  afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }))

  const base = () => ({ from: COPY, asOf: AS_OF, out: path.join(OUT_DIR, 'store.anon.json'), repoRoot: REPO, random })

  it('readStoreCopy reads the copy the way it lies: canvases, reviews, nothing unreadable', () => {
    const store = readStoreCopy(COPY, { repoRoot: REPO })
    expect(store.canvases).toHaveLength(5)
    expect(store.unreadable).toBe(0)
    expect(store.canvases.filter((c: any) => c.reviews).length).toBe(2)
    expect(store.inbox).toBe(true)
  })

  it('readStoreCopy counts a folder it cannot read and goes on', () => {
    fs.mkdirSync(path.join(COPY, 'ffffffffffffffffffffffff'), { recursive: true })
    fs.writeFileSync(path.join(COPY, 'ffffffffffffffffffffffff', 'canvas.json'), '{ not json')
    const store = readStoreCopy(COPY, { repoRoot: REPO })
    expect(store.unreadable).toBe(1)
    expect(store.canvases).toHaveLength(5)
  })

  it('anonymises a good copy: exit 0, the file written, the report numbers only', () => {
    const r = runAnonymise(base())
    expect(r.code).toBe(0)
    expect(fs.existsSync(base().out)).toBe(true)
    const written = JSON.parse(fs.readFileSync(base().out, 'utf8'))
    expect(written.asOf).toBe(AS_OF)
    expect(written.canvases).toHaveLength(4)
    expect(JSON.stringify(r.report)).not.toMatch(/zebra|gazelle|canary|moonbase|pistachio|cinnamon|quokka/i)
    expect(r.report.checks).toEqual({ negative: 'passed', positive: 'passed' })
    expect(r.report.cuts.canvases).toBe(1)
  })

  const seamCases: Array<[string, (fx: any) => void]> = [
    ['a title', (fx) => (fx.canvases[0].canvas.title = 'Zebra Quasar Dashboard')],
    ['a path segment', (fx) => (fx.canvases[0].canvas.cwd = 'C:\\work\\Moonbase')],
    ['a config name', (fx) => (fx.canvases[0].canvas.createdBy.sessionLabel = 'Walnut Setup')],
    ['a session id', (fx) => (fx.canvases[0].canvas.sessionId = 'b2c3d4e5f60718293a4b5c6d')],
    ['a note', (fx) => (fx.canvases.find((c: any) => c.reviews).reviews.annotations[0].note = 'Tangerine buttons need a lantern')],
  ]
  for (const [name, seam] of seamCases) {
    it(`refuses with exit 2 and writes no file when ${name} survives`, () => {
      const r = runAnonymise({ ...base(), seam })
      expect(r.code).toBe(2)
      expect(fs.existsSync(base().out)).toBe(false)
      expect(fs.readdirSync(OUT_DIR)).toEqual([])
      expect(JSON.stringify(r.report)).not.toMatch(/zebra|gazelle|canary|moonbase|pistachio|cinnamon|quokka|walnut/i)
    })
  }

  it('refuses with exit 2 and writes no file when a word nobody minted survives (the positive check)', () => {
    const r = runAnonymise({ ...base(), seam: (fx: any) => (fx.canvases.find((c: any) => c.reviews).reviews.annotations[0].note = 'the box is bad') })
    expect(r.code).toBe(2)
    expect(r.report.checks).toEqual({ negative: 'passed', positive: 'failed' })
    expect(fs.existsSync(base().out)).toBe(false)
  })

  it('refuses a source inside the repo', () => {
    const inside = path.join(REPO, 'leaky-copy')
    writeCopy(inside)
    const r = runAnonymise({ ...base(), from: inside })
    expect(r.code).toBe(2)
    expect(fs.existsSync(base().out)).toBe(false)
  })

  it('refuses a source beside a CONFIG folder (the live resources folder\'s shape)', () => {
    const resources = path.join(ROOT, 'resources')
    fs.mkdirSync(path.join(resources, 'CONFIG'), { recursive: true })
    writeCopy(path.join(resources, 'canvas'))
    const r = runAnonymise({ ...base(), from: path.join(resources, 'canvas') })
    expect(r.code).toBe(2)
    expect(fs.existsSync(base().out)).toBe(false)
  })

  it('refuses an output outside tests/fixtures/canvas-library/', () => {
    for (const out of [path.join(REPO, 'store.anon.json'), path.join(ROOT, 'elsewhere.json'), path.join(OUT_DIR, '..', 'canvas-library-x', 'store.anon.json'), path.join(OUT_DIR, 'sub', '..', '..', 'x.json')]) {
      const r = runAnonymise({ ...base(), out })
      expect(r.code, out).toBe(2)
      expect(fs.existsSync(out), out).toBe(false)
    }
  })

  it('refuses a source that is not a folder', () => {
    expect(runAnonymise({ ...base(), from: path.join(ROOT, 'missing') }).code).toBe(2)
  })

  it('main parses the command line and returns the exit code', () => {
    expect(main(['anonymise', '--from', COPY, '--as-of', AS_OF, '--out', base().out], { repoRoot: REPO, random })).toBe(0)
    expect(fs.existsSync(base().out)).toBe(true)
    expect(main(['anonymise', '--from', COPY], { repoRoot: REPO })).toBe(2)
    expect(main(['frobnicate'], { repoRoot: REPO })).toBe(2)
    expect(main(['anonymise', '--from', COPY, '--as-of', 'not a time', '--out', base().out], { repoRoot: REPO })).toBe(2)
  })
})
