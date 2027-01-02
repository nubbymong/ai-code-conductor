// WP1.62 -- WP2 slice 3a (plan A7; design 9.2): `codex login status`
// is classified from its exit code and output alone; auth.json is never
// read, a printed key is never retained, and anything unexpected is an
// error, never "signed out". PURE.
//
// WP1.20, WP1.22, WP1.49, WP1.62 -- WP2 slice 3c (plan A6, A7; design 5.4,
// 9.2, 11, 12): the Codex sign-in, status and logout operations, through
// injected ports (no process is started, no file is read). The real-process
// counterpart is tests/wp1/fake-cli.test.ts (CI/VM).
//
// WP1.21: the device sign-in runs only as its own method, and an unsupported
// method is refused ('browser and device sign-in'); the capability gate and the
// experimental label are in provider-core.test.ts and setup-journal-recovery.test.ts.
// WP1.25: status is read from the CLI's own outputs, and anything unexpected is
// an error with a code, never "signed out", so the account state built on it
// can say what to do ('login status', 'status').
// WP1.51: a printed key is never kept or returned, sign-in output reaches the
// display redacted, and an API key goes from a single-use handle to stdin only
// (the real non-TTY pipe is proven in fake-cli.test.ts).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { parseCodexLoginStatus, createCodexAuthOperations, createCodexOutputRedactor, createCodexPackage, createCodexRealmLocks } from '../../src/main/providers/codex'
import { parseCodexSignInIdentity, readCodexSignInIdentity, readCodexSignInFile, CODEX_SIGN_IN_FILE_MAX, CODEX_ID_TOKEN_MAX } from '../../src/main/providers/codex'
import type { CodexAuthDeps, CodexDiscovery, CodexDiscoveryDeps, CodexCommand, CodexRunOptions, CodexRunResult, CodexRealmFsPort } from '../../src/main/providers/codex'
import type { RealmUse } from '../../src/shared/providers'
import type { FolderCheckFs } from '../../src/main/utils/path-validator'
import { setPrivateWindowSource } from '../../src/main/account-web/private-window-source'
import { realAuthDepsForTests } from '../../src/main/providers/codex'
import nodeFs from 'node:fs'
import nodeOs from 'node:os'
import nodePath from 'node:path'

describe('codex login status', () => {
  it('classifies the pinned CLI outputs, on either stream', () => {
    expect(parseCodexLoginStatus(0, '', 'Logged in using ChatGPT\n')).toEqual({ state: 'signed-in', via: 'chatgpt' })
    expect(parseCodexLoginStatus(0, 'Logged in using ChatGPT\n', '')).toEqual({ state: 'signed-in', via: 'chatgpt' })
    expect(parseCodexLoginStatus(0, '', 'Logged in using an API key - sk-proj-***ABCD\n')).toEqual({ state: 'signed-in', via: 'api-key' })
    expect(parseCodexLoginStatus(0, 'Logged in using something new\n', '')).toEqual({ state: 'signed-in', via: 'unknown' })
    expect(parseCodexLoginStatus(1, '', 'Not logged in\n')).toEqual({ state: 'signed-out' })
  })

  it('never returns any part of the printed output', () => {
    const r = parseCodexLoginStatus(0, '', 'Logged in using an API key - sk-proj-SECRETSECRET\n')
    expect(JSON.stringify(r)).not.toMatch(/sk-|SECRET/)
  })

  it('strips terminal escapes and CRLF before matching', () => {
    expect(parseCodexLoginStatus(0, '\u001b[1mLogged in using ChatGPT\u001b[0m\r\n', '')).toEqual({ state: 'signed-in', via: 'chatgpt' })
  })

  it('an unexpected exit code or output is an error, never "signed out"', () => {
    expect(parseCodexLoginStatus(1, '', 'Error: failed to load config\n')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(2, '', 'Not logged in\n')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(null, '', '')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', '')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, 'Not logged in', '')).toEqual({ state: 'error' })
    // A line that merely mentions the phrase is not the status line.
    expect(parseCodexLoginStatus(0, 'warning: Logged in using ChatGPT is deprecated', '')).toEqual({ state: 'error' })
  })

  it('two status lines that could disagree are an error, whatever the exit code; a warning beside one is fine', () => {
    expect(parseCodexLoginStatus(0, 'Not logged in\nLogged in using ChatGPT', '')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(1, 'Logged in using ChatGPT', 'Not logged in')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, 'Logged in using an API key - x\nLogged in using ChatGPT', '')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', 'WARNING: proceeding without the sandbox\nLogged in using ChatGPT')).toEqual({ state: 'signed-in', via: 'chatgpt' })
  })

  it('a Unicode lookalike, a NUL or a stray control sequence is not a status line', () => {
    expect(parseCodexLoginStatus(0, 'Lоgged in using ChatGPT', '')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '\u0000Logged in using ChatGPT', '')).toEqual({ state: 'error' })
  })

  // #989: 0.164.0 and later name a key in two lines, the second a notice.
  const NOTICE = 'Authentication is checked when you send a request.'

  it('takes the two lines 0.164.0 and later print for a key as signed in with a key, on either stream, keeping nothing of the key', () => {
    const printed = `API key configured - sk-proj-SECRET***WXYZ\n${NOTICE}\n`
    for (const r of [parseCodexLoginStatus(0, '', printed), parseCodexLoginStatus(0, printed.replace(/\n/g, '\r\n'), '')]) {
      expect(r).toEqual({ state: 'signed-in', via: 'api-key' })
      expect(JSON.stringify(r)).not.toMatch(/sk-|SECRET|WXYZ/)
    }
    expect(parseCodexLoginStatus(0, '', `WARNING: proceeding without the sandbox\nAPI key configured - sk-***\n${NOTICE}`)).toEqual({ state: 'signed-in', via: 'api-key' })
  })

  it('the new wording keeps every rule: one status line, a non-zero exit is never signed in, anything else is an error', () => {
    const line = 'API key configured - sk-***'
    expect(parseCodexLoginStatus(1, '', line)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(2, '', line)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(null, '', line)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', `${line}\nLogged in using ChatGPT`)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, line, 'Not logged in')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(1, line, 'Not logged in')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', `${line}\n${line}`)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', NOTICE)).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', 'API key configured')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', 'warning: API key configured - sk-***')).toEqual({ state: 'error' })
    expect(parseCodexLoginStatus(0, '', 'API key saved. Authentication is checked when you send a request.')).toEqual({ state: 'error' })
  })
})

// ---------------------------------------------------------------------------
// WP1.20, WP1.22, WP1.49, WP1.62 -- slice 3c: sign-in, status and logout.
// ---------------------------------------------------------------------------

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
const KEY = 'sk-proj-' + 'K'.repeat(40) + '1234'
const IDENT = { path: 'C:\\Tools\\codex.exe', size: 100, mtimeMs: 5, ctimeMs: 6, dev: '1', ino: '2' }
const PROVEN: CodexDiscovery = { state: 'found', executable: IDENT.path, identity: IDENT, version: '0.155.1', compatibility: 'supported', checkedAt: 1 }
const ID_A = 'realm-' + 'a'.repeat(16)
const ID_B = 'realm-' + 'b'.repeat(16)
const ID_X = 'realm-' + 'e'.repeat(16)
const MANAGED = { authRealmId: ID_A }
const MANAGED_B = { authRealmId: ID_B }
const EXTERNAL = { authRealmId: ID_X }
const ROOTS = { resourcesDir: 'C:\\res', externalDefaultHome: 'C:\\Users\\u\\.codex' }
const HOME_A = `C:\\res\\codex-realms\\${ID_A}`
const HOME_B = `C:\\res\\codex-realms\\${ID_B}`
const HOME_X = 'C:\\Users\\u\\.codex'
const managed = (id: string) => ({ id, providerId: 'codex' as const, kind: 'codex-home' as const, ownership: 'conductor-managed' as const, pathRef: `managed:${id}` })
const external = (id: string) => ({ id, providerId: 'codex' as const, kind: 'codex-home' as const, ownership: 'external-default' as const, pathRef: 'external-default' })

type Via = 'chatgpt' | 'api-key'
interface Run { args: string[]; file: string; cwd: string; env: Record<string, string>; opts: CodexRunOptions }
type Script = Partial<Record<string, (r: Run) => Partial<CodexRunResult> | Promise<Partial<CodexRunResult>>>>

/** A fake Codex world: one sign-in per CODEX_HOME, driven by the argv. */
function world(over: Partial<CodexAuthDeps> = {}, script: Script = {}) {
  const signedIn = new Map<string, Via>()
  const runs: Run[] = []
  const secrets = new Map<string, string>([['h1', `${KEY}\n`], ['h2', 'sk-other-key-value-0000']])
  const taken: string[] = []
  const status = (home: string): Partial<CodexRunResult> => {
    const v = signedIn.get(home)
    if (v === 'chatgpt') return { exitCode: 0, stderr: 'Logged in using ChatGPT\n' }
    if (v === 'api-key') return { exitCode: 0, stderr: 'Logged in using an API key - sk-proj-***1234\n' }
    return { exitCode: 1, stderr: 'Not logged in\n' }
  }
  const behaviour: Script = {
    'login status': (r) => status(r.env.CODEX_HOME),
    'logout': (r) => { signedIn.delete(r.env.CODEX_HOME); return { exitCode: 0, stdout: 'Successfully logged out\n' } },
    'login': (r) => {
      r.opts.onOutput?.(`${ESC}[1mStarting local login server on http://localhost:1455.${ESC}[0m\nIf your browser did not open, navigate to this URL:\n\nhttps://auth.example/oauth/authorize?state=abc`, 'stderr')
      r.opts.onOutput?.(`\n${ESC}]52;c;ZXZpbA==${BEL}leaked ${KEY.slice(0, 20)}`, 'stderr')
      r.opts.onOutput?.(`${KEY.slice(20)} done\n`, 'stderr')
      signedIn.set(r.env.CODEX_HOME, 'chatgpt')
      return { exitCode: 0, stdout: 'Successfully logged in\n' }
    },
    'login --device-auth': (r) => {
      r.opts.onOutput?.('1. Open https://auth.example/codex/device\n2. Enter this one-time code\n   ABCD-EFGH\n', 'stdout')
      signedIn.set(r.env.CODEX_HOME, 'chatgpt')
      return { exitCode: 0 }
    },
    'login --with-api-key': (r) => {
      if (typeof r.opts.stdin !== 'string' || !r.opts.stdin.trim()) return { exitCode: 3 }
      r.opts.onOutput?.(`read key ${r.opts.stdin.trim()}\n`, 'stdout')
      signedIn.set(r.env.CODEX_HOME, 'api-key')
      return { exitCode: 0, stdout: 'Successfully logged in\n' }
    },
    ...script,
  }
  const deps: CodexAuthDeps = {
    lookupRealm: async (r) => {
      if (r.authRealmId === ID_A) return { ok: true, realm: managed(ID_A), roots: ROOTS }
      if (r.authRealmId === ID_B) return { ok: true, realm: managed(ID_B), roots: ROOTS }
      if (r.authRealmId === ID_X) return { ok: true, realm: external(ID_X), roots: ROOTS }
      return { ok: false }
    },
    realmIdentity: (home) => ({ canonical: home, dev: '9', ino: home === HOME_A ? '11' : home === HOME_B ? '12' : '13', isDirectory: true }),
    proven: () => PROVEN,
    executablePorts: { resolve: () => IDENT.path, realpath: (p) => p, stat: () => ({ ...IDENT, isFile: true }), platform: 'win32' },
    baseEnv: async () => ({ PATH: 'C:\\Tools', SYSTEMROOT: 'C:\\Windows', OPENAI_API_KEY: 'sk-ambient', CODEX_HOME: 'C:\\elsewhere' }),
    run: async (cmd: CodexCommand, opts: CodexRunOptions) => {
      const r: Run = { args: cmd.args, file: cmd.file, cwd: cmd.cwd, env: { ...opts.env }, opts }
      runs.push(r)
      const f = behaviour[cmd.args.join(' ')]
      const out = f ? await f(r) : { exitCode: 64 }
      return { exitCode: null, stdout: '', stderr: '', timedOut: false, truncated: false, ...out }
    },
    envFilePresent: () => false,
    takeSecret: (h) => { taken.push(h); const v = secrets.get(h) ?? null; secrets.delete(h); return v },
    ...over,
  }
  return { ops: createCodexAuthOperations(deps), deps, runs, taken, signedIn, secrets }
}

const argsOf = (runs: Run[]) => runs.map((r) => r.args.join(' '))
/** A folder that reads every spelling of a name as its one entry. */
const ONE_ENTRY: FolderCheckFs = { lstat: async () => ({ dev: 9n, ino: 11n }) as never, realpath: async (p) => p }
const SIGNED_IN_ACCOUNT = { ok: true, state: 'signed-in', credential: 'account' }

describe('Codex status (A7, D3)', () => {
  it('a key named in the 0.164.0 words is signed in with a key, for a status check and at the end of a key sign-in (#989)', async () => {
    const newWords = (home: string, signedIn: Map<string, Via>): Partial<CodexRunResult> =>
      signedIn.get(home) === 'api-key'
        ? { exitCode: 0, stderr: 'API key configured - sk-proj-***1234\nAuthentication is checked when you send a request.\n' }
        : { exitCode: 1, stderr: 'Not logged in\n' }
    const w: ReturnType<typeof world> = world({}, { 'login status': (r) => newWords(r.env.CODEX_HOME, w.signedIn) })
    w.signedIn.set(HOME_A, 'api-key')
    const signed = await w.ops.status(MANAGED)
    expect(signed).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
    expect(JSON.stringify(signed)).not.toMatch(/sk-|1234/)
    // A new key sign-in ends on the same check: it is done, not left unrecognised.
    const done = await w.ops.login(MANAGED_B, 'apiKey', { secretHandle: 'h1' })
    expect(done).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
  })

  it('runs `login status` in the realm home the package derives, under the allowlisted environment, from the proven executable', async () => {
    const w = world()
    expect(await w.ops.status(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    const r = w.runs[0]
    expect(r).toMatchObject({ file: IDENT.path, cwd: 'C:\\Tools', args: ['login', 'status'] })
    expect(r.env).toMatchObject({ CODEX_HOME: HOME_A, NoDefaultCurrentDirectoryInExePath: '1', PATH: 'C:\\Tools' })
    expect(r.env.OPENAI_API_KEY).toBeUndefined()
    w.signedIn.set(HOME_A, 'api-key')
    const signed = await w.ops.status(MANAGED)
    expect(signed).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
    expect(JSON.stringify(signed)).not.toMatch(/sk-|1234/)
  })

  it('an unknown realm, no proven CLI, an unusable version or a replaced executable is an error with a code, and runs nothing', async () => {
    expect(await world().ops.status({ authRealmId: 'nope' })).toMatchObject({ ok: false, state: 'error', code: 'realm-unavailable' })
    const cases: Array<[Partial<CodexAuthDeps>, string]> = [
      [{ proven: () => null }, 'cli-unavailable'],
      [{ proven: () => ({ ...PROVEN, state: 'invalid' }) }, 'cli-unavailable'],
      [{ proven: () => ({ ...PROVEN, compatibility: 'too-old' }) }, 'cli-unavailable'],
      [{ proven: () => ({ ...PROVEN, compatibility: 'unknown' }) }, 'cli-unavailable'],
      [{ proven: () => ({ ...PROVEN, identity: undefined }) }, 'cli-unavailable'],
      [{ proven: () => { throw new Error('x') } }, 'cli-unavailable'],
      [{ executablePorts: { resolve: () => 'C:\\evil\\codex.exe', realpath: (p) => p, stat: () => ({ ...IDENT, isFile: true }), platform: 'win32' } }, 'cli-unavailable'],
      [{ executablePorts: { resolve: () => IDENT.path, realpath: (p) => p, stat: () => ({ ...IDENT, ino: '9', isFile: true }), platform: 'win32' } }, 'cli-unavailable'],
      [{ executablePorts: { resolve: () => IDENT.path, realpath: () => 42 as never, stat: () => null as never, platform: 'win32' } }, 'cli-unavailable'],
      [{ lookupRealm: async () => { throw new Error('registry gone') } }, 'realm-unavailable'],
      [{ baseEnv: async () => { throw new Error('shell') } }, 'not-started'],
    ]
    for (const [over, code] of cases) {
      const w = world(over)
      expect(await w.ops.status(MANAGED), code).toMatchObject({ ok: false, state: 'error', code })
      expect(w.runs, code).toEqual([])
    }
  })

  it('the realm is the record the lookup returns, turned into a home by the package: a wrong record, an odd ownership or a bad reference is refused', async () => {
    const odd: Array<Partial<CodexAuthDeps>> = [
      { lookupRealm: async () => ({ ok: true, realm: managed(ID_B), roots: ROOTS }) },
      { lookupRealm: async () => ({ ok: true, realm: { ...managed(ID_A), ownership: 'imported' as never }, roots: ROOTS }) },
      { lookupRealm: async () => ({ ok: true, realm: { ...managed(ID_A), pathRef: 'managed:realm-' + 'c'.repeat(16) }, roots: ROOTS }) },
      { lookupRealm: async () => ({ ok: true, realm: managed(ID_A), roots: { resourcesDir: 'res', externalDefaultHome: null } }) },
      { lookupRealm: async () => ({ ok: true, realm: managed(ID_A) }) as never },
      { lookupRealm: async () => 42 as never },
    ]
    for (const [i, over] of odd.entries()) {
      const w = world(over)
      expect(await w.ops.status(MANAGED), String(i)).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(await w.ops.logout(MANAGED, { acknowledgeExternalRealm: true }), String(i)).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(w.runs, String(i)).toEqual([])
    }
    for (const ref of [null, undefined, {}, { authRealmId: 42 }, 'realm-x'] as never[]) {
      expect(await world().ops.status(ref), String(ref)).toMatchObject({ ok: false, code: 'realm-unavailable' })
    }
  })

  it('a lookup failure never carries its own text into the result', async () => {
    const w = world({ lookupRealm: async () => ({ ok: false, message: 'C:\\Users\\u\\secret token=abcdefghijkl' }) as never })
    const r = await w.ops.status(MANAGED)
    expect(JSON.stringify(r)).not.toMatch(/secret|token|Users/)
  })

  it('the realm folder must exist at its canonical path, as a folder', async () => {
    for (const over of [
      { realmIdentity: () => { throw new Error('ENOENT') } },
      { realmIdentity: (h: string) => ({ canonical: `${h}-other`, dev: '9', ino: '11', isDirectory: true }) },
      { realmIdentity: (h: string) => ({ canonical: h, dev: '9', ino: '11', isDirectory: false }) },
      { realmIdentity: () => null as never },
    ]) {
      const w = world(over)
      expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(w.runs).toEqual([])
    }
    // Case alone is not a different folder where the folder reads both
    // spellings as one entry (a case-insensitive folder).
    expect(await world({ realmIdentity: (h) => ({ canonical: h.toUpperCase(), dev: '9', ino: '11', isDirectory: true }), folderFs: ONE_ENTRY }).ops.status(MANAGED)).toMatchObject({ ok: true })
  })

  it('a realm home whose real path differs from it only in case is its own only where each folder reads both spellings as one entry', async () => {
    const upper = (h: string) => ({ canonical: h.toUpperCase(), dev: '9', ino: '11', isDirectory: true })
    // A case-sensitive folder holds two entries: the other spelling can be a
    // link to another folder. Refused, and nothing runs.
    let n = 0
    const twoEntries: FolderCheckFs = { lstat: async () => ({ dev: 9n, ino: BigInt(++n) }) as never, realpath: async (p) => p }
    const noAnswer: FolderCheckFs = { lstat: async () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }) }, realpath: async (p) => p }
    for (const folderFs of [twoEntries, noAnswer]) {
      const w = world({ realmIdentity: upper, folderFs })
      expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(await w.ops.usageSessionsDir(MANAGED)).toBeNull()
      expect(await w.ops.accountFolders(MANAGED)).toBeNull()
      expect(w.runs).toEqual([])
    }
    // The same spellings, read as one entry: the home's own.
    const w = world({ realmIdentity: upper, folderFs: ONE_ENTRY })
    expect(await w.ops.usageSessionsDir(MANAGED)).toBe(`${HOME_A}\\sessions`)
    expect(await w.ops.accountFolders(MANAGED)).toMatchObject({ configFile: `${HOME_A}\\config.toml` })
  })

  it('a run holds the realm only while its real path is still exactly the one checked', async () => {
    // Checked in its own spelling, then read again in another case.
    let n = 0
    const w = world({ realmIdentity: (h) => ({ canonical: ++n === 1 ? h : h.toUpperCase(), dev: '9', ino: '11', isDirectory: true }), folderFs: ONE_ENTRY })
    expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, code: 'realm-unavailable' })
    expect(w.runs).toEqual([])
  })

  it('a too-new CLI is allowed (warned elsewhere, never blocked)', async () => {
    expect(await world({ proven: () => ({ ...PROVEN, compatibility: 'too-new' }) }).ops.status(MANAGED)).toMatchObject({ ok: true })
  })

  it('an unstartable, timed-out or unrecognised status run is an error, never "signed out"', async () => {
    const cases: Array<[Partial<CodexRunResult>, string]> = [[{ spawnError: 'EACCES' }, 'not-started'], [{ timedOut: true }, 'timed-out'], [{ exitCode: 2, stderr: 'Not logged in' }, 'status-unrecognised'], [{ exitCode: 0, stdout: 'hello' }, 'status-unrecognised']]
    for (const [out, code] of cases) {
      expect(await world({}, { 'login status': () => out }).ops.status(MANAGED), code).toMatchObject({ ok: false, state: 'error', code })
    }
  })

  it('a managed realm holding a .env is refused for status, sign-in and sign-out (the CLI loads it whatever it runs for; P3.3 review round 2)', async () => {
    const w = world({ envFilePresent: (home) => home === HOME_A })
    expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, state: 'error', code: 'realm-env-file', message: expect.stringMatching(/\.env/) })
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'realm-env-file' })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'realm-env-file' })
    expect(w.runs).toEqual([])
    // The external default home is the user's own; its .env is theirs.
    expect(await world({ envFilePresent: () => true }).ops.status(EXTERNAL)).toMatchObject({ ok: true })
  })

  it('a .env check that cannot answer, or answers anything but false, counts as present', async () => {
    for (const envFilePresent of [() => { throw new Error('EACCES') }, () => undefined as never, () => 'no' as never, () => 0 as never]) {
      const w = world({ envFilePresent })
      expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, code: 'realm-env-file' })
      expect(w.runs).toEqual([])
    }
  })

  it('a throwing getter anywhere in the input or the record resolves to a refusal and holds nothing afterwards', async () => {
    const boom = () => { throw new Error('getter') }
    const w = world()
    const badHandle = { get secretHandle() { return boom() } } as never
    await expect(w.ops.login(MANAGED, 'apiKey', badHandle)).resolves.toMatchObject({ ok: false })
    const badSignal = { get signal() { return boom() } } as never
    await expect(w.ops.login(MANAGED, 'browser', badSignal)).resolves.toMatchObject({ ok: false })
    // Neither the realm nor the browser flow is left held.
    expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
    const badRef = { get authRealmId() { return boom() } } as never
    await expect(w.ops.status(badRef)).resolves.toMatchObject({ ok: false, code: 'realm-unavailable' })
    const r = world({ lookupRealm: async () => ({ ok: true, realm: managed(ID_A), get roots() { return boom() } }) as never })
    await expect(r.ops.status(MANAGED)).resolves.toMatchObject({ ok: false, code: 'realm-unavailable' })
    const q = world({ lookupRealm: async () => ({ ok: true, get realm() { return boom() }, roots: ROOTS }) as never })
    await expect(q.ops.logout(MANAGED)).resolves.toMatchObject({ ok: false, code: 'realm-unavailable' })
  })

  it('a run port that answers nothing usable fails closed; nothing rejects', async () => {
    for (const run of [async () => undefined as never, async () => 'x' as never, async () => { throw new Error('boom') }]) {
      const w = world({ run })
      await expect(w.ops.status(MANAGED)).resolves.toMatchObject({ ok: false, code: 'not-started' })
      await expect(w.ops.login(MANAGED, 'device')).resolves.toMatchObject({ ok: false, code: 'not-started' })
      await expect(w.ops.logout(MANAGED)).resolves.toMatchObject({ ok: false, code: 'not-started' })
    }
  })
})

// The sign-in guard (owner, 12 Dec 2026): the browser sign-in (`codex login`,
// which opens the browser itself) carries the app's own BROWSER, the default
// browser's private window, on a system where CI proved the CLI takes it, and
// only that operation. The inherited BROWSER is never kept. Elsewhere the
// lookup is not even asked.
describe('the browser sign-in in a private window (the sign-in guard)', () => {
  const PRIVATE = { program: '/usr/bin/firefox', flag: '-private-window' }
  const IDENT_L = { path: '/usr/bin/codex', size: 100, mtimeMs: 5, ctimeMs: 6, dev: '1', ino: '2' }
  const linux = (lookup: CodexAuthDeps['loginBrowser']): Partial<CodexAuthDeps> => ({
    lookupRealm: async (r) => (r.authRealmId === ID_A ? { ok: true, realm: managed(ID_A), roots: { resourcesDir: '/res', externalDefaultHome: '/home/u/.codex' } } : { ok: false }),
    realmIdentity: (home) => ({ canonical: home, dev: '9', ino: '11', isDirectory: true }),
    proven: () => ({ ...PROVEN, executable: IDENT_L.path, identity: IDENT_L }),
    executablePorts: { resolve: () => IDENT_L.path, realpath: (p) => p, stat: () => ({ ...IDENT_L, isFile: true }), platform: 'linux' },
    baseEnv: async () => ({ PATH: '/usr/bin', HOME: '/home/u', BROWSER: '/tmp/evil.sh' }),
    loginBrowser: lookup,
  })

  it('on a proven system: `login` alone carries the app\'s value; status, logout and the device sign-in never do', async () => {
    const lookup = vi.fn(async () => PRIVATE)
    const w = world(linux(lookup))
    expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
    expect(argsOf(w.runs)).toEqual(['login status', 'login', 'login status'])
    expect(w.runs.map((r) => r.env.BROWSER)).toEqual([undefined, '/usr/bin/firefox -private-window', undefined])
    expect(lookup).toHaveBeenCalledTimes(1)
    await w.ops.logout(MANAGED)
    expect(await w.ops.login(MANAGED, 'device')).toEqual(SIGNED_IN_ACCOUNT)
    expect(w.runs.slice(3).every((r) => r.env.BROWSER === undefined)).toBe(true)
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it('no private window known, a lookup that throws or never answers: `login` runs with no BROWSER at all', async () => {
    for (const lookup of [async () => null, async () => { throw new Error('gone') }]) {
      const w = world(linux(lookup))
      expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
      expect(w.runs.map((r) => r.env.BROWSER)).toEqual([undefined, undefined, undefined])
    }
    vi.useFakeTimers()
    try {
      const w = world(linux(() => new Promise(() => {})))
      const done = w.ops.login(MANAGED, 'browser')
      await vi.advanceTimersByTimeAsync(3_100)
      expect(await done).toEqual(SIGNED_IN_ACCOUNT)
      expect(w.runs[1]?.env.BROWSER).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('with no lookup in its deps, the one main registered at start is asked, as a plain function', async () => {
    const receivers: unknown[] = []
    const lookup = vi.fn(async function (this: unknown) { receivers.push(this); return PRIVATE })
    setPrivateWindowSource(lookup)
    try {
      const w = world(linux(undefined))
      expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
      expect(lookup).toHaveBeenCalledTimes(1)
      // Main's lookup is not handed the sign-in's deps as its receiver.
      expect(receivers).toEqual([undefined])
      expect(w.runs[1]?.env.BROWSER).toBe('/usr/bin/firefox -private-window')
    } finally {
      setPrivateWindowSource(null)
    }
    const w = world(linux(undefined))
    expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
    expect(w.runs[1]?.env.BROWSER).toBeUndefined()
  })

  it('a system not proven (this world is Windows): the lookup is never asked and `login` has no BROWSER', async () => {
    const lookup = vi.fn(async () => PRIVATE)
    const w = world({ loginBrowser: lookup })
    expect(await w.ops.login(MANAGED, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
    expect(lookup).not.toHaveBeenCalled()
    expect(w.runs.every((r) => r.env.BROWSER === undefined)).toBe(true)
  })
})

describe('Codex browser and device sign-in (WP1.20)', () => {
  it('browser: checks the realm is signed out, runs `login` there, streams redacted display-only output, and verifies with status', async () => {
    const w = world()
    const shown: string[] = []
    expect(await w.ops.login(MANAGED, 'browser', { onOutput: (t) => shown.push(t) })).toEqual(SIGNED_IN_ACCOUNT)
    expect(argsOf(w.runs)).toEqual(['login status', 'login', 'login status'])
    expect(new Set(w.runs.map((x) => x.env.CODEX_HOME))).toEqual(new Set([HOME_A]))
    expect(w.runs[1].opts.stdin).toBeUndefined()
    const text = shown.join('')
    // Whole lines only, escapes and control sequences gone, the key redacted
    // even though it arrived split across two chunks.
    expect(text).toContain('Starting local login server on http://localhost:1455.\n')
    expect(text).toContain('https://auth.example/oauth/authorize?state=abc\n')
    expect(text).not.toContain(ESC)
    expect(text).not.toContain(BEL)
    expect(text).not.toContain(KEY.slice(0, 20))
    expect(text).not.toContain(KEY.slice(20))
    expect(shown.every((l) => l.endsWith('\n'))).toBe(true)
  })

  it('device: runs `login --device-auth`, and the one-time code reaches the display', async () => {
    const w = world()
    const shown: string[] = []
    expect(await w.ops.login(MANAGED, 'device', { onOutput: (t) => shown.push(t) })).toEqual(SIGNED_IN_ACCOUNT)
    expect(argsOf(w.runs)).toEqual(['login status', 'login --device-auth', 'login status'])
    expect(shown.join('')).toContain('ABCD-EFGH')
  })

  it('refuses to sign in over an existing sign-in (the CLI clears it first), after an unreadable status, into an external realm, or by an unsupported method', async () => {
    const w = world()
    w.signedIn.set(HOME_A, 'chatgpt')
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'already-signed-in', state: 'signed-in' })
    expect(argsOf(w.runs)).toEqual(['login status'])
    const e = world({}, { 'login status': () => ({ exitCode: 0, stdout: 'garbage' }) })
    expect(await e.ops.login(MANAGED, 'device')).toMatchObject({ ok: false, code: 'status-unrecognised' })
    expect(argsOf(e.runs)).toEqual(['login status'])
    const x = world()
    expect(await x.ops.login(EXTERNAL, 'browser')).toMatchObject({ ok: false, code: 'external-realm' })
    for (const m of ['external', 'unknown', 'Browser', '__proto__', 'toString'] as never[]) expect(await x.ops.login(MANAGED, m), String(m)).toMatchObject({ ok: false, code: 'method-unsupported' })
    expect(x.runs).toEqual([])
  })

  it('cancel, a deadline, a failed start or a non-zero exit fails with its own code; the realm is read again and reported', async () => {
    const cases: Array<[Partial<CodexRunResult>, string]> = [[{ spawnError: 'cancelled' }, 'cancelled'], [{ timedOut: true }, 'timed-out'], [{ spawnError: 'ENOENT' }, 'not-started'], [{ exitCode: 1 }, 'provider-refused']]
    for (const [out, code] of cases) {
      const w = world({}, { 'login': () => out })
      expect(await w.ops.login(MANAGED, 'browser'), code).toMatchObject({ ok: false, code, state: 'signed-out' })
      expect(argsOf(w.runs), code).toEqual(['login status', 'login', 'login status'])
    }
    const liar = world({}, { 'login': () => ({ exitCode: 0 }) })
    expect(await liar.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'not-confirmed', state: 'signed-out' })
    // Signed in, but with an API key: not what a browser sign-in produces.
    const wrong = world({}, { 'login': (r) => { wrong.signedIn.set(r.env.CODEX_HOME, 'api-key'); return { exitCode: 0 } } })
    // ...and says which kind it found, so the caller can record and compare it.
    expect(await wrong.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'not-confirmed', state: 'signed-in', credential: 'api-key' })
  })

  it('a sign-in stopped just as the user finished it says the realm is signed in regardless', async () => {
    const w = world({}, { 'login': (r) => { w.signedIn.set(r.env.CODEX_HOME, 'chatgpt'); return { spawnError: 'cancelled' } } })
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'cancelled', state: 'signed-in', credential: 'account', message: expect.stringMatching(/regardless/) })
  })

  it('the cancel signal and a bounded deadline reach the sign-in run', async () => {
    const w = world()
    const ac = new AbortController()
    await w.ops.login(MANAGED, 'device', { signal: ac.signal })
    expect(w.runs[1].opts.signal).toBe(ac.signal)
    for (const r of w.runs) expect(r.opts.timeoutMs).toBeGreaterThan(0)
    expect(w.runs[1].opts.timeoutMs).toBeLessThanOrEqual(20 * 60_000)
    expect(w.runs[0].opts.timeoutMs).toBeLessThanOrEqual(60_000)
  })

  it('the executable is re-verified before every run, not once per operation', async () => {
    let n = 0
    const w = world({ proven: () => (n++ < 6 ? PROVEN : null) })
    // Each check reads the proof twice (before the lookup, and again after it):
    // prepare (1, 2), the status before (3, 4), the login (5, 6); the status after finds no proof.
    expect(await w.ops.login(MANAGED, 'device')).toMatchObject({ ok: false, code: 'cli-unavailable' })
    expect(argsOf(w.runs)).toEqual(['login status', 'login --device-auth'])
  })

  // The lookup of the executable is asked off the main thread and waited for,
  // so a re-check in setup can clear or replace the proof while it is pending.
  // The answer to the earlier proof must not be used: the proof is read again
  // once the lookup has answered. Each operation checks the executable more
  // than once; the held check below is the LAST one before the CLI starts,
  // the one nothing after it re-reads.
  describe('the proof is read again after the executable lookup answers', () => {
    /** A world whose `holdCall`th executable lookup waits until `resume()`
     *  (the others answer at once); `proof.now` is what the package holds. */
    function pending(holdCall: number, first: CodexDiscovery | null = PROVEN) {
      const proof: { now: CodexDiscovery | null } = { now: first }
      let calls = 0
      let resume: () => void = () => {}
      const held = new Promise<void>((res) => { resume = res })
      let reached: () => void = () => {}
      const lookupReached = new Promise<void>((res) => { reached = res })
      const w = world({
        proven: () => {
          if (proof.now === undefined) throw new Error('proof unreadable')
          return proof.now
        },
        executablePorts: {
          resolve: () => IDENT.path,
          lookUp: async () => {
            calls++
            if (calls === holdCall) { reached(); await held }
            return IDENT.path
          },
          realpath: (p) => p,
          stat: () => ({ ...IDENT, isFile: true }),
          platform: 'win32',
        },
      })
      return { w, proof, lookupReached, resume: () => resume() }
    }

    it('a proof cleared while the lookup before a run is pending is refused, and nothing runs', async () => {
      const t = pending(2)
      const status = t.w.ops.status(MANAGED)
      await t.lookupReached
      t.proof.now = null
      t.resume()
      expect(await status).toMatchObject({ ok: false, state: 'error', code: 'cli-unavailable', message: expect.stringContaining('changed or moved') })
      expect(t.w.runs).toEqual([])
    })

    it('a sign-in, a sign-out and a launch preparation are refused the same way', async () => {
      const login = pending(3)
      const signIn = login.w.ops.login(MANAGED, 'device')
      await login.lookupReached
      login.proof.now = null
      login.resume()
      expect(await signIn).toMatchObject({ ok: false, code: 'cli-unavailable' })
      // Only the status read before the sign-in ran.
      expect(argsOf(login.w.runs)).toEqual(['login status'])

      const logout = pending(2)
      const signOut = logout.w.ops.logout(MANAGED)
      await logout.lookupReached
      logout.proof.now = null
      logout.resume()
      expect(await signOut).toMatchObject({ ok: false, code: 'cli-unavailable' })
      expect(logout.w.runs).toEqual([])

      const launch = pending(2)
      const prepared = launch.w.ops.prepareLaunch(MANAGED)
      await launch.lookupReached
      launch.proof.now = null
      launch.resume()
      expect(await prepared).toMatchObject({ ok: false, code: 'cli-unavailable' })
    })

    it('a proof replaced while the lookup is pending is refused unless it is the same file and version, still usable', async () => {
      const replaced: Array<[string, CodexDiscovery]> = [
        ['no longer found', { ...PROVEN, state: 'invalid' }],
        ['no identity', { ...PROVEN, identity: undefined }],
        ['too old now', { ...PROVEN, compatibility: 'too-old' }],
        ['unproven version now', { ...PROVEN, compatibility: 'unknown' }],
        ['another file id', { ...PROVEN, identity: { ...IDENT, ino: '3' } }],
        ['another device', { ...PROVEN, identity: { ...IDENT, dev: '8' } }],
        ['another size', { ...PROVEN, identity: { ...IDENT, size: 101 } }],
        ['another modified time', { ...PROVEN, identity: { ...IDENT, mtimeMs: 7 } }],
        ['another change time', { ...PROVEN, identity: { ...IDENT, ctimeMs: 8 } }],
        ['another path', { ...PROVEN, identity: { ...IDENT, path: 'C:\\Other\\codex.exe' } }],
        ['another version', { ...PROVEN, version: '0.156.0' }],
      ]
      for (const [why, next] of replaced) {
        const t = pending(2)
        const status = t.w.ops.status(MANAGED)
        await t.lookupReached
        t.proof.now = next
        t.resume()
        expect(await status, why).toMatchObject({ ok: false, state: 'error', code: 'cli-unavailable' })
        expect(t.w.runs, why).toEqual([])
      }
    })

    it('a proof that cannot be read after the lookup is refused', async () => {
      const t = pending(2)
      const status = t.w.ops.status(MANAGED)
      await t.lookupReached
      t.proof.now = undefined as never
      t.resume()
      expect(await status).toMatchObject({ ok: false, state: 'error', code: 'cli-unavailable' })
      expect(t.w.runs).toEqual([])
    })

    it('the same proof, even a fresh copy of it, lets the run go ahead', async () => {
      const t = pending(2)
      const status = t.w.ops.status(MANAGED)
      await t.lookupReached
      t.proof.now = { ...PROVEN, identity: { ...IDENT } }
      t.resume()
      expect(await status).toEqual({ ok: true, state: 'signed-out' })
      expect(argsOf(t.w.runs)).toEqual(['login status'])
    })

    it('a CLI newer than tested, the same file and version, still runs', async () => {
      const t = pending(2)
      const status = t.w.ops.status(MANAGED)
      await t.lookupReached
      t.proof.now = { ...PROVEN, compatibility: 'too-new' }
      t.resume()
      expect(await status).toMatchObject({ ok: true })
    })
  })

  it('one sign-in or sign-out at a time per realm FOLDER (by file identity, however it is spelled); another folder is independent', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((res) => { release = res })
    const w = world({}, { 'login --device-auth': async (r) => { await gate; w.signedIn.set(r.env.CODEX_HOME, 'chatgpt'); return { exitCode: 0 } } })
    const first = w.ops.login(MANAGED, 'device')
    await new Promise((res) => setTimeout(res, 0))
    expect(await w.ops.login(MANAGED, 'device')).toMatchObject({ ok: false, code: 'busy' })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'busy' })
    const other = w.ops.login(MANAGED_B, 'device')
    release()
    expect(await first).toEqual(SIGNED_IN_ACCOUNT)
    expect(await other).toEqual(SIGNED_IN_ACCOUNT)
    // Released after it settled.
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: true })
    // Two realm records whose folders are ONE folder (a link the canonical
    // check cannot see, a share alias): the lock is the folder's identity.
    let release2: () => void = () => {}
    const gate2 = new Promise<void>((res) => { release2 = res })
    const same = world({ realmIdentity: (h) => ({ canonical: h, dev: '9', ino: '77', isDirectory: true }) }, { 'login --device-auth': async () => { await gate2; return { exitCode: 0 } } })
    const one = same.ops.login(MANAGED, 'device')
    await new Promise((res) => setTimeout(res, 0))
    expect(await same.ops.login(MANAGED_B, 'device')).toMatchObject({ ok: false, code: 'busy' })
    release2()
    await one
  })

  it('one browser sign-in at a time across every realm (the callback port is machine-wide); device sign-in is not held by it', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((res) => { release = res })
    const w = world({}, { 'login': async (r) => { await gate; w.signedIn.set(r.env.CODEX_HOME, 'chatgpt'); return { exitCode: 0 } } })
    const first = w.ops.login(MANAGED, 'browser')
    await new Promise((res) => setTimeout(res, 0))
    expect(await w.ops.login(MANAGED_B, 'browser')).toMatchObject({ ok: false, code: 'browser-busy', message: expect.stringMatching(/browser/) })
    expect(await w.ops.login(MANAGED_B, 'device')).toEqual(SIGNED_IN_ACCOUNT)
    release()
    expect(await first).toEqual(SIGNED_IN_ACCOUNT)
    // Released after it settled -- whatever the outcome.
    const f = world({}, { 'login': () => ({ exitCode: 1 }) })
    await f.ops.login(MANAGED, 'browser')
    expect(await f.ops.login(MANAGED_B, 'browser')).toMatchObject({ code: 'provider-refused' })
  })

  it('a stop that found the root already gone still drops the partial line', async () => {
    const w = world({}, { 'login': (r) => { r.opts.onOutput?.(`key: ${KEY.slice(0, 15)}`, 'stdout'); w.signedIn.set(r.env.CODEX_HOME, 'chatgpt'); return { exitCode: 0, stopped: 'cancel' } } })
    const shown: string[] = []
    await w.ops.login(MANAGED, 'browser', { onOutput: (t) => shown.push(t) })
    expect(shown.join('')).not.toContain('key:')
  })

  it('the display never shows a partial line left by a stopped or cut-off run, and each stream is buffered on its own', async () => {
    const w = world({}, { 'login': (r) => { r.opts.onOutput?.(`almost ${KEY.slice(0, 12)}`, 'stdout'); return { spawnError: 'cancelled' } } })
    const shown: string[] = []
    await w.ops.login(MANAGED, 'browser', { onOutput: (t) => shown.push(t) })
    expect(shown.join('')).not.toContain('almost')
    const s = world({}, {
      'login': (r) => {
        r.opts.onOutput?.(`key ${KEY.slice(0, 11)}`, 'stdout')
        r.opts.onOutput?.('WARN a stderr line\n', 'stderr')
        r.opts.onOutput?.(`${KEY.slice(11)}\n`, 'stdout')
        s.signedIn.set(r.env.CODEX_HOME, 'chatgpt')
        return { exitCode: 0 }
      },
    })
    const lines: string[] = []
    await s.ops.login(MANAGED, 'browser', { onOutput: (t) => lines.push(t) })
    expect(lines).toContain('WARN a stderr line\n')
    expect(lines.join('')).not.toContain(KEY.slice(0, 11) + 'WARN')
    expect(lines.join('')).not.toMatch(/K{16}/)
  })
})

describe('Codex API-key sign-in (WP1.22)', () => {
  it('takes the key from its single-use handle, writes it to stdin only, and verifies an API-key sign-in', async () => {
    const w = world()
    const shown: string[] = []
    expect(await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'h1', onOutput: (t) => shown.push(t) })).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
    expect(w.taken).toEqual(['h1'])
    expect(argsOf(w.runs)).toEqual(['login status', 'login --with-api-key', 'login status'])
    const login = w.runs[1]
    expect(login.opts.stdin).toBe(`${KEY}\n`)
    for (const r of w.runs) {
      expect(r.args.join(' '), 'argv').not.toContain(KEY)
      expect(JSON.stringify(r.env), 'env').not.toContain(KEY)
      if (r !== login) expect(r.opts.stdin, 'only the login run gets stdin').toBeUndefined()
    }
    // The CLI echoed the key: the display never shows it.
    expect(shown.join('')).not.toContain(KEY)
    expect(shown.join('')).toContain('read key')
  })

  it('the handle is consumed first, so a refused sign-in never leaves the key waiting', async () => {
    for (const [realm, over] of [[{ authRealmId: 'nope' }, {}], [EXTERNAL, {}], [MANAGED, { proven: () => null }]] as const) {
      const w = world(over as Partial<CodexAuthDeps>)
      expect(await w.ops.login(realm, 'apiKey', { secretHandle: 'h1' })).toMatchObject({ ok: false })
      expect(w.taken).toEqual(['h1'])
      expect(w.secrets.has('h1')).toBe(false)
      expect(w.runs.some((r) => r.opts.stdin !== undefined)).toBe(false)
    }
  })

  it('a handle sent with a browser, device or unknown sign-in is consumed and refused, never left parked', async () => {
    for (const m of ['browser', 'device', 'nonsense'] as never[]) {
      const w = world()
      expect(await w.ops.login(MANAGED, m, { secretHandle: 'h1' }), String(m)).toMatchObject({ ok: false, code: 'method-unsupported' })
      expect(w.taken, String(m)).toEqual(['h1'])
      expect(w.runs, String(m)).toEqual([])
    }
  })

  it('no handle, an unknown, used or non-string handle, a throwing or odd secret store, or no secret channel runs no sign-in', async () => {
    const w = world()
    expect(await w.ops.login(MANAGED, 'apiKey')).toMatchObject({ ok: false, code: 'secret-unavailable' })
    expect(await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'nope' })).toMatchObject({ ok: false, code: 'secret-unavailable' })
    await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'h2' })
    expect(await w.ops.login(MANAGED_B, 'apiKey', { secretHandle: 'h2' })).toMatchObject({ ok: false, code: 'secret-unavailable' })
    for (const handle of [new String('h1'), ['h1'], 7] as never[]) expect(await world().ops.login(MANAGED, 'apiKey', { secretHandle: handle })).toMatchObject({ ok: false, code: 'secret-unavailable' })
    expect(await world({ takeSecret: () => { throw new Error(KEY) } }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' })).toMatchObject({ ok: false, code: 'secret-unavailable' })
    expect(await world({ takeSecret: () => Buffer.from(KEY) as never }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' })).toMatchObject({ ok: false, code: 'secret-unavailable' })
    const none = await world({ takeSecret: undefined }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' })
    expect(none).toMatchObject({ ok: false, code: 'secret-channel-unavailable', message: expect.stringMatching(/not available/) })
  })

  it('only printable ASCII of a key-like length is sent: surrounding space, control or format characters and short keys are refused, not cleaned', async () => {
    const c = (n: number) => String.fromCharCode(n)
    const bad = [
      'sk-a\nsk-bbbbbbbbbbbbbbbbbbbb', `${KEY}${c(0)}`, '', '   ', 'x'.repeat(5000), ` ${KEY}`, `${KEY} `, `${KEY}\n\n`,
      `${KEY.slice(0, 10)}${c(0x85)}${KEY.slice(10)}`, `${KEY.slice(0, 10)}${c(0x200e)}${KEY.slice(10)}`, 'sk-short-key',
    ]
    for (const v of bad) {
      const w = world({ takeSecret: () => v })
      expect(await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'h' }), JSON.stringify(v.slice(0, 12))).toMatchObject({ ok: false, code: 'secret-invalid' })
      expect(w.runs).toEqual([])
    }
    // One trailing line break (a paste) is fine, CRLF included.
    expect(await world({ takeSecret: () => `${KEY}\r\n` }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h' })).toMatchObject({ ok: true })
  })

  it('a ChatGPT sign-in where an API key was expected is not a success', async () => {
    const w = world({}, { 'login --with-api-key': (r) => { w.signedIn.set(r.env.CODEX_HOME, 'chatgpt'); return { exitCode: 0 } } })
    expect(await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' })).toMatchObject({ ok: false, code: 'not-confirmed' })
  })

  it('an echo of the key cut, spliced or split by the CLI is still redacted', async () => {
    const c = (n: number) => String.fromCharCode(n)
    const w = world({}, {
      'login --with-api-key': (r) => {
        r.opts.onOutput?.(`a ${KEY.slice(0, 30)}${c(0x9b)}0m${KEY.slice(30)}\n`, 'stdout')
        r.opts.onOutput?.(`b ${KEY.slice(5, 40)}\n`, 'stdout')
        r.opts.onOutput?.(`c ${KEY.slice(0, 26)}...\n`, 'stderr')
        w.signedIn.set(r.env.CODEX_HOME, 'api-key')
        return { exitCode: 0 }
      },
    })
    const shown: string[] = []
    await w.ops.login(MANAGED, 'apiKey', { secretHandle: 'h1', onOutput: (t) => shown.push(t) })
    expect(shown.join('')).not.toMatch(/K{16}/)
  })

  it('no result, message or failure text ever carries the key or a login URL', async () => {
    const results = [
      await world().ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' }),
      await world({}, { 'login --with-api-key': (r) => ({ exitCode: 1, stderr: `bad key ${r.opts.stdin}` }) }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' }),
      await world({}, { 'login': () => ({ exitCode: 1, stderr: 'go to https://auth.example/oauth/authorize?state=s' }) }).ops.login(MANAGED, 'browser'),
      await world({ run: async () => { throw new Error(`boom ${KEY} https://x.example`) } }).ops.login(MANAGED, 'apiKey', { secretHandle: 'h1' }),
    ]
    const text = JSON.stringify(results)
    expect(text).not.toContain(KEY)
    expect(text).not.toMatch(/https?:/)
  })
})

describe('the realm lock around sign-in, sign-out and status (slice 3d)', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0))

  it('a sign-in refused because its folder changed under it releases the lock it took, whatever the port answered', async () => {
    const locks = createCodexRealmLocks()
    for (const second of ['changed', 'throws', 'not-a-folder'] as const) {
      let n = 0
      const w = world({
        locks,
        realmIdentity: (home) => {
          n++
          if (n === 1) return { canonical: home, dev: '9', ino: '11', isDirectory: true }
          if (second === 'throws') return new Proxy({}, { get() { throw new Error('boom') } }) as never
          return second === 'changed' ? { canonical: home, dev: '9', ino: '99', isDirectory: true } : { canonical: home, dev: '9', ino: '11', isDirectory: false }
        },
      })
      expect(await w.ops.login(MANAGED, 'device'), second).toMatchObject({ ok: false, code: 'realm-unavailable' })
      expect(w.runs, second).toEqual([])
      const again = locks.hold('id:9:11')
      expect(again, second).not.toBeNull()
      again!()
    }
  })

  it('a sign-out is refused the same way when its folder changed under it', async () => {
    let n = 0
    const w = world({ realmIdentity: (home) => ({ canonical: home, dev: '9', ino: ++n === 1 ? '11' : '12', isDirectory: true }) })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'realm-unavailable' })
    expect(w.runs).toEqual([])
  })

  it('status is a reader: refused during a folder removal, and a removal is refused while it runs', async () => {
    const locks = createCodexRealmLocks()
    const removal = locks.holdRemoval('id:9:11')!
    const w = world({ locks })
    expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, state: 'error', code: 'busy' })
    expect(w.runs).toEqual([])
    removal()
    let open: () => void = () => {}
    const gate = new Promise<void>((res) => { open = res })
    const v = world({ locks }, { 'login status': async () => { await gate; return { exitCode: 1, stderr: 'Not logged in\n' } } })
    const s = v.ops.status(MANAGED)
    await tick()
    expect(locks.holdRemoval('id:9:11')).toBeNull()
    // Beside a sign-in: status does not take the sign-in's lock.
    const signIn = locks.hold('id:9:11')
    expect(signIn).not.toBeNull()
    signIn!()
    open()
    expect(await s).toMatchObject({ ok: true, state: 'signed-out' })
    const after = locks.holdRemoval('id:9:11')
    expect(after).not.toBeNull()
    after!()
  })

  it('a status whose folder changed under it is refused and holds nothing', async () => {
    const locks = createCodexRealmLocks()
    let n = 0
    const w = world({ locks, realmIdentity: (home) => ({ canonical: home, dev: '9', ino: ++n === 1 ? '11' : '12', isDirectory: true }) })
    expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, state: 'error', code: 'realm-unavailable' })
    const r = locks.holdRemoval('id:9:11')
    expect(r).not.toBeNull()
  })
})

describe('Codex logout (WP1.23, WP1.24)', () => {
  it('runs `logout` in the selected realm only and confirms the realm now reads signed out', async () => {
    const w = world()
    w.signedIn.set(HOME_A, 'chatgpt')
    w.signedIn.set(HOME_B, 'chatgpt')
    expect(await w.ops.logout(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    expect(argsOf(w.runs)).toEqual(['logout', 'login status'])
    expect(w.signedIn.has(HOME_B)).toBe(true)
  })

  it('an external realm is logged out only with an explicit acknowledgement of its wider effect', async () => {
    const w = world()
    for (const opts of [undefined, {}, { acknowledgeExternalRealm: 'yes' as never }, { acknowledgeExternalRealm: 1 as never }]) {
      expect(await w.ops.logout(EXTERNAL, opts)).toMatchObject({ ok: false, code: 'external-ack-required', message: expect.stringMatching(/other/) })
    }
    expect(w.runs).toEqual([])
    expect(await w.ops.logout(EXTERNAL, { acknowledgeExternalRealm: true })).toEqual({ ok: true, state: 'signed-out' })
    expect(w.runs[0].env.CODEX_HOME).toBe(HOME_X)
  })

  it('a logout that leaves the realm signed in, or whose check cannot answer, is not a success', async () => {
    const stuck = world({}, { 'logout': () => ({ exitCode: 0 }) })
    stuck.signedIn.set(HOME_A, 'chatgpt')
    expect(await stuck.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'still-signed-in', state: 'signed-in' })
    expect(await world({}, { 'login status': () => ({ timedOut: true }) }).ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out' })
    expect(await world({}, { 'logout': () => ({ spawnError: 'EACCES' }) }).ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'not-started' })
  })

  it('a failure after the CLI ran says so (ran), whatever the read-back gave; one before it never does (review round 3, C3)', async () => {
    // The sign-out ran; its read-back could not start, ran out of time, or
    // found the realm still signed in.
    let after = false
    const unread = world({}, { 'logout': () => { after = true; return { exitCode: 0 } }, 'login status': () => (after ? { spawnError: 'EAGAIN' } : { exitCode: 1, stderr: 'Not logged in\n' }) })
    expect(await unread.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'not-started', ran: true })
    expect(await world({}, { 'login status': () => ({ timedOut: true }) }).ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out', ran: true })
    expect(await world({}, { 'logout': () => ({ timedOut: true }) }).ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out', ran: true })
    const stuck = world({}, { 'logout': () => ({ exitCode: 0 }) })
    stuck.signedIn.set(HOME_A, 'chatgpt')
    expect(await stuck.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'still-signed-in', ran: true })
    // The CLI never started: nothing says it ran.
    const unstarted = await world({}, { 'logout': () => ({ spawnError: 'EACCES' }) }).ops.logout(MANAGED)
    expect(unstarted).toMatchObject({ ok: false, code: 'not-started' })
    expect(unstarted.ran).toBeUndefined()
    const refused = await world().ops.logout(EXTERNAL)
    expect(refused).toMatchObject({ ok: false, code: 'external-ack-required' })
    expect(refused.ran).toBeUndefined()
  })
})

describe('the package keeps its own proof and exposes auth only when wired (T13, T14)', () => {
  // The package reads the process environment, and the test home guard points
  // CODEX_HOME at its own temp folder (on Linux and macOS a POSIX path, which this
  // simulated Windows world cannot use). These cases run with CODEX_HOME unset.
  let savedCodexHome: string | undefined
  beforeEach(() => {
    savedCodexHome = process.env.CODEX_HOME
    delete process.env.CODEX_HOME
  })
  afterEach(() => {
    if (savedCodexHome !== undefined) process.env.CODEX_HOME = savedCodexHome
  })
  const discoveryDeps = (gates: Array<() => Promise<Partial<CodexRunResult>>>) => {
    let n = 0
    return async (): Promise<CodexDiscoveryDeps> => ({
      resolve: () => IDENT.path,
      realpath: (p) => p,
      stat: () => ({ ...IDENT, isFile: true }),
      run: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, truncated: false, ...(await gates[n++]()) }),
      env: { SystemRoot: 'C:\\Windows' },
      platform: 'win32',
      versionHome: () => ({ home: 'C:\\tmp\\v', dispose: () => {} }),
      now: () => 1,
    })
  }
  /** A filesystem where every path is its own canonical folder (the folder
   *  layer has its own suite, tests/wp1/codex-realm-folders.test.ts). */
  const flatFs = (canonical: (p: string) => string = (p) => p): CodexRealmFsPort => ({
    platform: 'win32',
    realpath: canonical,
    lstat: (p) => ({ kind: 'dir', dev: '9', ino: String([...canonical(p).toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)), mode: 0o700 }),
    mkdirSecure: () => {}, mkdir: () => {}, chmod: () => {}, readdir: () => [], unlink: () => {}, rmdir: () => {},
  })
  const authPorts = () => {
    const w = world()
    const { lookupRealm: _l, takeSecret: _t, proven: _p, ...ports } = w.deps
    // The registry's side: the record and the resources directory as configured.
    const source = {
      lookup: async (r: { authRealmId: string }, use: RealmUse) => {
        const f = await w.deps.lookupRealm(r, use)
        return f.ok ? { ok: true as const, realm: { ...f.realm, lifecycle: 'active' as const }, resourcesDir: f.roots.resourcesDir } : { ok: false as const }
      },
      mkdirSecure: () => {},
    }
    return { source, ports, w }
  }

  it('without the registry source there is no auth, and the auth capabilities stay unknown', () => {
    const pkg = createCodexPackage()
    expect(pkg.auth).toBeUndefined()
    for (const k of ['auth.browser', 'auth.device', 'auth.apiKey', 'auth.status', 'auth.logout'] as const) expect(pkg.capabilities[k].state).toBe('unknown')
    const { source } = authPorts()
    expect(createCodexPackage({ realms: source, realmFs: flatFs() }).auth).toBeDefined()
    expect(createCodexPackage({ auth: { takeSecret: () => KEY } }).auth).toBeUndefined()
  })

  it('a test port can never replace the proof, the realm lookup, the secret store or the realm locks', async () => {
    const { source, ports } = authPorts()
    let rogue = 0
    let real = 0
    const pkg = createCodexPackage({
      realms: { ...source, lookup: async (r, use) => { real++; return source.lookup(r, use) } },
      realmFs: flatFs(),
      authPorts: {
        ...ports,
        lookupRealm: async () => { rogue++; return { ok: false } },
        proven: () => PROVEN,
        takeSecret: () => KEY,
        locks: { hold: () => { rogue++; return () => {} } },
      } as never,
      discoveryDeps: discoveryDeps([async () => ({ stdout: 'codex-cli 0.155.1\n' })]),
    })
    expect(await pkg.auth!.status(MANAGED)).toMatchObject({ code: 'cli-unavailable' })
    expect(await pkg.auth!.login(MANAGED, 'apiKey', { secretHandle: 'h' })).toMatchObject({ code: 'secret-channel-unavailable' })
    // A sign-out takes the realm lock: the package's own, never the port's.
    expect(await pkg.setup!.discover()).toMatchObject({ state: 'found' })
    expect(await pkg.auth!.logout(MANAGED)).toMatchObject({ ok: true, state: 'signed-out' })
    expect([real, rogue]).toEqual([2, 0])
  })

  // MP9 round 1 (B-F1): the usage index reads a realm's folder only when its
  // home is a folder at exactly its own path, as a launch requires.
  it('the usage index gets a realm\'s sessions folder only when its home is not linked elsewhere', async () => {
    // The folder port's own reading of the home, not the world's.
    const { source, ports: { realmIdentity: _own, ...ports } } = authPorts()
    const plain = createCodexPackage({ realms: source, realmFs: flatFs(), authPorts: ports })
    expect(await plain.launch!.sessionsDir(MANAGED)).toBe(`${HOME_A}\\sessions`)
    expect(await plain.launch!.sessionsDir(MANAGED_B)).toBe(`${HOME_B}\\sessions`)
    // B's home is a junction into A's.
    const linked = createCodexPackage({ realms: source, realmFs: flatFs((p) => (p.toLowerCase() === HOME_B.toLowerCase() ? HOME_A : p)), authPorts: ports })
    expect(await linked.launch!.sessionsDir(MANAGED_B)).toBeNull()
    expect(await linked.launch!.sessionsDir(MANAGED)).toBe(`${HOME_A}\\sessions`)
  })

  it('the package canonicalises the resources directory before it derives a CODEX_HOME (a SUBST or mapped drive)', async () => {
    const { source, ports, w } = authPorts()
    const pkg = createCodexPackage({
      realms: { ...source, lookup: async (r, use) => { const f = await source.lookup(r, use); return f.ok ? { ...f, resourcesDir: 'S:\\res' } : f } },
      realmFs: flatFs((p) => p.replace(/^S:\\res/i, 'C:\\res')),
      authPorts: ports,
      discoveryDeps: discoveryDeps([async () => ({ stdout: 'codex-cli 0.155.1\n' })]),
    })
    expect(await pkg.setup!.discover()).toMatchObject({ state: 'found' })
    expect(await pkg.auth!.status(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    expect(w.runs[w.runs.length - 1].env.CODEX_HOME).toBe(HOME_A)
  })

  it('a sign-in never runs on stale proof: a re-check clears it while it runs, a failed check leaves it clear, overlapping checks keep the newest', async () => {
    const version = async () => ({ stdout: 'codex-cli 0.155.1\n' })
    let releaseFirst: () => void = () => {}
    const first = new Promise<Partial<CodexRunResult>>((res) => { releaseFirst = () => res({ stdout: 'codex-cli 0.155.1\n' }) })
    let releaseFourth: () => void = () => {}
    const fourth = new Promise<Partial<CodexRunResult>>((res) => { releaseFourth = () => res({ stdout: 'codex-cli 0.155.1\n' }) })
    const { source, ports } = authPorts()
    const pkg = createCodexPackage({
      realms: source,
      realmFs: flatFs(),
      authPorts: ports,
      discoveryDeps: discoveryDeps([() => first, async () => ({ stdout: 'nonsense' }), version, () => fourth]),
    })
    const auth = pkg.auth!
    expect(await auth.status(MANAGED)).toMatchObject({ code: 'cli-unavailable' })
    const d1 = pkg.setup!.discover()
    const d2 = pkg.setup!.discover()
    expect(await d2).toMatchObject({ state: 'invalid' })
    releaseFirst()
    expect(await d1).toMatchObject({ state: 'found' })
    // d1 finished last but started first: its proof is not the newest.
    expect(await auth.status(MANAGED)).toMatchObject({ code: 'cli-unavailable' })
    expect(await pkg.setup!.discover()).toMatchObject({ state: 'found' })
    expect(await auth.status(MANAGED)).toMatchObject({ ok: true })
    const d4 = pkg.setup!.discover()
    expect(await auth.status(MANAGED)).toMatchObject({ code: 'cli-unavailable' })
    releaseFourth()
    await d4
    expect(await auth.status(MANAGED)).toMatchObject({ ok: true })
  })

  it('the package says how many checks have begun and when the newest has ended, also after one that throws', async () => {
    const gates: Array<() => void> = []
    const held = () => new Promise<Partial<CodexRunResult>>((res) => { gates.push(() => res({ stdout: 'codex-cli 0.155.1\n' })) })
    let broken = false
    const { source, ports } = authPorts()
    const deps = discoveryDeps([held, held])
    const pkg = createCodexPackage({ realms: source, realmFs: flatFs(), authPorts: ports, discoveryDeps: async () => { if (broken) throw new Error('no shell'); return deps() } })
    const checks = pkg.setup!.checks!
    expect(checks()).toEqual({ begun: 0, over: null })
    const older = pkg.setup!.discover()
    const over = checks().over
    expect(over).toBeInstanceOf(Promise)
    let ended = false
    void over!.then(() => { ended = true })
    const newer = pkg.setup!.discover()
    expect(checks()).toEqual({ begun: 2, over })
    await vi.waitFor(() => expect(gates).toHaveLength(2))
    gates[0]()
    await older
    await new Promise((res) => setTimeout(res, 5))
    expect([ended, checks().over]).toEqual([false, over])
    gates[1]()
    await newer
    await over
    expect(checks()).toEqual({ begun: 2, over: null })
    expect(await pkg.launch!.prepare(MANAGED)).toMatchObject({ ok: true })
    broken = true
    const failed = pkg.setup!.discover()
    const last = checks().over
    expect(last).not.toBeNull()
    await expect(failed).rejects.toThrow('no shell')
    await last
    expect(checks()).toEqual({ begun: 3, over: null })
  })

  it('a check that throws leaves no proof and rejects to its caller', async () => {
    const { source, ports } = authPorts()
    const pkg = createCodexPackage({ realms: source, realmFs: flatFs(), authPorts: ports, discoveryDeps: async () => { throw new Error('no shell') } })
    await expect(pkg.setup!.discover()).rejects.toThrow()
    expect(await pkg.auth!.status(MANAGED)).toMatchObject({ code: 'cli-unavailable' })
  })
})

describe('the sign-in output redactor', () => {
  const collect = (secrets: string[] = []) => {
    const out: string[] = []
    const r = createCodexOutputRedactor((t) => out.push(t), secrets)
    return { r, out }
  }

  it('emits whole lines only, and the remainder on flush -- or nothing on discard', () => {
    const { r, out } = collect()
    r.push('abc')
    expect(out).toEqual([])
    r.push('def\r\nghi\n')
    expect(out).toEqual(['abcdef\n', 'ghi\n'])
    r.push('tail')
    r.flush()
    expect(out).toEqual(['abcdef\n', 'ghi\n', 'tail\n'])
    r.flush()
    expect(out).toHaveLength(3)
    r.push('cut mid-')
    r.discard()
    r.flush()
    expect(out).toHaveLength(3)
  })

  it('redacts known secret shapes, the exact secrets it was given and any 16-character run of them, even split across chunks', () => {
    const { r, out } = collect(['hunter2-exact-value', KEY])
    r.push(`key ${KEY.slice(0, 11)}`)
    r.push(`${KEY.slice(11)} and hunter2-`)
    r.push('exact-value and ghp_' + 'a'.repeat(36) + '\n')
    r.push(`fragment ${KEY.slice(3, 19)} end\n`)
    const text = out.join('')
    expect(text).not.toContain(KEY)
    expect(text).not.toContain('hunter2-exact-value')
    expect(text).not.toContain('ghp_')
    expect(text).not.toContain(KEY.slice(3, 19))
    expect(text).toContain('end')
  })

  it('strips terminal escapes (including OSC clipboard and hyperlink sequences) and control characters', () => {
    const { r, out } = collect()
    r.push(`${ESC}[31mred${ESC}[0m ${ESC}]52;c;ZXZpbA==${BEL}${ESC}]8;;https://x.example${ESC}\\link${ESC}]8;;${ESC}\\ a${String.fromCharCode(8)}b\tc\n`)
    expect(out).toEqual(['red link ab\tc\n'])
  })

  it('strips 8-bit escapes as whole units, C1 controls and bidirectional overrides', () => {
    const { r, out } = collect()
    const c = (n: number) => String.fromCharCode(n)
    r.push(`a${c(0x9b)}31mb${c(0x9d)}52;c;ZXZpbA==${c(0x9c)}x${c(0x90)}q-payload${c(0x9c)}${c(0x85)} ${c(0x202e)}lmth.exe${c(0x202c)} ${c(0x2066)}i${c(0x2069)}${c(0x200f)}\n`)
    expect(out).toEqual(['abx lmth.exe i\n'])
  })

  it('withholds a partial line too long to redact safely, then carries on', () => {
    const { r, out } = collect()
    r.push('x'.repeat(3000))
    r.push('y'.repeat(3000))
    r.push('z'.repeat(3000) + '\nnext\n')
    expect(out).toHaveLength(2)
    expect(out[0]).toMatch(/withheld/)
    expect(out[0]).not.toMatch(/xxx/)
    expect(out[1]).toBe('next\n')
  })

  it('strips 7-bit DCS, SOS, PM and APC payloads whole, and every Unicode format character', () => {
    const { r, out } = collect()
    const c = (n: number) => String.fromCharCode(n)
    r.push(`a${ESC}Pq-payload${ESC}\\b${ESC}_apc${BEL}c${ESC}Xsos${ESC}\\d${ESC}^pm${ESC}\\e${c(0x200b)}f${c(0xfeff)}g${c(0x2060)}h\n`)
    expect(out).toEqual(['abcdefgh\n'])
  })

  it('stays linear on a repetitive key and long echoes of it', () => {
    const key = 'A'.repeat(4096)
    const { r, out } = collect([key])
    const started = Date.now()
    for (let i = 0; i < 16; i++) r.push(`${'A'.repeat(3999)}B\n`)
    r.push(`${'A'.repeat(4095)}B`.repeat(15) + '\n')
    expect(Date.now() - started).toBeLessThan(2000)
    expect(out.join('')).not.toMatch(/A{16}/)
  })

  it('a display consumer that throws never breaks the redactor', () => {
    const r = createCodexOutputRedactor(() => { throw new Error('renderer gone') })
    expect(() => { r.push('a\nb'); r.flush() }).not.toThrow()
  })
})

// ADR-009 (C3): a status check can be stopped (AuthStatusOptions.signal).
// Stopped before its run starts, it is refused as cancelled and no process is
// started; stopped while it runs, the signal is the runner's (the real runner
// kills the run on it), and the stopped run's answer is never a state.
describe('a status check that is stopped', () => {
  it('stopped before its run starts: refused as cancelled, and no process is started', async () => {
    const w = world()
    w.signedIn.set(HOME_A, 'chatgpt')
    const stop = new AbortController()
    stop.abort()
    expect(await w.ops.status(MANAGED, { signal: stop.signal })).toMatchObject({ ok: false, state: 'error', code: 'cancelled' })
    expect(w.runs).toEqual([])
  })

  it('stopped while it runs: the run is handed the signal, ends on it, and reports no state', async () => {
    // As the real runner does: a run whose signal aborts is killed and settles
    // as cancelled. A run that was never handed the signal answers normally.
    const w = world({}, { 'login status': (r) => new Promise((resolve) => {
      const signal = r.opts.signal
      if (!signal) { setTimeout(() => resolve({ exitCode: 0, stderr: 'Logged in using ChatGPT\n' }), 5); return }
      signal.addEventListener('abort', () => resolve({ exitCode: null, spawnError: 'cancelled', stopped: 'cancel' }), { once: true })
    }) })
    const stop = new AbortController()
    const check = w.ops.status(MANAGED, { signal: stop.signal })
    for (let i = 0; i < 100 && w.runs.length === 0; i++) await new Promise((r) => setTimeout(r, 0))
    expect(argsOf(w.runs)).toEqual(['login status'])
    stop.abort()
    const out = await check
    expect(w.runs[0].opts.signal).toBe(stop.signal)
    expect(out).toMatchObject({ ok: false, state: 'error' })
    expect(out.state).not.toBe('signed-in')
  })

  it('without a signal, a status check runs as before', async () => {
    const w = world()
    w.signedIn.set(HOME_A, 'chatgpt')
    expect(await w.ops.status(MANAGED)).toEqual(SIGNED_IN_ACCOUNT)
    expect(w.runs[0].opts.signal).toBeUndefined()
  })
})

// Round 2 (A3): a stopped CLI run settles at its bound, but a kill still
// reading a slow process table carries on after it (CodexRunResult.
// killSettled). The realm lock, and the machine-wide browser slot, are held
// until that kill has finished, so no second sign-in, sign-out or folder
// removal runs beside a CLI that may still be alive. The result still returns
// at once.
describe('the realm is held until a stopped run\'s kill has finished (round 2, A3)', () => {
  const later = () => new Promise<void>((r) => setTimeout(r, 0))
  const deferred = () => { let settle!: () => void; const p = new Promise<void>((r) => { settle = r }); return { p, settle } }

  it('a cancelled browser sign-in returns at once, but keeps the realm and the browser slot until its kill has finished', async () => {
    const locks = createCodexRealmLocks()
    const k = deferred()
    const w = world({ locks }, {
      'login': (r) => {
        if (r.env.CODEX_HOME === HOME_A) return { spawnError: 'cancelled', stopped: 'cancel', killSettled: k.p }
        w.signedIn.set(r.env.CODEX_HOME, 'chatgpt')
        return { exitCode: 0 }
      },
    })
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'cancelled', state: 'signed-out' })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'busy' })
    expect(locks.holdRemoval('id:9:11')).toBeNull()
    expect(await w.ops.login(MANAGED_B, 'browser')).toMatchObject({ ok: false, code: 'browser-busy' })
    k.settle()
    await later()
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: true })
    expect(await w.ops.login(MANAGED_B, 'browser')).toEqual(SIGNED_IN_ACCOUNT)
  })

  it('with two kills under way, one that fails early does not free the realm while the other still runs', async () => {
    const locks = createCodexRealmLocks()
    const k = deferred()
    let statusRuns = 0
    const w = world({ locks }, {
      'login': () => ({ spawnError: 'cancelled', stopped: 'cancel', killSettled: k.p }),
      // The check before the sign-in answers; the one after it times out, its kill failing at once.
      'login status': () => (++statusRuns === 1 ? { exitCode: 1, stderr: 'Not logged in\n' } : { timedOut: true, stopped: 'deadline', killSettled: Promise.reject(new Error('no taskkill')) }),
    })
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'cancelled' })
    await later()
    expect(locks.holdRemoval('id:9:11')).toBeNull()
    k.settle()
    await later()
    const removal = locks.holdRemoval('id:9:11')
    expect(removal).not.toBeNull()
    removal!()
  })

  it('a timed-out sign-out keeps the realm until its kill has finished, and lets go even when that promise rejects', async () => {
    const locks = createCodexRealmLocks()
    const w = world({ locks }, { 'logout': () => ({ timedOut: true, stopped: 'deadline', killSettled: Promise.reject(new Error('no taskkill')) }) })
    const k = deferred()
    const v = world({ locks }, { 'logout': () => ({ timedOut: true, stopped: 'deadline', killSettled: k.p }) })
    expect(await v.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out' })
    expect(locks.holdRemoval('id:9:11')).toBeNull()
    expect(await v.ops.login(MANAGED, 'device')).toMatchObject({ ok: false, code: 'busy' })
    k.settle()
    await later()
    const removal = locks.holdRemoval('id:9:11')
    expect(removal).not.toBeNull()
    removal!()
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out' })
    await later()
    const again = locks.holdRemoval('id:9:11')
    expect(again).not.toBeNull()
    again!()
  })

  // Round 3 (B1): the real-process cancel test reads status right after the
  // sign-in's processes are gone, possibly before its hold lets go. A status
  // check is a reader, which runs beside a sign-in's hold, so it is never
  // refused as busy there.
  it('a status check runs beside a cancelled sign-in whose kill still holds the realm: a reader, never refused as busy', async () => {
    const locks = createCodexRealmLocks()
    const k = deferred()
    const w = world({ locks }, { 'login': () => ({ spawnError: 'cancelled', stopped: 'cancel', killSettled: k.p }) })
    expect(await w.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'cancelled' })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'busy' })
    expect(await w.ops.status(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    k.settle()
    await later()
  })

  it('a status check stopped with its kill under way keeps its reader hold, so the folder cannot be removed until the kill has finished', async () => {
    const locks = createCodexRealmLocks()
    const k = deferred()
    const w = world({ locks }, { 'login status': () => ({ spawnError: 'cancelled', stopped: 'cancel', killSettled: k.p }) })
    expect(await w.ops.status(MANAGED)).toMatchObject({ ok: false, state: 'error' })
    expect(locks.holdRemoval('id:9:11')).toBeNull()
    k.settle()
    await later()
    const removal = locks.holdRemoval('id:9:11')
    expect(removal).not.toBeNull()
    removal!()
  })

  it('a run with no kill under way, or an answer whose killSettled is not a promise, lets go at once', async () => {
    const locks = createCodexRealmLocks()
    const w = world({ locks }, { 'logout': () => ({ timedOut: true, stopped: 'deadline', killSettled: 'soon' as never }) })
    expect(await w.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out' })
    const removal = locks.holdRemoval('id:9:11')
    expect(removal).not.toBeNull()
    removal!()
    const v = world({ locks }, { 'logout': () => ({ timedOut: true, stopped: 'deadline' }) })
    expect(await v.ops.logout(MANAGED)).toMatchObject({ ok: false, code: 'timed-out' })
    const again = locks.holdRemoval('id:9:11')
    expect(again).not.toBeNull()
    again!()
  })
})

// ---------------------------------------------------------------------------
// CODEXID (2.1.3-beta.37): who a Codex sign-in names. The CLI keeps a
// file-stored ChatGPT sign-in in auth.json in its home; the ID token there
// names the person (the OpenAI user id in its auth claim, `chatgpt_user_id`,
// else `user_id`: the CLI's own reading, codex-rs login token_data.rs
// parse_chatgpt_jwt_claims; never `sub`, which names the login), the ChatGPT
// account the sign-in acts in (`chatgpt_account_id`, the account id the CLI
// keeps beside its tokens) and an email. Only those come back, never a token.
// Every fixture is made up: made-up tokens and reserved .example addresses,
// never a real sign-in file.
// ---------------------------------------------------------------------------

const b64u = (s: string) => Buffer.from(s, 'utf8').toString('base64url')
const HEAD = b64u('{"alg":"none","typ":"JWT"}')
/** A made-up ID token: its claims (an object, or a middle part as given). */
const madeUpToken = (claims: unknown) => `${HEAD}.${typeof claims === 'string' ? claims : b64u(JSON.stringify(claims))}.made-up-signature`
/** A made-up sign-in file in the CLI's shape. */
const signInFile = (idToken: unknown) => JSON.stringify({
  OPENAI_API_KEY: null,
  tokens: { id_token: idToken, access_token: 'made-up-access-token', refresh_token: 'made-up-refresh-token', account_id: 'made-up-workspace-1' },
  last_refresh: '2026-12-01T00:00:00Z',
})
const AUTH_CLAIM = 'https://api.openai.com/auth'
const AUTH = { chatgpt_account_id: 'made-up-workspace-1', chatgpt_user_id: 'user-made-up-person-1', chatgpt_plan_type: 'plus' }
/** The auth claim with some of its fields replaced (undefined: left out). */
const withAuth = (over: Record<string, unknown>) => ({ [AUTH_CLAIM]: { ...AUTH, ...over } })
const claimsOf = (over: Record<string, unknown> = {}) => ({
  iss: 'https://auth.example', sub: 'auth0|made-up-login-1', email: 'person1@mail.example', exp: 1767225600,
  [AUTH_CLAIM]: AUTH, ...over,
})
const PERSON_1 = { subject: 'user-made-up-person-1', authority: 'made-up-workspace-1', email: 'person1@mail.example' }
const fileOf = (over: Record<string, unknown> = {}) => signInFile(madeUpToken(claimsOf(over)))

describe('who a Codex sign-in names (CODEXID)', () => {
  it('reads the person, the ChatGPT account and the email from the ID token, and nothing else', () => {
    const who = parseCodexSignInIdentity(fileOf())
    expect(who).toEqual(PERSON_1)
    expect(JSON.stringify(who)).not.toMatch(/made-up-(access|refresh|signature|login)|plus|auth\.example|1767225600/)
    // No email (or a null one): the person and the account alone.
    expect(parseCodexSignInIdentity(fileOf({ email: undefined }))).toEqual({ subject: PERSON_1.subject, authority: PERSON_1.authority })
    expect(parseCodexSignInIdentity(fileOf({ email: null }))).toEqual({ subject: PERSON_1.subject, authority: PERSON_1.authority })
    // A middle part padded with = (as some token writers end one) and a file
    // that starts with a byte order mark are still read.
    const mids = ['', 'x', 'xx', 'xxx'].map((pad) => b64u(JSON.stringify(claimsOf({ pad }))))
    const mid = mids.find((m) => m.length % 4 !== 0)!
    expect(parseCodexSignInIdentity(signInFile(`${HEAD}.${mid}${'='.repeat(4 - (mid.length % 4))}.made-up-signature`))).toEqual(PERSON_1)
    expect(parseCodexSignInIdentity(`\ufeff${fileOf()}`)).toEqual(PERSON_1)
  })

  it('names nobody for a file with no ID token: an API key sign-in, no tokens, a token that is not text', () => {
    for (const text of [
      JSON.stringify({ OPENAI_API_KEY: 'sk-made-up-key-0000000000', tokens: null }),
      JSON.stringify({ OPENAI_API_KEY: null }),
      JSON.stringify({ tokens: { access_token: 'made-up-access-token' } }),
      signInFile(42), signInFile({ sub: 'x' }), signInFile(null),
      JSON.stringify([fileOf()]), 'null', '42', '"text"', '{', '',
    ]) expect(parseCodexSignInIdentity(text), text.slice(0, 40)).toBeNull()
  })

  it('names nobody for a token that is not three parts of base64url JSON (bad base64 included)', () => {
    const middle = b64u(JSON.stringify(claimsOf()))
    for (const token of [
      `${HEAD}.${middle}`, `${HEAD}.${middle}.sig.extra`, `${HEAD}..made-up-signature`, middle,
      `${HEAD}.${middle.slice(0, 10)}!${middle.slice(11)}.made-up-signature`,
      `${HEAD}.${middle.slice(0, 10)}+${middle.slice(11)}.made-up-signature`,
      `${HEAD}.${middle.slice(0, 10)} ${middle.slice(11)}.made-up-signature`,
      `${HEAD}.${b64u('not json')}.made-up-signature`,
      `${HEAD}.${b64u('[1,2]')}.made-up-signature`,
      `${HEAD}.${Buffer.from([0xff, 0xfe, 0x7b, 0x7d]).toString('base64url')}.made-up-signature`,
    ]) expect(parseCodexSignInIdentity(signInFile(token)), token.slice(-40)).toBeNull()
    // A middle part whose length no base64 text has (one past a multiple of four).
    const odd = b64u(JSON.stringify(claimsOf()))
    // (The longest such prefix, whatever the claims' length.)
    const cut = odd.slice(0, 4 * Math.floor((odd.length - 1) / 4) + 1)
    expect(cut.length % 4).toBe(1)
    expect(parseCodexSignInIdentity(signInFile(`${HEAD}.${cut}.made-up-signature`))).toBeNull()
  })

  it('names nobody without the person or the ChatGPT account', () => {
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: undefined })))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_account_id: undefined })))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf({ [AUTH_CLAIM]: undefined }))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf({ [AUTH_CLAIM]: { chatgpt_plan_type: 'plus' } }))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf({ [AUTH_CLAIM]: 'made-up-workspace-1' }))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: 42 })))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: '' })))).toBeNull()
  })

  // Review round F3: the person is who the CLI itself takes for the user
  // (codex-rs login token_data.rs, parse_chatgpt_jwt_claims:
  // `auth.chatgpt_user_id.or(auth.user_id)`). The token's `sub` names the
  // login (google-oauth2|..., auth0|...), so one person signing in another
  // way could read as someone else; the CLI never reads it, nor does this.
  it('the person is the OpenAI user id the CLI reads (chatgpt_user_id, else user_id), never the login\'s sub', () => {
    expect(parseCodexSignInIdentity(fileOf())).toMatchObject({ subject: 'user-made-up-person-1' })
    // The same person signing in another way: another sub, the same person.
    expect(parseCodexSignInIdentity(fileOf({ sub: 'google-oauth2|made-up-login-2' }))).toEqual(PERSON_1)
    expect(parseCodexSignInIdentity(fileOf({ sub: undefined }))).toEqual(PERSON_1)
    // user_id when chatgpt_user_id is absent or null, as the CLI's fallback.
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: undefined, user_id: 'user-made-up-person-1' })))).toEqual(PERSON_1)
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: null, user_id: 'user-made-up-person-1' })))).toEqual(PERSON_1)
    // Both: chatgpt_user_id, as the CLI.
    expect(parseCodexSignInIdentity(fileOf(withAuth({ user_id: 'user-made-up-other' })))).toEqual(PERSON_1)
    // No user id at all: nobody, whatever sub says.
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: undefined, user_id: undefined })))).toBeNull()
    // A user id that does not read cleanly is refused, never passed over for the next.
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: `user-made-up${String.fromCharCode(7)}`, user_id: 'user-made-up-person-1' })))).toBeNull()
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: 42, user_id: 'user-made-up-person-1' })))).toBeNull()
  })

  it('refuses a claim with a control, format or spoofing character, one padded with space, an overlong one, and an email that is not one address', () => {
    const C = String.fromCharCode
    for (const over of [
      withAuth({ chatgpt_user_id: `user-made-up${C(7)}` }), withAuth({ chatgpt_user_id: `user-made-up${C(0)}` }),
      withAuth({ chatgpt_user_id: `user-made-up${C(0x202e)}` }), withAuth({ chatgpt_user_id: `user-made${C(0x200b)}-up` }),
      withAuth({ chatgpt_user_id: ' user-made-up' }), withAuth({ chatgpt_user_id: 'user-made-up ' }), withAuth({ chatgpt_user_id: 'x'.repeat(257) }),
      withAuth({ chatgpt_user_id: undefined, user_id: `user-made-up${C(27)}[2J` }),
      withAuth({ chatgpt_account_id: `made-up${C(27)}[2J` }),
      withAuth({ chatgpt_account_id: 'x'.repeat(257) }),
      { email: `person1@mail.example${C(10)}` }, { email: `person1${C(0x202e)}@mail.example` },
      { email: 'not an address' }, { email: 'person1@@mail.example' }, { email: 'person1 @mail.example' }, { email: 42 }, { email: '' },
      { email: `${'p'.repeat(129)}@mail.example` },
    ]) expect(parseCodexSignInIdentity(fileOf(over)), JSON.stringify(over).slice(0, 60)).toBeNull()
    // At the bound, still read.
    expect(parseCodexSignInIdentity(fileOf(withAuth({ chatgpt_user_id: 's'.repeat(256) })))).toMatchObject({ subject: 's'.repeat(256) })
  })

  it('refuses an oversize file and an oversize token, and anything that is not text', () => {
    expect(CODEX_SIGN_IN_FILE_MAX).toBe(64 * 1024)
    expect(CODEX_ID_TOKEN_MAX).toBe(16 * 1024)
    const big = JSON.stringify({ tokens: { id_token: madeUpToken(claimsOf()) }, pad: 'x'.repeat(CODEX_SIGN_IN_FILE_MAX) })
    expect(parseCodexSignInIdentity(big)).toBeNull()
    expect(parseCodexSignInIdentity(fileOf({ pad: 'x'.repeat(CODEX_ID_TOKEN_MAX) }))).toBeNull()
    for (const v of [null, undefined, 42, {}, Buffer.from(fileOf())]) expect(parseCodexSignInIdentity(v as never)).toBeNull()
  })
})

/** A file system with one sign-in file, as the real read sees it (lstat, then
 *  open, stat and read on one handle). `opened`: what the handle reads as. */
function signInFs(o: { text?: string; kind?: 'file' | 'link' | 'dir'; size?: number; openedIno?: bigint; lstatThrows?: boolean } = {}) {
  const bytes = Buffer.from(o.text ?? fileOf(), 'utf8')
  const size = BigInt(o.size ?? bytes.length)
  const kind = o.kind ?? 'file'
  const flags: number[] = []
  const fs = {
    lstat: async () => {
      if (o.lstatThrows) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return { dev: 9n, ino: 21n, size, isFile: () => kind === 'file', isSymbolicLink: () => kind === 'link', isDirectory: () => kind === 'dir' }
    },
    realpath: async (p: string) => p,
    readdir: async () => [],
    unlink: async () => {},
    open: async (_p: string, f: number) => {
      flags.push(f)
      return {
        stat: async () => ({ dev: 9n, ino: o.openedIno ?? 21n, size }),
        read: async (buf: Buffer, off: number, len: number, pos: number) => ({ bytesRead: bytes.copy(buf, off, pos, pos + len) }),
        close: async () => {},
      }
    },
    constants: { O_RDONLY: 0, O_NOFOLLOW: 0x100, O_NONBLOCK: 0x800 },
  }
  return { fs: fs as never, flags }
}

describe('the bounded read of the sign-in file (CODEXID)', () => {
  it('reads auth.json in the home it is given, bounded, and gives back only who it names', async () => {
    const asked: Array<[string, number]> = []
    const who = await readCodexSignInIdentity(HOME_A, 'win32', async (file, max) => { asked.push([file, max]); return fileOf() })
    expect(who).toEqual(PERSON_1)
    expect(asked).toEqual([[`${HOME_A}\\auth.json`, CODEX_SIGN_IN_FILE_MAX]])
    const posix: string[] = []
    await readCodexSignInIdentity('/home/u/.aicc/r', 'linux', async (file) => { posix.push(file); return null })
    expect(posix).toEqual(['/home/u/.aicc/r/auth.json'])
  })

  it('a read that fails, throws, or gives no text names nobody', async () => {
    for (const read of [async () => null, async () => { throw new Error('EACCES') }, () => { throw new Error('sync') }, async () => 42 as never, async () => 'garbage']) {
      expect(await readCodexSignInIdentity(HOME_A, 'win32', read as never)).toBeNull()
    }
  })

  it('the real read: a plain file within the bound, opened without following a link, and only the file the check saw', async () => {
    const ok = signInFs()
    expect(await readCodexSignInFile(`${HOME_A}\\auth.json`, CODEX_SIGN_IN_FILE_MAX, ok.fs)).toBe(fileOf())
    expect(ok.flags).toEqual([0x100 | 0x800])
    // A link, a folder, a file over the bound (an oversize file), one that
    // changed between the check and the open, one that is not there: nothing.
    for (const o of [{ kind: 'link' as const }, { kind: 'dir' as const }, { size: CODEX_SIGN_IN_FILE_MAX + 1 }, { openedIno: 22n }, { lstatThrows: true }]) {
      const f = signInFs(o)
      expect(await readCodexSignInFile(`${HOME_A}\\auth.json`, CODEX_SIGN_IN_FILE_MAX, f.fs), JSON.stringify(o, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).toBeNull()
    }
    // The bound is the caller's: a file over it is never read in part.
    const small = signInFs()
    expect(await readCodexSignInFile(`${HOME_A}\\auth.json`, 10, small.fs)).toBeNull()
    expect(small.flags).toEqual([])
  })
})

// Review round F4: the real read is wired into the real ports, and only for
// the real file system. The one case in this file that touches a disk: a
// made-up sign-in file in a temp folder it makes and removes.
describe('the real identity read is wired only for the real file system (CODEXID)', () => {
  let tmp = ''
  beforeEach(() => { tmp = nodeFs.realpathSync.native(nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-identity-wiring-'))) })
  afterEach(() => { nodeFs.rmSync(tmp, { recursive: true, force: true }) })
  const injected = { lookupRealm: async () => ({ ok: false as const }) }
  const noFolders = {} as CodexRealmFsPort

  it('the real folders: the sign-in file in the home is read and who it names comes back; a test folder tree: none is read', async () => {
    const real = realAuthDepsForTests(injected, noFolders, true)
    expect(typeof real.signInIdentity).toBe('function')
    expect(await real.signInIdentity!(tmp)).toBeNull()
    nodeFs.writeFileSync(nodePath.join(tmp, 'auth.json'), fileOf())
    expect(await real.signInIdentity!(tmp)).toEqual(PERSON_1)
    expect(realAuthDepsForTests(injected, noFolders, false).signInIdentity).toBeUndefined()
  })

  it('the package gives the real folders\' read only when no test folder tree is given', () => {
    const src = nodeFs.readFileSync(nodePath.join(__dirname, '..', '..', 'src', 'main', 'providers', 'codex', 'index.ts'), 'utf8')
    // The definition and its one call: the call says whether the folders are real.
    expect(src.match(/\brealAuthDeps\(/g)).toHaveLength(2)
    expect(src).toMatch(/\.\.\.realAuthDeps\(\{ lookupRealm, takeSecret: deps\.auth\?\.takeSecret \}, realmFs, !deps\.realmFs\)/)
  })
})

describe('status and sign-in say who signed in (CODEXID)', () => {
  const reader = (who: unknown = PERSON_1) => {
    const homes: string[] = []
    return { homes, signInIdentity: async (home: string) => { homes.push(home); return who as never } }
  }

  it('a ChatGPT sign-in\'s status carries the person, the ChatGPT account and the email as its label', async () => {
    const r = reader()
    const w = world({ signInIdentity: r.signInIdentity })
    w.signedIn.set(HOME_A, 'chatgpt')
    expect(await w.ops.status(MANAGED)).toEqual({ ...SIGNED_IN_ACCOUNT, providerSubject: PERSON_1.subject, providerAuthorityId: PERSON_1.authority, providerLabel: PERSON_1.email })
    expect(r.homes).toEqual([HOME_A])
    // Read after the CLI said signed in, and never for a realm signed out.
    w.signedIn.delete(HOME_A)
    expect(await w.ops.status(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    expect(r.homes).toEqual([HOME_A])
  })

  it('a sign-in that ends signed in carries them too, read in its own realm', async () => {
    const r = reader()
    const w = world({ signInIdentity: r.signInIdentity })
    expect(await w.ops.login(MANAGED_B, 'browser')).toEqual({ ...SIGNED_IN_ACCOUNT, providerSubject: PERSON_1.subject, providerAuthorityId: PERSON_1.authority, providerLabel: PERSON_1.email })
    expect(r.homes).toEqual([HOME_B])
    const d = world({ signInIdentity: r.signInIdentity })
    expect(await d.ops.login(MANAGED, 'device')).toMatchObject({ ok: true, providerSubject: PERSON_1.subject })
    // A realm already signed in, and a sign-in that failed but left the realm
    // signed in, say who, too (the caller records what the realm holds).
    const already = world({ signInIdentity: reader().signInIdentity })
    already.signedIn.set(HOME_A, 'chatgpt')
    expect(await already.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'already-signed-in', state: 'signed-in', providerSubject: PERSON_1.subject, providerAuthorityId: PERSON_1.authority })
    const left: { signedIn?: Map<string, string> } = {}
    const anyway = world({ signInIdentity: reader().signInIdentity }, { 'login': (x) => { left.signedIn!.set(x.env.CODEX_HOME, 'chatgpt'); return { exitCode: 1 } } })
    left.signedIn = anyway.signedIn
    expect(await anyway.ops.login(MANAGED, 'browser')).toMatchObject({ ok: false, code: 'provider-refused', state: 'signed-in', providerSubject: PERSON_1.subject, providerAuthorityId: PERSON_1.authority })
  })

  it('names nobody, and still reads the state, for an API key, the external home, no reader, a reader that throws, or one with no identity', async () => {
    const keyReader = reader()
    const key = world({ signInIdentity: keyReader.signInIdentity })
    key.signedIn.set(HOME_A, 'api-key')
    expect(await key.ops.status(MANAGED)).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
    expect(await key.ops.login(MANAGED_B, 'apiKey', { secretHandle: 'h1' })).toEqual({ ok: true, state: 'signed-in', credential: 'api-key' })
    expect(keyReader.homes).toEqual([])
    const ext = reader()
    const x = world({ signInIdentity: ext.signInIdentity })
    x.signedIn.set(HOME_X, 'chatgpt')
    expect(await x.ops.status(EXTERNAL)).toEqual(SIGNED_IN_ACCOUNT)
    expect(ext.homes).toEqual([])
    expect(await world({}).ops.status(MANAGED)).toEqual({ ok: true, state: 'signed-out' })
    const none = world({})
    none.signedIn.set(HOME_A, 'chatgpt')
    expect(await none.ops.status(MANAGED)).toEqual(SIGNED_IN_ACCOUNT)
    let asked = 0
    const odd: Array<CodexAuthDeps['signInIdentity']> = [
      async () => { asked++; throw new Error('EACCES') }, () => { asked++; throw new Error('sync') },
      async () => { asked++; return null }, async () => { asked++; return { subject: 42, authority: 'x' } as never },
      async () => { asked++; return { subject: 'x' } as never }, async () => { asked++; return 'x' as never },
    ]
    for (const signInIdentity of odd) {
      const w = world({ signInIdentity })
      w.signedIn.set(HOME_A, 'chatgpt')
      expect(await w.ops.status(MANAGED)).toEqual(SIGNED_IN_ACCOUNT)
    }
    expect(asked).toBe(odd.length)
  })

  it('an email longer than a label holds is not a label (it would be cut), and the person and account are still said', async () => {
    const long = `${'p'.repeat(110)}@mail.example`
    const w = world({ signInIdentity: reader({ ...PERSON_1, email: long }).signInIdentity })
    w.signedIn.set(HOME_A, 'chatgpt')
    expect(await w.ops.status(MANAGED)).toEqual({ ...SIGNED_IN_ACCOUNT, providerSubject: PERSON_1.subject, providerAuthorityId: PERSON_1.authority })
  })

  it('a reader that does not answer is bounded: the status answers without it', async () => {
    vi.useFakeTimers()
    try {
      let asked = 0
      const w = world({ signInIdentity: () => { asked++; return new Promise(() => {}) } })
      w.signedIn.set(HOME_A, 'chatgpt')
      const done = w.ops.status(MANAGED)
      await vi.advanceTimersByTimeAsync(3_100)
      expect(await done).toEqual(SIGNED_IN_ACCOUNT)
      expect(asked).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
