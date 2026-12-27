// sentinel-model-article.ts — read the LIVE list of Claude models (#385, #844).
//
// Why this exists: `resources/model-registry.json` and the list shipped beside
// it agree at cut time (the release gate refuses a cut while a listed model is
// missing from the registry), so on a released build "Anthropic lists a model
// the app does not offer" can only be seen by reading what it lists now.
//
// The source is the "Model status" table of the model deprecations page, read
// in its plain-text form: every current and recently retired model by its API
// id, with its state. docs/versioning.md says how it was chosen and how the
// shipped list is copied from it.
//
// An answer that does not read as that table (offline, moved to another host,
// over the size limit, the table gone or reshaped, fewer than
// MIN_PLAUSIBLE_IDS models in it) is "could not be read": null, said in the log
// and on Sentinel's own Models line, never "nothing new".
import { logInfo } from '../debug-logger'
import { readPublicText, type PublicTextFetch } from '../public-text-read'
import { MIN_PLAUSIBLE_IDS } from './sentinel-models'
import { REQUEST_NAME } from '../../shared/app-name'

export const MODEL_ARTICLE_URL = 'https://platform.claude.com/docs/en/about-claude/model-deprecations.md'
/** The most bytes read of the page (it is about 15 KB). */
export const MODEL_ARTICLE_MAX_BYTES = 256 * 1024

/**
 * A parse this thin means the page changed, not that Anthropic dropped models.
 * Defined beside the model check (O8: it also decides when a live read may
 * close a notice), and re-exported here, where the read uses it.
 */
export { MIN_PLAUSIBLE_IDS }

/** Families Anthropic offers only to organisations it has verified (the models
 *  overview page says limited availability): a user cannot just pick one, so
 *  they are not part of the list copy and Sentinel says nothing about them.
 *  The app offers one only to an account that is served it
 *  (resources/model-registry-where-served.json). */
export const NOT_OFFERED_FAMILIES: ReadonlySet<string> = new Set(['mythos'])

/** A table cell that is a model's API id and nothing else: a family, then
 *  version numbers (a dated id's date is the last of them). A platform's own
 *  form (`anthropic.claude-...`), a preview name, a link and running text are
 *  not one. */
const MODEL_ID_CELL_RE = /^claude-([a-z]+)(?:-\d+)+$/

const STATES = ['active', 'legacy', 'deprecated', 'retired'] as const
export type ModelState = (typeof STATES)[number]
export interface ListedModel { id: string; state: ModelState }

/** A table line's cells, or null for a line that is not one. */
function cells(line: string): string[] | null {
  const t = line.trim()
  if (!t.startsWith('|')) return null
  return t.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
}

/** The rule under a table's heading row (`| :---- | :---- |`). */
const isRule = (line: string): boolean => cells(line)?.every((c) => /^:?-+:?$/.test(c)) === true

/**
 * The rows of the page's model status table: the first table headed "API model
 * name" then "Current state". A row whose first cell is not an id, or whose
 * state is none of the page's own words, is left out. None of it: the page is
 * not the shape this reads.
 */
export function parseModelStatusTable(markdown: string): ListedModel[] {
  const lines = markdown.split(/\r?\n/)
  const head = lines.findIndex((l) => {
    const c = cells(l)
    return c !== null && c[0].toLowerCase() === 'api model name' && c[1]?.toLowerCase() === 'current state'
  })
  if (head < 0 || !isRule(lines[head + 1] ?? '')) return []
  const out: ListedModel[] = []
  const seen = new Set<string>()
  for (let i = head + 2; i < lines.length; i++) {
    const row = cells(lines[i])
    if (row === null) break
    const id = row[0].replace(/^`(.*)`$/, '$1')
    const state = STATES.find((s) => s === row[1]?.toLowerCase())
    if (!state || !MODEL_ID_CELL_RE.test(id) || seen.has(id)) continue
    seen.add(id)
    out.push({ id, state })
  }
  return out
}

/** The table's models of the families the app offers. */
export function offeredModels(markdown: string): ListedModel[] {
  return parseModelStatusTable(markdown).filter((m) => !NOT_OFFERED_FAMILIES.has(MODEL_ID_CELL_RE.exec(m.id)![1]))
}

/** The ids a live read offers as current: the active models. A deprecated or
 *  retired one is old, not news. */
export function parseArticleModelIds(markdown: string): string[] {
  return offeredModels(markdown).filter((m) => m.state === 'active').map((m) => m.id)
}

/**
 * The model ids the page lists as current right now, or null when it could not
 * be read. Never throws. The read carries nothing about the user.
 */
export async function fetchArticleModelIds(
  timeoutMs = 10000,
  fetchImpl: PublicTextFetch = (url, init) => fetch(url, init),
): Promise<string[] | null> {
  const got = await readPublicText(fetchImpl, MODEL_ARTICLE_URL, {
    withinPath: '/docs/',
    outsideReason: 'redirected out of the documentation',
    maxBytes: MODEL_ARTICLE_MAX_BYTES,
    timeoutMs,
    headers: { accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1', 'user-agent': `${REQUEST_NAME}-sentinel` },
  })
  if (!got.ok) {
    logInfo(`[sentinel] the model list page could not be read: ${got.reason}; the list shipped with this build is used`)
    return null
  }
  const ids = parseArticleModelIds(got.text)
  if (ids.length < MIN_PLAUSIBLE_IDS) {
    logInfo(`[sentinel] the model list page could not be read: ${ids.length} model ids in its status table; the list shipped with this build is used`)
    return null
  }
  return ids
}
