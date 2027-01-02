/**
 * One place cleans every line of the app log before it is written (#849).
 *
 * The subject is the sink (src/main/debug-logger.ts), driven the way the app
 * drives it: logInfo, logWarn, logError and a line a worker sends, each text
 * once as a string and once inside an object. What is read back is what reached
 * the stream of app.log and the console.
 *
 * Every secret here is made up and assembled at run time, so no literal in this
 * file has the shape of a real one.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { format } from 'util'
import { tkFolders } from '../../helpers/tk-folders'

// The real logger, not the global test mock: its cleaning is the subject.
vi.unmock('../../../src/main/debug-logger')

const writes: string[] = []
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    openSync: () => 1,
    createWriteStream: () => ({
      write: (chunk: string) => { writes.push(String(chunk)); return true },
      end: vi.fn(),
      on: vi.fn(),
    }),
  }
})

const { logInfo, logWarn, logError } = await import('../../../src/main/debug-logger')
const { cleanLogTail } = await import('../../../src/main/log-clean')
const { TokenomicsSupervisor } = await import('../../../src/main/tokenomics/tk-supervisor')
const { FakeTkWorkerTransport } = await import('../../../src/main/tokenomics/tk-worker-transport')

// Captured, never printed.
const printed: string[] = []
const spies = (['log', 'warn', 'error'] as const).map((m) =>
  vi.spyOn(console, m).mockImplementation((...args: unknown[]) => { printed.push(format(...args)) }))

const worker = new FakeTkWorkerTransport()
const supervisor = new TokenomicsSupervisor({
  forkChild: (() => ({ transport: worker, kill: () => {}, onExit: () => {} })) as never,
  dbPath: ':memory:', pricing: {}, configs: [], ...tkFolders('/c', '/x'), emit: () => {},
})

beforeAll(() => { supervisor.start() })
afterAll(() => { for (const s of spies) s.mockRestore() })
beforeEach(() => { writes.length = 0; printed.length = 0 })

const WAYS: Array<[string, (text: string) => void]> = [
  ['logInfo, a string', (t) => logInfo('[t]', t)],
  ['logInfo, inside an object', (t) => logInfo('[t]', { value: t })],
  ['logWarn, a string', (t) => logWarn('[t]', t)],
  ['logWarn, inside an object', (t) => logWarn('[t]', { value: t })],
  ['logError, a string', (t) => logError('[t]', t)],
  ['logError, inside an object', (t) => logError('[t]', { nested: { value: t } })],
  ['a worker line', (t) => worker.emitToMain({ type: 'log', entry: { level: 'warn', message: t } })],
  ['a worker line of another level', (t) => worker.emitToMain({ type: 'log', entry: { level: 'info', message: t } })],
]

/** A made-up secret of `n` characters that repeats only after 34. */
const made = (n: number, from = 0): string => 'Zq4Jx9Vb2Lm7Tn1Rk8Pd3Hs6Wc5Yf0GaEu'.repeat(12).slice(from, from + n)

/** Every run of eight characters of `secret` (or the whole of a shorter one). */
function piecesOf(secret: string): string[] {
  if (secret.length <= 8) return [secret]
  return Array.from({ length: secret.length - 7 }, (_, i) => secret.slice(i, i + 8))
}

interface Case { label: string; text: string; gone: string[]; stays: string[] }
const c = (label: string, text: string, gone: string[], stays: string[] = []): Case => ({ label, text, gone, stays })

const ghp = 'gh' + 'p_' + made(36)
const sk = 'sk' + '-' + made(40, 3)
const akia = 'AK' + 'IA' + 'QZ4JX9VB2LM7TN1R'
const slack = 'xo' + 'xb-' + made(24, 5)
const jwt = 'ey' + 'J' + made(20, 1) + '.' + made(30, 2) + '.' + made(30, 7)
const keyBody = [made(32, 4), made(32, 9), made(32, 13)]
const pem = (kind: string, closed = true): string =>
  `-----BEGIN ${kind}PRIVATE KEY-----\n${keyBody.join('\n')}${closed ? `\n-----END ${kind}PRIVATE KEY-----` : ''}`
const split = (s: string, ch: string): string => s.slice(0, Math.floor(s.length / 2)) + ch + s.slice(Math.floor(s.length / 2))

const SECRETS: Case[] = [
  c('GitHub classic token', `cloning with ${ghp} now`, [ghp], ['cloning with', 'now']),
  c('GitHub OAuth token', `got ${'gh' + 'o_' + made(36)}`, [made(36)]),
  c('GitHub user token', `got ${'gh' + 'u_' + made(36)}`, [made(36)]),
  c('GitHub server token', `got ${'gh' + 's_' + made(36)}`, [made(36)]),
  c('GitHub refresh token', `got ${'gh' + 'r_' + made(36)}`, [made(36)]),
  c('GitHub fine-grained token', `got ${'github' + '_pat_' + made(70)}`, [made(70)]),
  c('API key', `the key ${sk} was refused`, [sk], ['was refused']),
  c('API key of the longer form', `the key ${'sk' + '-ant-api03-' + made(48)} was refused`, [made(48)], ['was refused']),
  c('API key of a project', `the key ${'sk' + '-proj-' + made(48)}`, [made(48)]),
  c('chat bot token', `posting with ${slack}`, [slack]),
  c('cloud key id', `signing as ${akia} today`, [akia], ['today']),
  c('private key block', `read ${pem('OPENSSH ')} done`, keyBody, ['done']),
  c('private key block of another kind', `read ${pem('RSA ')}`, keyBody),
  c('private key block with no kind', `read ${pem('')}`, keyBody),
  c('private key block cut off', `read ${pem('EC ', false)}`, keyBody, ['read']),
  c('signed web token', `session ${jwt} expired`, [made(20, 1), made(30, 2), made(30, 7)], ['expired']),
  c('encrypted web token', `session ${jwt}.${made(20, 11)}.${made(20, 17)} expired`, [made(20, 11), made(20, 17)], ['expired']),
  c('bearer value', `sent Bearer ${made(30, 6)} upstream`, [made(30, 6)], ['upstream']),
  c('basic value', `sent Basic ${made(24, 8)}== upstream`, [made(24, 8)], ['upstream']),
  c('authorization header', `Authorization: Bearer ${made(30, 10)}`, [made(30, 10)]),
  c('authorization header of a plain value', `Authorization: ${made(30, 12)}`, [made(30, 12)]),
  c('address of the web with a password', `fetching https://someone:${made(16, 3)}@git.example.com/r.git`, [made(16, 3), 'someone:'], ['git.example.com']),
  c('address of the web with a token alone', `fetching https://${made(30, 5)}@git.example.com/r.git`, [made(30, 5)], ['git.example.com']),
  c('address of a remote login with a password', `ssh://deploy:${made(12, 7)}@192.0.2.9:22/srv`, [made(12, 7), '192.0.2.9'], ['/srv']),
  c('password with #', `proxy http://bob:pa#${made(10, 9)}@proxy.example.net:8080`, [made(10, 9)]),
  c('password=', `password=${made(14)} was set`, [made(14)], ['password', 'was set']),
  c('password:', `password: ${made(14, 1)}`, [made(14, 1)], ['password']),
  c('spaces around =', `password = ${made(14, 2)}`, [made(14, 2)]),
  c('JSON with a space', `{"password": "${made(14, 3)}", "port": 22}`, [made(14, 3)], ['port']),
  c('JSON with no space', `{"password":"${made(14, 4)}","port":22}`, [made(14, 4)], ['port']),
  c('single quotes', `secret: '${made(14, 5)}' kept`, [made(14, 5)], ['kept']),
  c('client secret', `client_secret=${made(20, 6)}&grant=x`, [made(20, 6)], ['grant']),
  c('camel case secret', `clientSecret=${made(20, 7)}`, [made(20, 7)]),
  c('token=', `retry with token=${made(20, 8)}`, [made(20, 8)]),
  c('access token', `access_token=${made(20, 9)}&x=1`, [made(20, 9)]),
  c('refresh token', `refresh_token: ${made(20, 10)}`, [made(20, 10)]),
  c('camel case token in JSON', `{"accessToken":"${made(20, 11)}"}`, [made(20, 11)]),
  c('api_key=', `api_key=${made(20, 12)}`, [made(20, 12)]),
  c('api-key:', `x-api-key: ${made(20, 13)}`, [made(20, 13)]),
  c('apiKey:', `apiKey: ${made(20, 14)}`, [made(20, 14)]),
  c('a variable of the environment', `ANTHROPIC_API_KEY=${made(20, 15)} claude`, [made(20, 15)], ['claude']),
  c('a secret access key', `AWS_SECRET_ACCESS_KEY=${made(20, 16)}`, [made(20, 16)]),
  c('a short password', 'PASSWORD=hu7!q', ['hu7!q']),
  c('a password with a comma after', `passphrase=${made(14, 17)}, then`, [made(14, 17)], ['then']),
  c('credentials', `credentials=${made(20, 18)}`, [made(20, 18)]),
  c('a cookie', `cookie: sid=${made(20, 19)}; path=/`, [made(20, 19)]),
  c('a session key', `sessionKey=${made(30, 20)}`, [made(30, 20)]),
  c('a set-cookie header', `Set-Cookie: sessionKey=${made(30, 21)}; Secure`, [made(30, 21)]),
  c('a cookie header of two cookies', `Cookie: a=${made(12, 4)}; sid=${made(20, 19)}`, [made(12, 4), made(20, 19)], ['Cookie']),
  c('two set-cookie values joined', `set-cookie: a=1; Path=/, sid=${made(20, 22)}; Path=/`, [made(20, 22)], ['set-cookie']),
  c('a password in JSON two deep', JSON.stringify({ body: JSON.stringify({ password: made(14, 8), port: 22 }) }), [made(14, 8)], ['body', 'password', 'port']),
  c('a password that holds a quote, in JSON', JSON.stringify({ password: `${made(8, 14)}"${made(12, 22)}`, port: 22 }), [made(8, 14), made(12, 22)], ['password', 'port']),
  c('an authorization value in JSON two deep', JSON.stringify({ head: JSON.stringify({ Authorization: made(30, 12) }) }), [made(30, 12)], ['head', 'Authorization']),
  c('an option in a list of arguments two deep', JSON.stringify({ run: JSON.stringify(['--token', made(20, 27)]) }), [made(20, 27)], ['run', '--token']),
  c('--token value', `run tool --token ${made(20, 22)} --yes`, [made(20, 22)], ['--token', '--yes']),
  c('--password value', `run tool --password ${made(12, 23)}`, [made(12, 23)]),
  c('--api-key value', `run tool --api-key ${made(20, 24)}`, [made(20, 24)]),
  c('--api-key=value', `run tool --api-key=${made(20, 25)}`, [made(20, 25)]),
  c('a longer option name', `run tool --client-secret "${made(20, 26)}"`, [made(20, 26)]),
  c('an option in a list of arguments', `args ["--token","${made(20, 27)}"]`, [made(20, 27)]),
  // A quoted value, a bare value, a list and an object are each read to their ends.
  c('an option value in double quotes that holds an apostrophe', `run tool --password "it's ${made(14, 6)}" --yes`, [made(14, 6)], ['--password', '--yes']),
  c('an option value in single quotes that holds a double quote', `run tool --password '${made(8, 1)}"${made(12, 15)}' --yes`, [made(8, 1), made(12, 15)], ['--password', '--yes']),
  c('an option value in double quotes that holds a backslash', `run tool --client-secret "${made(8, 2)}\\${made(12, 20)}" --yes`, [made(8, 2), made(12, 20)], ['--yes']),
  c('an option value in a list that holds a quote', JSON.stringify(['--password', `${made(8, 3)}"${made(12, 21)}`]), [made(8, 3), made(12, 21)], ['--password']),
  c('an option value in a list two deep that holds a quote', JSON.stringify({ run: JSON.stringify(['--token', `${made(8, 4)}"${made(12, 23)}`]) }), [made(8, 4), made(12, 23)], ['run', '--token']),
  c('a bare option value that holds an apostrophe', `run tool --token ${made(8, 5)}'${made(12, 25)} --yes`, [made(8, 5), made(12, 25)], ['--token', '--yes']),
  c('a bare option value that holds a backslash', `run tool --api-key ${made(8, 6)}\\${made(12, 27)} --yes`, [made(8, 6), made(12, 27)], ['--yes']),
  c('a bare option value that begins with a backslash', `run tool --password \\${made(14, 9)} --yes`, [made(14, 9)], ['--yes']),
  c('a bare value that holds an apostrophe', `password=${made(8, 7)}'${made(12, 29)} was set`, [made(8, 7), made(12, 29)], ['was set']),
  c('a bare value that holds a double quote', `token=${made(8, 8)}"${made(12, 30)} was set`, [made(8, 8), made(12, 30)], ['was set']),
  c('a set-cookie list in a text that is JSON', JSON.stringify({ 'set-cookie': ['a=1; Path=/', `sid=${made(20, 22)}; Path=/`], port: 22 }), [made(20, 22)], ['set-cookie', 'port']),
  c('a list under a secret name in a text that is JSON', JSON.stringify({ secret: [made(20, 5)], port: 22 }), [made(20, 5)], ['secret', 'port']),
  c('a list whose item holds a closing bracket', JSON.stringify({ secret: [`${made(8, 9)}]${made(12, 31)}`, made(12, 11)], port: 22 }), [made(8, 9), made(12, 31), made(12, 11)], ['secret', 'port']),
  c('a list in JSON two deep', JSON.stringify({ body: JSON.stringify({ credentials: [made(12, 13), `x]${made(12, 17)}`], port: 22 }) }), [made(12, 13), made(12, 17)], ['body', 'credentials', 'port']),
  c('an authorization list', JSON.stringify({ authorization: [made(20, 12)], port: 22 }), [made(20, 12)], ['authorization', 'port']),
  c('a list over several lines', JSON.stringify({ 'set-cookie': [`sid=${made(20, 19)}`, `b=${made(12, 33)}`], port: 22 }, null, 2), [made(20, 19), made(12, 33)], ['set-cookie', 'port']),
  c('a list that never closes', `{"secret":["${made(12, 4)}","${made(12, 14)}`, [made(12, 4), made(12, 14)], ['secret']),
  c('a list inside a list', JSON.stringify({ secret: [[made(20, 24)]] }), [made(20, 24)], ['secret']),
  c('a list as the console prints one', `{ secret: [ '${made(12, 16)}', '${made(12, 28)}' ], port: 22 }`, [made(12, 16), made(12, 28)], ['secret', 'port']),
  c('an object under a secret name in a text that is JSON', JSON.stringify({ credentials: { user: made(12, 5), pass: made(12, 17) }, port: 22 }), [made(12, 5), made(12, 17)], ['credentials', 'port']),
  c('a bare option value at the end of an object', JSON.stringify({ run: `tool --token ${made(20, 17)}` }), [made(20, 17)], ['--token [REDACTED]"}']),
  c('an authorization header, written another way 1', JSON.stringify({ authorization: `${made(8, 14)}"${made(12, 22)}`, port: 22 }), [made(8, 14), made(12, 22)], ['authorization', 'port']),
  c('an authorization header, written another way 2', `Authorization: Digest username="u", response="${made(20, 2)}"`, [made(20, 2)], ['Authorization']),
  c('an authorization header, written another way 3', `Authorization: AWS4-HMAC-SHA256 Credential=u/x, Signature=${made(30, 3)}`, [made(30, 3)], ['Authorization']),
  c('an authorization header, written another way 4', `curl -H "Authorization: Custom ${made(24, 4)}" https://api.example.com/v1`, [made(24, 4)], ['curl', 'Authorization', 'https://api.example.com/v1']),
  c('an authorization header, written another way 5', JSON.stringify({ Authorization: `Custom ${made(24, 6)}`, port: 22 }), [made(24, 6)], ['Authorization', 'port']),
  c('an authorization header with no value, in JSON', '{"authorization":null,"port":22}', [], ['"authorization":null,"port":22']),
  c('a password, written another way 1', `password=${made(8, 9)}''${made(12, 1)} was set`, [made(8, 9), made(12, 1)], ['was set']),
  c('a password, written another way 2', `password=${made(8, 10)}'"${made(12, 3)} was set`, [made(8, 10), made(12, 3)], ['was set']),
  c('a password, written another way 3', `password=${made(8, 11)}'\\${made(12, 5)} was set`, [made(8, 11), made(12, 5)], ['was set']),
  c('a password option, written another way 1', `run tool --password 'it'\\''s ${made(14, 2)}' --yes`, [made(14, 2)], ['--password', '--yes']),
  c('a password, written another way 4', `password='it'\\''s ${made(14, 4)}' was set`, [made(14, 4)], ['was set']),
  c('a password option, written another way 2', `run tool --password 'it''s ${made(14, 7)}' --yes`, [made(14, 7)], ['--password', '--yes']),
  c('a password, written another way 5', `password='it''s ${made(14, 11)}' was set`, [made(14, 11)], ['was set']),
  c('a password option, written another way 3', `run tool --token ${made(8, 12)},${made(12, 8)} --yes`, [made(8, 12), made(12, 8)], ['--token', '--yes']),
  c('a list as the console prints one, written another way', `{ secret: [ '${made(8, 13)}]${made(12, 19)}', '${made(12, 28)}' ], port: 22 }`, [made(8, 13), made(12, 19), made(12, 28)], ['secret', 'port']),
]

const ADDRESSES: Case[] = [
  c('user at host', 'connecting deploy@buildbox now', ['deploy@', 'buildbox'], ['connecting', 'an address', 'now']),
  c('user at a full name', 'connecting deploy@build.example.net now', ['deploy@', 'build.example.net'], ['an address']),
  c('this computer', 'owner jane@DESKTOP-AB12CD left', ['jane@', 'DESKTOP-AB12CD'], ['left']),
  c('an email', 'signed in as first.last@example.com', ['first.last', 'example.com'], ['signed in as']),
  c('an email with a plus', 'signed in as first+tag@example.co.uk.', ['first+tag', 'example.co'], ['signed in as']),
  c('an email in an address of the web', 'get /u?mail=first.last%40example.com&n=1', ['first.last', 'example.com'], ['n=1']),
  c('user at an IP', 'ssh root@192.0.2.7 refused', ['root@', '192.0.2.7'], ['refused']),
  c('an IP with a port', 'no answer from 192.0.2.10:22 yet', ['192.0.2.10'], ['no answer from', 'yet']),
  c('a private IP with a port', 'listening on 10.11.12.13:8080', ['10.11.12.13']),
  c('an IPv6 with a port', 'no answer from [2001:db8::17]:443', ['2001:db8::17']),
  c('a machine named like a channel, with a port', 'ssh to nick@dev:22 failed', ['nick@dev'], ['ssh to', 'an address:22', 'failed']),
  c('a machine named stable', 'signed in to ops@stable now', ['ops@stable'], ['an address', 'now']),
  c('a machine named like a package channel, with a port', 'no answer from deploy@latest:2222', ['deploy@'], ['an address:2222']),
  c('a name written with a combining mark', 'signed in as rene\u0301@example.com today', ['example.com'], ['signed in as', 'an address', 'today']),
]

const HIDDEN: Case[] = [
  c('zero-width space alone', 'abc\u200bdef', ['\u200b'], ['abcdef']),
  c('direction override alone', 'file \u202egpj.exe', ['\u202e'], ['file gpj.exe']),
  c('direction isolate alone', 'a\u2066b\u2069c', ['\u2066', '\u2069'], ['abc']),
  c('control characters alone', 'a\u0001\u0008\u007fb', ['\u0001', '\u0008', '\u007f'], ['ab']),
  c('an eight-bit control introducer', 'a\u009b31mb', ['\u009b'], ['a31mb']),
  c('a byte order mark and a soft hyphen', '\ufeffwo\u00adrd', ['\ufeff', '\u00ad'], ['word']),
  c('half a character', 'a\ud800b', ['\ud800'], ['ab']),
  c('colour codes', '\u001b[31mred\u001b[0m text', ['\u001b', '[31m'], ['red text']),
  c('a window title sequence', '\u001b]0;title here\u001b\\after', ['\u001b', 'title here'], ['after']),
  c('a title sequence that never ends', '[ssh] said \u001b]0;hello : the reason is here', ['\u001b'], ['said', 'hello', 'the reason is here']),
  c('a tab', 'one\ttwo', ['\t'], ['one two']),
  c('a line separator', 'one\u2028two\u2029three', ['\u2028', '\u2029'], ['one two three']),
  c('a zero-width space inside a GitHub token', `x ${split(ghp, '\u200b')} y`, [ghp]),
  c('a direction override inside an API key', `x ${split(sk, '\u202e')} y`, [sk]),
  c('a soft hyphen inside a web token', `x ${split(jwt, '\u00ad')} y`, [made(20, 1), made(30, 2), made(30, 7)]),
  c('a control character inside a password', `password=${split(made(16, 2), '\u0001')}`, [made(16, 2)]),
  c('a zero-width space inside a bearer value', `Bearer ${split(made(30, 6), '\u200b')}`, [made(30, 6)]),
  c('a direction mark inside a web password', `https://u:${split(made(16, 3), '\u2066')}@h.example.com/`, [made(16, 3)]),
  c('a colour code inside an option value', `--token ${split(made(20, 22), '\u001b[31m')}`, [made(20, 22)]),
  c('a zero-width space inside an email', 'al\u200bice@exa\u200bmple.com', ['alice', 'example.com']),
  c('a zero-width space inside an IP with a port', '192.0\u200b.2.10:22', ['192.0.2.10']),
  c('a byte order mark inside a cloud key id', split(akia, '\ufeff'), [akia]),
  c('a null character inside a chat bot token', split(slack, '\u0000'), [slack]),
  c('a zero-width space inside a key name', `pass\u200bword=${made(16, 4)}`, [made(16, 4)]),
  c('a zero-width space inside a private key header', pem('RSA ').replace('PRIVATE', 'PRI\u200bVATE'), keyBody),
]

const PACKAGES = [
  'react@19.0.0', '@types/node@22.1.0', 'electron@44.13.3', '@anthropic-ai/claude-code@latest', 'claude-code@2.1.300',
  'typescript@5.9.2', '@openai/codex@0.150.0', 'vite@7', 'vitest@5.0.0-beta.1', 'node-pty@1.1.0', 'zustand@5',
  '@xterm/addon-webgl@0.18.0', 'tailwindcss@4.1.0-alpha.1', 'esbuild@0.25.x', 'npm@latest', 'yarn@canary', 'pnpm@next',
  'playwright@rc', 'better-sqlite3@12.2.0', 'tool@v1.2.3',
]

const KEPT: Case[] = [
  ...PACKAGES.map((p) => c(`the package ${p}`, `installing ${p} now`, [], [p])),
  c('a local address with a port', 'hooks on http://127.0.0.1:4517/h and localhost:5173 and [::1]:80', [], ['127.0.0.1:4517', 'localhost:5173', '[::1]:80']),
  c('counts of tokens', 'tokens: 1234 inputTokens: 55 outputTokens=7 tokenCount=9', [], ['tokens: 1234', 'inputTokens: 55', 'outputTokens=7', 'tokenCount=9']),
  c('a yes or no under a secret name, in JSON', '{"hasToken":true,"secret":false,"password":null}', [], ['"hasToken":true', '"secret":false', '"password":null']),
  c('nothing under a secret name, in JSON', '{"secret":[],"credentials":{},"port":22}', [], ['"secret":[]', '"credentials":{}', '"port":22']),
  c('lists under names that only count', '{"tokens":[12,34],"cookies":["session"]}', [], ['"tokens":[12,34]', '"cookies":["session"]']),
  c('a time and a version', 'at 12:34:56 version 2.1.3-beta.43 of 1.2.3.4', [], ['12:34:56', '2.1.3-beta.43', '1.2.3.4']),
  c('identifiers', 'sid=3f2a9c1e-77b2-4f3a-9d61-0c5a1e8b2d44 commit 04de57226 model claude-sonnet-5-6', [], ['3f2a9c1e-77b2-4f3a-9d61-0c5a1e8b2d44', '04de57226', 'claude-sonnet-5-6']),
  c('a folder with a version in it', 'at f (C:/p/node_modules/.store/x@1.0.0/index.js:10:5)', [], ['x@1.0.0/index.js:10:5']),
  c('words about secrets', 'the password field is empty, no token was found', [], ['the password field is empty, no token was found']),
  c('an address of the web with no sign-in', 'get https://api.example.com/v1/models?limit=5', [], ['https://api.example.com/v1/models?limit=5']),
  c('a path with an at sign', 'get https://cdn.example.com/npm/@scope/pkg', [], ['https://cdn.example.com/npm/@scope/pkg']),
  c('an option that names a file', 'run --token-file C:/keys/t.txt --max-tokens 4096', [], ['--token-file C:/keys/t.txt', '--max-tokens 4096']),
  c('a picture named for its size', 'loaded icon@2x.png and logo@3x.webp from C:/p/assets', [], ['icon@2x.png', 'logo@3x.webp']),
]

/** What one case left in the stream and the console, for every way of saying it: the labels of what went wrong. */
function faults(one: Case): string[] {
  const out: string[] = []
  for (const [way, say] of WAYS) {
    writes.length = 0
    printed.length = 0
    say(one.text)
    for (const [where, got] of [['file', writes.join('')], ['console', printed.join('\n')]] as const) {
      if (!got) { out.push(`${way}: nothing reached the ${where}`); continue }
      for (const secret of one.gone) {
        const left = piecesOf(secret).find((piece) => got.includes(piece))
        if (left !== undefined) out.push(`${way}: ${JSON.stringify(left)} is left in the ${where}`)
      }
      for (const kept of one.stays) {
        // Inside an object a quote and a backslash are written as JSON writes them.
        if (!got.includes(kept) && !got.includes(JSON.stringify(kept).slice(1, -1))) out.push(`${way}: ${JSON.stringify(kept)} is missing from the ${where}: ${JSON.stringify(got.slice(0, 300))}`)
      }
    }
  }
  return out
}

describe.each([
  ['tokens and keys', SECRETS],
  ['addresses', ADDRESSES],
  ['characters nobody can see', HIDDEN],
  ['what stays', KEPT],
] as const)('one place cleans every line: %s', (_name, cases) => {
  it.each(cases.map((one) => [one.label, one] as const))('%s', (_label, one) => {
    expect(faults(one)).toEqual([])
  })
})

describe('a value under a secret name, handed over as an object', () => {
  it('is left out whatever it holds, and the other values stay', () => {
    // An object or a list under such a name goes whole, whatever its own keys are called.
    logInfo('[t]', { password: 'hu7!q', auth: { clientSecret: made(20, 1), api_key: made(20, 2) }, Authorization: `Bearer ${made(20, 3)}`, port: 22, tokens: 5, apiKey: null, credentials: { user: made(12, 5), pass: made(12, 17) }, secret: [made(12, 29)] })
    const got = writes.join('') + printed.join('\n')
    for (const secret of ['hu7!q', made(20, 1), made(20, 2), made(20, 3), made(12, 5), made(12, 17), made(12, 29)]) expect(got.includes(secret)).toBe(false)
    expect(writes.join('')).toContain('"credentials":"[REDACTED]"')
    expect(writes.join('')).toContain('"secret":"[REDACTED]"')
    expect(writes.join('')).toContain('"port":22')
    expect(writes.join('')).toContain('"tokens":5')
    expect(writes.join('')).toContain('"apiKey":null')
  })
})

describe('the size of a record', () => {
  it('a clean text of 2,000 characters comes out whole', () => {
    const text = 'the session started in its folder and the model answered; '.repeat(40).slice(0, 2000)
    logInfo('[t]', text)
    expect(writes.join('')).toContain(`[t] ${text}\n`)
  })

  it('a text of 5 MB is cut at 32 KB at the end of a word, in under 50 ms', () => {
    const text = 'lorem ipsum dolor '.repeat(300_000)
    logInfo('[t]', 'warm')
    for (const say of [() => logInfo('[t]', text), () => logInfo('[t]', { value: text })]) {
      writes.length = 0
      const from = performance.now()
      say()
      expect(performance.now() - from).toBeLessThan(50)
      const line = writes.join('')
      expect(line.length).toBeLessThan(32 * 1024 + 100)
      expect(line.length).toBeGreaterThan(31 * 1024)
      expect(line.endsWith('...[truncated]\n')).toBe(true)
      expect(line.slice(-40).replace('...[truncated]\n', '')).toMatch(/(lorem|ipsum|dolor)$/)
    }
  })

  it('a text made to be slow to read is still cleaned quickly', () => {
    const shapes = ['a.', 'a@', 'a\u0301', 'a@latest:', '@', ':', '://', 'eyJ', 'password', 'password=', '--token ', '\u001b[', '\u001b]', '-----BEGIN PRIVATE KEY-----', 'Bearer ', '1.', '[a:', '"', '\\"', '\\', 'password\\', 'password="', 'password\\"', 'authorization\\', '--token \\', 'cookie: ', 'cookie: a=',
      '--token "', "--token '", '--token \\"', '--token a"', '--token a\\', "password=a'", 'secret:[', 'secret:{', 'secret:["', 'secret:["a",', 'secret:["]",', 'secret:[\n', 'secret:[\\"', "secret:['",
      "token:{'\\'\n\\'", 'authorization: "', 'authorization=a', '"authorization: ', "password='a'\\''", "password='a''", '--token a,']
    // One start, then a long run of what its value may hold.
    const runs = [['secret:[', '\\'], ['secret:[\\\\\\"', '\\'], ['secret:[', '"a",'], ['secret:{', '"a":1,'], ['--token "', '\\'], ['--token a', '"a'], ['password=a', "'a"]]
    const texts: Array<[string, string]> = [
      ...shapes.map((s): [string, string] => [s, s.repeat(Math.ceil(5_000_000 / s.length))]),
      ...runs.map(([head, s]): [string, string] => [`${head} then ${s}`, head + s.repeat(Math.ceil(40_000 / s.length))]),
    ]
    const slow: string[] = []
    for (const [label, text] of texts) {
      writes.length = 0
      const from = performance.now()
      logInfo('[t]', text)
      const took = performance.now() - from
      if (took > 500) slow.push(`${JSON.stringify(label)} took ${Math.round(took)} ms`)
    }
    expect(slow).toEqual([])
  })

  it('a list longer than the list rule reads is still cut to the end of its line', () => {
    logInfo('[t]', `secret: [${'1,'.repeat(5000)}'${made(20, 3)}'] then`)
    for (const piece of piecesOf(made(20, 3))) expect(writes.join('').includes(piece)).toBe(false)
  })

  // Each start of this shape reads over every one behind it, and none of them is closed.
  const NEVER_CLOSED = "token:{'\\'\n\\'"

  it('a list over several lines behind a few never closed goes whole', () => {
    logInfo('[t]', `${NEVER_CLOSED.repeat(20)}\n} secret: [\n'${made(20, 4)}',\n'${made(20, 5)}'\n] and on`)
    const got = writes.join('')
    for (const part of [made(20, 4), made(20, 5)]) for (const piece of piecesOf(part)) expect(got.includes(piece)).toBe(false)
    expect(got).toContain('and on')
  })

  it('behind more never closed than the bound allows, nothing of the rest stays', () => {
    logInfo('[t]', `before ${NEVER_CLOSED.repeat(200)}\n} secret: [\n'${made(20, 6)}'\n] and on`)
    const got = writes.join('')
    expect(got).toContain('before ')
    expect(got.includes('and on')).toBe(false)
    for (const piece of piecesOf(made(20, 6))) expect(got.includes(piece)).toBe(false)
  })

  it('the tail of a text leaves out its spare part, however short the cleaned text is', () => {
    const value = made(20, 7)
    // What is read of each text begins with the value: its name stands before that.
    const long = [`secret:[${'1'.repeat(4559)}]`, "\\'access_token={'\\'\n".repeat(40)].map((rest) => `password=${`${value}\n${rest}`.padEnd(500 + 4096)}`)
    for (const text of long) for (const piece of piecesOf(value)) expect(cleanLogTail(text, 500).includes(piece)).toBe(false)
    expect(cleanLogTail(`${'word '.repeat(2000)}the end`, 500)).toBe(`${'word '.repeat(2000)}the end`.slice(-500))
    expect(cleanLogTail('a short one', 500)).toBe('a short one')
  })

  it('a private key block that the cut goes through leaves nothing of the key', () => {
    logInfo('[t]', `${'word '.repeat(6540)}${pem('RSA ')}${' tail'.repeat(2000)}`)
    const got = writes.join('')
    for (const part of keyBody) for (const piece of piecesOf(part)) expect(got.includes(piece)).toBe(false)
  })
})

describe('a stack', () => {
  it('stands indented under its record, cleaned, and none of it can pass for a record', () => {
    const forged = '[2026-01-01T00:00:00.000Z] [ERROR] [ssh] a made-up record'
    const err = new Error(`boom token=${made(20, 1)}\n${forged}`)
    err.stack = `Error: ${err.message}\n    at one (deploy@buildbox)\r\n${forged}\rat three`
    logError('[t] failed:', err)
    const got = writes.join('')
    const lines = got.split(/\r\n|\r|\n/).filter((l) => l.length > 0)
    expect(lines.length).toBeGreaterThan(3)
    expect(lines.slice(1).filter((l) => !l.startsWith('    '))).toEqual([])
    expect(got.includes(made(20, 1))).toBe(false)
    expect(got.includes('buildbox')).toBe(false)
    expect(got).toContain('at one')
    expect(got).toContain('at three')
  })
})

describe('a command line', () => {
  it('is named by its options alone, never by a value', async () => {
    const { optionNames } = await import('../../../src/main/log-clean')
    expect(optionNames(['-p', 'do the thing', '--model', 'opus', '--flag=a value', '--', 'C:/x'])).toBe('-p --model --flag')
  })
})
