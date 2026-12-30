// What the app knows about itself is read by people and answers Ask Conductor, so it says what this
// version does: no past version, nothing that is gone, and short enough to stay true (GUIDE45 PR 2).
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { GUIDE_WALKS } from '../../../src/shared/guide'
import { TIPS_LIBRARY, resolveBody } from '../../../src/renderer/tips-library'

const topics = APP_KNOWLEDGE_SECTIONS
const topic = (id: string): { title: string; body: string } => {
  const found = topics.find((s) => s.id === id)
  if (!found) throw new Error(`no topic ${id}`)
  return found
}
const paragraphs = (id: string): string[] => topic(id).body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length

// Only these two topics may name a test build or say "since": what a fault or an update did before.
const MAY_NAME_A_BUILD = new Set(['known-issues', 'updates'])
const A_BUILD = /\d+\.\d+\.\d+-(?:beta|rc)\.\d+|\b(?:beta|rc)[ .]\d+|\bsince\b/i
// Words the screen or the log itself writes, and the usage lane's own sentences: they keep their
// "since".
const WRITTEN = /No reading since reset|No answer since|Errors since the last report|\bsince:|10 minutes have passed since its last reading|or none since its reset|since a limit can start again early/g

// Each word with the change that took the thing away. A sentence that holds one says the app has
// something it does not have.
// tmux is not on this list: a tab an older version left running still says Under tmux on screen.
const GONE: ReadonlyArray<{ word: RegExp; change: string }> = [
  { word: /\bguided tour\b|\bthe tour\b|\btake the tour\b/i, change: 'the Feature Guide replaced the tour' },
  { word: /\bthe Reference\b/, change: 'the Feature Guide replaced the Reference and its search' },
  { word: /\bhelper switch(?:es)?\b|\bturn the (?:session )?helper (?:on|off)\b|\bwith the session helper (?:on|off)\b|\bwith the helper (?:on|off)\b/i, change: 'every terminal is held, with no switch' },
  { word: /\busual SSH path\b/i, change: 'every SSH tab goes through the session helper' },
  { word: /\bPTY\b/, change: 'not a word of the screen' },
]

// The guide walks' words are the walks' lane's: they are read here too.
function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out)
  return out
}
const tipWords = (): string[] => {
  const out: string[] = []
  for (const tip of TIPS_LIBRARY) {
    for (const platform of ['win32', 'darwin', 'linux']) out.push(resolveBody(tip as never, platform))
    stringsOf(tip, out)
  }
  return out
}

describe('no topic but the known issues and the updates names a test build or says since', () => {
  for (const s of topics) {
    if (MAY_NAME_A_BUILD.has(s.id)) continue
    it(s.id, () => {
      const hit = paragraphs(s.id).map((p) => A_BUILD.exec(p.replace(WRITTEN, ''))).find(Boolean)
      expect(hit?.input.slice(Math.max(0, (hit?.index ?? 0) - 60), (hit?.index ?? 0) + 60)).toBeUndefined()
    })
  }
  it('no topic writes a number of the version that is being built', () => {
    // No topic writes the number of the version being built (2.2.0, or the 2.1.3 it was to be), nor
    // "from this version on", which is untrue in every later version.
    const hits = topics.filter((s) => /\b2\.1\.3\b(?!-beta)|(?<![\d.])2\.2(?!\d)|\bfrom this version on\b/i.test(s.body)).map((s) => s.id)
    expect(hits).toEqual([])
  })
})

describe('nothing that is gone is named', () => {
  for (const { word, change } of GONE) {
    it(`${word.source} (${change})`, () => {
      const hits: string[] = []
      for (const s of topics) if (word.test(s.body)) hits.push(`topic ${s.id}`)
      for (const [name, walk] of Object.entries(GUIDE_WALKS)) if (stringsOf(walk).some((t) => word.test(t))) hits.push(`guide ${name}`)
      for (const t of tipWords()) if (word.test(t)) hits.push(`tip: ${t.slice(0, 60)}`)
      expect([...new Set(hits)]).toEqual([])
    })
  }
})

// Bounds, not targets: a topic may get shorter, and growing one past its bound is a choice to make here.
// accounts and services took sentences that were known issues before (a refusal's own words, the dashes).
const AT_MOST: Readonly<Record<string, number>> = {
  overview: 1000,
  sessions: 47000,
  'remote-sessions': 21000,
  accounts: 31200,
  'settings-scope': 8300,
  'session-watchdog': 4000,
  services: 14200,
  github: 2000,
  statusline: 9300,
  tools: 3600,
  providers: 15500,
  'model-list': 1700,
  codex: 27000,
  'code-review': 7200,
  pages: 13900,
  machines: 22000,
  'ask-conductor': 4800,
  draw: 4000,
  'canvas-review-model': 4600,
  sentinel: 7500,
  privacy: 8600,
  shortcuts: 14400,
  troubleshooting: 11400,
  'known-issues': 30000,
  'first-run': 7000,
  updates: 5000,
  names: 2000,
}

describe('the lengths are bounds', () => {
  it('every topic has a bound and no bound is for a topic that is gone', () => {
    expect(Object.keys(AT_MOST).sort()).toEqual(topics.map((s) => s.id).sort())
  })
  for (const s of topics) {
    it(s.id, () => {
      expect(s.body.length).toBeLessThanOrEqual(AT_MOST[s.id] ?? 0)
    })
  }
})

// Word for word the Codex usage lane's, so its change and this one meet on the same words. They are
// longer than the rule allows; shorten them once both are in.
const FROM_THE_USAGE_LANE = [
  "An idle account's card on the Accounts page can lag use made outside this app",
  'This release is tested with Codex up to version',
  'A Codex usage figure moves only when Codex reports one.',
  "If Codex cannot check a closed account's allowance",
]

describe('a known issue says what happens and what to do, briefly', () => {
  it('there are at most 80', () => {
    expect(paragraphs('known-issues').length).toBeLessThanOrEqual(80)
  })
  it('each is at most 60 words, but the ones another lane words', () => {
    const long = paragraphs('known-issues')
      .filter((p) => !FROM_THE_USAGE_LANE.some((o) => p.startsWith(o)) && words(p) > 60)
      .map((p) => `${words(p)} words: ${p.slice(0, 50)}`)
    expect(long).toEqual([])
  })
  // A way out is an action the reader can take, worded as one: at the start of a sentence or a clause,
  // after "then" or "or", or after "until you" and "you can". An entry with none is named here.
  const VERBS = 'add|allow|answer|ask|check|choose|close|copy|edit|end|finish|free|give|install|keep|load|look|make|move|open|pick|point|press|put|quit|reach|reconnect|remove|restart|run|save|select|set|sign|start|stop|switch|take|tick|try|turn|type|update|use|wait|write|forward|delete|leave|trust|shift\\+right-click|right-click'
  const WAY_OUT = new RegExp(`(?:(?:^|[.;:]\\s+)(?:then\\s+)?(?:(?:if|on|when|after|before|for|with|to|in|without)\\b[^.;:]*?,\\s+)?|,\\s+(?:and|or|then|so)\\s+|\\b(?:until you|you can|or)\\s+)(?:${VERBS})\\b`, 'i')
  // The Codex usage lane's words: its way out is the last sentence, Refresh reads that account now.
  const NO_WAY_OUT = ['A Codex usage figure moves only when Codex reports one.']
  // The first sentence says what happens, so a way out is read from the sentences after it: a word of
  // the fault ("until that command or turn ends") is no action. These say theirs in the first one.
  const WAY_OUT_IN_FIRST = [
    'On Windows, give a Claude config its folder',
    'If you ran a test build, a session it left running',
    'Setting a machine up after an update',
    'With a screen reader or the keyboard',
  ]
  const sentences = (p: string) => p.split(/(?<=[.!?])\s+/)
  const saidLater = (p: string) => sentences(p).slice(1).some((s) => WAY_OUT.test(s))
  it('each says what to do, but the ones named', () => {
    const none = paragraphs('known-issues')
      .filter((p) => ![...NO_WAY_OUT, ...WAY_OUT_IN_FIRST].some((o) => p.startsWith(o)) && !saidLater(p))
      .map((p) => p.slice(0, 80))
    expect(none).toEqual([])
  })
  it('each one named for its first sentence says it there, and in no later one', () => {
    for (const o of WAY_OUT_IN_FIRST) {
      const found = paragraphs('known-issues').filter((p) => p.startsWith(o))
      expect(found, o).toHaveLength(1)
      expect(WAY_OUT.test(sentences(found[0])[0]), o).toBe(true)
      expect(saidLater(found[0]), o).toBe(false)
    }
  })
  it('the setup token entry says what is not tried and the way back to a sign-in on the machine', () => {
    const p = paragraphs('known-issues').find((x) => x.startsWith('Setup token'))
    expect(p).toMatch(/not tried in every login shell/)
    expect(p).toMatch(/press Delete on the Setup token row and use Sign in on the machine/)
  })
  it('each of the other lane\'s openings still begins one paragraph', () => {
    for (const o of FROM_THE_USAGE_LANE) {
      expect(paragraphs('known-issues').filter((p) => p.startsWith(o)), o).toHaveLength(1)
    }
  })
})

// A sentence that sends a person to Known issues names an entry that is there: Ask Conductor answers
// from these paragraphs, so a pointer to an entry that is gone promises an answer that is not there.
// Each row: the topic, words of the sentence that points, and how the entry it means begins.
const POINTERS: ReadonlyArray<readonly [string, string, string]> = [
  ['remote-sessions', 'Known issues (Codex on another machine)', 'Codex on another machine is a preview'],
  ['accounts', 'already another account here, see Known issues', 'A Codex account whose sign-in is already another account here'],
  ['settings-scope', 'see the known issues about project hooks', "A session may not get a project's own hooks"],
  ['codex', 'see Known issues, Codex on another machine', 'Codex on another machine is a preview'],
  ['codex', 'and Known issues, Codex on another machine', 'Codex on another machine is a preview'],
  ['codex', 'unless that sign-in is already another account here (see Known issues', 'A Codex account whose sign-in is already another account here'],
  ['codex', "Codex's own model and effort picker (see Known issues)", 'On a Codex older than 0.164.0'],
  ['machines', 'says Not held (see Known issues)', 'A tab can say Not held'],
  ['draw', 'says so (see Known issues', 'A paste or Snap may show no hint'],
  ['canvas-review-model', 'The known issues entry for canvas decisions', 'A canvas decision can arrive late'],
  ['shortcuts', 'says On the other machine; see Known issues', 'A localhost or 127.0.0.1 link'],
  ['troubleshooting', 'restart the app (see Known issues)', 'Turning Indexing on after the app started with it off'],
]
const sentencesOf = (id: string): string[] => paragraphs(id).flatMap((p) => p.split(/(?<=[.!?])\s+/))

describe('a sentence that points at Known issues has its entry', () => {
  for (const [id, words, opening] of POINTERS) {
    it(`${id}: ${words}`, () => {
      expect(sentencesOf(id).filter((s) => s.includes(words)), 'the sentence that points').toHaveLength(1)
      expect(paragraphs('known-issues').filter((p) => p.startsWith(opening)), 'the entry it means').toHaveLength(1)
    })
  }
  it('no other sentence points there', () => {
    const unlisted: string[] = []
    for (const s of topics) {
      if (s.id === 'known-issues') continue
      for (const sentence of sentencesOf(s.id)) {
        if (/known issues?/i.test(sentence) && !POINTERS.some(([id, words]) => id === s.id && sentence.includes(words))) unlisted.push(`${s.id}: ${sentence.slice(-120)}`)
      }
    }
    expect(unlisted).toEqual([])
  })
})

// A fact with a way out that left the known issues stands in its topic, held here by its words.
const FACTS: ReadonlyArray<readonly [string, string, RegExp]> = [
  // scripts-windows.ts, the account script: on a Windows machine the shared instruction files are copies.
  ['a Windows machine keeps copies of the instruction files', 'machines', /On a Windows machine CLAUDE\.md and AGENTS\.md are copies[^.]*each start[^.]*the machine's own file/],
  // Each was a known issue with a way out, and the code still does what it said.
  ['your own Codex hooks run in an added account from its config.toml', 'codex', /Hooks of your own run in an added account only from its own config\.toml/],
  ['an API key in the environment is not used by Codex sessions', 'codex', /API key set in your environment is not used/],
  ['a session on another machine sends the canvas the page itself', 'canvas-review-model', /sends the page itself, as HTML/],
  ['a new account folder on a machine may show the welcome screens', 'machines', /welcome screens/],
  ['the Transcripts list is built once after an update', 'pages', /Building list/],
  ['ending a held session ends every program it started', 'sessions', /ends every program it started/],
  // Codex may not take a prompt on a very busy computer: the sentence says what to do then.
  ['a prompt Codex does not take has a way out', 'sessions', /If it ends Not sent, look at Codex's prompt before you press again/],
  // The guide is a list of features shown in steps: it has no cards.
  ['the first run topic says how the Feature Guide shows a feature', 'first-run', /Feature Guide at its top shows each feature step by step/],
  // PRIVACY.md's outbound table: what the app reads by itself, beside what a connected service is sent.
  ['privacy names the price table', 'privacy', /a public price table, at most once a day/],
  ['privacy names the newest Codex version read', 'privacy', /the newest Codex version on GitHub while Codex is on/],
  ['privacy names what Sentinel reads', 'privacy', /while Sentinel is on, the public release notes of the assistants you use/],
]

describe('a fact that left the known issues stands in its topic', () => {
  for (const [what, id, words] of FACTS) {
    it(what, () => {
      expect(topic(id).body).toMatch(words)
    })
  }
})

describe('the three topics that were missing', () => {
  it('are there', () => {
    expect(topics.map((s) => s.id)).toEqual(expect.arrayContaining(['first-run', 'updates', 'names']))
  })
  it('the overview names both older names in one line', () => {
    const line = paragraphs('overview').find((p) => p.includes('Claude Command Center'))
    expect(line).toContain('AI Code Conductor')
  })
  it('the names topic says both older names', () => {
    expect(topic('names').body).toContain('Claude Command Center')
    expect(topic('names').body).toContain('AI Code Conductor')
  })
})
