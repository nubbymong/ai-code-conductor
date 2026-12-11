import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
import {
  routeFor,
  buildPayload,
  announcementKey,
  decide,
  parseRecord,
  withRecord,
  nextRecord,
  neutraliseMentions,
  summarizeNotes,
  cutClean,
  webhookTarget,
  compareReleaseTags,
  makeLatestFor,
  main,
  runCli,
  ENV,
  LIMITS,
  SUMMARY_MAX,
  DESCRIPTION_MAX,
  POST_ATTEMPTS,
  RECORD_HISTORY,
  REQUEST_TIMEOUT_MS,
  RUN_BUDGET_MS,
  STABLE_SECRET,
  BETA_SECRET,
} from '../../../scripts/release-discord-notify.mjs'
// The gate's tag order (a copy of the updater's), reached through the one
// function the gate exports that compares tags.
import { macosFloorForTag as gateFloorForTag } from '../../../scripts/release-gate.mjs'

/**
 * aicc_planning#575: release.yml announces a verified, published release on
 * Discord, on the webhook of its channel, once per tag and built commit.
 * Everything external is injected: GitHub and Discord are one fake fetch, and
 * nothing here touches the network. The workflow step is read as the workflow
 * carries it out (its `if` evaluated), not matched as text where avoidable.
 */

const ROOT = resolve(__dirname, '..', '..', '..')

// Fake values, none periodic, so a 12-character window of one is its own.
// The webhook addresses are put together at run time, so no line of this file
// reads as a webhook address to a secret scanner.
const STABLE_TOKEN = 'fake-stable-hook-for-tests-only-0123456789-abcdefghijklmnopqrstuvw'
const BETA_TOKEN = 'fake-beta-hook-for-tests-only-9876543210-zyxwvutsrqponmlkjihgfedc'
const HOOKS = ['https://discord.com', 'api', 'webhooks'].join('/')
const STABLE_URL = `${HOOKS}/111111111111111111/${STABLE_TOKEN}`
const BETA_URL = `${HOOKS}/222222222222222222/${BETA_TOKEN}`
const GH_TOKEN = 'fake-github-token-for-tests-only-5f3e9a1c7b'
const SECRETS = [STABLE_URL, BETA_URL, STABLE_TOKEN, BETA_TOKEN, GH_TOKEN]
const REPO = 'example-owner/example-repo'
const SHA_A = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)
const BETA_TAG = 'v2.1.3-beta.34'
const STABLE_TAG = 'v2.1.3'

const NOTES = [
  '### Warnings',
  '- Ctrl+1 to 9 now follow the sidebar order.',
  '- The old button is gone.',
  '',
  'Switch Account lists your accounts by their week. The sidebar is redrawn from one design.',
  '',
  '### Added',
  '- Switch account lists the accounts signed in on the machine.',
  '',
  '**Full changelog:** https://github.com/example-owner/example-repo/blob/v2.1.3-beta.34/CHANGELOG.md',
  '',
].join('\n')

type Rel = { id: number; tag_name: string; draft: boolean; prerelease: boolean; html_url: string; body: string; assets: { name: string }[] }
type Reply = { status: number; json?: unknown; headers?: Record<string, string> }
type Call = { method: string; url: string; body?: Record<string, unknown> }

function release(tag: string, over: Partial<Rel> = {}): Rel {
  return {
    id: tag === STABLE_TAG ? 7 : 8,
    tag_name: tag,
    draft: false,
    prerelease: tag !== STABLE_TAG,
    html_url: `https://github.com/${REPO}/releases/tag/${tag}`,
    body: `## AI Code Conductor ${tag}\n\nSHA-256 checksums are in CHECKSUMS.txt attached to this release.\n`,
    assets: [{ name: 'CHECKSUMS.txt' }, { name: 'AI-Code-Conductor-Setup.exe' }],
    ...over,
  }
}

const reply = ({ status, json, headers }: Reply): Response =>
  new Response(json === undefined || status === 204 ? null : JSON.stringify(json), { status, headers: { 'content-type': 'application/json', ...(headers ?? {}) } })

/** GitHub's release endpoints and Discord's webhook, as one fetch. */
function makeWorld(opts: { releases: Rel[]; latestId?: number | null; discord?: Array<Reply | Error>; patch?: Reply; githubThrows?: Error; tagsServeDrafts?: boolean; tagsAnswerAs?: string }) {
  const releases = opts.releases
  const discord = [...(opts.discord ?? [])]
  const calls: Call[] = []
  const discordReplies: Response[] = []
  const prefix = `https://api.github.com/repos/${REPO}/releases`
  const fetchImpl = async (input: unknown, init?: { method?: string; body?: unknown }): Promise<Response> => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, url, body })
    if (url.startsWith('https://discord.com/api/webhooks/')) {
      const next = discord.shift() ?? { status: 200, json: { id: '1' } }
      if (next instanceof Error) throw next
      const res = reply(next)
      discordReplies.push(res)
      return res
    }
    if (!url.startsWith(prefix)) throw new Error('unexpected request')
    if (opts.githubThrows) throw opts.githubThrows
    const rest = url.slice(prefix.length)
    let m: RegExpExecArray | null
    if (method === 'GET' && (m = /^\/tags\/(.+)$/.exec(rest))) {
      // The tags endpoint serves published releases only, as GitHub's does
      // (tagsServeDrafts and tagsAnswerAs play an API that broke its promises).
      const r = releases.find((x) => x.tag_name === decodeURIComponent(m![1]) && (opts.tagsServeDrafts || !x.draft))
      return r ? reply({ status: 200, json: { ...r, ...(opts.tagsAnswerAs ? { tag_name: opts.tagsAnswerAs } : {}) } }) : reply({ status: 404, json: { message: 'Not Found' } })
    }
    if (method === 'GET' && rest === '/latest') {
      const r = releases.find((x) => x.id === opts.latestId)
      return r ? reply({ status: 200, json: { ...r } }) : reply({ status: 404, json: { message: 'Not Found' } })
    }
    if ((m = /^\/(\d+)$/.exec(rest))) {
      const r = releases.find((x) => x.id === Number(m![1]))
      if (!r) return reply({ status: 404, json: { message: 'Not Found' } })
      if (method === 'GET') return reply({ status: 200, json: { ...r } })
      if (method === 'PATCH') {
        if (opts.patch) return reply(opts.patch)
        r.body = String(body!.body)
        return reply({ status: 200, json: { ...r } })
      }
    }
    throw new Error('unexpected request')
  }
  const isDiscord = (c: Call) => c.url.startsWith('https://discord.com/')
  return {
    fetchImpl,
    calls,
    releases,
    posts: () => calls.filter(isDiscord),
    patches: () => calls.filter((c) => c.method === 'PATCH'),
    /** The status of every Discord reply whose body was neither read nor let go. */
    unreleased: () => discordReplies.filter((res) => res.body !== null && !res.bodyUsed).map((res) => res.status),
  }
}

const env = (over: Record<string, string | undefined> = {}): Record<string, string | undefined> => ({
  RELEASE_CHANNEL: 'beta',
  RELEASE_DRY_RUN: 'false',
  RELEASE_PUBLISHED: 'true',
  RELEASE_TAG: BETA_TAG,
  RELEASE_COMMIT: SHA_A,
  RELEASE_NOTES_FILE: 'RELEASE_NOTES.md',
  GH_TOKEN,
  GITHUB_REPOSITORY: REPO,
  [STABLE_SECRET]: STABLE_URL,
  [BETA_SECRET]: BETA_URL,
  ...over,
})

async function run(e: Record<string, string | undefined>, w: ReturnType<typeof makeWorld>, notes = NOTES) {
  const lines: string[] = []
  const sleeps: number[] = []
  const code = await main({
    env: e,
    fetchImpl: w.fetchImpl,
    sleep: async (ms: number) => { sleeps.push(ms) },
    out: (l: string) => { lines.push(l) },
    readFile: (p: string) => { if (p === 'RELEASE_NOTES.md') return notes; throw new Error('no such file') },
  })
  return { code, lines, sleeps, text: lines.join('\n') }
}

const payloadOf = (c: Call) => c.body as { content: string; embeds: Array<{ title: string; url: string; description: string; footer: { text: string } }>; allowed_mentions: { parse: unknown[] } }
const warnings = (lines: string[]) => lines.filter((l) => l.startsWith('::warning'))
/** Every printed line but the masking commands, which the runner consumes and never shows. */
const shown = (lines: string[]) => lines.filter((l) => !l.startsWith('::add-mask::'))
/** A secret, or any 12 characters of a token in a row (a cut line must not leave part of one behind). */
const SECRET_PARTS = [...SECRETS, ...[STABLE_TOKEN, BETA_TOKEN, GH_TOKEN].flatMap((t) => Array.from({ length: t.length - 11 }, (_, i) => t.slice(i, i + 12)))]
const leaks = (lines: string[]) => shown(lines).filter((l) => SECRET_PARTS.some((s) => l.includes(s)))

describe('routeFor: the channel picks the webhook; a dev build, a dry run and an unpublished release get none', () => {
  it('routes stable to stable and beta to beta', () => {
    expect(routeFor('stable', false, true)).toBe('stable')
    expect(routeFor('beta', false, true)).toBe('beta')
  })

  it('answers null for dev, a dry run, an unpublished release, and anything not stated outright', () => {
    expect(routeFor('dev', false, true)).toBeNull()
    expect(routeFor('stable', true, true)).toBeNull()
    expect(routeFor('beta', true, true)).toBeNull()
    expect(routeFor('stable', false, false)).toBeNull()
    expect(routeFor('beta', false, false)).toBeNull()
    expect(routeFor('beta', undefined, true)).toBeNull()
    expect(routeFor('beta', false, undefined)).toBeNull()
    expect(routeFor('', false, true)).toBeNull()
    expect(routeFor('rc', false, true)).toBeNull()
  })
})

describe('main: each channel posts to its own webhook', () => {
  it('a stable release posts once to the stable webhook, never the beta one, and records it', async () => {
    const w = makeWorld({ releases: [release(STABLE_TAG)], latestId: 7 })
    const r = await run(env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }), w)
    expect(r.code).toBe(0)
    expect(warnings(r.lines)).toEqual([])
    expect(w.posts()).toHaveLength(1)
    expect(w.posts()[0].url).toBe(`${STABLE_URL}?wait=true`)
    expect(w.calls.some((c) => c.url.includes(BETA_TOKEN))).toBe(false)
    const p = payloadOf(w.posts()[0])
    expect(p.embeds[0].footer.text).toBe('Stable channel')
    expect(p.embeds[0].title).toBe('AI Code Conductor v2.1.3')
    expect(p.embeds[0].url).toBe(`https://github.com/${REPO}/releases/tag/${STABLE_TAG}`)
    expect(p.content).toContain(`<https://github.com/${REPO}/releases/tag/${STABLE_TAG}>`)
    expect(parseRecord(w.releases[0].body)).toEqual({ keys: [`${STABLE_TAG}@${SHA_A}`] })
    // The edit leaves "Latest" where it is: this release is the latest, so it says so.
    expect(w.patches()[0].body!.make_latest).toBe('true')
  })

  it('a beta release posts once to the beta webhook, never the stable one; a prerelease edit says nothing about Latest', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], latestId: null })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(warnings(r.lines)).toEqual([])
    expect(w.posts()).toHaveLength(1)
    expect(w.posts()[0].url).toBe(`${BETA_URL}?wait=true`)
    expect(w.calls.some((c) => c.url.includes(STABLE_TOKEN))).toBe(false)
    const p = payloadOf(w.posts()[0])
    expect(p.embeds[0].footer.text).toBe('Beta channel')
    expect(p.embeds[0].title).toBe('AI Code Conductor Beta v2.1.3-beta.34')
    expect(p.content).toMatch(/^AI Code Conductor Beta v2\.1\.3-beta\.34 is out\.\n</)
    expect('make_latest' in w.patches()[0].body!).toBe(false)
    expect(r.text).toContain('Announced v2.1.3-beta.34 on the beta Discord channel.')
  })

  it('an older stable release that is not the latest keeps it that way when its record is written', async () => {
    const newer = release('v2.1.4', { id: 9, prerelease: false })
    const w = makeWorld({ releases: [release(STABLE_TAG), newer], latestId: 9 })
    await run(env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }), w)
    expect(w.patches()[0].body!.make_latest).toBe('false')
  })

  it('a fresh stable release stays the latest when GitHub still answers the stable before it, or none', async () => {
    // Seconds after the publish, the latest read can lag: it may still name the
    // previous stable, or nothing. That must never take Latest off the release
    // just published.
    const previous = release('v2.1.2', { id: 6, prerelease: false })
    const lagging = makeWorld({ releases: [release(STABLE_TAG), previous], latestId: 6 })
    const r = await run(env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }), lagging)
    expect(warnings(r.lines)).toEqual([])
    expect(lagging.patches()).toHaveLength(1)
    expect(lagging.patches()[0].body!.make_latest).toBe('true')
    const none = makeWorld({ releases: [release(STABLE_TAG)], latestId: null })
    await run(env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }), none)
    expect(none.patches()).toHaveLength(1)
    expect(none.patches()[0].body!.make_latest).toBe('true')
  })

  it('makeLatestFor: false only when the latest is another release whose tag outranks this one', () => {
    const mine = { id: 7, tag_name: 'v2.1.3' }
    expect(makeLatestFor(mine, null)).toBe('true')
    expect(makeLatestFor(mine, { id: 7, tag_name: 'v2.1.3' })).toBe('true')
    expect(makeLatestFor(mine, { id: 6, tag_name: 'v2.1.2' })).toBe('true')
    expect(makeLatestFor(mine, { id: 5, tag_name: 'not-a-release' })).toBe('true')
    expect(makeLatestFor(mine, { id: 9, tag_name: 'v2.1.4' })).toBe('false')
    expect(makeLatestFor(mine, { id: 9, tag_name: 'v2.2.0' })).toBe('false')
  })

  it('orders tags as the release gate does, for every pair of a table', () => {
    // A bare -beta tag is only ever the second of a pair: the gate's floor
    // reads one as its final version as well, which is not ordering.
    const firsts = ['v2.1.2', 'v2.1.3-beta.1', 'v2.1.3-beta.34', 'v2.1.3-rc.1', 'v2.1.3-rc.12', 'v2.1.3', 'v2.1.10', 'v2.2.0-beta.2', 'v2.10.0', 'v3.0.0', 'not-a-tag']
    const seconds = [...firsts, 'v2.1.3-beta']
    // gate(a, b) is true exactly when the gate's compareReleaseTags(a, b) >= 0.
    const gate = (a: string, b: string) => gateFloorForTag(a, [{ fromTag: b, macosMajor: 1 }]) === 1
    for (const a of firsts) for (const b of seconds) expect(compareReleaseTags(a, b) >= 0, `${a} vs ${b}`).toBe(gate(a, b))
    expect([...firsts].sort(compareReleaseTags)).toEqual(['not-a-tag', 'v2.1.2', 'v2.1.3-beta.1', 'v2.1.3-beta.34', 'v2.1.3-rc.1', 'v2.1.3-rc.12', 'v2.1.3', 'v2.1.10', 'v2.2.0-beta.2', 'v2.10.0', 'v3.0.0'])
  })

  it('a dev build, a dry run and an unpublished release send nothing and exit 0', async () => {
    for (const over of [
      { RELEASE_CHANNEL: 'dev' },
      { RELEASE_DRY_RUN: 'true' },
      { RELEASE_DRY_RUN: undefined },
      { RELEASE_PUBLISHED: '' },
      { RELEASE_PUBLISHED: 'false', RELEASE_CHANNEL: 'stable' },
    ]) {
      const w = makeWorld({ releases: [release(BETA_TAG)] })
      const r = await run(env(over), w)
      expect(r.code, JSON.stringify(over)).toBe(0)
      expect(w.calls, JSON.stringify(over)).toEqual([])
    }
    const dev = await run(env({ RELEASE_CHANNEL: 'dev' }), makeWorld({ releases: [] }))
    expect(dev.lines).toContain('No Discord announcement: dev builds are not announced.')
    const dry = await run(env({ RELEASE_DRY_RUN: 'true' }), makeWorld({ releases: [] }))
    expect(dry.lines).toContain('No Discord announcement: this is a dry run.')
    const unpublished = await run(env({ RELEASE_PUBLISHED: '' }), makeWorld({ releases: [] }))
    expect(warnings(unpublished.lines)).toHaveLength(1)
    expect(unpublished.text).toContain('the release was not published')
  })

  it('a release GitHub does not serve as published (still a draft) sends nothing, after asking again, and exits 0', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG, { draft: true })] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toEqual([])
    expect(w.patches()).toEqual([])
    expect(w.calls.filter((c) => c.url.includes('/releases/tags/'))).toHaveLength(4)
    expect(warnings(r.lines)).toHaveLength(1)
    expect(r.text).toContain('not a published release')
  })

  it('a draft is not announced even if the API answers with it, nor a release under another tag', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG, { draft: true })], tagsServeDrafts: true })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toEqual([])
    expect(r.text).toContain('it is a draft')
    const other = makeWorld({ releases: [release(BETA_TAG)], tagsAnswerAs: 'v2.1.3-beta.33' })
    const wrong = await run(env(), other)
    expect(wrong.code).toBe(0)
    expect(other.posts()).toEqual([])
    expect(wrong.text).toContain('GitHub answered with v2.1.3-beta.33')
  })

  it('a published release with no files is not announced', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG, { assets: [] })] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toEqual([])
    expect(warnings(r.lines)).toHaveLength(1)
  })
})

describe('mentions are disabled', () => {
  const NASTY = 'Ping @everyone and @here, then <@123>, <@!456> and <@&789>.'
  const MENTION = /@(everyone|here)|<@[!&]?\d/i

  it('the payload parses no mention, and the text itself carries none', () => {
    const p = buildPayload({ version: '2.1.3-beta.34', channel: 'beta', summary: NASTY, url: 'https://github.com/x/y/releases/tag/v2.1.3-beta.34' })
    expect(p.allowed_mentions).toEqual({ parse: [] })
    for (const text of [p.content, p.embeds[0].title, p.embeds[0].description, p.embeds[0].footer.text]) expect(text).not.toMatch(MENTION)
    expect(p.embeds[0].description).toContain('everyone')
  })

  it('end to end: notes full of mentions post a message with allowed_mentions empty and no mention in it', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)] })
    await run(env(), w, `${NASTY}\n\n### Added\n- @here <@1> thing\n`)
    const p = payloadOf(w.posts()[0])
    expect(p.allowed_mentions).toEqual({ parse: [] })
    expect(JSON.stringify(p)).not.toMatch(MENTION)
  })

  it('neutralising is idempotent', () => {
    const once = neutraliseMentions(NASTY)
    expect(neutraliseMentions(once)).toBe(once)
  })

  it('the zero-width space it adds is written as an escape: the source holds no invisible character', () => {
    expect(neutraliseMentions('@here <@1>')).toBe('@\u200Bhere <@\u200B1>')
    const src = readFileSync(resolve(ROOT, 'scripts', 'release-discord-notify.mjs'), 'utf8')
    expect(src).not.toMatch(/[\u200B-\u200D\u2060\uFEFF]/)
    expect(src).toContain("const ZWSP = '\\u200B'")
  })
})

describe('the message fits Discord and the summary is short and cut cleanly', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} explains a change in plain words.`).join(' ')

  it('a long summary is cut to SUMMARY_MAX on a sentence end', () => {
    const s = summarizeNotes(long)
    expect(s.length).toBeLessThanOrEqual(SUMMARY_MAX)
    expect(s.endsWith('words.')).toBe(true)
  })

  it('one long sentence is cut on a word, with "..."', () => {
    const s = cutClean('word '.repeat(400), 100)
    expect(s.length).toBeLessThanOrEqual(100)
    expect(s).toMatch(/word\.\.\.$/)
  })

  it('every field is within Discord limits, even from an oversized summary', () => {
    const p = buildPayload({ version: '2.1.3', channel: 'stable', summary: long.repeat(20), url: 'https://github.com/x/y/releases/tag/v2.1.3', rolling: true })
    expect(p.content.length).toBeLessThanOrEqual(LIMITS.content)
    expect(p.embeds[0].title.length).toBeLessThanOrEqual(LIMITS.title)
    expect(p.embeds[0].description.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
    const e = p.embeds[0]
    expect(e.title.length + e.description.length + e.footer.text.length).toBeLessThanOrEqual(LIMITS.embedTotal)
  })

  it('reads the generated notes: the highlights paragraph, and a line naming the warnings', () => {
    expect(summarizeNotes(NOTES)).toBe('Switch Account lists your accounts by their week. The sidebar is redrawn from one design.\n\nThis release has 2 warnings: read them on the release page before you update.')
  })

  it('keeps a highlights paragraph that opens in bold or italics; a list, a quote or the changelog link is not one', () => {
    const bold = ['**Switch Account** lists your accounts by their week.', '', '### Added', '- One.', '', '**Full changelog:** https://example.invalid/CHANGELOG.md', ''].join('\n')
    expect(summarizeNotes(bold)).toBe('**Switch Account** lists your accounts by their week.')
    expect(summarizeNotes('*New:* the sidebar is redrawn.\n\n### Added\n- One.\n')).toBe('*New:* the sidebar is redrawn.')
    expect(summarizeNotes('> a quote\n\n* a list item\n\n**Full changelog:** https://example.invalid\n\n### Added\n- One.\n')).toBe('One.')
  })

  it('falls back to the first change bullets, and to nothing for empty notes', () => {
    expect(summarizeNotes('### Added\n- One.\n- Two.\n\n### Fixed\n- Three.\n')).toBe('One. Two.')
    expect(summarizeNotes('')).toBe('')
    const p = buildPayload({ version: '2.1.3', channel: 'stable', summary: '', url: 'https://github.com/x/y/releases/tag/v2.1.3' })
    expect(p.embeds[0].description).toBe('What changed is on the release page.')
  })

  it('refuses a link that is not https', () => {
    expect(() => buildPayload({ version: '2.1.3', channel: 'stable', summary: 'x', url: 'http://github.com/x' })).toThrow()
  })
})

describe('duplicates: the key, the decision and the record', () => {
  const kA = `${BETA_TAG}@${SHA_A}`
  const kB = `${BETA_TAG}@${SHA_B}`

  it('the key is the tag and the full commit id; anything else is refused', () => {
    expect(announcementKey(BETA_TAG, SHA_A.toUpperCase())).toBe(kA)
    expect(() => announcementKey('beta-34', SHA_A)).toThrow()
    expect(() => announcementKey(BETA_TAG, 'abc123')).toThrow()
    expect(() => announcementKey(BETA_TAG, undefined)).toThrow()
  })

  it('same key: skip. Same tag, new commit: one update post. No record, or another tag only: post', () => {
    expect(decide(null, kA)).toBe('post')
    expect(decide({ keys: [kA] }, kA)).toBe('skip-duplicate')
    expect(decide({ keys: [kA] }, kB)).toBe('post-update')
    expect(decide({ keys: [kA, kB] }, kA)).toBe('skip-duplicate')
    expect(decide({ keys: [`v2.1.3-beta.33@${SHA_A}`] }, kA)).toBe('post')
  })

  it('the record round-trips through the body, replaces its own line, keeps the body, and keeps a bounded history', () => {
    const body = '## Notes\n\nText.\n'
    const once = withRecord(body, nextRecord(null, kA))
    expect(once.startsWith('## Notes\n\nText.\n\n<!-- discord-announced ')).toBe(true)
    const twice = withRecord(once, nextRecord(parseRecord(once), kB))
    expect(twice.match(/discord-announced/g)).toHaveLength(1)
    expect(parseRecord(twice)).toEqual({ keys: [kA, kB] })
    let rec = null as { keys: string[] } | null
    for (let i = 0; i < RECORD_HISTORY + 5; i++) rec = nextRecord(rec, `${BETA_TAG}@${i.toString(16).padStart(40, '0')}`)
    expect(rec!.keys).toHaveLength(RECORD_HISTORY)
    expect(parseRecord('no record here')).toBeNull()
    expect(parseRecord(null)).toBeNull()
  })
})

describe('main: duplicates on retries, rolling re-releases and repaired drafts', () => {
  it('a retry or re-run on the same tag and commit never posts twice', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)] })
    await run(env(), w)
    const again = await run(env(), w)
    const third = await run(env(), w)
    expect(w.posts()).toHaveLength(1)
    expect(w.patches()).toHaveLength(1)
    expect(again.code).toBe(0)
    expect(again.text).toContain('was already announced on Discord; not posting it again.')
    expect(third.text).toContain('was already announced')
  })

  it('a rolling re-release onto a new commit posts once, as a re-release; re-runs of either commit then skip', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG, { body: withRecord('## Notes\n', nextRecord(null, `${BETA_TAG}@${SHA_A}`)) })] })
    const r = await run(env({ RELEASE_COMMIT: SHA_B }), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(1)
    const p = payloadOf(w.posts()[0])
    expect(p.content).toContain('was re-released with new builds.')
    expect(p.embeds[0].title).toBe('AI Code Conductor Beta v2.1.3-beta.34 (re-released)')
    expect(r.text).toContain('as a re-release')
    expect(parseRecord(w.releases[0].body)).toEqual({ keys: [`${BETA_TAG}@${SHA_A}`, `${BETA_TAG}@${SHA_B}`] })
    await run(env({ RELEASE_COMMIT: SHA_B }), w)
    await run(env({ RELEASE_COMMIT: SHA_A }), w)
    expect(w.posts()).toHaveLength(1)
  })

  it('a repaired draft posts once, when it is published, and not as a re-release', async () => {
    // The failed run left a draft (its body has no record: nothing was announced).
    const draft = release(BETA_TAG, { draft: true })
    const w = makeWorld({ releases: [draft] })
    const whileDraft = await run(env(), w)
    expect(whileDraft.code).toBe(0)
    expect(w.posts()).toHaveLength(0)
    // The repair run publishes it; the announcement goes out then, once.
    draft.draft = false
    await run(env({ RELEASE_COMMIT: SHA_B }), w)
    await run(env({ RELEASE_COMMIT: SHA_B }), w)
    expect(w.posts()).toHaveLength(1)
    expect(payloadOf(w.posts()[0]).content).toContain('is out.')
  })

  it('the record is written only after Discord answers 2xx', async () => {
    const ok = makeWorld({ releases: [release(BETA_TAG)] })
    await run(env(), ok)
    const postAt = ok.calls.findIndex((c) => c.url.startsWith('https://discord.com/'))
    const patchAt = ok.calls.findIndex((c) => c.method === 'PATCH')
    expect(postAt).toBeGreaterThanOrEqual(0)
    expect(patchAt).toBeGreaterThan(postAt)

    for (const discord of [Array(POST_ATTEMPTS).fill({ status: 503 }), [{ status: 400, json: { message: 'Invalid Form Body' } }], Array(POST_ATTEMPTS).fill(new TypeError('fetch failed'))]) {
      const w = makeWorld({ releases: [release(BETA_TAG)], discord })
      const r = await run(env(), w)
      expect(r.code).toBe(0)
      expect(w.patches()).toEqual([])
      expect(parseRecord(w.releases[0].body)).toBeNull()
    }
  })
})

describe('main: Discord answers that are not 2xx', () => {
  it('a 429 with retry_after is waited out, then the 2xx counts', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 429, json: { message: 'You are being rate limited.', retry_after: 1.5, global: false } }, { status: 200, json: { id: '1' } }] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(2)
    expect(r.sleeps).toContain(1500)
    expect(warnings(r.lines)).toEqual([])
    expect(w.patches()).toHaveLength(1)
  })

  it('a 429 with only a Retry-After header is waited out too', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 429, headers: { 'retry-after': '2' } }, { status: 204 }] })
    const r = await run(env(), w)
    expect(r.sleeps).toContain(2000)
    expect(w.posts()).toHaveLength(2)
    expect(w.patches()).toHaveLength(1)
  })

  it('a 429 asking for longer than the cap is not waited out: one try, a warning, exit 0', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 429, json: { retry_after: 600 } }] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(1)
    expect(warnings(r.lines)).toHaveLength(1)
  })

  it('5xx on every attempt: a bounded number of tries, then a clear warning and exit 0', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: Array(POST_ATTEMPTS + 3).fill({ status: 503 }) })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(POST_ATTEMPTS)
    const warn = warnings(r.lines)
    expect(warn).toHaveLength(1)
    expect(warn[0]).toMatch(/^::warning title=Discord announcement::/)
    expect(warn[0]).toContain('HTTP 503')
    expect(warn[0]).toContain(`after ${POST_ATTEMPTS} attempts`)
    expect(warn[0]).toContain('The release itself is published and unaffected')
    // It points at a post by hand, not at a re-run that would upload the live installers again.
    expect(warn[0]).toContain('post it on Discord by hand')
    expect(warn[0]).not.toMatch(/re-run of the release job tries again/)
  })

  it('every Discord reply body is read or let go, as fetch asks of its callers', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: [
      { status: 503, json: { message: 'Service Unavailable' } },
      { status: 429, json: { message: 'You are being rate limited.', retry_after: 1 } },
      { status: 200, json: { id: '1' } },
    ] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(3)
    expect(w.unreleased()).toEqual([])
    const refused = makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 404, json: { message: 'Unknown Webhook' } }] })
    await run(env(), refused)
    expect(refused.posts()).toHaveLength(1)
    expect(refused.unreleased()).toEqual([])
  })

  it('a line break in an error text starts no workflow command: every printed line is one line', async () => {
    const injected = new TypeError('fetch failed\n::error::injected\r\n::notice::also injected')
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: Array(POST_ATTEMPTS).fill(injected) })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(r.lines.filter((l) => /[\r\n]/.test(l))).toEqual([])
    expect(shown(r.lines).filter((l) => l.startsWith('::') && !l.startsWith('::warning title=Discord announcement::'))).toEqual([])
    expect(r.text).toContain('Discord could not be reached (fetch failed ::error::injected ::notice::also injected); trying again.')
  })

  it('a refused webhook (404) is not retried, and says what Discord said', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 404, json: { message: 'Unknown Webhook', code: 10015 } }] })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(1)
    expect(warnings(r.lines)[0]).toContain('HTTP 404: Unknown Webhook')
  })

  it('a record that cannot be saved after the post is a warning that a re-run would post again, exit 0', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)], patch: { status: 500 } })
    const r = await run(env(), w)
    expect(r.code).toBe(0)
    expect(w.posts()).toHaveLength(1)
    expect(warnings(r.lines)[0]).toContain('would announce it again')
  })
})

describe('main: the run ends inside its time, whatever GitHub and Discord do', () => {
  /**
   * Every request takes the whole REQUEST_TIMEOUT_MS on a clock the run reads
   * (now) and moves (sleep), so the worst case is measured, not waited for.
   * The tags read answers 404 `tags404` times and then the release; every
   * other GitHub call answers 503 twice and then succeeds.
   */
  function slowWorld(discord: Reply[], tags404 = 0) {
    let clock = 0
    const counts = new Map<string, number>()
    const rel = release(STABLE_TAG)
    const delivered: number[] = []
    let recorded = 0
    let lastAnswer = 0
    const fetchImpl = async (input: unknown, init?: { method?: string }): Promise<Response> => {
      clock += REQUEST_TIMEOUT_MS
      lastAnswer = clock
      const url = String(input)
      const method = init?.method ?? 'GET'
      const k = url.includes('/releases/tags/') ? 'tags' : `${method} ${url}`
      const n = (counts.get(k) ?? 0) + 1
      counts.set(k, n)
      if (url.startsWith('https://discord.com/')) {
        const next = discord.shift() ?? { status: 503, json: { message: 'Service Unavailable' } }
        if (next.status < 300) delivered.push(next.status)
        return reply(next)
      }
      if (k === 'tags') return n <= tags404 ? reply({ status: 404, json: { message: 'Not Found' } }) : reply({ status: 200, json: rel })
      if (n % 3 !== 0) return reply({ status: 503, json: { message: 'Service Unavailable' } })
      if (method === 'PATCH') recorded++
      return reply({ status: 200, json: rel })
    }
    return {
      fetchImpl,
      now: () => clock,
      sleep: async (ms: number) => { clock += ms },
      elapsed: () => clock,
      /** When the last request was answered: a run that ends later waited for nothing. */
      lastAnswer: () => lastAnswer,
      delivered: () => delivered.length,
      recorded: () => recorded,
    }
  }
  const limited = (retryAfter: number) => ({ status: 429, json: { message: 'You are being rate limited.', retry_after: retryAfter } })

  async function runSlow(w: ReturnType<typeof slowWorld>) {
    const lines: string[] = []
    const code = await main({
      env: env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }),
      fetchImpl: w.fetchImpl,
      sleep: w.sleep,
      now: w.now,
      out: (l: string) => { lines.push(l) },
      readFile: () => NOTES,
    })
    return { code, lines }
  }

  it('slow answers, 429s and 5xx everywhere: it stops itself inside RUN_BUDGET_MS, with its own warning', async () => {
    const w = slowWorld([limited(30), limited(30), limited(30), { status: 200, json: { id: '1' } }])
    const r = await runSlow(w)
    expect(r.code).toBe(0)
    expect(w.elapsed()).toBeLessThanOrEqual(RUN_BUDGET_MS)
    // No wait is taken when no request could follow it in time.
    expect(w.elapsed()).toBe(w.lastAnswer())
    expect(warnings(r.lines)).toHaveLength(1)
    // The post went out and its record could not follow: the warning says so.
    expect(w.delivered()).toBe(1)
    expect(w.recorded()).toBe(0)
    expect(warnings(r.lines)[0]).toContain('could not be saved')
  })

  it('a post that would leave no time for its record is not made: nothing is posted without its record', async () => {
    // The release is slow to appear, so the post starts late.
    const w = slowWorld([limited(30), limited(30), limited(30), { status: 200, json: { id: '1' } }], 3)
    const r = await runSlow(w)
    expect(r.code).toBe(0)
    expect(w.elapsed()).toBeLessThanOrEqual(RUN_BUDGET_MS)
    expect(w.elapsed()).toBe(w.lastAnswer())
    expect(w.delivered()).toBe(w.recorded())
    expect(warnings(r.lines)).toHaveLength(1)
    expect(warnings(r.lines)[0]).toContain("the step's time ran out")
  })
})

describe('the webhook secrets', () => {
  it('a missing secret: a warning naming it, exit 0, nothing sent anywhere', async () => {
    for (const [channel, missing, tag] of [['beta', BETA_SECRET, BETA_TAG], ['stable', STABLE_SECRET, STABLE_TAG]] as const) {
      const w = makeWorld({ releases: [release(tag)] })
      const r = await run(env({ RELEASE_CHANNEL: channel, RELEASE_TAG: tag, [missing]: '' }), w)
      expect(r.code).toBe(0)
      expect(w.calls).toEqual([])
      expect(warnings(r.lines)).toHaveLength(1)
      expect(warnings(r.lines)[0]).toContain(missing)
    }
  })

  it('a secret that is not a Discord webhook: a warning, nothing sent', async () => {
    for (const bad of ['https://example.com/api/webhooks/1/abc', 'http://discord.com/api/webhooks/1/abc', 'not a url', 'https://discord.com/api/channels/1']) {
      const w = makeWorld({ releases: [release(BETA_TAG)] })
      const r = await run(env({ [BETA_SECRET]: bad }), w)
      expect(r.code).toBe(0)
      expect(w.calls).toEqual([])
      expect(warnings(r.lines)).toHaveLength(1)
    }
    expect(webhookTarget(BETA_URL)).toEqual({ url: `${BETA_URL}?wait=true`, token: BETA_TOKEN })
    expect(webhookTarget(`${BETA_URL}?thread_id=5`)!.url).toBe(`${BETA_URL}?thread_id=5&wait=true`)
  })

  it('the webhook URL, its token and the GitHub token never appear in any output', async () => {
    const outputs: string[][] = []
    const scenarios: Array<() => Promise<{ lines: string[] }>> = [
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)] })),
      () => run(env({ RELEASE_CHANNEL: 'stable', RELEASE_TAG: STABLE_TAG }), makeWorld({ releases: [release(STABLE_TAG)], latestId: 7 })),
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)], discord: Array(POST_ATTEMPTS).fill(new TypeError(`fetch failed for ${BETA_URL}?wait=true`)) })),
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 404, json: { message: `Unknown Webhook ${BETA_URL} ${BETA_TOKEN}` } }] })),
      // A line long enough to be capped: the cut falls inside the token's run, after redaction.
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)], discord: [{ status: 404, json: { message: `${'x'.repeat(940)} ${BETA_TOKEN} ${BETA_URL}` } }] })),
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)], githubThrows: new Error(`boom ${GH_TOKEN} ${BETA_URL}`) })),
      () => run(env(), makeWorld({ releases: [release(BETA_TAG)], discord: Array(POST_ATTEMPTS).fill({ status: 502 }) })),
      () => run(env({ RELEASE_COMMIT: 'nope' }), makeWorld({ releases: [release(BETA_TAG)] })),
    ]
    for (const s of scenarios) outputs.push((await s()).lines)
    for (const lines of outputs) {
      expect(leaks(lines)).toEqual([])
      // Masking comes first, before any line that could carry the secret.
      const firstOther = lines.findIndex((l) => !l.startsWith('::add-mask::'))
      expect(lines.slice(0, firstOther).length).toBeGreaterThanOrEqual(2)
    }
  })

  it('the posted message carries no secret', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)] })
    await run(env(), w)
    const sent = JSON.stringify(w.posts()[0].body)
    for (const s of SECRETS) expect(sent).not.toContain(s)
  })
})

describe('the command line: exit 0 whatever happens, with no process started here', () => {
  // runCli is what the script runs when node starts it; it is driven in this
  // process, so the suite starts no process and stays runnable on the host.
  const cli = async (run: () => Promise<number>) => {
    const codes: number[] = []
    let written = ''
    await runCli({ run, setExitCode: (c: number) => { codes.push(c) }, write: (t: string) => { written += t } })
    return { codes, written }
  }

  it('with no webhook secret it warns and exits 0, sending nothing', async () => {
    const w = makeWorld({ releases: [release(BETA_TAG)] })
    const lines: string[] = []
    const r = await cli(() => main({ env: env({ [BETA_SECRET]: '' }), fetchImpl: w.fetchImpl, out: (l: string) => { lines.push(l) } }))
    expect(r.codes).toEqual([0])
    expect(w.calls).toEqual([])
    expect(lines.join('\n')).toContain(`::warning title=Discord announcement::The beta release was not announced on Discord: the repository secret ${BETA_SECRET} is not set`)
  })

  it('on a dry run it says so and exits 0', async () => {
    const lines: string[] = []
    const r = await cli(() => main({ env: env({ RELEASE_DRY_RUN: 'true' }), fetchImpl: makeWorld({ releases: [] }).fetchImpl, out: (l: string) => { lines.push(l) } }))
    expect(r.codes).toEqual([0])
    expect(lines).toContain('No Discord announcement: this is a dry run.')
    expect(leaks(lines)).toEqual([])
  })

  it('a notifier that throws or rejects is still a warning and exit 0', async () => {
    for (const run of [async () => { throw new Error('boom') }, () => { throw new Error('sync boom') }] as Array<() => Promise<number>>) {
      const r = await cli(run)
      expect(r.codes).toEqual([0])
      expect(r.written).toMatch(/^::warning title=Discord announcement::/)
    }
  })

  it('is what the script runs when node starts it', () => {
    expect(readFileSync(resolve(ROOT, 'scripts', 'release-discord-notify.mjs'), 'utf8')).toMatch(/^if \(invokedDirectly\) runCli\(\)$/m)
  })
})

describe('release.yml: the announcement step', () => {
  type Step = { name?: string; id?: string; if?: unknown; run?: string; uses?: string; env?: Record<string, string>; with?: unknown; 'continue-on-error'?: unknown }
  const text = readFileSync(resolve(ROOT, '.github', 'workflows', 'release.yml'), 'utf8')
  const wf = yaml.load(text) as { permissions?: Record<string, string>; jobs: Record<string, { if?: string; permissions?: unknown; steps: Step[] }> }
  const steps = wf.jobs.release.steps
  const at = (name: string) => {
    const i = steps.findIndex((s) => s.name === name)
    expect(i, name).toBeGreaterThanOrEqual(0)
    return i
  }
  const NAME = 'Announce the release on Discord'
  const step = steps[at(NAME)]

  it('is the final step of the release job, after the manifest gate and the publish step', () => {
    expect(at(NAME)).toBe(steps.length - 1)
    expect(at(NAME)).toBeGreaterThan(at('Verify the client can verify every attached installer'))
    expect(at(NAME)).toBeGreaterThan(at('Publish the verified release'))
    // The ids its `if` and env read are the ones those steps carry.
    expect(steps[at('Verify the client can verify every attached installer')].id).toBe('verify')
    const publish = steps[at('Publish the verified release')]
    expect(publish.id).toBe('publish_final')
    expect(publish.run).toContain('echo "published=true" >> "$GITHUB_OUTPUT"')
  })

  it('is advisory and bounded: continue-on-error, a time limit, a plain node run, no third-party action', () => {
    expect(step['continue-on-error']).toBe(true)
    expect(typeof (step as { 'timeout-minutes'?: unknown })['timeout-minutes']).toBe('number')
    expect((step as { 'timeout-minutes'?: number })['timeout-minutes']).toBeLessThanOrEqual(10)
    // The script stops itself at least a minute before the step would be killed.
    expect(RUN_BUDGET_MS + 60_000).toBeLessThanOrEqual((step as { 'timeout-minutes': number })['timeout-minutes'] * 60_000)
    expect(step.run).toBe('node scripts/release-discord-notify.mjs')
    expect(step.uses).toBeUndefined()
  })

  it('runs only for a verified, published stable or beta release: never a dry run, never dev', () => {
    const ctx = (inputs: Record<string, unknown>, verify = 'success', published: string | null = 'true'): GhaContext => ({
      inputs: { dry_run: false, channel: 'beta', ...inputs },
      steps: { verify: { outcome: verify }, publish_final: { outputs: published === null ? {} : { published } } },
    })
    expect(String(step.if)).toContain('success()')
    expect(evalIf(step.if, ctx({}))).toBe(true)
    expect(evalIf(step.if, ctx({ channel: 'stable' }))).toBe(true)
    expect(evalIf(step.if, ctx({ dry_run: true }))).toBe(false)
    expect(evalIf(step.if, ctx({ channel: 'dev' }))).toBe(false)
    expect(evalIf(step.if, ctx({}, 'failure'))).toBe(false)
    expect(evalIf(step.if, ctx({}, 'success', null))).toBe(false)
    expect(evalIf(step.if, ctx({}, 'success', ''))).toBe(false)
    // The job itself never runs on a dry run.
    expect(evalIf(wf.jobs.release.if, ctx({ dry_run: true }))).toBe(false)
  })

  it('takes the webhook secrets through env only, and is the only step that names them', () => {
    expect(step.env![STABLE_SECRET]).toBe('${{ secrets.DISCORD_STABLE_WEBHOOK_URL }}')
    expect(step.env![BETA_SECRET]).toBe('${{ secrets.DISCORD_BETA_WEBHOOK_URL }}')
    expect(step.env!.GH_TOKEN).toBe('${{ secrets.GITHUB_TOKEN }}')
    expect(JSON.stringify({ if: step.if, run: step.run, with: step.with, name: step.name })).not.toMatch(/secrets\.|DISCORD_/)
    expect(text.match(/secrets\.DISCORD_/g)).toHaveLength(2)
  })

  it('sets exactly the variables the script reads, from the right places', () => {
    expect(Object.keys(step.env!).sort()).toEqual(Object.values(ENV).sort())
    expect(step.env).toMatchObject({
      RELEASE_CHANNEL: '${{ inputs.channel }}',
      RELEASE_DRY_RUN: '${{ inputs.dry_run }}',
      RELEASE_PUBLISHED: '${{ steps.publish_final.outputs.published }}',
      RELEASE_TAG: '${{ needs.build-windows.outputs.tag }}',
      RELEASE_COMMIT: '${{ github.sha }}',
      RELEASE_NOTES_FILE: 'RELEASE_NOTES.md',
    })
    // The notes file is the one the job's own notes step writes (gen-changelog --notes).
    expect(steps[at('Generate release notes')].run).toContain('node scripts/gen-changelog.js --notes "$VERSION" > RELEASE_NOTES.md')
  })

  it('writes its record with the token the job already holds: contents write, from the workflow', () => {
    expect(wf.permissions).toEqual({ contents: 'write' })
    expect(wf.jobs.release.permissions).toBeUndefined()
  })
})
