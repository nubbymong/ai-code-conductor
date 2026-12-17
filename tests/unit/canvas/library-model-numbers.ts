// The numbers of a canvas store, read two ways, for the two checks that assert
// library-model-expected.ts: the owner's own copy (library-model.real-store.test.ts,
// local only) and the anonymised fixture (library-model.fixture.test.ts, in CI).
//
//   storeNumbers   the raw records counted by a few lines of plain code that do
//                  not call the model: the check on the model's inputs;
//   viewNumbers    what the model says for one asking session.
//
// Numbers only: nothing here returns, prints or keeps a title, path, name, id or
// note text. A missing number is a finding to explain, never a default.

import {
  deriveLibraryModel,
  deriveRowState,
  type ModelReviews,
} from '../../../src/main/canvas/library-model'
import { sameProjectDir } from '../../../src/main/canvas/canvas-rules'
import type { CanvasLibraryModel, CanvasModelRecord } from '../../../src/shared/canvas'

/** One canvas as the store holds it: `canvas.json` and, when present, `reviews.json`. */
export interface StoreEntry {
  id: string
  canvas: any
  reviews: any
}

const DAY = 24 * 3_600_000

// ── The raw store, counted without the model ────────────────────────────────

/** The aggregate's title key: lower case, version and round tokens out, ASCII
 *  letters and digits only. (The model's own subject key is not used here.) */
const titleKey = (t: string): string =>
  t
    .toLowerCase()
    .replace(/\bv\d+(\.\d+)?\b/g, '')
    .replace(/\b(round|r)\s*\d+\b/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const sizesDesc = (sizes: Iterable<number>): number[] => [...sizes].sort((a, b) => b - a)

/** Distinct projects among canvases: two cwds are one project by `sameProjectDir`. */
function clusterProjects(canvases: readonly any[]): { reps: string[]; of: Array<number | null> } {
  const reps: string[] = []
  const of = canvases.map((c) => {
    if (typeof c.cwd !== 'string' || !c.cwd) return null
    let i = reps.findIndex((r) => sameProjectDir(r, c.cwd))
    if (i < 0) {
      reps.push(c.cwd)
      i = reps.length - 1
    }
    return i
  })
  return { reps, of }
}

export interface StoreNumbers {
  canvases: number
  unreadable: number
  visible: number
  draftOnly: number
  kinds: { mockups: number; plans: number; packs: number }
  completed: number
  completedOnRejection: number
  unfinishedVisible: number
  unfinishedNeedsYou: number
  unfinishedWithAgent: number
  unfinishedApprovedNotSignedOff: number
  projects: number[]
  noProject: number
  configs: number[]
  noConfigStamp: number
  projectsWithManyConfigs: number
  configsInManyProjects: number
  owners: number
  ownerDiffersFromCreator: number
  repeatedExactTitles: number
  repeatedExactTitleCanvases: number
  planVersions: number
  planVersionsWithOpenQuestions: number
}

export function storeNumbers(entries: readonly StoreEntry[], unreadable: number): StoreNumbers {
  const canvases = entries.map((e) => e.canvas)
  const ready = (c: any): any[] => (Array.isArray(c.versions) ? c.versions.filter((v: any) => !v.draft) : [])
  const anchorOf = (c: any): any => [...ready(c)].reverse().find((v) => !v.show && v.verdict?.state !== 'withdrawn')

  const visible = canvases.filter((c) => ready(c).length > 0)
  const kinds = { mockups: 0, plans: 0, packs: 0 }
  for (const c of visible) {
    const mode = ready(c)[ready(c).length - 1].mode
    if (mode === 'plan') kinds.plans++
    else if (mode === 'uat') kinds.packs++
    else kinds.mockups++
  }
  const unfinished = visible.filter((c) => !c.completed)
  const ballOf = (c: any): string => {
    const a = anchorOf(c)
    if (!a) return 'none'
    if (!a.verdict) return 'needs-you'
    if (a.verdict.state === 'rejected') return 'with-agent'
    if (a.verdict.state === 'approved') return 'approved'
    return a.verdict.state
  }

  const projects = clusterProjects(canvases)
  const projectSizes = projects.reps.map((_, i) => projects.of.filter((p) => p === i).length)
  const configIds = [...new Set(canvases.map((c) => c.configId).filter((x) => typeof x === 'string' && x))]
  const configSizes = configIds.map((id) => canvases.filter((c) => c.configId === id).length)
  const configsOfProject = projects.reps.map(
    (_, i) => new Set(canvases.filter((_c, k) => projects.of[k] === i).map((c) => c.configId).filter(Boolean)).size,
  )
  const projectsOfConfig = configIds.map(
    (id) => new Set(canvases.map((c, k) => (c.configId === id ? projects.of[k] : undefined)).filter((p) => p !== undefined && p !== null)).size,
  )

  const byTitle = new Map<string, number>()
  for (const c of canvases) {
    const key = titleKey(typeof c.title === 'string' ? c.title : '(untitled)')
    byTitle.set(key, (byTitle.get(key) ?? 0) + 1)
  }
  const repeated = [...byTitle.values()].filter((n) => n > 1)

  const planVersions = canvases.flatMap((c) => ready(c).filter((v) => v.mode === 'plan'))

  return {
    canvases: entries.length,
    unreadable,
    visible: visible.length,
    draftOnly: canvases.length - visible.length,
    kinds,
    completed: canvases.filter((c) => c.completed).length,
    completedOnRejection: canvases.filter((c) => c.completed && anchorOf(c)?.verdict?.state === 'rejected').length,
    unfinishedVisible: unfinished.length,
    unfinishedNeedsYou: unfinished.filter((c) => ballOf(c) === 'needs-you').length,
    unfinishedWithAgent: unfinished.filter((c) => ballOf(c) === 'with-agent').length,
    unfinishedApprovedNotSignedOff: unfinished.filter((c) => ballOf(c) === 'approved').length,
    projects: sizesDesc(projectSizes),
    noProject: projects.of.filter((p) => p === null).length,
    configs: sizesDesc(configSizes),
    noConfigStamp: canvases.filter((c) => !c.configId).length,
    projectsWithManyConfigs: configsOfProject.filter((n) => n > 1).length,
    configsInManyProjects: projectsOfConfig.filter((n) => n > 1).length,
    owners: new Set(canvases.map((c) => c.sessionId)).size,
    ownerDiffersFromCreator: canvases.filter((c) => c.createdBy?.sessionId && c.createdBy.sessionId !== c.sessionId).length,
    repeatedExactTitles: repeated.length,
    repeatedExactTitleCanvases: repeated.reduce((a, b) => a + b, 0),
    planVersions: planVersions.length,
    planVersionsWithOpenQuestions: planVersions.filter((v) => (v.openQuestions ?? 0) > 0).length,
  }
}

// ── What the model says ─────────────────────────────────────────────────────

export interface Asking {
  sessionId: string
  cwd?: string
  configId?: string
}

/** The session the store's newest canvas belongs to, in that canvas's project
 *  and config: the one who asked when the owner's session was at work. */
export function askingOfNewest(entries: readonly StoreEntry[]): Asking {
  const newest = [...entries].sort((a, b) => {
    const d = Date.parse(b.canvas.createdAt) - Date.parse(a.canvas.createdAt)
    return d !== 0 ? d : b.id < a.id ? -1 : 1
  })[0]
  const c = newest.canvas
  return { sessionId: c.sessionId, ...(c.cwd ? { cwd: c.cwd } : {}), ...(c.configId ? { configId: c.configId } : {}) }
}

const rowsOf = (m: CanvasLibraryModel) => [
  ...m.inProgress.items,
  ...(m.approvedPlan ? [m.approvedPlan] : []),
  ...m.signedOff.groups.flatMap((g) => g.items),
]

export interface ViewRun {
  model: CanvasLibraryModel
  records: CanvasModelRecord[]
  states: Record<string, number>
  noProjectStates: Record<string, number>
  inProject: number
  otherProjectNotListed: number
  viewOnlySameConfig: number
}

/** The model over the whole store for one asking session, and the row state of
 *  every canvas for that session. `live` is who is running. */
export function runView(entries: readonly StoreEntry[], asking: Asking, live: (sessionId: string) => boolean, asOfMs: number): ViewRun {
  const records = entries.map((e) => e.canvas as CanvasModelRecord)
  const reviewsById = new Map<string, ModelReviews>()
  for (const e of entries) {
    if (!e.reviews) continue
    const list = (x: any) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : [])
    reviewsById.set(e.canvas.canvasId, { reviews: list(e.reviews.reviews), annotations: list(e.reviews.annotations) } as ModelReviews)
  }
  const reviewOf = (id: string): ModelReviews => reviewsById.get(id)
  const model = deriveLibraryModel({ records, reviewOf, asking, isSessionLive: live, now: asOfMs, timeZone: 'UTC' })

  const states: Record<string, number> = {}
  const noProjectStates: Record<string, number> = {}
  let inProject = 0
  let otherProjectNotListed = 0
  let viewOnlySameConfig = 0
  for (const r of records) {
    const state = deriveRowState(r, reviewOf(r.canvasId), asking, live)
    const here = Boolean(asking.cwd && r.cwd && sameProjectDir(r.cwd, asking.cwd))
    if (!r.cwd) {
      noProjectStates[state.kind] = (noProjectStates[state.kind] ?? 0) + 1
    } else if (here) {
      inProject++
      states[state.kind] = (states[state.kind] ?? 0) + 1
      if (state.kind === 'signed-off' && state.viewOnly && r.configId && r.configId === asking.configId) viewOnlySameConfig++
    } else if (state.kind === 'not-listed') otherProjectNotListed++
  }
  return { model, records, states, noProjectStates, inProject, otherProjectNotListed, viewOnlySameConfig }
}

const groupPairs = (m: CanvasLibraryModel, pick: 'canvases' | 'rows'): Array<[string, number]> =>
  m.signedOff.groups.map((g) => [g.label, g[pick]])

export function viewANumbers(run: ViewRun) {
  const m = run.model
  const owned = m.inProgress.items.find((r) => r.owned)
  return {
    project: run.inProject,
    visibleInProject: m.facts.visible,
    otherProject: m.facts.excludedOtherProject,
    noProject: m.noProject.canvases,
    inProgress: { rows: m.inProgress.items.length, owned: m.inProgress.owned, paused: m.inProgress.paused },
    // A test pack's label is the build's own text, so only its shape is kept.
    ownedRow: owned ? { state: owned.state.kind, version: /^v\d+$/.test(owned.versionLabel) ? owned.versionLabel : 'build' } : null,
    signedOff: {
      canvases: m.signedOff.canvases,
      rows: m.signedOff.rows,
      joinedSubjects: m.facts.joinedSubjects,
      joinedCanvases: m.facts.joinedCanvases,
      kinds: m.signedOff.kinds,
      thisSession: m.signedOff.thisSession.canvases,
      rowsShowingRejected: rowsOf(m).filter((r) => r.state.kind === 'signed-off' && r.word?.word === 'Rejected').length,
    },
    approvedPlan: m.approvedPlan ? 1 : 0,
    groupCanvases: groupPairs(m, 'canvases'),
    groupRows: groupPairs(m, 'rows'),
    canResume: { canvases: m.facts.canResume, rows: m.inProgress.items.filter((r) => r.canResume).length },
    viewOnly: m.facts.viewOnly,
    viewOnlySameConfig: run.viewOnlySameConfig,
    configsInProject: m.configsInProject,
    rowStates: run.states,
    notListedOtherProject: run.otherProjectNotListed,
  }
}

export function viewBNumbers(run: ViewRun) {
  const m = run.model
  return {
    inProgress: { rows: m.inProgress.items.length, owned: m.inProgress.owned, paused: m.inProgress.paused },
    canResume: { canvases: m.facts.canResume, rows: m.inProgress.items.filter((r) => r.canResume).length },
    thisSession: m.signedOff.thisSession.canvases,
    viewOnly: m.facts.viewOnly,
    signedOff: { canvases: m.signedOff.canvases, rows: m.signedOff.rows },
    rowStates: run.states,
    notListedOtherProject: run.otherProjectNotListed,
  }
}

export interface AllNumbers {
  store: StoreNumbers
  viewA: ReturnType<typeof viewANumbers>
  viewB: ReturnType<typeof viewBNumbers>
  noProjectStates: { viewA: Record<string, number>; viewB: Record<string, number> }
}

/** Both views over one store. VIEW A: the session that owns the newest canvas, in
 *  its project and config, the only one running. VIEW B: a new session in the
 *  same project and config, nothing running. */
export function allNumbers(
  entries: readonly StoreEntry[],
  unreadable: number,
  asOfIso: string,
  asking: Asking = askingOfNewest(entries),
): AllNumbers {
  const asOfMs = Date.parse(asOfIso)
  const a = runView(entries, asking, (s) => s === asking.sessionId, asOfMs)
  const fresh: Asking = { sessionId: 'a-new-session', ...(asking.cwd ? { cwd: asking.cwd } : {}), ...(asking.configId ? { configId: asking.configId } : {}) }
  const b = runView(entries, fresh, () => false, asOfMs)
  return {
    store: storeNumbers(entries, unreadable),
    viewA: viewANumbers(a),
    viewB: viewBNumbers(b),
    noProjectStates: { viewA: a.noProjectStates, viewB: b.noProjectStates },
  }
}

/**
 * VIEW C, the privacy rule on the store's own data: another session that owns
 * unfinished work is running. Its unfinished canvases must leave the page (the
 * asking session may not see in-flight work held by a live session), and the
 * model must count exactly the ones it withheld. Numbers only. `sessions` is how
 * many other sessions own unfinished, shown work in the store.
 */
export function privacyNumbers(entries: readonly StoreEntry[], asking: Asking, asOfMs: number) {
  const unfinishedOf = (sessionId: string) =>
    entries.filter(
      (e) =>
        e.canvas.sessionId === sessionId &&
        !e.canvas.completed &&
        Array.isArray(e.canvas.versions) &&
        e.canvas.versions.some((v: any) => !v.draft),
    ).length
  const owners = [...new Set(entries.map((e) => e.canvas.sessionId as string))].filter((s) => s !== asking.sessionId && unfinishedOf(s) > 0)
  let withheldRight = 0
  let leaked = 0
  for (const owner of owners) {
    const run = runView(entries, asking, (s) => s === asking.sessionId || s === owner, asOfMs)
    if (run.model.facts.heldByLiveSession === unfinishedOf(owner)) withheldRight++
    const rows = rowsOf(run.model)
    for (const r of rows) {
      if (r.state.kind !== 'signed-off' && r.expectedOwnerSessionId === owner) leaked++
      for (const part of r.parts) if (part.state.kind !== 'signed-off' && part.expectedOwnerSessionId === owner) leaked++
    }
  }
  return { sessions: owners.length, withheldRight, leaked }
}

export { DAY }
