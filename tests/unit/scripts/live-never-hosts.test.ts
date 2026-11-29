/**
 * The hosts a live run over ssh refuses (2.1.3-beta.21 final read, F-3):
 * tests/live/never-hosts.ts, and the two live files that check their target
 * with it before they connect (tests/live/remote-paste.live.ts,
 * tests/live/remote-review.live.ts).
 *
 * The repository is public: the owner's production server is never named in
 * a tracked file. The list comes from the run (the hosts file's "never", or
 * REMOTE_HELPER_NEVER), and a run with no list refuses to start, so the guard
 * cannot quietly go. The one run that needs none is a GitHub-hosted runner
 * checking its own sshd (the remote-helper-e2e job of ci.yml, whose hosts
 * file names 127.0.0.1 and no list): that machine is GitHub's.
 *
 * The addresses here are documentation addresses (RFC 5737, TEST-NET-1),
 * never a real host.
 * Red on 27fa798e: the module did not exist, and both live files compared
 * their target with an address written into them. Mutants this must catch:
 * the empty-list refusal dropped; the GitHub-hosted exception widened to any
 * host, or to any run in Actions; the variable or the file's list not read.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { neverList, checkTarget } from '../../live/never-hosts'

const TESTER = '192.0.2.10'
const SERVER = '192.0.2.99'
const LOCAL = { githubActions: undefined, runnerEnvironment: undefined }
const HOSTED = { githubActions: 'true', runnerEnvironment: 'github-hosted' }

describe('neverList: the hosts file\'s "never" and REMOTE_HELPER_NEVER', () => {
  it('reads both, trimmed and case-blind, a bracketed IPv6 address as its address, without repeats or blanks', () => {
    expect(neverList({ host: TESTER, never: [` ${SERVER} `, 'Prod.Example'] }, undefined)).toEqual([SERVER, 'prod.example'])
    expect(neverList({ host: TESTER }, `${SERVER}, prod.example  [2001:db8::1]`)).toEqual([SERVER, 'prod.example', '2001:db8::1'])
    expect(neverList({ never: [SERVER] }, `${SERVER},,`)).toEqual([SERVER])
    expect(neverList({ never: ['', '  '] }, ' , ')).toEqual([])
    expect(neverList(null, undefined)).toEqual([])
  })

  it('a "never" that is not a list of names is refused, never ignored', () => {
    for (const never of [SERVER, [SERVER, 7], { host: SERVER }, null]) {
      expect(() => neverList({ never }, undefined), JSON.stringify(never)).toThrow(/"never" is a list of host names/)
    }
  })
})

describe('checkTarget', () => {
  it('a listed host is refused, from the file or the variable, however it is spelled', () => {
    expect(() => checkTarget(SERVER, { file: { never: [SERVER] }, env: undefined, ...LOCAL })).toThrow('never this host (owner rule)')
    expect(() => checkTarget(`  ${SERVER} `, { file: {}, env: SERVER, ...LOCAL })).toThrow('never this host (owner rule)')
    expect(() => checkTarget('PROD.example', { file: { never: ['prod.EXAMPLE'] }, env: undefined, ...LOCAL })).toThrow('never this host (owner rule)')
    expect(() => checkTarget('[2001:db8::1]', { file: {}, env: '2001:db8::1', ...LOCAL })).toThrow('never this host (owner rule)')
    // Listed, it is refused on a GitHub-hosted runner too.
    expect(() => checkTarget('127.0.0.1', { file: { never: ['127.0.0.1'] }, env: undefined, ...HOSTED })).toThrow('never this host (owner rule)')
  })

  it('another host runs when the list names one, and the readings say a list applied', () => {
    expect(checkTarget(TESTER, { file: { never: [SERVER] }, env: undefined, ...LOCAL })).toEqual({ list: [SERVER], why: 'list' })
    expect(checkTarget(TESTER, { file: {}, env: SERVER, ...LOCAL })).toEqual({ list: [SERVER], why: 'list' })
  })

  it('no list, or an empty one, refuses to run: the guard cannot quietly go', () => {
    for (const host of [TESTER, '127.0.0.1', 'localhost']) {
      for (const [file, env] of [[{}, undefined], [{ never: [] }, ''], [{ never: [' '] }, ' , ']] as const) {
        expect(() => checkTarget(host, { file, env, ...LOCAL }), `${host} ${JSON.stringify(file)}`).toThrow(/no hosts to refuse were given/)
      }
    }
  })

  it('the one run that needs none: a GitHub-hosted runner against its own sshd', () => {
    for (const host of ['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '[::1]']) {
      expect(checkTarget(host, { file: {}, env: undefined, ...HOSTED }), host).toEqual({ list: [], why: 'github-hosted-loopback' })
    }
    // Not another host from that runner; not a self-hosted runner; not Actions alone, nor the runner kind alone.
    expect(() => checkTarget(TESTER, { file: {}, env: undefined, ...HOSTED })).toThrow(/no hosts to refuse were given/)
    for (const run of [
      { githubActions: 'true', runnerEnvironment: 'self-hosted' },
      { githubActions: 'true', runnerEnvironment: undefined },
      { githubActions: undefined, runnerEnvironment: 'github-hosted' },
      { githubActions: 'false', runnerEnvironment: 'github-hosted' },
    ]) {
      expect(() => checkTarget('127.0.0.1', { file: {}, env: undefined, ...run }), JSON.stringify(run)).toThrow(/no hosts to refuse were given/)
    }
  })

  it('the refusals name no listed host', () => {
    let refused = ''
    try { checkTarget(SERVER, { file: { never: [SERVER] }, env: undefined, ...LOCAL }) } catch (e) { refused = String(e) }
    expect(refused).not.toContain(SERVER)
    let missing = ''
    try { checkTarget(TESTER, { file: {}, env: undefined, ...LOCAL }) } catch (e) { missing = String(e) }
    expect(missing).toContain('REMOTE_HELPER_NEVER')
    expect(missing).toContain('"never"')
  })
})

describe('the two live files check their target with it before they connect, and name no host of their own', () => {
  const read = (p: string) => readFileSync(join(__dirname, '../../live', p), 'utf8')
  for (const file of ['remote-paste.live.ts', 'remote-review.live.ts']) {
    it(file, () => {
      const text = read(file)
      expect(text).toContain("from './never-hosts'")
      const call = 'checkTarget(target.host, { file: hosts, env: process.env.REMOTE_HELPER_NEVER, githubActions: process.env.GITHUB_ACTIONS, runnerEnvironment: process.env.RUNNER_ENVIRONMENT })'
      expect(text).toContain(call)
      // Inside beforeAll, after the target is read and before anything runs over ssh.
      const start = text.indexOf('beforeAll(async () => {')
      expect(start).toBeGreaterThan(0)
      const at = text.indexOf(call, start)
      expect(at).toBeGreaterThan(text.indexOf('target = {', start))
      expect(at).toBeLessThan(text.indexOf('sshRun(', start))
      expect(at).toBeLessThan(text.indexOf('new RemoteMachines(', start))
      // The only address written in the file is this computer's loopback.
      const addresses = [...text.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)].map((m) => m[0])
      expect(new Set(addresses)).toEqual(new Set(['127.0.0.1']))
      expect(text).toContain('REMOTE_HELPER_NEVER')
    })
  }

  it('the deny list module itself names no host', () => {
    const addresses = [...read('never-hosts.ts').matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)].map((m) => m[0])
    expect(addresses.filter((a) => a !== '127.0.0.1')).toEqual([])
  })
})
