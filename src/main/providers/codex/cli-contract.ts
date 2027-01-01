// The parts of the Codex CLI's observable contract this app relies on (WP2,
// plan A7, A8; design 5.6, 9.2). PURE: text in, classification out. Nothing
// here spawns the CLI, reads a file or keeps the text it was given -- the
// runner hands over output, gets a verdict back, and the output is dropped.
// CODEXID (2.1.3-beta.37): the same for the sign-in file's text, which the
// realm folders' bounded read hands over (readCodexSignInIdentity): who its
// ID token names comes back, never a token, and the text is dropped.
import { compareVersions } from '../../../shared/version-order'
import { stripSpoofableText } from '../../../shared/safe-text'
import type { Compatibility, KnownAuthState } from '../../../shared/providers'
import { REGISTRY_SUBJECT_MAX } from '../../../shared/providers'

/** The oldest release the managed flows were proven on. */
export const CODEX_MIN_SUPPORTED_VERSION = '0.153.4'
/** The release the D7 conformance evidence pins. */
export const CODEX_PINNED_CLI_VERSION = '0.155.1'
/** The newest release the managed flows were tested on. Newer is `too-new`:
 *  allowed, and judged as a newer Claude Code is (2.1.3-beta.37, SENTVER, the
 *  owner's call of 13 Dec over design 8.4): no notice of its own; Sentinel's
 *  Checks show the version against this one and the analysis of its release
 *  notes says whether it breaks anything, and the Restart warning names an
 *  update past it. The closed-account reads (usage, model list) run on it
 *  too (2.1.3-beta.45: discovery.ts codexCompatibilityAllowsUse). It is
 *  the newest release run through every real-CLI conformance check on
 *  Windows, macOS and Linux with all of them green (0.180.0: CI run
 *  51901741958, attempt 1, on the head 5a1f0c6cd, 2.1.3-beta.44's
 *  integration branch; 0.177.1 before it, CI run 49077551487, on the head
 *  c7a98160b, 2.1.3-beta.37's Codex 0.177.1 lane; 0.172.0 before that, CI run
 *  45756034358, on the two-row footer
 *  head cefc6d15, 2.1.3-beta.19 section 4; 0.171.0 before that, CI run
 *  44688602365, on the code that made 0.170.0 tested; 0.170.0 before that,
 *  CI run 44547276658, after it was red in CI run 44530368458 and both
 *  causes were fixed; 0.157.1 before that, CI run 44530382595; nothing
 *  between these was run;
 *  docs/wp1/evidence/codex-tested-range-2026-11-19.md). */
export const CODEX_MAX_TESTED_VERSION = '0.180.0'

/** From this release Codex holds a question back, as it holds an approval, for a second after a key at its prompt
 *  (delayed_user_input, codex-rs/tui; read at the release tags). */
export const CODEX_HOLDS_QUESTIONS_MIN_VERSION = '0.174.0'

/** CXSB (2.1.3-beta.35): the first release the app chooses Codex's MXC
 *  sandbox on (Windows only, and only where this machine's own check of
 *  that program passed). Codex's documented one-command MXC check is for
 *  "Codex CLI 0.162.0 and later" (OpenAI's Windows sandbox page), and
 *  `codex sandbox uninstall` first exists there too (cli/src/
 *  sandbox_uninstall.rs, rust-v0.162.0; absent at rust-v0.160.0). */
export const CODEX_MXC_MIN_VERSION = '0.162.0'

/** #879: the first release that warns that `-c` is deprecated for a session's effort and approver
 *  (utils/cli/src/conversation_flag.rs at rust-v0.179.0). */
export const CODEX_C_WARNING_FROM = '0.179.0'

/** Whether `version` is `min` or later (a prerelease of `min` is earlier). */
export function codexVersionAtLeast(version: string | null | undefined, min: string): boolean {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+/.test(version)) return false
  return compareVersions(version, min) >= 0
}

/** `codex --version` prints `codex-cli <semver>`. Anything else -- or two
 *  banners that disagree -- is not a version this app can reason about, so it
 *  is null, never a guess. Callers treat null (`unknown`) as unproven. */
export function parseCodexVersion(output: string): string | null {
  if (typeof output !== 'string' || output.length > 4096) return null
  const found = new Set<string>()
  for (const m of output.replace(/\r/g, '').matchAll(/^codex-cli (\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)\s*$/gm)) found.add(m[1])
  return found.size === 1 ? [...found][0] : null
}

/** Too old is blocked; too new is allowed (see CODEX_MAX_TESTED_VERSION);
 *  unknown is unproven. */
export function classifyCodexVersion(version: string | null): Compatibility {
  if (!version) return 'unknown'
  if (compareVersions(version, CODEX_MIN_SUPPORTED_VERSION) < 0) return 'too-old'
  if (compareVersions(version, CODEX_MAX_TESTED_VERSION) > 0) return 'too-new'
  return 'supported'
}

export type CodexLoginVia = 'chatgpt' | 'api-key' | 'unknown'

export interface CodexLoginStatus {
  state: Extract<KnownAuthState, 'signed-in' | 'signed-out' | 'error'>
  /** How the realm is signed in, when the CLI says; never the credential. */
  via?: CodexLoginVia
}

// Control sequences a terminal-aware CLI may still emit on a pipe.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g

/** Classify `codex login status` from its exit code and output alone (A7).
 *  The pinned CLI prints one line: `Logged in using ChatGPT`, `Logged in using
 *  an API key - <redacted key>`, or `Not logged in` with exit 1. 0.164.0 and
 *  later name a key `API key configured - <redacted key>`, with a second line
 *  that is a notice and no status. Only the leading words are matched, so no
 *  part of a printed key is ever retained.
 *  Anything else -- a crash, a changed format, an unexpected exit code -- is
 *  `error`, never "signed out". */
export function parseCodexLoginStatus(exitCode: number | null, stdout: string, stderr: string): CodexLoginStatus {
  const lines = `${stdout ?? ''}\n${stderr ?? ''}`.replace(ANSI, '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean)
  // Exactly one status line. Other lines (a warning) may be present, but two
  // status lines that could disagree are not a verdict.
  const status = lines.filter((l) => /^(Logged in|Not logged in|API key configured)\b/.test(l))
  if (status.length !== 1) return { state: 'error' }
  const line = status[0]
  if (exitCode === 0) {
    if (/^Logged in using ChatGPT\b/.test(line)) return { state: 'signed-in', via: 'chatgpt' }
    if (/^Logged in using an API key\b/.test(line)) return { state: 'signed-in', via: 'api-key' }
    // 0.164.0 and later name a key this way.
    if (/^API key configured - /.test(line)) return { state: 'signed-in', via: 'api-key' }
    if (/^Logged in\b/.test(line)) return { state: 'signed-in', via: 'unknown' }
    return { state: 'error' }
  }
  if (exitCode === 1 && /^Not logged in\b/.test(line)) return { state: 'signed-out' }
  return { state: 'error' }
}

// ---------------------------------------------------------------------------
// CODEXID (2.1.3-beta.37): who a ChatGPT sign-in names
// ---------------------------------------------------------------------------

/** The most of the sign-in file read: the CLI's file holds three tokens and a
 *  few fields, a few KiB; anything larger is not its file. */
export const CODEX_SIGN_IN_FILE_MAX = 64 * 1024
/** The most of an ID token read (as the session helper bounds it on a
 *  machine, helper/src/claims.rs). */
export const CODEX_ID_TOKEN_MAX = 16 * 1024
/** The longest person or account id taken: the registry's own bound. */
const CLAIM_ID_MAX = REGISTRY_SUBJECT_MAX
/** One address: as a machine's sign-in reads (remote-helper/host-accounts.ts). */
const EMAIL_RE = /^[^\s@]{1,128}@[^\s@]{1,253}$/
const EMAIL_MAX = 254
/** The claim that holds the person and the ChatGPT account the sign-in acts in. */
const CHATGPT_AUTH_CLAIM = 'https://api.openai.com/auth'
/** The person, as the CLI itself reads one from that claim (codex-rs login,
 *  token_data.rs parse_chatgpt_jwt_claims: `chatgpt_user_id.or(user_id)`),
 *  the first present (not null) of these. The token's `sub` names the login
 *  (google-oauth2|..., auth0|...): one person signing in another way would
 *  read as someone else, and the CLI never reads it. */
const PERSON_CLAIMS = ['chatgpt_user_id', 'user_id'] as const
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/

/** Who a ChatGPT sign-in names: the person (the OpenAI user id the CLI takes
 *  for the user, PERSON_CLAIMS), the ChatGPT account it acts in
 *  (`chatgpt_account_id`, the account id the CLI keeps beside its tokens)
 *  and, when the token carries a clean one, the email. Never a token, never
 *  another claim. */
export interface CodexSignInIdentity {
  subject: string
  authority: string
  email?: string
}

const plainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype
const own = (o: Record<string, unknown>, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)

/** An id as the registry takes one (registry.ts safeToken): 1 to 256
 *  characters, no control or spoofing character, no space at either end. */
function cleanId(v: unknown): string | null {
  if (typeof v !== 'string' || !v.length || v.length > CLAIM_ID_MAX) return null
  return stripSpoofableText(v, CLAIM_ID_MAX) === v && v.trim() === v ? v : null
}

/** One clean address, or null: as the sign-in's email claim is taken, and
 *  as a Codex account's recorded label is taken for its email on a machine
 *  (remote-launch.ts codexHostProfiles). */
export function codexSignInEmail(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > EMAIL_MAX || !EMAIL_RE.test(v)) return null
  return stripSpoofableText(v, EMAIL_MAX) === v ? v : null
}

/** The claims of an ID token (its middle part, base64url JSON), or null. */
function idTokenClaims(token: unknown): Record<string, unknown> | null {
  if (typeof token !== 'string' || token.length > CODEX_ID_TOKEN_MAX) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const padded = parts[1]
  const body = padded.replace(/={1,2}$/, '')
  if (!BASE64URL_RE.test(body) || body.length % 4 === 1) return null
  if (body.length !== padded.length && padded.length % 4 !== 0) return null
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(body, 'base64url'))
    const claims: unknown = JSON.parse(text)
    return plainObject(claims) ? claims : null
  } catch {
    return null
  }
}

/**
 * Who the sign-in file's text names, or null when it names nobody this app
 * can be sure of: not a file the CLI writes, no ID token (an API key sign-in),
 * a token that is not three parts of base64url JSON, no person or no ChatGPT
 * account, either of them not a clean id, or an email that is not one clean
 * address (the whole identity is refused then: a claim that does not read
 * cleanly is not evidence of anyone). PURE: never throws, keeps nothing.
 */
export function parseCodexSignInIdentity(text: unknown): CodexSignInIdentity | null {
  try {
    if (typeof text !== 'string' || text.length > CODEX_SIGN_IN_FILE_MAX) return null
    const file: unknown = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
    if (!plainObject(file)) return null
    const tokens = own(file, 'tokens')
    if (!plainObject(tokens)) return null
    const claims = idTokenClaims(own(tokens, 'id_token'))
    if (!claims) return null
    const auth = own(claims, CHATGPT_AUTH_CLAIM)
    if (!plainObject(auth)) return null
    // The first person claim there: one that does not read cleanly is
    // refused, never passed over for the next.
    const person = PERSON_CLAIMS.map((k) => own(auth, k)).find((v) => v !== undefined && v !== null)
    const subject = cleanId(person)
    const authority = cleanId(own(auth, 'chatgpt_account_id'))
    if (subject === null || authority === null) return null
    const raw = own(claims, 'email')
    if (raw === undefined || raw === null) return { subject, authority }
    const email = codexSignInEmail(raw)
    return email === null ? null : { subject, authority, email }
  } catch {
    return null
  }
}
