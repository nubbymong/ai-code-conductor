// A read of one public text over https, with nothing about the user in it: the
// one reader for the pages of Anthropic that Sentinel reads (the model list
// page, sentinel/sentinel-model-article.ts, and Claude Code's changelog,
// sentinel/sentinel-changelog.ts), and for the model file
// (model-registry-remote.ts). The read of Codex's release notes stays as it is
// (sentinel/sentinel-codex-changelog.ts). Deliberately narrow: https only, the
// first address's origin and, on it, the caller's path (a redirect is followed
// only within them, a few times at most, each hop checked here and never by the
// transport), at most `maxBytes` whatever the reply says about its length, an
// answer within the time limit, no credentials, and never a throw. What comes
// back is only text: the caller checks it before it is used.

const MAX_REDIRECTS = 3

/** The part of `fetch` the read uses (the test's stand-in implements it). */
export type PublicTextFetch = (
  url: string,
  init: { redirect: 'manual'; credentials: 'omit'; cache: 'no-store'; signal: AbortSignal; headers: Record<string, string> },
) => Promise<Response>

export type PublicTextRead = { ok: true; text: string } | { ok: false; reason: string }

export interface PublicTextLimits {
  /** A redirect must stay under this path, on the first address's origin. */
  withinPath: string
  /** The reason said when one leaves it. */
  outsideReason: string
  /** The most bytes read; a whole number of KB. */
  maxBytes: number
  timeoutMs: number
  headers: Record<string, string>
}

const fail = (reason: string): PublicTextRead => ({ ok: false, reason })

/** Why a fetch threw, as a word from a fixed alphabet: an error code when it
 *  has one, never the error's own text (it can name a proxy or a path). */
function unreachable(err: unknown): PublicTextRead {
  const cause = (err as { cause?: { code?: unknown }; code?: unknown } | null)
  const code = [cause?.cause?.code, cause?.code].find((c) => typeof c === 'string' && /^[A-Z][A-Z0-9_]{1,31}$/.test(c))
  return fail(code ? `could not be reached (${code as string})` : 'could not be reached')
}

/** The body as text, read no further than the cap. */
async function readCapped(res: Response, maxBytes: number): Promise<PublicTextRead> {
  const tooLarge = () => fail(`larger than ${maxBytes / 1024} KB`)
  const said = Number(res.headers.get('content-length'))
  if (Number.isFinite(said) && said > maxBytes) {
    try { await res.body?.cancel() } catch { /* nothing to stop */ }
    return tooLarge()
  }
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = res.body?.getReader()
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        try { await reader.cancel() } catch { /* nothing to stop */ }
        return tooLarge()
      }
      chunks.push(value)
    }
  }
  const bytes = new Uint8Array(total)
  let at = 0
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength }
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  } catch {
    return fail('not UTF-8 text')
  }
}

async function follow(fetchImpl: PublicTextFetch, start: URL, limits: PublicTextLimits, signal: AbortSignal): Promise<PublicTextRead> {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(url.href, { redirect: 'manual', credentials: 'omit', cache: 'no-store', signal, headers: limits.headers })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      try { await res.body?.cancel() } catch { /* nothing to stop */ }
      if (!location) return fail('a redirect with no address')
      let next: URL
      try { next = new URL(location, url) } catch { return fail('a redirect with no address') }
      // The same origin exactly: scheme, host and port, and no sign-in part.
      if (next.origin !== start.origin || next.username || next.password) return fail('redirected to another host')
      // And inside the path. `next.pathname` is the path as it will be asked
      // for: any `..` in it is already resolved.
      if (!next.pathname.startsWith(limits.withinPath)) return fail(limits.outsideReason)
      url = next
      continue
    }
    if (res.status !== 200) {
      try { await res.body?.cancel() } catch { /* nothing to stop */ }
      return fail(`HTTP ${res.status}`)
    }
    return readCapped(res, limits.maxBytes)
  }
  return fail('too many redirects')
}

/**
 * The text at `address`, or why it could not be read. Never throws, and settles
 * within the time limit even when the transport ignores the stop signal.
 */
export async function readPublicText(fetchImpl: PublicTextFetch, address: string, limits: PublicTextLimits): Promise<PublicTextRead> {
  let start: URL
  try { start = new URL(address) } catch { return fail('the address is not https') }
  if (start.protocol !== 'https:') return fail('the address is not https')
  const stop = new AbortController()
  const late = fail(`no answer within ${limits.timeoutMs / 1000} s`)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<PublicTextRead>((resolve) => {
    timer = setTimeout(() => { stop.abort(); resolve(late) }, limits.timeoutMs)
  })
  try {
    return await Promise.race([
      // A stop asked for by the time limit is the time limit's answer.
      (async () => follow(fetchImpl, start, limits, stop.signal))().catch((err) => (stop.signal.aborted ? late : unreachable(err))),
      timeout,
    ])
  } finally {
    clearTimeout(timer)
  }
}
