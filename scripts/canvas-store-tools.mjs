#!/usr/bin/env node
// Tools for a COPY of the canvas store (CANV39): the AS-OF VIEW and the
// ANONYMISER that turns a copy into the committed fixture.
//
//   node scripts/canvas-store-tools.mjs anonymise \
//        --from <copy of the store> --as-of <ISO time> \
//        --out tests/fixtures/canvas-library/store.anon.json
//
// WHAT IT MAY READ. A COPY the owner made, in a folder that is neither inside
// this repository nor beside a CONFIG folder (the live resources folder has one,
// and a copy kept beside it is one mistake from being the live store). It only
// ever reads; it never opens the live store, a credential file, or anything but
// <copy>/<canvas id>/canvas.json, reviews.json and the presence of
// decision-inbox.json.
//
// WHAT IT MAY WRITE. One file, directly inside tests/fixtures/canvas-library/.
// Nothing else, anywhere.
//
// WHAT IT KEEPS. Every count, every stamp, every verdict, round and note state:
// the structure the Library model reads. Free text is rewritten word by word
// through a consistent map to made-up words of the same length and case, so two
// titles that were one subject stay one subject and two that were not stay two.
// Project folders become C:\work\<made-up word>, config names Config A, B...,
// account labels Account A, B..., and every id is minted in the shape the store
// reads. Everything else is dropped, and counted.
//
// THE TWO CHECKS, both before a byte is written. NEGATIVE: nothing of the source
// survives (a title word of four letters or more, a path segment, a config name,
// a session label, an account label, a pack name, a build label, an id, a note or
// verdict text). POSITIVE: every word in every free-text field is a word this run
// minted or a fixed structural token, every id is in the store's shape, and no
// field is off the allowlist. Either failing refuses with exit 2 and writes no
// file. A refusal names the KIND of leak and a count, never the value.
//
// Reports are numbers and kinds only. This file holds no real name.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

// ── Refusals ────────────────────────────────────────────────────────────────

class Refusal extends Error {
  constructor(reason) {
    super(reason)
    this.reason = reason
  }
}

const isInside = (child, parent) => {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

const realOrResolved = (p) => {
  try {
    return fs.realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}

export function defaultRepoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
}

/** The only place the tool may write: directly inside this folder. */
export function fixtureDir(repoRoot) {
  return path.join(path.resolve(repoRoot), 'tests', 'fixtures', 'canvas-library')
}

export function assertSafeOut(out, repoRoot) {
  const resolved = path.resolve(out)
  const dir = fixtureDir(repoRoot)
  if (path.dirname(resolved) !== dir || !/^[A-Za-z0-9._-]+\.json$/.test(path.basename(resolved))) {
    throw new Refusal('output-outside-the-fixture-folder')
  }
  return resolved
}

/** A copy, in a folder of its own: not in the repo, not beside a CONFIG folder. */
export function assertSafeSource(dir, repoRoot) {
  let stat
  try {
    stat = fs.statSync(dir)
  } catch {
    throw new Refusal('source-is-not-a-folder')
  }
  if (!stat.isDirectory()) throw new Refusal('source-is-not-a-folder')
  const real = realOrResolved(dir)
  const repo = realOrResolved(repoRoot)
  if (isInside(real, repo) || isInside(repo, real)) throw new Refusal('source-inside-the-repo')
  const looksLikeResources = (folder) => {
    try {
      return fs.readdirSync(folder, { withFileTypes: true }).some((e) => e.isDirectory() && e.name.toLowerCase() === 'config')
    } catch {
      return false
    }
  }
  if (looksLikeResources(path.dirname(real)) || looksLikeResources(real)) throw new Refusal('source-beside-a-config-folder')
  return real
}

// ── Reading a copy ──────────────────────────────────────────────────────────

const CANVAS_DIR_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

const readJson = (file) => {
  try {
    return { ok: true, value: JSON.parse(fs.readFileSync(file, 'utf8')) }
  } catch (err) {
    return { ok: false, missing: err && err.code === 'ENOENT' }
  }
}

/** `{ canvases: [{ id, canvas, reviews }], inbox, unreadable }`: read with
 *  readdir and readFile only. A folder that will not read is counted, not fatal. */
export function readStoreCopy(dir, { repoRoot = defaultRepoRoot() } = {}) {
  const real = assertSafeSource(dir, repoRoot)
  const canvases = []
  let unreadable = 0
  const names = fs
    .readdirSync(real, { withFileTypes: true })
    .filter((e) => e.isDirectory() && CANVAS_DIR_RE.test(e.name))
    .map((e) => e.name)
    .sort()
  for (const id of names) {
    const canvas = readJson(path.join(real, id, 'canvas.json'))
    if (!canvas.ok || typeof canvas.value !== 'object' || canvas.value === null) {
      unreadable++
      continue
    }
    const reviews = readJson(path.join(real, id, 'reviews.json'))
    if (!reviews.ok && !reviews.missing) unreadable++
    canvases.push({ id, canvas: canvas.value, reviews: reviews.ok && typeof reviews.value === 'object' ? reviews.value : null })
  }
  return { canvases, inbox: fs.existsSync(path.join(real, 'decision-inbox.json')), unreadable }
}

// ── The as-of view ──────────────────────────────────────────────────────────

const clone = (v) => JSON.parse(JSON.stringify(v))

export const RESIDUALS = [
  'a canvas that changed owner by a Resume after the moment shows its later owner',
  'a canvas deleted after the moment is absent from the copy',
  'an archive flag set after the moment stays as the copy has it',
  'a completion cleared by a Reopen after the moment is absent from the copy',
  'a note deleted after the moment is absent from the copy',
]

/**
 * The store as it stood at `asOfIso`: everything stamped after it is cut back
 * out. A verdict stamped later is removed (the version is open again); a
 * completion stamped later is removed; a round created later is dropped with its
 * notes; a round submitted later goes back to a draft; a round settled later goes
 * back to submitted and its notes to what they were; a note addressed later goes
 * back to open. `cuts` counts each; `residuals` says what a copy cannot undo.
 * Never changes the store it is given.
 */
export function asOfView(source, asOfIso) {
  const asOf = Date.parse(asOfIso)
  if (!Number.isFinite(asOf)) throw new Refusal('the-as-of-time-does-not-parse')
  const later = (iso) => typeof iso === 'string' && Date.parse(iso) > asOf
  const cuts = { canvases: 0, versions: 0, verdicts: 0, priorVerdicts: 0, completions: 0, awaiting: 0, reviews: 0, submissions: 0, settlements: 0, notes: 0, noteReverts: 0 }
  const canvases = []
  for (const entry of clone(source.canvases)) {
    const c = entry.canvas
    if (later(c.createdAt)) {
      cuts.canvases++
      continue
    }
    const versions = Array.isArray(c.versions) ? c.versions : []
    const kept = versions.filter((v) => !later(v.createdAt))
    cuts.versions += versions.length - kept.length
    if (kept.length === 0 && versions.length > 0) {
      cuts.canvases++
      continue
    }
    for (const v of kept) {
      if (v.verdict && later(v.verdict.at)) {
        delete v.verdict
        cuts.verdicts++
      }
      if (Array.isArray(v.priorVerdicts)) {
        const before = v.priorVerdicts.length
        v.priorVerdicts = v.priorVerdicts.filter((p) => !later(p.at))
        cuts.priorVerdicts += before - v.priorVerdicts.length
        if (v.priorVerdicts.length === 0) delete v.priorVerdicts
      }
    }
    c.versions = kept
    if (!kept.some((v) => v.id === c.activeVersionId)) c.activeVersionId = kept.length ? kept[kept.length - 1].id : null
    if (c.completed && later(c.completed.at)) {
      delete c.completed
      cuts.completions++
    }
    if (c.awaitingReview && later(c.awaitingReview.at)) {
      delete c.awaitingReview
      cuts.awaiting++
    }
    if (entry.reviews && Array.isArray(entry.reviews.reviews)) cutReviews(entry.reviews, new Set(kept.map((v) => v.id)), later, cuts)
    canvases.push(entry)
  }
  return { store: { ...source, canvases }, cuts, residuals: [...RESIDUALS] }
}

function cutReviews(file, versionIds, later, cuts) {
  const annotations = Array.isArray(file.annotations) ? file.annotations : []
  const dropRounds = new Set()
  for (const r of file.reviews) {
    if (later(r.createdAt) || !versionIds.has(r.versionId)) dropRounds.add(r.id)
  }
  cuts.reviews += dropRounds.size
  file.reviews = file.reviews.filter((r) => !dropRounds.has(r.id))
  const keptNotes = annotations.filter((a) => !dropRounds.has(a.reviewId))
  cuts.notes += annotations.length - keptNotes.length
  const settledLater = new Set()
  for (const r of file.reviews) {
    if (later(r.submittedAt)) {
      r.status = 'draft'
      delete r.submittedAt
      delete r.decision
      delete r.settled
      cuts.submissions++
    } else if (r.settled && later(r.settled.at)) {
      r.status = 'submitted'
      delete r.settled
      settledLater.add(r.id)
      cuts.settlements++
    }
  }
  for (const a of keptNotes) {
    if (settledLater.has(a.reviewId)) {
      a.state = a.closedFrom === 'addressed' ? 'addressed' : 'open'
      delete a.closedBy
      delete a.closedFrom
      delete a.settledBy
      delete a.supersededBy
      delete a.pickSource
      cuts.noteReverts++
    } else if (later(a.addressedAt)) {
      a.state = 'open'
      delete a.addressedAt
      delete a.addressedBy
      delete a.addressedIn
      delete a.userSawAddressed
      cuts.noteReverts++
    }
  }
  file.annotations = keptNotes
}

// ── The anonymiser ──────────────────────────────────────────────────────────

/** Structural words that stay as they are: version and round tokens, the five
 *  HTML entities, and the folder names the tool writes itself. */
export const FIXED_WORDS = new Set(['v', 'r', 'round', 'amp', 'lt', 'gt', 'quot', 'work', 'dist', 'config', 'account', 'c'])

const TEXT_TOKEN_RE = /(&(?:amp|lt|gt|quot|#39);)|(\bv\d+(?:\.\d+)?\b)|(\b(?:round|r)\s*\d+\b)|(\p{L}[\p{L}\p{M}]*)|(\d+)|((?:(?!&(?:amp|lt|gt|quot|#39);)[^\p{L}\d])+)/giu
const VOWELS = 'aeiou'
const CONSONANTS = 'bcdfghjklmnpqstwxyz'
const RARE = 'qxzj'

const wordsIn = (text) => (typeof text === 'string' ? (text.toLowerCase().match(/\p{L}[\p{L}\p{M}]*/gu) ?? []) : [])
const clamp01 = (n) => (n >= 1 ? 0.999999 : n < 0 ? 0 : n)

function makeMapper(random, forbidden) {
  const pick = (s) => s[Math.floor(clamp01(random()) * s.length)]
  const words = new Map()
  const used = new Set()
  const digitRuns = new Map()
  const usedDigits = new Set()
  const ids = { session: new Map(), canvas: new Map(), config: new Map() }
  const usedIds = new Set()
  const labels = { config: new Map(), account: new Map() }
  const pathWords = new Map()
  const letterName = (n) => {
    let s = ''
    let i = n
    do {
      s = String.fromCharCode(65 + (i % 26)) + s
      i = Math.floor(i / 26) - 1
    } while (i >= 0)
    return s
  }

  function gen(len) {
    const letters = []
    let consonant = clamp01(random()) < 0.5
    for (let i = 0; i < len; i++) {
      letters.push(consonant ? pick(CONSONANTS) : pick(VOWELS))
      consonant = !consonant
    }
    // A rare letter in the word makes a real word of it very unlikely.
    const rares = len >= 4 ? 2 : 1
    for (let k = 0; k < rares; k++) letters[Math.floor(clamp01(random()) * len)] = pick(RARE)
    return letters.join('')
  }

  function pseudoOf(lower) {
    const known = words.get(lower)
    if (known) return known
    const len = [...lower].length
    for (let attempt = 0; attempt < 400; attempt++) {
      const candidate = gen(len + (attempt > 120 ? 1 : 0) + (attempt > 250 ? 1 : 0))
      if (candidate === 'v' || candidate === 'r') continue
      if (used.has(candidate) || forbidden.has(candidate) || FIXED_WORDS.has(candidate)) continue
      used.add(candidate)
      words.set(lower, candidate)
      return candidate
    }
    throw new Refusal('could-not-mint-a-word')
  }

  const withCase = (orig, pseudo) => {
    if (orig.length > 1 && orig === orig.toUpperCase() && orig !== orig.toLowerCase()) return pseudo.toUpperCase()
    const chars = [...orig]
    if (chars[0] !== chars[0].toLowerCase() && chars.slice(1).every((c) => c === c.toLowerCase())) {
      return pseudo[0].toUpperCase() + pseudo.slice(1)
    }
    return [...pseudo].map((ch, i) => (chars[i] && chars[i] !== chars[i].toLowerCase() ? ch.toUpperCase() : ch)).join('')
  }

  function digitsOf(run) {
    const known = digitRuns.get(run)
    if (known) return known
    for (let attempt = 0; attempt < 500; attempt++) {
      let s = ''
      for (let i = 0; i < run.length; i++) s += String(Math.floor(clamp01(random()) * 10))
      if (run.length > 1 && s[0] === '0') continue
      const key = `${run.length}:${s}`
      if (s === run || usedDigits.has(key)) continue
      usedDigits.add(key)
      digitRuns.set(run, s)
      return s
    }
    throw new Refusal('could-not-mint-a-number')
  }

  /** Free text, word by word. Structural tokens (v2, round 3, &amp;) stay. */
  function text(raw) {
    if (typeof raw !== 'string') return raw
    return raw.replace(TEXT_TOKEN_RE, (m, entity, version, round, word, digits) => {
      if (entity || version || round) return m
      if (word) return withCase(word, pseudoOf(word.toLowerCase()))
      if (digits) return digitsOf(digits)
      return m
    })
  }

  const hexLike = (s) => /^[0-9a-f]+$/i.test(s)
  function mint(kind, original, shapeOf = original) {
    const map = ids[kind]
    const known = map.get(original)
    if (known) return known
    for (let attempt = 0; attempt < 500; attempt++) {
      const out = [...shapeOf]
        .map((ch) => {
          if (ch === '-' || ch === '_') return ch
          if (hexLike(shapeOf)) return pick('0123456789abcdef')
          return /\d/.test(ch) ? pick('0123456789') : pick('abcdefghijklmnopqrstuvwxyz')
        })
        .join('')
      if (out === shapeOf || usedIds.has(out) || out.length === 0) continue
      usedIds.add(out)
      map.set(original, out)
      return out
    }
    throw new Refusal('could-not-mint-an-id')
  }

  function label(kind, original) {
    const map = labels[kind]
    if (!map.has(original)) map.set(original, `${kind === 'config' ? 'Config' : 'Account'} ${letterName(map.size)}`)
    return map.get(original)
  }

  const pathKey = (raw) => raw.replace(/[\\/]+$/, '').replace(/\//g, '\\')
  const caseVariants = new Map() // lower key -> [raw norm strings in first-seen order]
  function noteCwd(raw) {
    const norm = pathKey(raw)
    const key = norm.toLowerCase()
    const list = caseVariants.get(key) ?? []
    if (!list.includes(norm)) list.push(norm)
    caseVariants.set(key, list)
  }
  function cwd(raw) {
    const norm = pathKey(raw)
    const key = norm.toLowerCase()
    let word = pathWords.get(key)
    if (!word) {
      for (let attempt = 0; attempt < 500 && !word; attempt++) {
        const candidate = gen(6 + (attempt % 3))
        if (!used.has(candidate) && !forbidden.has(candidate) && !FIXED_WORDS.has(candidate)) {
          used.add(candidate)
          word = candidate
        }
      }
      if (!word) throw new Refusal('could-not-mint-a-folder')
      pathWords.set(key, word)
    }
    const variant = (caseVariants.get(key) ?? [norm]).indexOf(norm)
    const styled =
      variant <= 0 ? word : variant === 1 ? word.toUpperCase() : variant === 2 ? word[0].toUpperCase() + word.slice(1) : [...word].map((c, i) => (i % 2 === variant % 2 ? c.toUpperCase() : c)).join('')
    return `C:\\work\\${styled}${/[\\/]$/.test(raw) ? '\\' : ''}`
  }
  const distRoot = (raw) => {
    const key = `dist:${raw.toLowerCase()}`
    let word = pathWords.get(key)
    if (!word) {
      for (let attempt = 0; attempt < 500 && !word; attempt++) {
        const candidate = gen(5 + (attempt % 3))
        if (!used.has(candidate) && !forbidden.has(candidate) && !FIXED_WORDS.has(candidate)) {
          used.add(candidate)
          word = candidate
        }
      }
      if (!word) throw new Refusal('could-not-mint-a-folder')
      pathWords.set(key, word)
    }
    return `C:\\dist\\${word}`
  }

  return { text, mint, label, cwd, distRoot, noteCwd, minted: () => [...used].sort() }
}

// The allowlist of fields. A key not listed is dropped and counted.
const CANVAS_KEYS = ['canvasId', 'sessionId', 'createdAt', 'cwd', 'title', 'versions', 'activeVersionId', 'nextVersion', 'awaitingReview', 'completed', 'createdBy', 'configId']
const VERSION_KEYS = ['id', 'mode', 'createdAt', 'source', 'restoredFrom', 'draft', 'archived', 'show', 'verdict', 'priorVerdicts', 'openQuestions', 'packName', 'renderedBy']
const REVIEW_KEYS = ['id', 'canvas', 'versionId', 'annotationIds', 'status', 'createdAt', 'submittedAt', 'decision', 'settled']
const NOTE_KEYS = ['id', 'reviewId', 'scope', 'note', 'versionId', 'state', 'closedBy', 'closedFrom', 'settledBy', 'addressedIn', 'addressedAt', 'reopenedAt', 'userSawAddressed', 'supersededBy', 'pickSource', 'addressedBy']
const REVIEW_FILE_KEYS = ['canvasId', 'sessionId', 'nextReview', 'nextAnnotation', 'reviews', 'annotations']

const MODES = ['design', 'plan', 'uat']
const VERDICT_STATES = ['approved', 'rejected', 'superseded', 'withdrawn', 'dismissed']
const VERDICT_BY = ['user', 'agent-chat', 'system']
const REVIEW_STATUSES = ['draft', 'submitted', 'resolved']
const DECISIONS = ['approve', 'reject']
const NOTE_STATES = ['open', 'addressed', 'approved', 'reannotated', 'dismissed', 'stale', 'observation']
const SETTLED_BY = ['decision', 'supersede', 'force', 'legacy', 'observation', 'user']
const CLOSED_BY = ['user', 'agent', 'decision', 'supersede', 'force', 'legacy', 'observation']

const ISO_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/
const VERSION_ID_RE = /^v[0-9]{1,9}$/
const REVIEW_ID_RE = /^R[0-9]{1,9}$/
const NOTE_ID_RE = /^a[0-9]{1,9}$/
const CANVAS_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const CONFIG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

/** `{ fixture, dropped, minted }`. `dropped` counts every field not on the allowlist. */
export function anonymiseStore(source, { asOf, random }) {
  const dropped = {}
  const drop = (path, n = 1) => {
    dropped[path] = (dropped[path] ?? 0) + n
  }
  const keep = (obj, allowed, prefix) => {
    const out = {}
    for (const [k, v] of Object.entries(obj ?? {})) {
      if (allowed.includes(k)) out[k] = v
      else drop(prefix ? `${prefix}.${k}` : k)
    }
    return out
  }

  // Pass 1: every original word, so no made-up word can equal one; every project
  // path, so case variants keep their difference.
  const forbidden = new Set()
  const collect = (s) => {
    for (const w of wordsIn(s)) forbidden.add(w)
  }
  const mapper0 = { noteCwd: () => {} }
  void mapper0
  for (const e of source.canvases) {
    const c = e.canvas
    collect(c.title)
    for (const v of c.versions ?? []) {
      collect(v.packName)
      collect(v.source?.buildLabel)
      collect(v.verdict?.note)
      for (const p of v.priorVerdicts ?? []) collect(p.note)
    }
    for (const a of e.reviews?.annotations ?? []) collect(a.note)
    for (const part of [c.cwd, ...(c.versions ?? []).map((v) => v.source?.distRoot)]) if (typeof part === 'string') for (const seg of part.split(/[\\/]+/)) collect(seg)
    for (const stamp of [c.createdBy, ...(c.versions ?? []).map((v) => v.renderedBy)]) {
      collect(stamp?.sessionLabel)
      collect(stamp?.account)
    }
  }
  const M = makeMapper(random, forbidden)
  for (const e of source.canvases) if (typeof e.canvas.cwd === 'string' && e.canvas.cwd) M.noteCwd(e.canvas.cwd)

  const iso = (v) => (typeof v === 'string' && ISO_RE.test(v) ? v : undefined)
  const stamp = (s) =>
    s && typeof s === 'object' && typeof s.sessionId === 'string' && iso(s.at)
      ? {
          sessionId: M.mint('session', s.sessionId),
          ...(typeof s.sessionLabel === 'string' && s.sessionLabel ? { sessionLabel: M.label('config', s.sessionLabel) } : {}),
          ...(typeof s.account === 'string' && s.account ? { account: M.label('account', s.account) } : {}),
          at: s.at,
        }
      : undefined
  const verdict = (v, prefix) => {
    if (!v || typeof v !== 'object' || !VERDICT_STATES.includes(v.state) || !VERDICT_BY.includes(v.by) || !iso(v.at)) {
      if (v) drop(`${prefix}.invalid`)
      return undefined
    }
    return { state: v.state, by: v.by, at: v.at, ...(typeof v.note === 'string' && v.note ? { note: M.text(v.note) } : {}) }
  }

  const fixtureCanvases = []
  for (const entry of source.canvases) {
    const r = keep(entry.canvas, CANVAS_KEYS, '')
    const canvasId = M.mint('canvas', r.canvasId ?? entry.id)
    const sessionId = M.mint('session', r.sessionId)
    const versions = []
    for (const v0 of r.versions ?? []) {
      const v = keep(v0, VERSION_KEYS, 'versions')
      if (!VERSION_ID_RE.test(v.id) || !MODES.includes(v.mode) || !iso(v.createdAt)) {
        drop('versions.invalid')
        continue
      }
      const out = { id: v.id, mode: v.mode, createdAt: v.createdAt }
      const src = v.source ?? {}
      out.source =
        src.mode === 'uat'
          ? { mode: 'uat', distRoot: M.distRoot(String(src.distRoot ?? '')), entry: 'index.html', ...(typeof src.buildLabel === 'string' && src.buildLabel ? { buildLabel: M.text(src.buildLabel) } : {}) }
          : { mode: 'design', entry: 'index.html' }
      if (v.restoredFrom !== undefined && VERSION_ID_RE.test(v.restoredFrom)) out.restoredFrom = v.restoredFrom
      for (const flag of ['draft', 'archived', 'show']) if (v[flag] === true) out[flag] = true
      const vd = verdict(v.verdict, 'versions.verdict')
      if (vd) out.verdict = vd
      if (Array.isArray(v.priorVerdicts)) {
        const prior = v.priorVerdicts.map((p) => verdict(p, 'versions.priorVerdicts')).filter(Boolean)
        if (prior.length) out.priorVerdicts = prior
      }
      if (Number.isInteger(v.openQuestions) && v.openQuestions >= 0 && v.openQuestions <= 99) out.openQuestions = v.openQuestions
      if (typeof v.packName === 'string' && v.packName) out.packName = M.text(v.packName)
      const rb = stamp(v.renderedBy)
      if (rb) out.renderedBy = rb
      versions.push(out)
    }
    const canvas = {
      canvasId,
      sessionId,
      createdAt: iso(r.createdAt) ?? r.createdAt,
      ...(typeof r.cwd === 'string' && r.cwd ? { cwd: M.cwd(r.cwd) } : {}),
      ...(typeof r.title === 'string' && r.title ? { title: M.text(r.title) } : {}),
      versions,
      activeVersionId: r.activeVersionId === null ? null : versions.some((v) => v.id === r.activeVersionId) ? r.activeVersionId : (versions[versions.length - 1]?.id ?? null),
      nextVersion: Number.isInteger(r.nextVersion) ? r.nextVersion : versions.length + 1,
      ...(r.awaitingReview && VERSION_ID_RE.test(r.awaitingReview.versionId) && iso(r.awaitingReview.at) ? { awaitingReview: { versionId: r.awaitingReview.versionId, at: r.awaitingReview.at } } : {}),
      ...(r.completed && iso(r.completed.at) && (r.completed.by === 'user' || r.completed.by === 'agent') ? { completed: { at: r.completed.at, by: r.completed.by } } : {}),
      ...(stamp(r.createdBy) ? { createdBy: stamp(r.createdBy) } : {}),
      ...(typeof r.configId === 'string' && CONFIG_ID_RE.test(r.configId) ? { configId: M.mint('config', r.configId) } : {}),
    }
    if (r.completed && r.completed.closedFrom !== undefined) drop('completed.closedFrom')

    let reviews = null
    if (entry.reviews && typeof entry.reviews === 'object') {
      const f = keep(entry.reviews, REVIEW_FILE_KEYS, 'reviewsFile')
      const rounds = []
      for (const rv0 of f.reviews ?? []) {
        const rv = keep(rv0, REVIEW_KEYS, 'reviews')
        if (!REVIEW_ID_RE.test(rv.id) || !VERSION_ID_RE.test(rv.versionId) || !REVIEW_STATUSES.includes(rv.status) || !iso(rv.createdAt)) {
          drop('reviews.invalid')
          continue
        }
        const round = { id: rv.id, canvas: { sessionId, canvasId }, versionId: rv.versionId, annotationIds: (rv.annotationIds ?? []).filter((id) => NOTE_ID_RE.test(id)), status: rv.status, createdAt: rv.createdAt }
        if (iso(rv.submittedAt)) round.submittedAt = rv.submittedAt
        if (DECISIONS.includes(rv.decision)) round.decision = rv.decision
        if (rv.settled && iso(rv.settled.at) && SETTLED_BY.includes(rv.settled.by)) {
          round.settled = { at: rv.settled.at, by: rv.settled.by, ...(VERSION_ID_RE.test(rv.settled.versionId ?? '') ? { versionId: rv.settled.versionId } : {}), ...(REVIEW_ID_RE.test(rv.settled.reviewId ?? '') ? { reviewId: rv.settled.reviewId } : {}) }
        }
        rounds.push(round)
      }
      const roundIds = new Set(rounds.map((x) => x.id))
      const notes = []
      for (const a0 of f.annotations ?? []) {
        const a = keep(a0, NOTE_KEYS, 'annotations')
        if (!NOTE_ID_RE.test(a.id) || !roundIds.has(a.reviewId) || !VERSION_ID_RE.test(a.versionId) || !NOTE_STATES.includes(a.state)) {
          drop('annotations.invalid')
          continue
        }
        if (a.scope !== 'general') drop('annotations.scope')
        const note = { id: a.id, reviewId: a.reviewId, scope: 'general', note: M.text(typeof a.note === 'string' ? a.note : ''), versionId: a.versionId, state: a.state }
        if (CLOSED_BY.includes(a.closedBy)) note.closedBy = a.closedBy
        if (a.closedFrom === 'open' || a.closedFrom === 'addressed') note.closedFrom = a.closedFrom
        if (a.settledBy && VERSION_ID_RE.test(a.settledBy.versionId ?? '')) note.settledBy = { versionId: a.settledBy.versionId, ...(REVIEW_ID_RE.test(a.settledBy.reviewId ?? '') ? { reviewId: a.settledBy.reviewId } : {}) }
        if (VERSION_ID_RE.test(a.addressedIn ?? '')) note.addressedIn = a.addressedIn
        if (iso(a.addressedAt)) note.addressedAt = a.addressedAt
        if (iso(a.reopenedAt)) note.reopenedAt = a.reopenedAt
        if (typeof a.userSawAddressed === 'boolean') note.userSawAddressed = a.userSawAddressed
        if (VERSION_ID_RE.test(a.supersededBy ?? '')) note.supersededBy = a.supersededBy
        if (a.pickSource === 'chat') note.pickSource = 'chat'
        if (a.addressedBy && (a.addressedBy.actor === 'agent' || a.addressedBy.actor === 'user') && typeof a.addressedBy.sessionId === 'string') {
          note.addressedBy = { actor: a.addressedBy.actor, sessionId: M.mint('session', a.addressedBy.sessionId) }
        }
        notes.push(note)
      }
      const numeric = (list, re) => list.reduce((m, x) => Math.max(m, Number(x.id.replace(re, '')) || 0), 0)
      reviews = {
        canvasId,
        sessionId,
        nextReview: Math.max(1, numeric(rounds, /^R/) + 1),
        nextAnnotation: Math.max(1, numeric(notes, /^a/) + 1),
        reviews: rounds,
        annotations: notes,
      }
    }
    fixtureCanvases.push({ id: canvasId, canvas, reviews })
  }
  const minted = M.minted()
  return { fixture: { schema: 1, asOf, words: minted, canvases: fixtureCanvases }, dropped, minted }
}

// ── The two checks ──────────────────────────────────────────────────────────

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const boundary = (s) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(s)}(?![\\p{L}\\p{N}])`, 'iu')

/** Every original string the output must not carry, by the kind of leak. */
function originalsOf(source) {
  const set = (name) => (out[name] ??= new Set())
  const out = {}
  const addWords = (kind, text, min = 4) => {
    for (const w of wordsIn(text)) if (w.length >= min && !FIXED_WORDS.has(w)) set(kind).add(w)
  }
  const addFull = (kind, text, min = 3) => {
    if (typeof text === 'string' && text.length >= min) set(kind).add(text.toLowerCase())
  }
  const addPath = (p) => {
    if (typeof p !== 'string') return
    for (const seg of p.split(/[\\/]+/)) if (seg.length >= 3 && !FIXED_WORDS.has(seg.toLowerCase())) set('path-segment').add(seg.toLowerCase())
  }
  for (const e of source.canvases) {
    const c = e.canvas
    addWords('title-word', c.title)
    addPath(c.cwd)
    for (const key of ['canvasId', 'sessionId', 'configId', 'conversationUuid', 'profileId', 'mac']) addFull('id', c[key], 6)
    addFull('id', e.id, 6)
    for (const s of [c.createdBy, ...(c.versions ?? []).map((v) => v.renderedBy)]) {
      if (!s) continue
      addFull('id', s.sessionId, 6)
      addFull('config-name', s.sessionLabel, 2)
      addFull('account-label', s.account, 2)
    }
    for (const v of c.versions ?? []) {
      addWords('pack-name', v.packName)
      addFull('pack-name', v.packName)
      addWords('build-label', v.source?.buildLabel, 3)
      addFull('build-label', v.source?.buildLabel)
      addPath(v.source?.distRoot)
      for (const x of [v.verdict, ...(v.priorVerdicts ?? [])]) {
        addWords('note-text', x?.note)
        addFull('note-text', x?.note, 8)
      }
    }
    if (e.reviews) {
      addFull('id', e.reviews.sessionId, 6)
      for (const a of e.reviews.annotations ?? []) {
        addWords('note-text', a.note)
        addFull('note-text', a.note, 8)
        addFull('id', a.addressedBy?.sessionId, 6)
      }
    }
  }
  return out
}

const FREE_TEXT_FIXED = new Set(['v', 'r', 'round', 'amp', 'lt', 'gt', 'quot'])

/** The positive check: shape of every field, every word of every free text. */
function positiveProblems(fixture, minted) {
  const problems = []
  const bad = (kind) => problems.push(kind)
  const mintedSet = new Set(minted)
  const allowedKeys = (obj, keys, kind) => {
    for (const k of Object.keys(obj ?? {})) if (!keys.includes(k)) bad(`${kind}-field-not-on-the-allowlist`)
  }
  const text = (s, kind) => {
    if (typeof s !== 'string') return bad(`${kind}-not-text`)
    for (const w of wordsIn(s)) if (!mintedSet.has(w) && !FREE_TEXT_FIXED.has(w)) bad(`${kind}-word-not-minted`)
  }
  const isoOk = (s, kind) => (typeof s === 'string' && ISO_RE.test(s) && Number.isFinite(Date.parse(s)) ? undefined : bad(`${kind}-not-a-time`))
  const idOk = (s, re, kind) => (typeof s === 'string' && re.test(s) ? undefined : bad(`${kind}-not-in-the-store-shape`))
  const enumOk = (s, list, kind) => (list.includes(s) ? undefined : bad(`${kind}-not-an-allowed-value`))
  const stampOk = (s, kind) => {
    allowedKeys(s, ['sessionId', 'sessionLabel', 'account', 'at'], kind)
    idOk(s.sessionId, SESSION_ID_RE, `${kind}-session-id`)
    isoOk(s.at, kind)
    if (s.sessionLabel !== undefined && !/^Config [A-Z]{1,2}$/.test(s.sessionLabel)) bad(`${kind}-config-label`)
    if (s.account !== undefined && !/^Account [A-Z]{1,2}$/.test(s.account)) bad(`${kind}-account-label`)
  }
  const verdictOk = (v, kind) => {
    allowedKeys(v, ['state', 'by', 'at', 'note'], kind)
    enumOk(v.state, VERDICT_STATES, kind)
    enumOk(v.by, VERDICT_BY, kind)
    isoOk(v.at, kind)
    if (v.note !== undefined) text(v.note, `${kind}-note`)
  }
  allowedKeys(fixture, ['schema', 'asOf', 'words', 'canvases'], 'fixture')
  if (!Array.isArray(fixture.words) || fixture.words.some((w) => typeof w !== 'string' || !/^[a-z]+$/.test(w))) bad('word-list')
  isoOk(fixture.asOf, 'as-of')
  for (const e of fixture.canvases ?? []) {
    allowedKeys(e, ['id', 'canvas', 'reviews'], 'entry')
    idOk(e.id, CANVAS_ID_RE, 'canvas-id')
    const c = e.canvas ?? {}
    allowedKeys(c, CANVAS_KEYS, 'canvas')
    idOk(c.canvasId, CANVAS_ID_RE, 'canvas-id')
    if (c.canvasId !== e.id) bad('canvas-id-mismatch')
    idOk(c.sessionId, SESSION_ID_RE, 'session-id')
    isoOk(c.createdAt, 'canvas')
    if (c.cwd !== undefined) {
      if (!/^C:\\work\\[A-Za-z]+\\?$/.test(c.cwd)) bad('project-path')
      else text(c.cwd.split('\\')[2], 'project-path')
    }
    if (c.title !== undefined) text(c.title, 'title')
    if (c.configId !== undefined) idOk(c.configId, CONFIG_ID_RE, 'config-id')
    if (c.createdBy) stampOk(c.createdBy, 'created-by')
    if (c.completed) {
      allowedKeys(c.completed, ['at', 'by'], 'completed')
      isoOk(c.completed.at, 'completed')
      enumOk(c.completed.by, ['user', 'agent'], 'completed')
    }
    if (c.awaitingReview) {
      allowedKeys(c.awaitingReview, ['versionId', 'at'], 'awaiting')
      idOk(c.awaitingReview.versionId, VERSION_ID_RE, 'awaiting')
      isoOk(c.awaitingReview.at, 'awaiting')
    }
    for (const v of c.versions ?? []) {
      allowedKeys(v, VERSION_KEYS, 'version')
      idOk(v.id, VERSION_ID_RE, 'version-id')
      enumOk(v.mode, MODES, 'version-mode')
      isoOk(v.createdAt, 'version')
      if (v.source?.mode === 'uat') {
        allowedKeys(v.source, ['mode', 'distRoot', 'entry', 'buildLabel'], 'source')
        if (!/^C:\\dist\\[A-Za-z]+$/.test(v.source.distRoot)) bad('dist-root')
        else text(v.source.distRoot.split('\\')[2], 'dist-root')
        if (v.source.buildLabel !== undefined) text(v.source.buildLabel, 'build-label')
      } else if (v.source?.mode === 'design') allowedKeys(v.source, ['mode', 'entry'], 'source')
      else bad('source-mode')
      if (v.source?.entry !== 'index.html') bad('source-entry')
      if (v.verdict) verdictOk(v.verdict, 'verdict')
      for (const p of v.priorVerdicts ?? []) verdictOk(p, 'prior-verdict')
      if (v.packName !== undefined) text(v.packName, 'pack-name')
      if (v.renderedBy) stampOk(v.renderedBy, 'rendered-by')
    }
    if (e.reviews) {
      const f = e.reviews
      allowedKeys(f, REVIEW_FILE_KEYS, 'review-file')
      if (f.canvasId !== e.id) bad('review-canvas-id')
      if (f.sessionId !== c.sessionId) bad('review-session-id')
      for (const r of f.reviews ?? []) {
        allowedKeys(r, REVIEW_KEYS, 'review')
        idOk(r.id, REVIEW_ID_RE, 'review-id')
        idOk(r.versionId, VERSION_ID_RE, 'review-version')
        enumOk(r.status, REVIEW_STATUSES, 'review-status')
        isoOk(r.createdAt, 'review')
        if (r.submittedAt !== undefined) isoOk(r.submittedAt, 'review')
        if (r.decision !== undefined) enumOk(r.decision, DECISIONS, 'review-decision')
        if (r.settled) {
          allowedKeys(r.settled, ['at', 'by', 'versionId', 'reviewId'], 'settled')
          isoOk(r.settled.at, 'settled')
          enumOk(r.settled.by, SETTLED_BY, 'settled')
        }
        if (r.canvas?.canvasId !== e.id || r.canvas?.sessionId !== c.sessionId) bad('review-handle')
      }
      for (const a of f.annotations ?? []) {
        allowedKeys(a, NOTE_KEYS, 'note')
        idOk(a.id, NOTE_ID_RE, 'note-id')
        idOk(a.reviewId, REVIEW_ID_RE, 'note-review')
        idOk(a.versionId, VERSION_ID_RE, 'note-version')
        enumOk(a.state, NOTE_STATES, 'note-state')
        text(a.note, 'note')
        if (a.addressedBy) idOk(a.addressedBy.sessionId, SESSION_ID_RE, 'note-session-id')
      }
    }
  }
  return problems
}

/** The positive check alone, on a fixture file: the problems it finds, as kinds.
 *  A reader of the committed file can run it with no source at hand. */
export function positiveCheck(fixture) {
  return positiveProblems(fixture, Array.isArray(fixture.words) ? fixture.words : [])
}

/** Every free-text string of an output: the fields that carry words the owner wrote. */
function freeTextOf(fixture) {
  const out = [...(fixture.words ?? [])]
  const add = (s) => {
    if (typeof s === 'string') out.push(s)
  }
  for (const e of fixture.canvases ?? []) {
    const c = e.canvas ?? {}
    add(c.title)
    add(c.cwd)
    add(c.createdBy?.sessionLabel)
    add(c.createdBy?.account)
    for (const v of c.versions ?? []) {
      add(v.packName)
      add(v.source?.distRoot)
      add(v.source?.buildLabel)
      add(v.verdict?.note)
      for (const p of v.priorVerdicts ?? []) add(p.note)
      add(v.renderedBy?.sessionLabel)
      add(v.renderedBy?.account)
    }
    for (const a of e.reviews?.annotations ?? []) add(a.note)
  }
  return out
}

/**
 * Both checks on an anonymised result against the source it came from.
 * `{ ok, problems: [{ check, kind, count }] }`. A problem names the kind of
 * leak and how many, never the value. The negative check reads the free-text
 * fields for words and names, and the whole output for ids; keys and enum values
 * (approved, plan) are not the owner's words and are the positive check's.
 */
export function leakCheck(source, result) {
  const originals = originalsOf(source)
  const free = freeTextOf(result.fixture)
  const freeText = free.join('\n')
  const freeWords = new Set(wordsIn(freeText))
  const lowerAll = JSON.stringify(result.fixture).toLowerCase()
  const counts = new Map()
  const add = (check, kind) => counts.set(`${check}:${kind}`, (counts.get(`${check}:${kind}`) ?? 0) + 1)
  for (const [kind, values] of Object.entries(originals)) {
    for (const value of values) {
      const hit = kind === 'id' ? lowerAll.includes(value) : /^[\p{L}]+$/u.test(value) ? freeWords.has(value) : boundary(value).test(freeText)
      if (hit) add('negative', kind)
    }
  }
  for (const kind of positiveProblems(result.fixture, result.minted)) add('positive', kind)
  const problems = [...counts.entries()].map(([k, count]) => {
    const [check, ...rest] = k.split(':')
    return { check, kind: rest.join(':'), count }
  })
  return { ok: problems.length === 0, problems }
}

// ── The command ─────────────────────────────────────────────────────────────

const summarise = (fixture) => ({
  canvases: fixture.canvases.length,
  versions: fixture.canvases.reduce((n, e) => n + e.canvas.versions.length, 0),
  completed: fixture.canvases.filter((e) => e.canvas.completed).length,
  rounds: fixture.canvases.reduce((n, e) => n + (e.reviews?.reviews.length ?? 0), 0),
  notes: fixture.canvases.reduce((n, e) => n + (e.reviews?.annotations.length ?? 0), 0),
  words: fixture.words.length,
})

/** Anonymise a copy into one fixture file. `{ code, report, wrote }`; code 2 is a
 *  refusal and writes nothing. `seam` may change the output before the checks
 *  (tests use it to prove each kind of leak is refused). */
export function runAnonymise({ from, asOf, out, repoRoot = defaultRepoRoot(), random = defaultRandom, seam } = {}) {
  try {
    if (!from || !asOf || !out) throw new Refusal('missing-arguments')
    const target = assertSafeOut(out, repoRoot)
    const raw = readStoreCopy(from, { repoRoot })
    const view = asOfView(raw, asOf)
    const anon = anonymiseStore(clone(view.store), { asOf, random })
    if (seam) seam(anon.fixture)
    const check = leakCheck(view.store, anon)
    const failed = (name) => check.problems.some((p) => p.check === name)
    const report = {
      source: { canvases: raw.canvases.length, unreadable: raw.unreadable },
      cuts: view.cuts,
      dropped: anon.dropped,
      fixture: summarise(anon.fixture),
      checks: { negative: failed('negative') ? 'failed' : 'passed', positive: failed('positive') ? 'failed' : 'passed' },
      problems: check.problems,
      residuals: view.residuals,
    }
    if (!check.ok) return { code: 2, report, wrote: false }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, `${JSON.stringify(anon.fixture, null, 1)}\n`)
    return { code: 0, report, wrote: true }
  } catch (err) {
    if (err instanceof Refusal) return { code: 2, report: { refused: err.reason }, wrote: false }
    return { code: 1, report: { error: 'unexpected' }, wrote: false }
  }
}

function defaultRandom() {
  return crypto.randomInt(0, 2 ** 30) / 2 ** 30
}

const USAGE = 'usage: canvas-store-tools.mjs anonymise --from <copy of the store> --as-of <ISO time> --out tests/fixtures/canvas-library/<name>.json'

/** The command line. Returns the exit code; prints numbers and kinds only. */
export function main(argv, env = {}) {
  const [command, ...rest] = argv
  if (command !== 'anonymise') {
    console.error(USAGE)
    return 2
  }
  const flags = {}
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i]
    if (!['--from', '--as-of', '--out'].includes(key) || rest[i + 1] === undefined) {
      console.error(USAGE)
      return 2
    }
    flags[key] = rest[i + 1]
  }
  const result = runAnonymise({ from: flags['--from'], asOf: flags['--as-of'], out: flags['--out'], repoRoot: env.repoRoot, random: env.random })
  console.log(JSON.stringify(result.report))
  if (result.code === 2 && !result.wrote) console.error('refused: nothing was written')
  return result.code
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
