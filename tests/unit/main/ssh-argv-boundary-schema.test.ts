/**
 * #265: the IPC boundary is the primary charset gate for the three fields that
 * reach the SSH argv / remote setup script. These import the REAL shipped
 * schemas (not mirrors) — reverting the source regex must turn these red, the
 * vacuous-guard failure mode this repo has hit before (see extra-args-guard).
 *
 * Finding 1: `host`/`username` are fused into `${username}@${host}` = argv[0];
 * ssh reads a leading `-` as an option (`-oProxyCommand=...` = local RCE).
 * Finding 3: the sessionId is interpolated into the base64'd remote setup script
 * and into remote filenames.
 */
import { describe, it, expect } from 'vitest'
import { spawnOptionsSchema, sessionIdSchema } from '../../../src/main/ipc/pty-handlers'

const baseSsh = { host: 'example.com', port: 22, username: 'me', remotePath: '~/proj' }
const sshAccepts = (patch: Record<string, unknown>): boolean =>
  spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, ...patch } }).success

describe('sshSchema charset-gates host/username at the IPC boundary (#265 finding 1)', () => {
  it.each([
    { username: '-oProxyCommand=touch /tmp/pwn' },
    { username: '-l' },
    { host: '-oProxyCommand=id' },
    { host: '-p2222' },
  ])('rejects a leading-dash value %o', (patch) => {
    expect(sshAccepts(patch)).toBe(false)
  })

  it.each([
    { username: 'me\tx' },
    { username: ' me' },
    { username: 'me ' },
    { username: 'me\nrm' },
    { host: 'example.com host2' },
    { host: 'example.com\nrm' },
  ])('rejects whitespace %o (a username\'s inner space is taken: below)', (patch) => {
    expect(sshAccepts(patch)).toBe(false)
  })

  it.each([
    { username: 'me', host: 'example.com' },
    { username: 'my-user', host: 'my-host.example.com' },   // internal dashes
    { username: 'root', host: '[2001:db8::1]' },            // IPv6 literal
    { username: 'DOMAIN\\me', host: '10.0.0.5' },           // Windows domain user
  ])('accepts legitimate values %o', (patch) => {
    expect(sshAccepts(patch)).toBe(true)
  })
})

// Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows account
// name and folder works end to end). The door asks the shared rules
// (shared/remote-names.ts): the username by remoteUserNameProblem, the remote
// path by remoteFolderProblem with the config's remoteOs. The host keeps its
// own gate. These parse the REAL schema.
describe('sshSchema: any legal Windows account name and folder (lane L7 part 2f)', () => {
  it.each([
    "Sean O'Brien", 'Space Name', 'aicc sp', 'Zo\u00eb Br\u00ebn', '\u7528\u6237', 'CORP\\Sean O\'Brien', 'a$b%c!d^e&f(g)h{i}j`k#l~m', 'dev@corp',
  ])('takes the username %j', (username) => {
    expect(sshAccepts({ username })).toBe(true)
  })

  it.each([
    ['a leading dash', '-oProxyCommand=x'], ['white space then a dash', 'me -oProxyCommand=x'], ['a leading space', ' me'], ['a trailing space', 'me '],
    ['a tab', 'me\tx'], ['a line end', 'me\nx'], ['NUL', `me${String.fromCharCode(0)}x`], ['a direction mark', 'me\u202ex'],
  ])('refuses a username with %s on any machine', (_what, username) => {
    for (const remoteOs of [undefined, 'auto', 'unix', 'windows'] as const) {
      const r = spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, username, ...(remoteOs ? { remoteOs } : {}) } })
      expect(r.success, String(remoteOs)).toBe(false)
      if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['ssh', 'username'], message: expect.stringMatching(/^username has invalid characters: /) })
    }
  })

  // Lane L7 part 2f's fix round (the independent review: the door narrowed
  // without saying so). What Windows forbids in a user name is refused on a
  // machine the config names Windows; on any other the door takes it, as it
  // did before this lane (a winbind account `CORP+jdoe` on a Linux host).
  it.each([
    ['a semicolon', 'me;x'], ['a double quote', 'me"x'], ['a pipe', 'me|x'], ['a slash', 'me/x'], ['a colon', 'me:x'], ['a star', 'me*x'], ['a plus (winbind)', 'CORP+jdoe'],
    ['a second backslash', 'A\\B\\c'], ['dots alone', '...'], ['@ first', '@dev'],
  ])('refuses a username with %s on a machine named Windows, and takes it on any other, as before this lane', (_what, username) => {
    const r = spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, username, remoteOs: 'windows' } })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['ssh', 'username'], message: expect.stringMatching(/^username has invalid characters: /) })
    for (const remoteOs of [undefined, 'auto', 'unix'] as const) expect(sshAccepts({ username, ...(remoteOs ? { remoteOs } : {}) }), String(remoteOs)).toBe(true)
  })

  // Lane L7 part 2g (the orchestrator's decision of 6 Dec 2026): the door
  // takes letters of any script, digits, spaces, an apostrophe and
  // . _ - ~ /, on a machine named Windows also \ and a drive at the start,
  // and refuses anything else with one sentence that names the character.
  it.each([
    '~/My Work', "~/Sean's work", '~/Zo\u00eb', '/srv/a b/c', '~/\u65e5\u672c\u8a9e', '~', 'relative folder', '-leading dash',
  ])('takes the remote path %j on any machine', (remotePath) => {
    for (const remoteOs of [undefined, 'auto', 'unix', 'windows'] as const) {
      expect(sshAccepts({ remotePath, ...(remoteOs ? { remoteOs } : {}) }), String(remoteOs)).toBe(true)
    }
  })

  it.each([
    'C:/Users/aicc sp/My Work', 'C:\\Users\\aicc sp\\My Work', "C:/Users/Sean O'Brien/Projects", '\\\\server\\share\\x',
  ])('takes the Windows drive path or share %j on a machine named Windows only', (remotePath) => {
    expect(sshAccepts({ remotePath, remoteOs: 'windows' })).toBe(true)
    for (const remoteOs of [undefined, 'auto', 'unix'] as const) expect(sshAccepts({ remotePath, ...(remoteOs ? { remoteOs } : {}) }), String(remoteOs)).toBe(false)
  })

  it.each([
    ['&', 'U+0026', '~/a&b'], ['$', 'U+0024', '/srv/$HOME'], ['`', 'U+0060', '~/`x`'], [';', 'U+003B', '~/a;b'], ['%', 'U+0025', '~/%PATH%'], ['(', 'U+0028', '~/(z)'],
    ['a line end', 'U+000A', '~/a\nb'], ['NUL', 'U+0000', `~/a${String.fromCharCode(0)}b`], ['a tab', 'U+0009', '~/a\tb'],
  ])('refuses %s in a remote path on any machine, in one sentence that names it', (what, u, remotePath) => {
    for (const remoteOs of [undefined, 'windows'] as const) {
      const r = spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, remotePath, ...(remoteOs ? { remoteOs } : {}) } })
      expect(r.success, String(remoteOs)).toBe(false)
      if (!r.success) {
        const message = String(r.error.issues[0].message)
        expect(r.error.issues[0].path).toEqual(['ssh', 'remotePath'])
        expect(message.startsWith(`The remote directory cannot hold ${what} (${u}): it takes letters, digits, spaces, an apostrophe`), message).toBe(true)
        expect(message.endsWith(' only.'), message).toBe(true)
      }
    }
  })

  it.each([
    ['empty', ''], ['a space at its end', '~/a '], ['a space first', ' ~/a'], ['dots alone', '..'],
  ])('refuses a remote path that is %s', (_what, remotePath) => {
    for (const remoteOs of [undefined, 'windows'] as const) {
      expect(sshAccepts({ remotePath, ...(remoteOs ? { remoteOs } : {}) }), String(remoteOs)).toBe(false)
    }
  })

  it.each([
    ['<', 'C:/a<b'], ['>', 'C:/a>b'], ['"', 'C:/a"b'], ['|', 'C:/a|b'], ['?', 'C:/a?b'], ['*', 'C:/a*b'], ['a second colon', 'C:/a:b'], ['a colon not after a drive letter', 'ab:c'], ['a drive without its root', 'C:work'], ['a drive alone', 'C:'],
  ])('refuses %s in a remote path on any machine', (_what, remotePath) => {
    for (const remoteOs of ['windows', 'unix'] as const) {
      const r = spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, remotePath, remoteOs } })
      expect(r.success, remoteOs).toBe(false)
      if (!r.success) expect(r.error.issues[0]).toMatchObject({ path: ['ssh', 'remotePath'], message: expect.stringMatching(/^The remote directory (cannot hold|names a drive)/) })
    }
  })
})

describe('sessionIdSchema charset-gate (#265 finding 3)', () => {
  const accepts = (v: string): boolean => sessionIdSchema.safeParse(v).success

  it.each([
    "a'b",                    // breaks the single-quoted JS literal in the setup script
    'a b',                    // whitespace splits the sh -c command
    'a;rm -rf ~',             // shell metacharacters
    'a/b',                    // path separator into a remote filename
    'a.b',                    // dot — not in the real (hex) charset
    '$(id)',
    '`whoami`',
  ])('rejects an injection-shaped id %j', (v) => {
    expect(accepts(v)).toBe(false)
  })

  it.each([
    '9f1f147ea02f2cf7d1eec041',           // a real 24-hex CSPRNG id (generateId())
    'ABCdef0123456789',
    'sess_1-2_3',                          // alnum + underscore + dash
  ])('accepts a path-safe id %j', (v) => {
    expect(accepts(v)).toBe(true)
  })

  it('rejects empty and over-long ids', () => {
    expect(accepts('')).toBe(false)
    expect(accepts('a'.repeat(201))).toBe(false)
  })
})
