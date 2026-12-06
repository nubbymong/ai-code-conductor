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
// name works end to end). The door asks the shared rule
// (shared/remote-names.ts) for the username: remoteUserNameProblem. The host
// keeps its own gate. These parse the REAL schema.
describe('sshSchema: any legal Windows account name (lane L7 part 2f)', () => {
  it.each([
    "Sean O'Brien", 'Space Name', 'aicc sp', 'Zo\u00eb Br\u00ebn', '\u7528\u6237', 'CORP\\Sean O\'Brien', 'a$b%c!d^e&f(g)h{i}j`k#l~m', 'dev@corp',
  ])('takes the username %j', (username) => {
    expect(sshAccepts({ username })).toBe(true)
  })

  it.each([
    ['a leading dash', '-oProxyCommand=x'], ['white space then a dash', 'me -oProxyCommand=x'], ['a leading space', ' me'], ['a trailing space', 'me '],
    ['a tab', 'me\tx'], ['a line end', 'me\nx'], ['NUL', `me${String.fromCharCode(0)}x`], ['a direction mark', 'me\u202ex'],
    ['a semicolon (Windows forbids it)', 'me;x'], ['a double quote', 'me"x'], ['a pipe', 'me|x'], ['a slash', 'me/x'], ['a colon', 'me:x'], ['a star', 'me*x'],
    ['a second backslash', 'A\\B\\c'], ['dots alone', '...'],
  ])('refuses a username with %s', (_what, username) => {
    expect(sshAccepts({ username })).toBe(false)
    const r = spawnOptionsSchema.safeParse({ ssh: { ...baseSsh, username } })
    expect(r.success).toBe(false)
    if (!r.success) expect(r.error.issues[0].message).toMatch(/^username has invalid characters: /)
  })
})
