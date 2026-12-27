/**
 * [host] What a walk of the Feature Guide may say and point at (src/shared/guide/walks, its shape in types.ts): the
 * rules of a step, and every part named by a feature map id or by a file of the app and something that file draws.
 * Used by tests/unit/architecture/guide-walks.test.ts (the rules, on every push) and tests/unit/scripts/walk-files.test.ts.
 */
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { GUIDE_PAGE_NAMES, GUIDE_POPOVERS, GUIDE_SETTINGS_TABS, STILL_TO_COME, STEP_RULES, type GuideName, type GuideOpens, type PartRef, type Walk, type WalkAct } from '../../src/shared/guide'

export const REPO = resolve(__dirname, '..', '..')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'lib', 'map.cjs'))
export type MapElementRef = { id: string; anchor: { testid?: string }; files: string[] }
export const { loadMap, mapIdOf } = req('./map.cjs') as {
  loadMap: () => Map<string, MapElementRef>
  mapIdOf: (byId: Map<string, MapElementRef>, ref: PartRef) => string | null
}
export const CONTENT = createRequire(join(REPO, 'scripts', 'readme-shots', 'stage', 'content.js'))('./content.js') as { SESSIONS: { label: string }[] }
export const MAP = loadMap()

/** Names a title may spell with a capital after its first word. */
const NAMES = new Set([
  'Accounts', 'Agent', 'Ask', 'Browser', 'Canvas', 'Channel', 'Claude', 'Code', 'Codex', 'Conductor', 'Config', 'Excalidraw', 'Freeze', 'GitHub',
  'Insights', 'Machines', 'Memory', 'More', 'New', 'Orchestration', 'Restart', 'Saved', 'Sentinel', 'Services', 'Settings', 'Snap', 'Tokenomics',
  'Transcripts', 'Update',
])

const ACTS: Record<string, (a: WalkAct) => boolean> = {
  press: (a) => !!a.target,
  'right-press': (a) => !!a.target,
  rest: (a) => !!a.target,
  type: (a) => !!a.target && !!a.text,
  key: (a) => !!a.key,
  wait: () => true,
  drag: (a) => !!a.target && !!a.to,
  scroll: (a) => !!a.target && Array.isArray(a.by) && a.by.length === 2,
  restart: () => true,
}

/** Is `id` written in the file, either whole or by a template (`menu-${x}`)
 *  that has at least four characters of its own. */
export function drawn(source: string, id: string): boolean {
  if (source.includes(id)) return true
  for (const m of source.matchAll(/`([^`\n]*\$\{[^`\n]*)`/g)) {
    const parts = m[1].split(/\$\{[^}]*\}/)
    if (parts.join('').length < 4) continue
    if (new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`).test(id)) return true
  }
  return false
}

/** What is wrong with a part, or nothing. */
export function faults(t: PartRef): string[] {
  const out: string[] = []
  // A terminal's line and a part of the page in the canvas are not the app's own code.
  if (t.through !== undefined && t.terminal === undefined) return ['a block is a terminal line through another']
  if (t.terminal !== undefined) return out
  if (t.frame !== undefined) return t.uxid ? out : ['a part of a page needs its own id']
  if (t.session !== undefined && !CONTENT.SESSIONS.some((s) => s.label === t.session) && !t.file) out.push(`no sample session is called ${t.session}`)
  if (t.map !== undefined) {
    if (!MAP.has(t.map)) out.push(`${t.map} is not on the feature map`)
    return out
  }
  const found = (['testid', 'uxid', 'tour', 'label', 'button', 'section', 'sketch'] as const).filter((k) => t[k] !== undefined)
  if (!found.length && t.session === undefined) return [`nothing finds it: ${JSON.stringify(t)}`]
  if (!t.file) return found.length ? [`${JSON.stringify(t)} names no file`] : out
  if (!existsSync(join(REPO, t.file))) return [`no file ${t.file}`]
  const source = readFileSync(join(REPO, t.file), 'utf8')
  // A section's id is a short word any file holds: it is drawn where the file gives it to its frame.
  // The drawing tool's parts are its library's: drawn where the file holds the tool.
  const draws = (k: string) => (k === 'section' ? source.includes('SectionFrame') && source.includes(`id="${t.section}"`) : k === 'sketch' ? source.includes('<Excalidraw') : drawn(source, String(t[k])))
  for (const k of found) if (!draws(k)) out.push(`${t.file} draws no ${k} ${t[k]}`)
  if (!found.length && !source.includes('data-session-id')) out.push(`${t.file} draws no session card`)
  return out
}

/** What is wrong with the name of where a button goes, or nothing. */
export function opensFaults(opens: GuideOpens): string[] {
  const held: [name: string | undefined, of: readonly string[], what: string][] = [
    ['page' in opens ? opens.page : undefined, GUIDE_PAGE_NAMES, 'page'],
    ['settings' in opens ? opens.settings : undefined, GUIDE_SETTINGS_TABS, 'tab of Settings'],
    ['popover' in opens ? opens.popover : undefined, GUIDE_POPOVERS, 'small window'],
  ]
  return held.filter(([name, of]) => name !== undefined && !of.includes(name)).map(([name, , what]) => `no ${what} is called ${name}`)
}

/** Every part a walk names, with where it names it. */
export function parts(walk: Walk): [string, PartRef][] {
  const out: [string, PartRef][] = []
  const act = (where: string, a: WalkAct) => {
    if (a.target) out.push([where, a.target])
    if (a.to) out.push([`${where} to`, a.to])
    // Words of a session's web page and Snap's page are not parts of the app's code.
    for (const e of ([] as object[]).concat(a.expect ?? [])) if (!('web' in e) && !('snap' in e)) out.push([`${where} expects`, ('gone' in e ? (e as { gone: PartRef }).gone : e) as PartRef])
  }
  for (const [i, a] of (walk.sample?.setup ?? []).entries()) act(`setup ${i + 1}`, a)
  walk.steps.forEach((s, i) => {
    s.acts.forEach((a) => act(`step ${i + 1}`, a))
    for (const t of s.shows ?? []) for (const p of [t, ...(t.with ?? [])]) out.push([`step ${i + 1} shows`, p])
    for (const t of s.varies ?? []) out.push([`step ${i + 1} varies`, t])
  })
  for (const [name, v] of Object.entries(walk.views ?? {})) for (const p of v.parts) if (p !== 'window') out.push([`view ${name}`, p])
  const opens = walk.button.opens
  if ('session' in opens && opens.session !== 'terminal') out.push(['button', opens.session])
  if ('sidebar' in opens) out.push(['button', opens.sidebar])
  return out
}

export const texts = (walk: Walk): [string, string][] => [
  ['name', walk.name], ['line', walk.line], ['button', walk.button.label],
  ...walk.steps.flatMap((s, i): [string, string][] => [[`step ${i + 1} title`, s.title], [`step ${i + 1} sentence`, s.says]]),
]

/** What a step, its walk or a view of it does that the rules of a step do not allow. `step` is the step's number
 *  from 1, where the fault is in one. */
export function stepFaults(key: GuideName, walk: Walk): { step?: number; what: string }[] {
  const out: { step?: number; what: string }[] = []
  const at = (what: string, step?: number) => out.push({ what, ...(step ? { step } : {}) })
  const n = walk.steps.length
  if (n > STEP_RULES.most || (!STILL_TO_COME.includes(key) && n < STEP_RULES.fewest)) at(`${n} steps, and a recorded walk has ${STEP_RULES.fewest} to ${STEP_RULES.most}`)
  const inside = new RegExp(`\\b(${STEP_RULES.wordsNotToUse.join('|')})\\b`, 'i')
  for (const [where, t] of texts(walk)) {
    if (/[\u2013\u2014]/.test(t)) at(`${where}: a long dash`)
    if (inside.test(t)) at(`${where}: a word of the inside of the app in "${t}"`)
  }
  for (const [where, t, step] of [['name', walk.name, undefined], ['button', walk.button.label, undefined], ...walk.steps.map((s, i) => [`title`, s.title, i + 1] as const)] as const) {
    if (!/^[A-Z]/.test(t)) at(`${where} "${t}" does not begin with a capital`, step)
    for (const word of t.split(/\s+/).slice(1)) {
      const bare = word.replace(/[^A-Za-z]/g, '')
      if (/^[A-Z]/.test(bare) && !NAMES.has(bare)) at(`${where} "${t}" is not in sentence case (${bare})`, step)
    }
  }
  const views = walk.views ?? {}
  walk.steps.forEach((s, i) => {
    if (s.says.length > STEP_RULES.sentence) at(`its text is ${s.says.length} characters, and at most ${STEP_RULES.sentence} are allowed`, i + 1)
    if (!/\.$/.test(s.says)) at('its text does not end with a full stop', i + 1)
    if (!s.view.length) at('it has no view', i + 1)
    for (const name of [...s.view, ...(s.shows ?? []).flatMap((t) => (t.view ? [t.view] : []))]) if (!views[name]) at(`no view is called ${name}`, i + 1)
    if (s.rest !== undefined && s.rest !== 'after') at(`its rest is ${s.rest}`, i + 1)
    // A pointer on a tab shows the tab's close cross, which covers part of its name.
    for (const a of s.acts) if (a.do === 'rest' && a.target?.map?.startsWith('tab-strip.session-tab.') && !a.leave) at('a pointer rests on a part of a tab and does not leave before the picture at rest', i + 1)
  })
  for (const [name, v] of Object.entries(views)) {
    if (!v.parts.length) at(`view ${name}: no parts`)
    const max = v.max ?? 1.25
    const min = v.min ?? 0.6
    if (!(max > 0 && max <= 1.25 && min >= 0 && min <= max)) at(`view ${name}: ${min} to ${max}`)
    if ((v.pad ?? 0) < 0) at(`view ${name}: pad ${v.pad}`)
  }
  for (const [step, acts] of [[undefined, walk.sample?.setup ?? []] as const, ...walk.steps.map((s, i) => [i + 1, s.acts] as const)]) {
    for (const a of acts) {
      if (!ACTS[a.do]?.(a)) at(`an act the recorder cannot do: ${JSON.stringify(a)}`, step)
      if (a.tells !== undefined && a.do !== 'rest') at(`only a resting pointer tells: ${JSON.stringify(a)}`, step)
    }
  }
  return out
}
