// The no-sentence check (planning #565, owner 2026-12-08: "Fluff UX is
// creeping into the new functionality"): a surface says a state and one to
// three words of action, never a sentence. This finds every run of words a
// DOM surface draws that reads as one: more than MAX_WORDS words once the
// data in it is taken out (a name, an email, a machine's name, a number, a
// date), or a full stop at its end.
//
// A run is an element's own text (its direct text nodes, joined), so a
// figure split over spans ("36", "%", " used") is read in its pieces. Not
// read: an element marked `data-reason` and everything in it (a reason
// line, which is data: the words main or the system gave), what is hidden
// (aria-hidden, the hidden attribute), svg, and attributes (a title is a
// tooltip, never drawn as text).
//
// PURE: a DOM in, the runs that fail out.

/** The most words a run may have once its data is out. */
export const MAX_WORDS = 4

/** Data every surface draws that is never a word of its own: an amount of
 *  money ("US$37.60"), numbers with their units ("36%", "22h", "4 min",
 *  "3:12"), month and day names, am/pm, and the separators. */
export const DEFAULT_DATA: readonly RegExp[] = [
  /[A-Z]{0,3}[$€£¥]\s?[\d.,]+/g,
  /~?\d[\d.,:]*\s?(%|h|m|d|s|min|mins|hours?|days?|x)?(?![a-z])/gi,
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/gi,
  /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/gi,
  /\b(am|pm)\b/gi,
  /[·•|/()]/g,
]

export interface SentenceRun {
  /** The run as drawn. */
  text: string
  /** Its words once the data is out. */
  words: number
  /** Why it reads as a sentence. */
  why: 'words' | 'full stop'
  /** The nearest data-testid, to say where it is. */
  at: string | null
}

function hidden(el: Element): boolean {
  return el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden') || (el as HTMLElement).style?.display === 'none'
}

function ownText(el: Element): string {
  let t = ''
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) t += n.textContent ?? ''
  return t.replace(/\s+/g, ' ').trim()
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The words of `text` once every data string and pattern is out. */
export function wordsOf(text: string, data: readonly (string | RegExp)[] = []): string[] {
  let t = text
  const strings = data.filter((d): d is string => typeof d === 'string' && d.trim().length > 0).sort((a, b) => b.length - a.length)
  for (const d of strings) t = t.replace(new RegExp(escape(d), 'gi'), ' ')
  for (const d of [...data.filter((d): d is RegExp => d instanceof RegExp), ...DEFAULT_DATA]) t = t.replace(new RegExp(d.source, d.flags.includes('g') ? d.flags : `${d.flags}g`), ' ')
  return t.split(/\s+/).filter((w) => /\p{L}/u.test(w))
}

/** Every run in `root` that reads as a sentence. `data`: the strings (and
 *  patterns) the surface draws as data: account names, emails, machine
 *  names. */
export function sentencesIn(root: Element, data: readonly (string | RegExp)[] = []): SentenceRun[] {
  const out: SentenceRun[] = []
  const walk = (el: Element) => {
    if (el.hasAttribute('data-reason') || hidden(el) || el.tagName.toLowerCase() === 'svg') return
    const text = ownText(el)
    if (text) {
      const words = wordsOf(text, data).length
      const stop = /[^.]\.$/.test(text) && !/(\.\.\.|…)$/.test(text)
      if (words > MAX_WORDS || stop) out.push({ text, words, why: words > MAX_WORDS ? 'words' : 'full stop', at: el.closest('[data-testid]')?.getAttribute('data-testid') ?? null })
    }
    for (const c of Array.from(el.children)) walk(c)
  }
  walk(root)
  return out
}
