// Every tip is true, says one thing and is short (2.1.3-beta.43, TIPS43).
//
// The tips had grown into pages: bullet lists, double dashes, names the screens no longer use, and a button whose
// label named a page it did not open. This holds what a tip is, for every variant of every tip:
//  - its body is at most three sentences in one paragraph, with at most one bold word group, and its short text is
//    short enough for the card (under 60 characters);
//  - no long dash, no double dash used as one, no exclamation mark, and no word that says the app is faster;
//  - it names nothing the screens no longer name;
//  - a button with nowhere to go says Got it;
//  - the tip on the network says every row of the table in PRIVACY.md.
//
// Whether a tip is TRUE cannot be read from its words; that was checked tip by tip when this was written.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TIPS_LIBRARY, type TipContent } from '../../../src/renderer/tips-library'
import { CODEX_ANALYSIS_QUIET_FROM } from '../../../src/main/providers/codex/cli-runner'

/** Tips whose words are a list on purpose, or are left to a later change; each with its reason. */
const SHAPE_EXEMPT: Record<string, string> = {
  'tip.agent-sessions-helper': 'says what a session in the session helper does through a crash, a freeze and a loss; a shorter text would say less than the code does',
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

/** Sentences: what a full stop or question mark ends, before any space or at the end. */
const sentences = (body: string): number =>
  body.replace(/`[^`]*`/g, 'x').split(/[.?](?=\s|$)/).filter((s) => s.trim() !== '').length

/** The words of a title that keep their capital after its first word: names of pages, products and controls. */
const NAMES = new Set(['AI', 'Ask', 'Claude', 'Code', 'Codex', 'Conductor', 'GitHub', 'Guide', 'MEMORY.md', 'Mac', 'Machines', 'Plan', 'PowerShell', 'Snap', 'Statuses', 'Tokenomics', 'Watchdog', 'Windows'])

describe('every tip says one thing, shortly', () => {
  it('the walk sees the whole library', () => {
    expect(TIPS_LIBRARY.length).toBeGreaterThan(100)
    expect(new Set(TIPS_LIBRARY.map((t) => t.id)).size).toBe(TIPS_LIBRARY.length)
    for (const id of Object.keys(SHAPE_EXEMPT)) expect(TIPS_LIBRARY.some((t) => t.id === id), `exempt but gone: ${id}`).toBe(true)
  })

  it('the sentence count sees a sentence that starts with a quote, a digit or a small letter', () => {
    expect(sentences('One. "Two". 3 three. Four?\nfive.')).toBe(5)
  })

  it('a title is in sentence style: after its first word only a name starts with a capital', () => {
    const bad = said.flatMap((s) =>
      s.content.title
        .split(/\s+/)
        .slice(1)
        .map((w) => w.replace(/'s$|[,?:;']+$/g, ''))
        .filter((w) => /^[A-Z]/.test(w) && !NAMES.has(w))
        .map((w) => `${s.id} ${s.variant}: ${w}`),
    )
    expect(bad).toEqual([])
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

// Where a button leads is checked in tests/unit/renderer/tips-shown-and-pruning.test.ts.
describe('a tip button says what it does', () => {
  it('a button that goes nowhere only closes the card, and says so', () => {
    const bad = said
      .filter((s) => s.content.actionLabel !== undefined && s.content.actionTarget === undefined && s.content.actionLabel !== 'Got it')
      .map((s) => `${s.id} ${s.variant}: ${s.content.actionLabel}`)
    expect(bad).toEqual([])
  })
})

// ── The network tip against PRIVACY.md's table of requests ───────────────────

/** Each row of the table, found by words of its Why column, and the line or lines of the tip that say it. */
const TABLE_ROWS: ReadonlyArray<[why: string, lines: string[]]> = [
  ['your Claude usage allowance', ['Rate limits', 'Idle account check']],
  ['a machine you added is asked for', ['Usage on your machines']],
  ["Anthropic's public service-status page", ['Service status']],
  ["OpenAI's public service-status page", ['Service status']],
  ['Checks for app updates', ['Update check']],
  ["Codex's newest published version", ["Codex's newest version"]],
  ['public model-pricing table', ['Model pricing']],
  ["the app's own list of models", ['Model list']],
  ['Sentinel (off by default)', ['Sentinel']],
  ["Ask Conductor's answer in place", ['Ask Conductor']],
  ["Codex's own usage check", ['Codex usage check']],
  ["Codex's own model list", ['Codex usage check']],
  ['claude.ai sign-in', ['claude.ai']],
  ['Checks the machine', ['Your machines']],
  ['chatgpt.com sign-in', ['chatgpt.com sign-in']],
]

/** A host the table names that the tip says in words instead: the words, and why. */
const HOSTS_SAID_OTHERWISE: Record<string, { words: string; reason: string }> = {
  'sdmntprsouthcentralus.oaiusercontent.com': {
    words: "OpenAI's content storage",
    reason: 'one long storage address that only some Codex versions reach; PRIVACY.md names it',
  },
}

/** A line of the tip with no row, and why it has none. */
const LINES_WITHOUT_A_ROW: Record<string, string> = {
  'MCP server': 'it only listens on this computer: the table lists what the app asks for, and PRIVACY.md says this under it',
}

describe('the network tip says every row of the table in PRIVACY.md', () => {
  const privacy = readFileSync(join(__dirname, '../../../PRIVACY.md'), 'utf8')
  const table = privacy.split('## Every network request the app makes')[1].split(/\n## /)[0]
  const rows = table
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .slice(2)
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.transparency.network-activity')!.variants.primary.body!
  const lines = new Map(
    tip.split('\n').flatMap((l) => {
      const name = /^• \*\*([^*]+)\*\*/.exec(l)?.[1]
      return name === undefined ? [] : [[name, l] as [string, string]]
    }),
  )
  const names = (text: string, host: string): boolean =>
    new RegExp(`(?<![\\w.-])${host.replace(/\./g, '\\.')}(?![\\w-]|\\.[a-z])`).test(text)

  it('the table and the lines of the tip were read', () => {
    expect(rows.length).toBeGreaterThanOrEqual(13)
    expect(lines.size).toBeGreaterThanOrEqual(12)
  })

  it('each row has its line, and each host it names is said there', () => {
    const bad: string[] = []
    for (const [to, why] of rows) {
      const found = TABLE_ROWS.filter(([words]) => why.includes(words))
      if (found.length !== 1) {
        bad.push(`${to}: ${found.length} entries for this row`)
        continue
      }
      const said = found[0][1].map((name) => lines.get(name))
      if (said.some((l) => l === undefined)) {
        bad.push(`${to}: the tip has no line ${found[0][1].join(' and ')}`)
        continue
      }
      const text = said.join('\n')
      for (const [, host] of to.matchAll(/`([a-z0-9-]+(?:\.[a-z0-9-]+)+)`/g)) {
        const otherwise = HOSTS_SAID_OTHERWISE[host]
        if (!names(text, host) && !(otherwise && text.includes(otherwise.words))) bad.push(`${host}: not in ${found[0][1].join(' or ')}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('each entry of the list above still has its row, and each line of the tip a row or a reason', () => {
    for (const [words] of TABLE_ROWS) expect(rows.filter(([, why]) => why.includes(words)).length, words).toBe(1)
    const rowLines = new Set(TABLE_ROWS.flatMap(([, l]) => l))
    expect([...lines.keys()].filter((l) => !rowLines.has(l) && !(l in LINES_WITHOUT_A_ROW))).toEqual([])
  })
})

// ── PRIVACY.md and a question answered in place (2.1.3-beta.45) ─────────

describe('PRIVACY.md names a question answered in place wherever it says what runs and what is sent', () => {
  const flat = readFileSync(join(__dirname, '../../../PRIVACY.md'), 'utf8').replace(/\s+/g, ' ')

  it('among the runs on an account before which your AGENTS.md is copied into it', () => {
    expect(flat).toContain("(a session, a code review, Sentinel's analysis, a question Ask Conductor answers in place or an Insights report) the app also copies your `AGENTS.md`")
    expect(flat).toContain("it is never used for a code review, Sentinel's analysis or a question Ask Conductor answers in place")
  })

  it('in its row: what is sent, what each program adds, and that no conversation is kept', () => {
    expect(flat).toContain("It is sent your question, the paragraphs of the app's guide picked for it, the app's version, your system and which assistants are on.")
    expect(flat).toContain("The program may add a short note of its own, such as the empty folder it runs in, and Codex also sends the `AGENTS.md` in its account's folder")
    expect(flat).toContain('keeps no conversation of it')
  })

  // Below the release the app can leave it out from (cli-runner.ts), the list of skills goes along: both runs' rows say so.
  it('in its row, and in Sentinel\'s, the list of skills a Codex before that release also sends', () => {
    const rows = readFileSync(join(__dirname, '../../../PRIVACY.md'), 'utf8').split('\n').filter((l) => l.startsWith('|'))
    const sentence = `Before Codex ${CODEX_ANALYSIS_QUIET_FROM} the request also carries the list of the account folder's skills with where they are kept.`
    for (const words of ["Ask Conductor's answer in place", 'Sentinel (off by default)']) {
      expect(rows.filter((r) => r.includes(words) && r.includes(sentence)), words).toHaveLength(1)
    }
  })

  it('in the closing paragraph on what the list carries', () => {
    expect(flat).toContain('apart from the question you type to Ask Conductor')
  })
})

// ── What the review of the tips put right ───────────────────────────────

describe('a tip says no less than the code does', () => {
  const body = (id: string): string => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body!

  it('the two tips about your Claude settings name the one thing that is taken out', () => {
    for (const id of ['tip.transparency.statusline-injection', 'tip.transparency.vision-mcp']) {
      expect(body(id), id).toContain('Your own Claude settings are not changed, apart from taking out an entry an older version of the app left there.')
    }
  })

  it('the transcripts tip says the app keeps their text, and what Delete all keeps', () => {
    const b = body('tip.transparency.session-logs')
    expect(b).toContain('a searchable copy')
    expect(b).toContain('never uploaded')
    expect(b).toContain("removes the app's copy")
    expect(b).toContain('a running session')
    expect(b).toContain('leaves your conversations')
  })

  it('the Tokenomics tip names figures the page has', () => {
    expect(body('tip.tokenomics')).toContain('cost in the last 7 days, the last 30 days and in all.')
  })

  it('the Watchdog tip says both assistants, on a machine too', () => {
    expect(body('tip.session-watchdog')).toContain('It works for Claude Code and Codex, on a machine you added too.')
  })

  it('the network tip says the second time a machine is pinged', () => {
    expect(body('tip.transparency.network-activity')).toContain("when this computer's network changes while it is out")
  })
})
