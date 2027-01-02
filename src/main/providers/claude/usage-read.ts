// The Anthropic usage read, Claude Code's own (HDEF39 PR 2: it was in
// usage/account-usage.ts): the access token an account's own credentials file
// holds, read for whether it is there and when it expires, and the one GET to
// the usage host with it. Nothing here keeps a token, writes a credentials
// file or renews a sign-in: Claude Code alone does that, under its own lock
// (account-usage.ts, the block comment). The neutral usage module (the figures
// an open session delivered, the last reading kept, the pause, the checker)
// is handed this reader by the composition root (setClaudeUsageRead).
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { getProfileConfigDir } from '../../account-profiles'
import { USAGE_HOST, parseRetryAfter } from '../../usage/usage-rate-limit'
import { REQUEST_NAME } from '../../../shared/app-name'
import type { ClaudeUsageRead, RawResult, UsageCredentials } from '../../usage/account-usage'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Read a profile's access token + expiry + signed-in state from its isolated
 *  credentials file (falling back to global ~/.claude for the primary account).
 *  Read only: the refresh token is looked at for whether it is there, and is
 *  never kept.
 *  Retries a couple of times on a read/parse failure: Claude Code rewrites this
 *  file on its own token refresh, and a single read can catch it mid-write — a
 *  transient parse failure would otherwise masquerade as "not signed in". Async
 *  only for the retry backoff. Never throws. */
async function readProfileToken(profileId: string, isPrimary: boolean): Promise<UsageCredentials> {
  const candidates = [path.join(getProfileConfigDir(profileId), '.claude', '.credentials.json')]
  if (isPrimary) candidates.push(path.join(os.homedir(), '.claude', '.credentials.json'))
  let fileSeen = false
  for (const p of candidates) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let raw: string
      try {
        raw = fs.readFileSync(p, 'utf8')
      } catch (e) {
        // Missing at this path -> try the next candidate. Any other read error
        // (e.g. a rename gap during Claude's refresh) gets one brief retry.
        if ((e as NodeJS.ErrnoException)?.code === 'ENOENT' || attempt >= 2) break
        await sleep(60)
        continue
      }
      fileSeen = true
      try {
        const c = JSON.parse(raw) as { claudeAiOauth?: { accessToken?: unknown; refreshToken?: unknown; expiresAt?: unknown } }
        const oauth = c.claudeAiOauth
        const token = typeof oauth?.accessToken === 'string' ? oauth.accessToken : null
        const hasRefreshToken = typeof oauth?.refreshToken === 'string' && oauth.refreshToken.length > 0
        const expiresAt = typeof oauth?.expiresAt === 'number' ? oauth.expiresAt : 0
        return { token, expiresAt, credsPath: p, signedIn: !!token || hasRefreshToken }
      } catch {
        // Parsed nothing — likely caught the file mid-rewrite. Brief retry.
        if (attempt < 2) await sleep(60)
      }
    }
  }
  // Never parsed a token. A credentials file that EXISTS but wouldn't parse is a
  // transient read, not a sign-out, so keep signedIn true to avoid a false "Sign
  // in"; only a genuinely absent file is treated as signed out.
  return { token: null, expiresAt: 0, credsPath: null, signedIn: fileSeen }
}

// The app's version, as the build bakes it in (electron.vite.config.ts).
declare const __APP_VERSION__: string
const requestAgent = (): string => (typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? `${REQUEST_NAME}/${__APP_VERSION__}` : REQUEST_NAME)

/** GET api.anthropic.com/api/oauth/usage with a bearer token. Resolves the
 *  parsed JSON, or an { httpStatus, retryAfterMs } marker on a non-2xx (so
 *  401 -> token lapsed, 429 -> the caller pauses the host, usage-rate-limit.ts;
 *  it is never sent again at once). */
async function fetchUsageRaw(token: string): Promise<RawResult> {
  const https = await import('https')
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: USAGE_HOST,
        path: '/api/oauth/usage',
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer ' + token,
          'anthropic-beta': 'oauth-2025-04-20',
          'User-Agent': requestAgent(),
        },
        timeout: 8000,
      },
      (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => {
          const status = res.statusCode ?? null
          if (status && status >= 200 && status < 300) {
            try { resolve({ ok: true, data: JSON.parse(body) }) }
            catch { resolve({ ok: false, httpStatus: status, retryAfterMs: null }) }
          } else {
            resolve({ ok: false, httpStatus: status, retryAfterMs: parseRetryAfter(res.headers['retry-after'], Date.now()) })
          }
        })
      },
    )
    req.on('error', () => resolve({ ok: false, httpStatus: null, retryAfterMs: null }))
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, httpStatus: null, retryAfterMs: null }) })
    req.end()
  })
}

/** What the neutral usage module reads Anthropic's usage through. */
export const claudeUsageRead: ClaudeUsageRead = Object.freeze({ token: readProfileToken, fetch: fetchUsageRaw })
