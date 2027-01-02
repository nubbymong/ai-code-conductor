// Hand-made records for the Library model tests. Every id, path, title and name
// here is made up; nothing comes from anyone's store.

import type {
  Annotation,
  CanvasLibraryModel,
  CanvasMode,
  CanvasModelRecord,
  CanvasVersion,
  CanvasVersionVerdict,
  Review,
} from '../../../src/shared/canvas'
import {
  deriveLibraryModel,
  type DeriveLibraryModelArgs,
  type ModelAsking,
  type ModelReviews,
} from '../../../src/main/canvas/library-model'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
/** The model's clock in every hand-made case. */
export const NOW = Date.parse('2026-12-15T12:00:00Z')
export const iso = (msAgo: number): string => new Date(NOW - msAgo).toISOString()

export const PROJECT = 'C:\\work\\alpha'
export const OTHER_PROJECT = 'C:\\work\\beta'
export const ME = 'sess-me'
export const GONE = 'sess-gone'
export const LIVE = 'sess-live'

export const ASKING: ModelAsking = { sessionId: ME, cwd: PROJECT, configId: 'cfg-a' }

let counter = 0
export function nextCanvasId(): string {
  counter += 1
  return `cv${String(counter).padStart(6, '0')}`
}

export interface VersionOver {
  mode?: CanvasMode
  /** Milliseconds before NOW the version was rendered. */
  ago?: number
  draft?: boolean
  show?: boolean
  archived?: boolean
  verdict?: 'approved' | 'rejected' | 'superseded' | 'withdrawn' | 'dismissed'
  /** Milliseconds before NOW the verdict was given (default: 1 minute after the render). */
  verdictAgo?: number
  by?: CanvasVersionVerdict['by']
  openQuestions?: number
  buildLabel?: string
  packName?: string
  renderedAgo?: number
}

export function ver(id: string, o: VersionOver = {}): CanvasVersion {
  const mode = o.mode ?? 'design'
  const ago = o.ago ?? 2 * DAY
  const v: CanvasVersion = {
    id,
    mode,
    createdAt: iso(ago),
    source:
      mode === 'uat'
        ? { mode: 'uat', distRoot: 'C:\\dist', entry: 'index.html', ...(o.buildLabel ? { buildLabel: o.buildLabel } : {}) }
        : { mode: 'design', entry: 'index.html' },
    ...(o.draft ? { draft: true as const } : {}),
    ...(o.show ? { show: true as const } : {}),
    ...(o.archived ? { archived: true as const } : {}),
    ...(o.verdict
      ? {
          verdict: {
            state: o.verdict,
            by: o.by ?? 'user',
            at: iso(o.verdictAgo ?? Math.max(0, ago - 60_000)),
          },
        }
      : {}),
    ...(o.openQuestions !== undefined ? { openQuestions: o.openQuestions } : {}),
    ...(o.packName ? { packName: o.packName } : {}),
    ...(o.renderedAgo !== undefined ? { renderedBy: { sessionId: 'x', at: iso(o.renderedAgo) } } : {}),
  }
  return v
}

export interface CanvasOver {
  id?: string
  owner?: string
  title?: string | null
  cwd?: string | null
  configId?: string | null
  label?: string
  versions?: CanvasVersion[]
  /** Completion: how long ago, and by whom. */
  completed?: { ago: number; by?: 'user' | 'agent'; closedFrom?: 'paused' } | null
  createdAgo?: number
}

/** A canvas record. By default: owned by an ended session, in the asking
 *  session's project and config, one approved version two days old, signed off. */
export function canvas(o: CanvasOver = {}): CanvasModelRecord {
  const ago = o.createdAgo ?? 2 * DAY
  const versions = o.versions ?? [ver('v1', { ago, verdict: 'approved' })]
  const completed = o.completed === undefined ? { ago: ago - 120_000 } : o.completed
  const configId = o.configId === undefined ? 'cfg-a' : o.configId
  const cwd = o.cwd === undefined ? PROJECT : o.cwd
  const title = o.title === undefined ? `Subject ${counter + 1}` : o.title
  const id = o.id ?? nextCanvasId()
  return {
    canvasId: id,
    sessionId: o.owner ?? GONE,
    activeVersionId: versions.length ? versions[versions.length - 1].id : null,
    versions,
    createdAt: iso(ago),
    ...(title ? { title } : {}),
    ...(cwd ? { cwd } : {}),
    ...(configId ? { configId } : {}),
    createdBy: { sessionId: o.owner ?? GONE, ...(o.label ? { sessionLabel: o.label } : {}), at: iso(ago) },
    ...(completed
      ? {
          completed: {
            at: iso(Math.max(0, completed.ago)),
            by: completed.by ?? 'user',
            ...(completed.closedFrom ? { closedFrom: completed.closedFrom } : {}),
          },
        }
      : {}),
  }
}

/** A signed-off canvas. */
export function signed(title: string, ago: number, o: CanvasOver = {}): CanvasModelRecord {
  return canvas({ title, createdAgo: ago, ...o })
}

/** An unfinished canvas whose last verdict is a rejection, `ago` old. */
export function rejected(title: string, ago: number, o: CanvasOver = {}): CanvasModelRecord {
  return canvas({
    title,
    createdAgo: ago,
    completed: null,
    versions: [ver('v1', { ago, verdict: 'rejected' })],
    ...o,
  })
}

/** An unfinished canvas with an open version (the user's move). */
export function open(title: string, ago: number, o: CanvasOver = {}): CanvasModelRecord {
  return canvas({ title, createdAgo: ago, completed: null, versions: [ver('v1', { ago })], ...o })
}

export function review(over: Partial<Review> & { id: string; versionId: string }): Review {
  return {
    canvas: { sessionId: ME, canvasId: 'cv' },
    annotationIds: [],
    status: 'submitted',
    createdAt: iso(HOUR),
    submittedAt: iso(HOUR),
    ...over,
  } as Review
}

export function note(over: Partial<Annotation> & { id: string; reviewId: string; versionId: string }): Annotation {
  return { scope: 'general', note: 'a note', state: 'open', ...over } as Annotation
}

export interface RunOver extends Partial<Omit<DeriveLibraryModelArgs, 'records'>> {
  live?: readonly string[]
  reviews?: Record<string, ModelReviews>
}

/** The model over `records`, the asking session being ME in PROJECT under cfg-a,
 *  and only ME (and `live`) running. */
export function model(records: readonly CanvasModelRecord[], o: RunOver = {}): CanvasLibraryModel {
  const live = new Set([ME, ...(o.live ?? [])])
  return deriveLibraryModel({
    records,
    reviewOf: (id) => o.reviews?.[id],
    asking: ASKING,
    isSessionLive: (s) => live.has(s),
    now: NOW,
    timeZone: 'UTC',
    ...o,
  })
}

/** Every row of the model, in the order the page draws them (the approved plan
 *  line, In progress, Signed off by group, No project). */
export function allRows(m: CanvasLibraryModel) {
  return [
    ...m.inProgress.items,
    ...(m.approvedPlan ? [m.approvedPlan] : []),
    ...m.signedOff.groups.flatMap((g) => g.items),
    ...m.noProject.items,
  ]
}
