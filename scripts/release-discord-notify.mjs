/**
 * Announce a published release on Discord (aicc_planning#575).
 *
 * The last step of release.yml's `release` job runs this once the release is
 * verified (the manifest gate) and published (`publish_final`). It posts one
 * message to the webhook of the release's channel:
 *
 *   stable -> DISCORD_STABLE_WEBHOOK_URL    beta -> DISCORD_BETA_WEBHOOK_URL
 *
 * Both are repository Actions secrets, read from the environment only. A dev
 * build, a dry run and a release that is not published post nothing.
 *
 * Duplicates. The record of what was announced is one hidden line in the
 * release's own body:
 *
 *   <!-- discord-announced v2.1.3-beta.34@<commit> (keep this line: ...) -->
 *
 * It is written with the job's GITHUB_TOKEN (contents: write, which the job
 * already holds to create and publish the release), and only after Discord
 * answers 2xx. The rolling re-release path replaces assets and leaves the body
 * as it is, so the line survives it; a fresh create starts from a new body, so
 * a deleted and re-made release is announced again. One key per tag and built
 * commit:
 *
 *   same tag and commit in the record   -> skip (a retry or re-run)
 *   same tag, another commit            -> post once, as a re-release
 *   no record for the tag               -> post once (a new release, or a
 *                                          repaired draft now published)
 *
 * Advisory. The release is already live when this runs, so every failure is
 * one `::warning::` line with a plain reason and exit 0; the step also has
 * continue-on-error. The webhook address is masked (`::add-mask::`) before
 * anything else is printed and is redacted from every line this prints.
 *
 * Node built-ins and the global fetch only; nothing to install.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const STABLE_SECRET = 'DISCORD_STABLE_WEBHOOK_URL'
export const BETA_SECRET = 'DISCORD_BETA_WEBHOOK_URL'
/** The secret that holds each route's webhook. */
export const SECRET_FOR_ROUTE = Object.freeze({ stable: STABLE_SECRET, beta: BETA_SECRET })

/** Every environment variable this script reads (release.yml sets them). */
export const ENV = Object.freeze({
  channel: 'RELEASE_CHANNEL',
  dryRun: 'RELEASE_DRY_RUN',
  published: 'RELEASE_PUBLISHED',
  tag: 'RELEASE_TAG',
  commit: 'RELEASE_COMMIT',
  notesFile: 'RELEASE_NOTES_FILE',
  token: 'GH_TOKEN',
  stable: STABLE_SECRET,
  beta: BETA_SECRET,
})

/** Discord's documented limits for a webhook message and its embed. */
export const LIMITS = Object.freeze({ content: 2000, title: 256, description: 4096, footer: 2048, embedTotal: 6000 })
/** The summary is short: the release page holds the full notes. */
export const SUMMARY_MAX = 600
/** The embed description: the summary and its warnings line, far under Discord's 4096. */
export const DESCRIPTION_MAX = 800
/** Discord posts tried before giving up (a 429 or a 5xx is retried). */
export const POST_ATTEMPTS = 4
/** A 429 asking for a longer wait than this is not waited out. */
export const RETRY_AFTER_CAP_MS = 30_000
/** How many announced commits one release's record keeps. */
export const RECORD_HISTORY = 20
/** One GitHub or Discord request is abandoned after this long. */
export const REQUEST_TIMEOUT_MS = 15_000
/**
 * The whole run's time. release.yml gives the step 5 minutes
 * (timeout-minutes); the run stops itself a minute sooner, so it always ends
 * with its own warning and is never killed between the post and its record.
 * A test holds the two together.
 */
export const RUN_BUDGET_MS = 240_000
/**
 * Kept free while posting, for the record after the post: the release read
 * again, the latest read and the edit, one try each.
 */
export const RECORD_RESERVE_MS = 3 * REQUEST_TIMEOUT_MS

const TAG_RE = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA_RE = /^[0-9a-f]{40}$/
const KEY_RE = /^(v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)@([0-9a-f]{40})$/
const RECORD_LINE_RE = /^<!-- discord-announced (.*) -->[ \t\r]*$/
const RECORD_NOTE = '(keep this line: it stops a second Discord post for the same build)'
const DISCORD_HOSTS = new Set(['discord.com', 'ptb.discord.com', 'canary.discord.com', 'discordapp.com'])
/** A zero-width space, written as an escape so it can be seen and no editor strips it. */
const ZWSP = '\u200B'

// ── Routing ──

/**
 * Which webhook a release goes to: 'stable', 'beta', or null for nothing.
 * Only an explicit `dryRun === false` and `published === true` let a post
 * through, so a missing value never announces.
 */
export function routeFor(channel, dryRun, published) {
  if (dryRun !== false) return null
  if (channel !== 'stable' && channel !== 'beta') return null
  if (published !== true) return null
  return channel
}

/** The reason routeFor answered null, in words. */
export function whyNoRoute(channel, dryRun, published) {
  if (dryRun !== false) return 'this is a dry run'
  if (channel === 'dev') return 'dev builds are not announced'
  if (channel !== 'stable' && channel !== 'beta') return `the channel "${channel}" has no Discord webhook`
  if (published !== true) return 'the release was not published'
  return ''
}

// ── Message ──

/** Stop every mention from pinging: @everyone, @here, <@user>, <@!user>, <@&role>. Idempotent. */
export function neutraliseMentions(text) {
  return String(text ?? '')
    .replace(/@(?=everyone|here)/gi, `@${ZWSP}`)
    .replace(new RegExp(`<@(?!${ZWSP})`, 'g'), `<@${ZWSP}`)
}

/**
 * Cut text to at most `max` characters on a clean boundary: whitespace folded,
 * then the last sentence end that keeps at least half the room, else the last
 * word with "..." after it.
 */
export function cutClean(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  const room = s.slice(0, Math.max(0, max - 3))
  const sentence = Math.max(room.lastIndexOf('. '), room.lastIndexOf('! '), room.lastIndexOf('? '))
  if (sentence >= max / 2) return room.slice(0, sentence + 1)
  const space = room.lastIndexOf(' ')
  const head = (space > 0 ? room.slice(0, space) : room).replace(/[\s,;:.!?-]+$/, '')
  return `${head}...`
}

/**
 * A short summary from the generated release notes (gen-changelog --notes):
 * the release's highlights paragraph, else the first bullets of its first
 * change section, cut to `max`; and one line when the release has warnings,
 * so nobody updates without reading them.
 */
export function summarizeNotes(markdown, max = SUMMARY_MAX) {
  const blocks = String(markdown ?? '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  let highlights = ''
  let warnings = 0
  let firstBullets = ''
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim())
    const heading = /^#{1,6}\s+(.*)$/.exec(lines[0])
    const bullets = lines.filter((l) => /^[-*]\s+/.test(l)).map((l) => l.replace(/^[-*]\s+/, ''))
    if (heading) {
      if (/^warnings$/i.test(heading[1].trim())) warnings += bullets.length
      else if (!firstBullets && bullets.length) firstBullets = bullets.slice(0, 3).join(' ')
      continue
    }
    // A list item or a quote opens with its marker and a space; bold or
    // italics (`**`, `*word`) can open the highlights paragraph itself.
    if (!highlights && !/^([-*>]\s|\*\*Full changelog)/i.test(lines[0])) highlights = lines.join(' ')
  }
  const text = cutClean(neutraliseMentions(highlights || firstBullets), max)
  if (warnings === 0) return text
  const note = `This release has ${warnings} warning${warnings === 1 ? '' : 's'}: read them on the release page before you update.`
  return text ? `${text}\n\n${note}` : note
}

/**
 * The Discord webhook JSON for one release. Mentions are off twice over:
 * `allowed_mentions` parses nothing, and the text itself is neutralised.
 * Every field is held to Discord's limits.
 */
export function buildPayload({ version, channel, summary, url, rolling = false }) {
  const link = new URL(String(url))
  if (link.protocol !== 'https:') throw new Error('the release link is not https')
  const name = channel === 'stable' ? 'AI Code Conductor' : 'AI Code Conductor Beta'
  const release = `${name} v${String(version).replace(/^v/, '')}`
  const lead = rolling ? `${release} was re-released with new builds.` : `${release} is out.`
  const safe = (text, max) => cutClean(neutraliseMentions(text), max)
  const title = safe(rolling ? `${release} (re-released)` : release, LIMITS.title)
  // summarizeNotes has already cut the summary; its paragraph break is kept.
  // Only an oversized summary is cut again (folding its whitespace).
  const text = neutraliseMentions(summary || 'What changed is on the release page.').trim()
  const description = text.length > DESCRIPTION_MAX ? cutClean(text, DESCRIPTION_MAX) : text
  const footer = channel === 'stable' ? 'Stable channel' : 'Beta channel'
  return {
    // <...> keeps Discord from unfurling the link a second time under the embed.
    content: safe(lead, LIMITS.content - link.href.length - 4) + `\n<${link.href}>`,
    embeds: [{
      title,
      url: link.href,
      description,
      color: channel === 'stable' ? 0xa6e3a1 : 0xcba6f7,
      footer: { text: footer },
    }],
    allowed_mentions: { parse: [] },
  }
}

// ── Duplicate record ──

/** The key of one announcement: the tag and the commit that was built. */
export function announcementKey(tag, commitSha) {
  const t = String(tag ?? '').trim()
  const sha = String(commitSha ?? '').trim().toLowerCase()
  if (!TAG_RE.test(t)) throw new Error(`"${t}" is not a release tag`)
  if (!SHA_RE.test(sha)) throw new Error(`"${sha}" is not a full commit id`)
  return `${t}@${sha}`
}

const tagOf = (key) => key.slice(0, key.lastIndexOf('@'))

/** The record in a release body, or null when it has none. */
export function parseRecord(body) {
  for (const line of String(body ?? '').split('\n')) {
    const m = RECORD_LINE_RE.exec(line)
    if (!m) continue
    const keys = m[1].split(/\s+/).filter((k) => KEY_RE.test(k))
    if (keys.length) return { keys }
  }
  return null
}

/** 'post', 'skip-duplicate' or 'post-update', from the record and this run's key. */
export function decide(existingRecord, key) {
  const keys = existingRecord && Array.isArray(existingRecord.keys) ? existingRecord.keys : []
  if (keys.includes(key)) return 'skip-duplicate'
  if (keys.some((k) => tagOf(k) === tagOf(key))) return 'post-update'
  return 'post'
}

/** The record after announcing `key`: this key last, the newest RECORD_HISTORY kept. */
export function nextRecord(existingRecord, key) {
  const keys = (existingRecord && Array.isArray(existingRecord.keys) ? existingRecord.keys : []).filter((k) => k !== key)
  return { keys: [...keys, key].slice(-RECORD_HISTORY) }
}

/** The release body with its record line replaced by this one (appended at the end). */
export function withRecord(body, record) {
  const kept = String(body ?? '').split('\n').filter((l) => !RECORD_LINE_RE.test(l)).join('\n').trimEnd()
  const line = `<!-- discord-announced ${record.keys.join(' ')} ${RECORD_NOTE} -->`
  return kept ? `${kept}\n\n${line}\n` : `${line}\n`
}

// ── Latest ──

/**
 * A release tag's ordering parts. A copy of parseTag in
 * src/main/github-update.ts, as scripts/release-gate.mjs carries one: this
 * script imports nothing outside Node. The tests hold it to the gate's order
 * for every pair of a table of tags.
 */
function parseReleaseTag(tag) {
  const m = String(tag ?? '').replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-(beta|rc)(?:\.(\d+))?)?$/)
  if (!m) return null
  const [, maj, min, pat, pre, preN] = m
  const rank = pre === 'beta' ? 2 : pre === 'rc' ? 3 : Number.POSITIVE_INFINITY
  return [parseInt(maj, 10), parseInt(min, 10), parseInt(pat, 10), rank, pre && preN ? parseInt(preN, 10) : 0]
}

/** Tag order, as compareTags in src/main/github-update.ts has it (an unparsable tag sorts first). */
export function compareReleaseTags(a, b) {
  const x = parseReleaseTag(a)
  const y = parseReleaseTag(b)
  if (!x && !y) return 0
  if (!x) return -1
  if (!y) return 1
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/**
 * The make_latest a stable release's record edit sends, so the edit leaves
 * "Latest" where it belongs (the edit API would otherwise make this release
 * the latest). 'false' only when the latest is another release whose tag
 * outranks this one: an older stable re-released while a newer one is latest.
 * Otherwise 'true'. A latest read taken seconds after the publish can still
 * name the stable before this one, or none; reading that lag as "not latest"
 * would take Latest off the release just published, and the release gate
 * (scripts/release-gate.mjs) needs a carry-forward base to be the latest.
 * So a lagging read can only confirm this release, never demote it.
 */
export function makeLatestFor(release, latest) {
  if (!latest || latest.id === release.id) return 'true'
  return compareReleaseTags(latest.tag_name, release.tag_name) > 0 ? 'false' : 'true'
}

// ── Output ──

/** The webhook to post to (`?wait=true`, so Discord confirms the message), or null when it is not a Discord webhook. */
export function webhookTarget(raw) {
  let u
  try { u = new URL(String(raw ?? '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || !DISCORD_HOSTS.has(u.hostname.toLowerCase())) return null
  if (u.username || u.password || u.port) return null
  const m = /^\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([A-Za-z0-9_-]+)\/?$/.exec(u.pathname)
  if (!m) return null
  u.hash = ''
  u.searchParams.set('wait', 'true')
  return { url: u.toString(), token: m[2] }
}

/** Escape a workflow command's data (GitHub's own rule: %, CR, LF). */
const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

/** Every secret value in `text` replaced by ***. */
export function redact(text, secrets) {
  let out = String(text)
  for (const s of [...secrets].sort((a, b) => b.length - a.length)) if (s && s.length >= 6) out = out.split(s).join('***')
  return out
}

// Never cut text here: a cut before redaction could leave part of a secret
// that redact() no longer matches. main() caps each line after redacting it.
function describeError(err) {
  if (!err) return 'unknown error'
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'timed out'
  const cause = err.cause && (err.cause.code || err.cause.message)
  return `${err.message || String(err)}${cause ? ` (${cause})` : ''}`
}

/** The longest line main() prints, after redaction. */
const LINE_MAX = 1000

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── Time ──

const OUT_OF_TIME = "the step's time ran out"

/**
 * The run's clock. A request starts, and a retry waits, only when the wait
 * and one whole request can still end before the run's end with `reserve`
 * kept free; so the run ends inside RUN_BUDGET_MS whatever GitHub and
 * Discord do.
 */
function makeBudget(now, ms = RUN_BUDGET_MS) {
  const end = now() + ms
  let reserve = 0
  return {
    /** Keep `ms` free for what comes after (RECORD_RESERVE_MS while posting). */
    keep(ms) { reserve = ms },
    /** Can a wait of `waitMs` and then one request still end in time? */
    allows(waitMs = 0) { return now() + waitMs + REQUEST_TIMEOUT_MS + reserve <= end },
  }
}

/** No clock, for a caller of postWithRetry that passes none. */
const NO_LIMIT = Object.freeze({ keep() {}, allows: () => true })

// ── Discord ──

async function retryAfterMs(res) {
  let seconds = NaN
  try {
    const j = await res.json()
    if (j && typeof j.retry_after === 'number') seconds = j.retry_after
  } catch { /* no JSON body */ }
  if (!Number.isFinite(seconds)) seconds = Number(res.headers && res.headers.get && res.headers.get('retry-after'))
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 2
  return Math.max(250, Math.ceil(seconds * 1000))
}

/** Let go of a reply's body that is not read, as fetch asks of its callers. */
async function discard(res) {
  try {
    if (res.body && !res.bodyUsed) await res.body.cancel()
  } catch { /* already let go */ }
}

async function discordMessage(res) {
  try {
    const j = await res.json()
    return j && typeof j.message === 'string' ? `: ${j.message}` : ''
  } catch { return '' }
}

/**
 * POST the payload, retrying a 429 (after Discord's retry_after, when it is
 * no longer than RETRY_AFTER_CAP_MS), a 5xx and a network error, at most
 * `attempts` times in all, and only while the run's `budget` allows. Any
 * other 4xx is final: retrying a wrong or deleted webhook cannot succeed.
 */
export async function postWithRetry(url, payload, { fetchImpl, sleep = defaultSleep, attempts = POST_ATTEMPTS, log = () => {}, budget = NO_LIMIT }) {
  let last = 'no attempt was made'
  const outOfTime = (tried) => ({
    ok: false,
    attempts: tried,
    reason: tried === 0 ? `${OUT_OF_TIME} before Discord was asked` : `${last}; ${OUT_OF_TIME} before another try`,
  })
  /** Wait before the next try, when that try can still end in time. */
  const pause = async (ms, message) => {
    if (!budget.allows(ms)) return false
    log(message)
    await sleep(ms)
    return true
  }
  for (let i = 1; i <= attempts; i++) {
    if (!budget.allows()) return outOfTime(i - 1)
    let res
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'aicc-release-notify' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (err) {
      last = `a network error (${describeError(err)})`
      if (i < attempts && !(await pause(2000 * i, `Discord could not be reached (${describeError(err)}); trying again.`))) return outOfTime(i)
      continue
    }
    if (res.status >= 200 && res.status < 300) {
      await discard(res)
      return { ok: true, status: res.status, attempts: i }
    }
    if (res.status === 429) {
      const wait = await retryAfterMs(res)
      if (wait > RETRY_AFTER_CAP_MS) return { ok: false, status: 429, attempts: i, reason: `Discord is rate limiting this webhook for ${Math.ceil(wait / 1000)} s` }
      last = 'Discord rate limiting (HTTP 429)'
      if (i < attempts && !(await pause(wait, `Discord asked to wait ${wait / 1000} s (HTTP 429); trying again.`))) return outOfTime(i)
      continue
    }
    if (res.status >= 500) {
      await discard(res)
      last = `a Discord server error (HTTP ${res.status})`
      if (i < attempts && !(await pause(2000 * i, `Discord answered HTTP ${res.status}; trying again.`))) return outOfTime(i)
      continue
    }
    return { ok: false, status: res.status, attempts: i, reason: `Discord refused the post (HTTP ${res.status}${await discordMessage(res)})` }
  }
  return { ok: false, attempts, reason: `${last}, after ${attempts} attempts` }
}

// ── GitHub ──

function githubClient({ fetchImpl, env, sleep, budget }) {
  const base = String(env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '')
  const token = String(env[ENV.token] ?? '').trim()
  /** One request, retrying a 5xx or a network error up to three times, while the budget allows. */
  return async function request(method, apiPath, body) {
    let last = { ok: false, status: 0, json: null, error: `${OUT_OF_TIME} before GitHub was asked` }
    for (let i = 1; i <= 3; i++) {
      if (i > 1) {
        if (!budget.allows(2000 * (i - 1))) break
        await sleep(2000 * (i - 1))
      }
      if (!budget.allows()) break
      try {
        const res = await fetchImpl(`${base}${apiPath}`, {
          method,
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${token}`,
            'x-github-api-version': '2022-11-28',
            'user-agent': 'aicc-release-notify',
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
        let json = null
        try { json = await res.json() } catch { /* no JSON body */ }
        last = { ok: res.status >= 200 && res.status < 300, status: res.status, json, error: '' }
        if (res.status < 500) return last
      } catch (err) {
        last = { ok: false, status: 0, json: null, error: describeError(err) }
      }
    }
    return last
  }
}

/**
 * The published release for `tag`. The tags endpoint serves published
 * releases only (a draft has no tag yet), so a hit is itself the proof; a 404
 * is re-asked a few times because the publish a second earlier may not have
 * reached every replica yet.
 */
async function readPublishedRelease({ request, repo, tag, sleep }) {
  let last = null
  for (let i = 1; i <= 4; i++) {
    last = await request('GET', `/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`)
    if (last.ok && last.json) return { release: last.json }
    // Only a 404 is asked again here; request() has already retried the rest.
    // These waits need no check of their own: request() checks the budget
    // before every try, and a wait of at most 9 s after a try that left the
    // record's time free cannot carry the run past its end.
    if (last.status !== 404) break
    if (i < 4) await sleep(3000 * i)
  }
  const why = last.status === 404 ? 'GitHub has no published release for it' : `GitHub answered ${last.status ? `HTTP ${last.status}` : last.error}`
  return { release: null, why }
}

/**
 * Write the record into the release body, after the post. The body is read
 * again first, so the record is merged into the body as it is now. For a
 * stable release the edit states make_latest (makeLatestFor: false only when
 * a newer stable is the latest); a prerelease cannot be latest and sends
 * nothing. So recording an announcement never moves "Latest" off the newest
 * stable release.
 */
async function saveRecord({ request, repo, releaseId, key }) {
  const cur = await request('GET', `/repos/${repo}/releases/${releaseId}`)
  if (!cur.ok || !cur.json) return { ok: false, reason: `the release could not be read again (${cur.status ? `HTTP ${cur.status}` : cur.error})` }
  const fresh = cur.json
  const patch = { body: withRecord(fresh.body, nextRecord(parseRecord(fresh.body), key)) }
  if (!fresh.prerelease) {
    const latest = await request('GET', `/repos/${repo}/releases/latest`)
    if (latest.status === 404) patch.make_latest = makeLatestFor(fresh, null)
    else if (latest.ok && latest.json) patch.make_latest = makeLatestFor(fresh, latest.json)
    else return { ok: false, reason: `the latest release could not be read (${latest.status ? `HTTP ${latest.status}` : latest.error})` }
  }
  const res = await request('PATCH', `/repos/${repo}/releases/${releaseId}`, patch)
  return res.ok ? { ok: true } : { ok: false, reason: `GitHub refused the edit (${res.status ? `HTTP ${res.status}` : res.error})` }
}

// ── Main ──

/**
 * Announce the release the environment describes. Returns the exit code,
 * which is always 0: a failure is a warning, never a red release.
 */
export async function main({
  env = process.env,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  out = (line) => process.stdout.write(`${line}\n`),
  readFile = (p) => readFileSync(p, 'utf8'),
  now = Date.now,
} = {}) {
  // Until the post is done, keep time free for the record that follows it.
  const budget = makeBudget(now)
  budget.keep(RECORD_RESERVE_MS)
  // Mask both webhooks before anything else is printed, and redact every line.
  const hidden = []
  for (const name of [STABLE_SECRET, BETA_SECRET]) {
    const value = String(env[name] ?? '').trim()
    if (!value) continue
    out(`::add-mask::${escapeData(value)}`)
    hidden.push(value)
    const target = webhookTarget(value)
    if (target) { out(`::add-mask::${escapeData(target.token)}`); hidden.push(target.token, target.url) }
  }
  const ghToken = String(env[ENV.token] ?? '').trim()
  if (ghToken) hidden.push(ghToken)
  // One printed line each: a line break inside a message (an error's text)
  // could otherwise start a line the runner reads as a workflow command.
  const say = (line) => out(redact(String(line).replace(/[\r\n]+/g, ' '), hidden).slice(0, LINE_MAX))
  const warn = (message) => {
    say(`::warning title=Discord announcement::${escapeData(redact(message, hidden))}`)
    return 0
  }

  try {
    const channel = String(env[ENV.channel] ?? '').trim().toLowerCase()
    const dryRun = String(env[ENV.dryRun] ?? '').trim().toLowerCase() !== 'false'
    const published = String(env[ENV.published] ?? '').trim().toLowerCase() === 'true'

    const route = routeFor(channel, dryRun, published)
    if (!route) {
      const why = whyNoRoute(channel, dryRun, published)
      if (!dryRun && (channel === 'stable' || channel === 'beta')) return warn(`Nothing was announced on Discord: ${why}.`)
      say(`No Discord announcement: ${why}.`)
      return 0
    }

    const secretName = SECRET_FOR_ROUTE[route]
    const raw = String(env[secretName] ?? '').trim()
    if (!raw) return warn(`The ${route} release was not announced on Discord: the repository secret ${secretName} is not set (Settings, Secrets and variables, Actions).`)
    const target = webhookTarget(raw)
    if (!target) return warn(`The ${route} release was not announced on Discord: the secret ${secretName} is not a Discord webhook address (https://discord.com/api/webhooks/...).`)

    const tag = String(env[ENV.tag] ?? '').trim()
    const key = announcementKey(tag, env[ENV.commit])

    const repo = String(env.GITHUB_REPOSITORY ?? '').trim()
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return warn(`${tag} was not announced on Discord: GITHUB_REPOSITORY is not set.`)
    if (!ghToken) return warn(`${tag} was not announced on Discord: GH_TOKEN is not set, so the release could not be checked.`)
    const request = githubClient({ fetchImpl, env, sleep, budget })

    const { release, why } = await readPublishedRelease({ request, repo, tag, sleep })
    const notLive = !release ? why
      : release.draft !== false ? 'it is a draft'
      : release.tag_name !== tag ? `GitHub answered with ${String(release.tag_name)}`
      : !Array.isArray(release.assets) || release.assets.length === 0 ? 'it has no files'
      : ''
    if (!routeFor(channel, dryRun, !notLive)) {
      return warn(`${tag} was not announced on Discord: it is not a published release with its files (${notLive}).`)
    }

    const decision = decide(parseRecord(release.body), key)
    if (decision === 'skip-duplicate') {
      say(`${tag} built from ${key.slice(-40, -28)} was already announced on Discord; not posting it again.`)
      return 0
    }

    let notes = ''
    const notesFile = String(env[ENV.notesFile] ?? '').trim()
    if (notesFile) { try { notes = readFile(notesFile) } catch { notes = '' } }
    const serverUrl = String(env.GITHUB_SERVER_URL || 'https://github.com').replace(/\/+$/, '')
    const url = typeof release.html_url === 'string' && release.html_url.startsWith('https://')
      ? release.html_url
      : `${serverUrl}/${repo}/releases/tag/${encodeURIComponent(tag)}`
    const rolling = decision === 'post-update'
    const payload = buildPayload({ version: tag, channel: route, summary: summarizeNotes(notes), url, rolling })

    const posted = await postWithRetry(target.url, payload, { fetchImpl, sleep, log: say, budget })
    if (!posted.ok) {
      return warn(`${tag} was not announced on the ${route} Discord channel: ${posted.reason}. The release itself is published and unaffected; post it on Discord by hand (a re-run of the release job would also upload its installers again).`)
    }
    say(`Announced ${tag} on the ${route} Discord channel${rolling ? ' as a re-release' : ''}.`)
    // The time kept for the record is the record's now.
    budget.keep(0)

    const saved = await saveRecord({ request, repo, releaseId: release.id, key })
    if (!saved.ok) {
      return warn(`${tag} was announced on Discord, but the record that stops a second post could not be saved on the release: ${saved.reason}. A re-run of the release job would announce it again.`)
    }
    say(`Recorded the announcement on the ${tag} release.`)
    return 0
  } catch (err) {
    return warn(`The release was not announced on Discord: ${describeError(err)}. The release itself is published and unaffected.`)
  }
}

/**
 * The command line: run main and exit with its code (always 0). Should main
 * ever throw or reject, that is a warning and exit 0 as well, so the step
 * never fails a published release even before continue-on-error is asked.
 */
export function runCli({
  run = main,
  setExitCode = (code) => { process.exitCode = code },
  write = (text) => process.stdout.write(text),
} = {}) {
  return Promise.resolve()
    .then(() => run())
    .then(
      (code) => { setExitCode(code) },
      () => {
        write('::warning title=Discord announcement::The release was not announced on Discord: the notifier stopped unexpectedly. The release itself is published and unaffected.\n')
        setExitCode(0)
      },
    )
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (invokedDirectly) runCli()
