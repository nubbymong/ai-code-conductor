// Every tip is true, says one thing and is short (2.1.3-beta.43, TIPS43).
//
// The tips had grown into pages: bullet lists, double dashes, names the screens no longer use, and a button whose
// label named a page it did not open. This holds what a tip is, for every variant of every tip:
//  - its body is at most three sentences in one paragraph, with at most one bold word group, and its short text is
//    short enough for the card (under 60 characters);
//  - no long dash, no double dash used as one, no exclamation mark, and no word that says the app is faster;
//  - it names nothing the screens no longer name;
//  - a button leads to a place that exists, and a button that says Open has one.
//
// Whether a tip is TRUE cannot be read from its words; that was checked tip by tip when this was written.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TIPS_LIBRARY, type TipContent } from '../../../src/renderer/tips-library'

/** Tips whose words are a list on purpose, or are left to a later change; each with its reason. */
const SHAPE_EXEMPT: Record<string, string> = {
  'tip.agent-sessions-helper': 'its two Settings switches are rewritten, with their own tips, in the next beta',
  'tip.remote-sessions-helper': 'as above, for the machines side of the same work',
  'tip.transparency.resources-folder': 'says what the app keeps on disk; a shorter text would say less than the code does',
  'tip.transparency.network-activity': 'says what the app sends; a shorter text would say less than the code does',
}

/** Names the screens had once, or never had, each with what they say now. Case matters. */
const GONE: ReadonlyArray<[string, string]> = [
  ['Remote Resumable', 'Left running'],
  ['Classic terminal copy', 'Select and right-click to copy, instead of the assistant taking the mouse'],
  ['PTY integrity', 'gone from Services'],
  ['Freezes today', 'This week'],
  ['Send to all sessions', 'Broadcast'],
  ['Switch Account', 'Switch account'],
  ['AI usage meter', 'AI credits usage'],
  ['Session logging', 'Transcripts'],
  ['Logs page', 'Transcripts'],
  ['called Logs', 'Transcripts'],
  ['Opus 4.8', 'no model version is named'],
]

const SPEED = /\b(?:faster|fastest|lighter|lightest|quicker|quickest|instantly)\b/i

interface Said { id: string; variant: string; content: TipContent }

const said: Said[] = TIPS_LIBRARY.flatMap((t) =>
  Object.entries(t.variants).map(([variant, content]) => ({ id: t.id, variant, content: content as TipContent })),
)

const TEXT_FIELDS = ['shortText', 'title', 'body', 'bodyMac', 'bodyWin', 'actionLabel', 'focusHint', 'focusHintMac', 'focusHintWin'] as const
const BODY_FIELDS = ['body', 'bodyMac', 'bodyWin'] as const

const fields = (s: Said): Array<[string, string]> =>
  TEXT_FIELDS.flatMap((f) => (typeof s.content[f] === 'string' ? [[`${s.id} ${s.variant} ${f}`, s.content[f] as string] as [string, string]] : []))

/** Sentences: a full stop or question mark at the end, or before a space and the start of the next one. */
const sentences = (body: string): number =>
  body.replace(/`[^`]*`/g, 'x').split(/[.?](?=\s+[A-Z*~(]|\s*$)/).filter((s) => s.trim() !== '').length

describe('every tip says one thing, shortly', () => {
  it('the walk sees the whole library', () => {
    expect(TIPS_LIBRARY.length).toBeGreaterThan(100)
    expect(new Set(TIPS_LIBRARY.map((t) => t.id)).size).toBe(TIPS_LIBRARY.length)
    for (const id of Object.keys(SHAPE_EXEMPT)) expect(TIPS_LIBRARY.some((t) => t.id === id), `exempt but gone: ${id}`).toBe(true)
  })

  it('a body is one paragraph of at most three sentences, with at most one bold word group', () => {
    const bad: string[] = []
    for (const s of said) {
      if (s.id in SHAPE_EXEMPT) continue
      for (const f of BODY_FIELDS) {
        const body = s.content[f]
        if (body === undefined) continue
        const at = `${s.id} ${s.variant} ${f}`
        if (body.includes('\n')) bad.push(`${at}: more than one paragraph`)
        if (sentences(body) > 3) bad.push(`${at}: ${sentences(body)} sentences`)
        const bold = body.match(/\*\*[^*]+\*\*/g)?.length ?? 0
        if (bold > 1) bad.push(`${at}: ${bold} bold groups`)
      }
    }
    expect(bad).toEqual([])
  })

  it('a short text fits the card', () => {
    expect(said.filter((s) => s.content.shortText.length >= 60).map((s) => `${s.id}: ${s.content.shortText.length}`)).toEqual([])
  })

  it('has no long dash, no double dash used as one, no exclamation mark and no word for speed', () => {
    const bad: string[] = []
    for (const s of said) {
      for (const [at, text] of fields(s)) {
        if (/[–—]/.test(text)) bad.push(`${at}: long dash`)
        if (/(^|\s)--(\s|$)/.test(text)) bad.push(`${at}: double dash`)
        if (text.includes('!')) bad.push(`${at}: exclamation mark`)
        if (!(s.id in SHAPE_EXEMPT) && SPEED.test(text)) bad.push(`${at}: a word for speed`)
      }
    }
    expect(bad).toEqual([])
  })

  it('names nothing the screens no longer name', () => {
    const bad: string[] = []
    for (const s of said) {
      for (const [at, text] of fields(s)) {
        for (const [gone, now] of GONE) if (text.includes(gone)) bad.push(`${at}: "${gone}" (${now})`)
      }
    }
    expect(bad).toEqual([])
  })
})

describe('every button of a tip leads somewhere', () => {
  // The views come from the type itself. 'cloud-agents' is retired: a saved
  // page of it is dropped, so a tip must not send anyone there.
  const source = readFileSync(join(__dirname, '../../../src/renderer/types/views.ts'), 'utf8')
  const views = [...source.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).filter((v) => v !== 'cloud-agents')

  it('the views were read', () => {
    expect(views).toContain('settings')
    expect(views).toContain('machines')
  })

  it('every button target is a page that exists, or Ask Conductor', () => {
    const bad = said
      .filter((s) => s.content.actionTarget !== undefined && s.content.actionTarget !== 'ask-conductor' && !views.includes(s.content.actionTarget))
      .map((s) => `${s.id} ${s.variant}: ${s.content.actionTarget}`)
    expect(bad).toEqual([])
  })

  it('a button that goes nowhere only closes the card, and says so', () => {
    const bad = said
      .filter((s) => s.content.actionLabel !== undefined && s.content.actionTarget === undefined && s.content.actionLabel !== 'Got it')
      .map((s) => `${s.id} ${s.variant}: ${s.content.actionLabel}`)
    expect(bad).toEqual([])
  })

  it('a button that says Open goes somewhere', () => {
    const bad = said
      .filter((s) => /^Open\b/.test(s.content.actionLabel ?? '') && s.content.actionTarget === undefined)
      .map((s) => `${s.id} ${s.variant}: ${s.content.actionLabel}`)
    expect(bad).toEqual([])
  })
})
