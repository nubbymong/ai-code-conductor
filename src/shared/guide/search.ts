// The one way of finding (2.1.3-beta.45, GUIDE45): the words the Feature
// Guide's field and the guide text Ask Conductor sends compare, and the step a
// typed question opens. Words that say nothing by themselves are left out. A
// feature stays only when its name, its line or its steps hold every word that
// is left; where no feature holds them all, those that hold the most of them
// stay, and never fewer than half. Among those, a word that many steps share
// weighs little, a word written whole counts for more than one that only starts
// another, and a step is taken only when it holds at least half of what was
// asked.
//
// Only the walks and these word rules, so it compiles for the main process and
// the renderer alike.
import { GUIDE_NAMES, GUIDE_WALKS, guideRowName } from '.'
import type { GuideName } from './types'

/** The most distinct words of a question that are looked for. */
const WORDS_MAX = 24

/** Words that say nothing by themselves. */
export const SMALL: ReadonlySet<string> = new Set((
  'a an and are can do does did how i in is it its me my of on or the this that to what when where which who why with you your mean means ' +
  'show see get use change set make choose pick open press find tell about for from at be if so there here will would should could want ' +
  'one new put into up out not no yes have has had was were am being been as by their them they we our us he she his her any some than then ' +
  'just only too very also app conductor much many way another happen something anything'
).split(' '))

/** Words a person says for a word the guide uses. A Map: a question's word such
 *  as constructor must not find a property every object carries. */
export const ALSO: ReadonlyMap<string, readonly string[]> = new Map([
  ['computer', ['machine']],
  ['machine', ['computer']],
  ['quit', ['close']],
  ['closing', ['quit', 'close']],
  ['old', ['past']],
  ['past', ['old']],
  ['conversation', ['transcript']],
  ['picture', ['image', 'screenshot']],
  ['image', ['picture']],
  ['draw', ['sketch', 'excalidraw']],
  ['sketch', ['draw', 'excalidraw']],
  ['limit', ['usage']],
  ['full', ['filled', 'context']],
  ['logging', ['log']],
])

/** One word as it is compared: a plural and its singular are one word. */
export function stem(word: string): string {
  if (word === 'colors') return 'colour'
  if (word === 'color') return 'colour'
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word
}

/** The words of a piece of text as they stand, without its signs. */
const split = (text: string): string[] => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean)

/** All the words of a piece of text, as they are compared. */
export function wordsOf(text: string): string[] {
  return split(text).map(stem)
}

/** The words of a question that say something, each once, in order. */
export function askTokens(question: string): string[] {
  const out: string[] = []
  for (const raw of split(question)) {
    if (SMALL.has(raw)) continue
    const word = stem(raw)
    if (!SMALL.has(word) && !out.includes(word)) out.push(word)
  }
  return out.slice(0, WORDS_MAX)
}

/** A word of a question, and the words that say the same. */
export const formsOf = (word: string): string[] => [word, ...(ALSO.get(word) ?? [])]

/** Whether a set of words holds the word: itself, or one that starts the other
 *  when both are longer than three letters (run and running). */
export function holds(set: ReadonlySet<string>, word: string): boolean {
  if (set.has(word)) return true
  if (word.length <= 3) return false
  for (const other of set) if (other.length > 3 && (other.startsWith(word) || word.startsWith(other))) return true
  return false
}

export const holdsAny = (set: ReadonlySet<string>, forms: readonly string[]): boolean => forms.some((f) => holds(set, f))

export interface GuideHit {
  name: GuideName
  /** The step that answers, or null for a feature that is kept while no step of it does. */
  step: number | null
  score: number
}

interface Entry {
  name: GuideName
  step: number
  /** The feature's name, then the step's title, its own words and its sentence. */
  feature: ReadonlySet<string>
  title: ReadonlySet<string>
  keys: ReadonlySet<string>
  says: ReadonlySet<string>
}

const set = (...text: (string | undefined)[]): ReadonlySet<string> => new Set(wordsOf(text.filter(Boolean).join(' ')))

let entries: Entry[] | null = null
/** All each feature says: its name, its line, its words and its steps. */
let whole: ReadonlyMap<GuideName, ReadonlySet<string>> | null = null

function index(): { steps: Entry[]; features: ReadonlyMap<GuideName, ReadonlySet<string>> } {
  entries ??= GUIDE_NAMES.flatMap((name): Entry[] => {
    const walk = GUIDE_WALKS[name]
    const feature = set(walk.name)
    return walk.steps.map((s, i) => ({ name, step: i, feature, title: set(s.title), keys: set(s.words), says: set(s.says) }))
  })
  whole ??= new Map(GUIDE_NAMES.map((name) => {
    const walk = GUIDE_WALKS[name]
    return [name, set(walk.name, walk.line, walk.words, ...walk.steps.flatMap((s) => [s.title, s.says, s.words]))]
  }))
  return { steps: entries, features: whole }
}

/** How much a set of words holds one of a question: whole, only as the start of another, or not at all. */
const much = (words: ReadonlySet<string>, forms: readonly string[]): number =>
  (forms.some((f) => words.has(f)) ? 1 : holdsAny(words, forms) ? 0.6 : 0)

/** The features and steps that answer what is typed, best first; null where nothing is typed. */
export function guideFind(query: string): GuideHit[] | null {
  if (!query.trim()) return null
  const tokens = askTokens(query)
  if (tokens.length === 0) return []
  const { steps: all, features } = index()
  const forms = tokens.map(formsOf)
  const seen = forms.map((f) => Math.max(1, all.filter((e) => holdsAny(e.title, f) || holdsAny(e.keys, f) || holdsAny(e.says, f)).length))
  // The features that hold every word asked about, or where none does, those
  // that hold the most of them, never fewer than half: the rest are not answers.
  const held = [...features].map(([name, words]) => [name, forms.filter((f) => holdsAny(words, f)).length] as const)
  const most = Math.max(...held.map(([, n]) => n))
  const fits = new Set(most * 2 < tokens.length ? [] : held.filter(([, n]) => n === most).map(([name]) => name))
  const out: (GuideHit & { places: number })[] = []
  for (const e of all) {
    if (!fits.has(e.name)) continue
    // A name that holds all of the question counts for more than one that holds a part.
    const wholeName = forms.every((f) => holdsAny(e.feature, f))
    const first = e.step === 0
    let score = 0
    let got = 0
    let own = 0
    let places = 0
    forms.forEach((f, j) => {
      const [title, keys, says] = [holdsAny(e.title, f), holdsAny(e.keys, f), holdsAny(e.says, f)]
      const here = Math.max(3 * much(e.title, f), 2.6 * much(e.keys, f), 1.3 * much(e.says, f))
      const named = holdsAny(e.feature, f) ? 1 : 0
      if (here || named) got++
      if (here) own++
      places += Number(title) + Number(keys) + Number(says)
      const inName = wholeName ? (first ? 1.2 : 0.4) : first ? 1.2 / Math.sqrt(seen[j]) : 0
      score += here / Math.sqrt(seen[j]) + named * inName
    })
    // A step answers only when the words are its own; a feature's name alone opens its first.
    if (score > 0 && got * 2 >= tokens.length && (own > 0 || first)) out.push({ name: e.name, step: e.step, score, places })
  }
  // A feature that is kept with no step that answers is still found, after those that have one.
  const found = new Set(out.map((h) => h.name))
  for (const name of fits) if (!found.has(name)) out.push({ name, step: null, score: 0.001, places: 0 })
  // Of two that score the same, the one that says it in more places, then the earlier step.
  out.sort((a, b) => b.score - a.score || b.places - a.places || (a.step ?? 0) - (b.step ?? 0))
  return out.map(({ name, step, score }) => ({ name, step, score }))
}

// The list at the left while the field holds words. guideFind above is what Enter
// goes by (Ask Conductor shares only its word rules), and it takes a short word
// only whole and weighs every word a guide says. A row shows only its name, and a
// name may be half written.

/** The guides whose row name starts with all that is typed, or holds a word starting with each typed word. A word that
 *  says nothing by itself counts in a name only where the name starts with it. */
function byName(typed: readonly string[]): GuideName[] {
  if (!typed.length) return []
  return GUIDE_NAMES.filter((name) => {
    const row = split(guideRowName(name))
    return row.join(' ').startsWith(typed.join(' ')) || typed.every((t) => row.some((w, i) => (!i || !SMALL.has(w)) && w.startsWith(t)))
  })
}

/** Whether a row's own name or line shows the word: itself, or a longer one that starts with it. */
function shows(words: ReadonlySet<string>, word: string): boolean {
  if (words.has(word)) return true
  return word.length > 3 && [...words].some((other) => other.startsWith(word))
}

/** The guides the list shows for what is typed; null where the list stays as it was, with its topics. While no word typed
 *  has four letters they are found by their row names, then by guideFind. With a longer word guideFind's guides are
 *  listed, less those whose name and line show no word typed, where some do; its best answer, which Enter opens, stays. */
export function guideListed(query: string): ReadonlySet<GuideName> | null {
  const hits = guideFind(query)
  if (!hits) return null
  const tokens = askTokens(query)
  if (!tokens.some((t) => t.length > 3)) {
    const named = byName(split(query))
    if (named.length) return new Set(named)
    if (!hits.length) return null
  }
  const best = [...new Set(hits.map((h) => h.name))]
  const typed = tokens.flatMap(formsOf)
  const shown = best.filter((name) => {
    const words = set(GUIDE_WALKS[name].name, GUIDE_WALKS[name].line)
    return typed.some((word) => shows(words, word))
  })
  return new Set(shown.length ? best.filter((name, i) => i === 0 || shown.includes(name)) : best)
}
