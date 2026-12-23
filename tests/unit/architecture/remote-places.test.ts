// The place finder's own check (2.1.3-beta.42, remote parity, #829), over made-up source. remote-parity.test.ts trusts it: a place
// it misses is a difference nothing would catch, and a place it invents is a line nobody can write a true reason for. So each
// kind of question has a source that must be found, and each thing that must not count has one that must not.
import { describe, it, expect } from 'vitest'
import { placesIn, scanPlaces, type Place } from './remote-places'

const ts = (code: string): Place[] => placesIn(code, 'src/main/fixture.ts')
const tsx = (code: string): Place[] => placesIn(code, 'src/renderer/components/Fixture.tsx')
const asks = (code: string): string[] => ts(code).map((p) => p.asks)

describe('a comparison that asks where a session runs', () => {
  it('with ssh, written either way round, with any of the four operators', () => {
    expect(asks(`function f(s) { return s.sessionType === 'ssh' }`)).toEqual([`s.sessionType === 'ssh'`])
    expect(asks(`function f(s) { return 'ssh' === s.sessionType }`)).toEqual([`'ssh' === s.sessionType`])
    expect(asks(`function f(s) { return s.sessionType !== 'ssh' }`)).toEqual([`s.sessionType !== 'ssh'`])
    expect(asks(`function f(s) { return s.sessionType == 'ssh' }`)).toEqual([`s.sessionType == 'ssh'`])
    expect(asks(`function f(s) { return 'ssh' != s.sessionType }`)).toEqual([`'ssh' != s.sessionType`])
  })

  it('through a destructured name, an optional chain and a cast', () => {
    expect(asks(`function f(session) { const { sessionType } = session; return sessionType === 'ssh' }`)).toEqual([`sessionType === 'ssh'`])
    expect(asks(`function f(s) { return s?.sessionType === 'ssh' }`)).toEqual([`s?.sessionType === 'ssh'`])
    expect(asks(`function f(s) { return (s.sessionType as string) === 'ssh' }`)).toEqual([`(s.sessionType as string) === 'ssh'`])
  })

  it('in JSX, and in a case of a switch', () => {
    expect(tsx(`const A = ({ session }) => <div>{session.sessionType === 'ssh' && <B />}</div>`).map((p) => p.asks)).toEqual([`session.sessionType === 'ssh'`])
    expect(asks(`function f(s) { switch (s) { case 'ssh': return 1; default: return 2 } }`)).toEqual([`case 'ssh': return 1;`])
  })

  it('with local, only against a name that holds a place: sessionType, where, conn, kind', () => {
    expect(asks(`function f(s) { return s.sessionType === 'local' }`)).toEqual([`s.sessionType === 'local'`])
    expect(asks(`function f(t) { return t.where !== 'local' }`)).toEqual([`t.where !== 'local'`])
    expect(asks(`function f(conn) { return conn === 'local' }`)).toEqual([`conn === 'local'`])
    expect(asks(`function f(mode) { return mode === 'local' }`)).toEqual([])
    expect(asks(`function f(d) { return d.scope === 'local' }`)).toEqual([])
  })

  it('with remote, only against a restart kind or a side: kind, mainRunsOn, partnerRunsOn, runsOn, where', () => {
    expect(asks(`function f(kind) { return kind === 'remote' }`)).toEqual([`kind === 'remote'`])
    expect(asks(`function f(caps) { return caps.partnerRunsOn === 'remote' }`)).toEqual([`caps.partnerRunsOn === 'remote'`])
    expect(asks(`function f(caps, t) { return caps.runsOn(t) === 'remote' }`)).toEqual([`caps.runsOn(t) === 'remote'`])
    expect(asks(`function f(x) { return x.status === 'remote' }`)).toEqual([])
  })

  it('with ssh-tmux, as the restart kinds say it', () => {
    expect(asks(`function f(input) { return input.kind === 'ssh-tmux' }`)).toEqual([`input.kind === 'ssh-tmux'`])
  })
})

describe('a name that is asked: isSsh, isRemote, sshConfig, mainRunsOn, partnerRunsOn, runsOn', () => {
  it('as the test of a condition, a side of && or ||, and behind ! or !!', () => {
    expect(asks(`function f(s) { if (s.sshConfig) go() }`)).toEqual(['s.sshConfig'])
    expect(asks(`function f(s) { return s.sshConfig ? 1 : 2 }`)).toEqual(['s.sshConfig'])
    expect(asks(`function f(s, a) { return a && s.sshConfig }`)).toEqual(['s.sshConfig'])
    expect(asks(`function f(s) { return s.sshConfig || other() }`)).toEqual(['s.sshConfig'])
    expect(asks(`function f(s) { return !s.sshConfig }`)).toEqual(['!s.sshConfig'])
    expect(asks(`function f(s) { const remote = !!s.sshConfig; return remote }`)).toEqual(['!!s.sshConfig'])
    expect(asks(`function f(opts) { return opts.isSsh ? 'a' : 'b' }`)).toEqual(['opts.isSsh'])
    expect(asks(`function f(caps) { return caps.mainRunsOn ? 1 : 2 }`)).toEqual(['caps.mainRunsOn'])
  })

  it('compared with null or undefined, asked with typeof, returned, or the whole body of an arrow', () => {
    expect(asks(`function f(s) { return s.sshConfig == null }`)).toEqual(['s.sshConfig == null'])
    expect(asks(`function f(s) { return s.sshConfig !== undefined }`)).toEqual(['s.sshConfig !== undefined'])
    expect(asks(`function f(sshConfig) { return typeof sshConfig !== 'object' }`)).toEqual(['typeof sshConfig'])
    expect(asks(`function f(s) { return s.sshConfig }`)).toEqual(['s.sshConfig'])
    expect(asks(`const g = (list) => list.filter((s) => s.sshConfig)`)).toEqual(['s.sshConfig'])
    expect(asks(`function f(s) { return Boolean(s.sshConfig) }`)).toEqual(['s.sshConfig'])
  })

  it('a bare identifier of the name, as a parameter or a local', () => {
    expect(asks(`function f(isSsh) { return isSsh ? 1 : 2 }`)).toEqual(['isSsh'])
    expect(asks(`function f(sshConfig) { if (!sshConfig) return }`)).toEqual(['!sshConfig'])
  })

  it('and what is not asked does not count: a plain read of the connection, a value handed on, a key, a type', () => {
    expect(asks(`function f(s) { return s.sshConfig.host }`)).toEqual([])
    expect(asks(`function f(s) { return s.sshConfig?.host ?? '' }`)).toEqual([])
    expect(asks(`function f(s) { return \`\${s.sshConfig.username}@\${s.sshConfig.host}\` }`)).toEqual([])
    expect(asks(`function f(s) { return configIsPersistent(s.sshConfig) }`)).toEqual([])
    expect(asks(`function f(s) { return { sshConfig: s.sshConfig, host: 'x' } }`)).toEqual([])
    expect(asks(`function f(s) { const ssh = s.sshConfig; return ssh }`)).toEqual([])
    expect(asks(`interface S { sshConfig?: { host: string }; isSsh: boolean }\ntype T = { runsOn: 'local' | 'remote' }`)).toEqual([])
    expect(asks(`function f({ sshConfig }) { return g(sshConfig) }`)).toEqual([])
  })
})

describe('ssh on a start\'s options', () => {
  it('options.ssh, options?.ssh and opts.ssh, asked', () => {
    expect(asks(`function f(options) { if (options?.ssh) go() }`)).toEqual(['options?.ssh'])
    expect(asks(`function f(options) { return options.shellOnly && !options.ssh }`)).toEqual(['!options.ssh'])
    expect(asks(`function f(opts) { if (opts.ssh) return false; return true }`)).toEqual(['opts.ssh'])
  })

  it('the old condition of the canvas stamp, as made-up source: a call guarded by !options?.ssh', () => {
    const found = ts(`function spawn(options, id) {\n  if (!options?.ssh) {\n    noteSessionSpawnForCanvas(id, options)\n  }\n}`)
    expect(found.map((p) => [p.in, p.asks, p.how])).toEqual([['spawn', '!options?.ssh', 'options']])
  })

  it('not the connection\'s own data, and not another object\'s ssh', () => {
    expect(asks(`function f(options) { return options.ssh.host }`)).toEqual([])
    expect(asks(`function f(options) { return options.ssh?.remotePath }`)).toEqual([])
    expect(asks(`function f(config) { return config.ssh ? 1 : 2 }`)).toEqual([])
    expect(asks(`function f(options) { return withHost(options.ssh) }`)).toEqual([])
  })
})

describe('a call of a name that asks', () => {
  it('each of the names, called or the callee of a call', () => {
    for (const name of ['isRemoteHelperTab', 'runsThroughRemoteHelper', 'useHelperTabHost', 'restartTabKind', 'isFarKind', 'runsElsewhere', 'cliSignInOf', 'useRunsOnAMachine', 'tabRunsOnAMachine']) {
      expect(asks(`function f(id) { return ${name}(id) }`), name).toEqual([`${name}(id)`])
      expect(asks(`function f(id, m) { return m.${name}(id) }`), name).toEqual([`m.${name}(id)`])
    }
    expect(asks(`function f(d, id) { return (d.throughHelper ?? runsThroughRemoteHelper)(id) }`)).toEqual(['(d.throughHelper ?? runsThroughRemoteHelper)(id)'])
  })

  it('the window\'s own question asked at a click, outside React: a call of tabRunsOnAMachine is a place, as the hook\'s call is (the browser pane\'s address rule, D11)', () => {
    const own = placesIn(`export function tabOwnAddressOnAMachine(tabId, url) { return isOwn(url) && tabRunsOnAMachine(tabId) }`, 'src/renderer/utils/fixture.ts')
    expect(own.map((p) => [p.in, p.asks, p.how])).toEqual([['tabOwnAddressOnAMachine', 'tabRunsOnAMachine(tabId)', 'call']])
    // A new caller anywhere in src is found too, so remote-parity.test.ts asks for its line: it cannot add a difference unseen.
    expect(tsx(`export function Pane({ tabId }) { return tabRunsOnAMachine(tabId) ? null : <b /> }`).map((p) => p.asks)).toEqual(['tabRunsOnAMachine(tabId)'])
    expect(asks(`function f(id) { const on = tabRunsOnAMachine(id); return on }`)).toEqual(['tabRunsOnAMachine(id)'])
  })

  // PARI42 PR 8: main's own questions of PR 7, listed like the window's, so neither side can add a difference unseen.
  it('main\'s question of a terminal: a call of terminalRunsOnAMachine is a place', () => {
    expect(asks(`function open(id, deps) { if (terminalRunsOnAMachine(id, deps)) return no; return yes }`)).toEqual(['terminalRunsOnAMachine(id, deps)'])
    expect(asks(`function f(id, deps) { try { return terminalRunsOnAMachine(id, deps) } catch { return true } }`)).toEqual(['terminalRunsOnAMachine(id, deps)'])
  })

  it('the tool server\'s question: a call of remoteToolSession is a place, and so is each read of what it said that is asked', () => {
    expect(asks(`function f(id) { const remoteSession = remoteToolSession(id); return remoteSession }`)).toEqual(['remoteToolSession(id)', 'remoteSession'])
    expect(asks(`function f(remoteSession, url) { if (remoteSession && own(url)) refuse() }`)).toEqual(['remoteSession'])
    expect(asks(`const deps = { onAnotherMachine: (sessionId) => remoteToolSession(sessionId) }`)).toEqual(['remoteToolSession(sessionId)'])
    // Handed on as a value: not asked there.
    expect(asks(`function f(remoteSession, url) { return decide(url, remoteSession) }`)).toEqual([])
  })

  it('a restart kind: the kind asked, and the call that says it', () => {
    expect(ts(`function f(session, via) { const kind = restartTabKind(session, via); return isFarKind(kind) || kind === 'remote' }`).map((p) => p.asks))
      .toEqual(['restartTabKind(session, via)', 'isFarKind(kind)', `kind === 'remote'`])
  })

  it('a call that is the side of a comparison that asks is that comparison\'s, not a second place', () => {
    expect(asks(`function f(caps, t) { return caps.runsOn(t) === 'remote' }`)).toEqual([`caps.runsOn(t) === 'remote'`])
    expect(asks(`function f(caps, t) { return runsOn(t) === 'local' }`)).toEqual([`runsOn(t) === 'local'`])
  })

  it('the name handed on or imported is not a call', () => {
    expect(asks(`import { isRemoteHelperTab } from './x'\nexport const deps = { isRemoteHelperTab }`)).toEqual([])
    expect(asks(`function f() { return list.map(isFarKind) }`)).toEqual([])
  })
})

describe('what is not a place', () => {
  it('a comment, a string, a template text and a type', () => {
    expect(asks(`// if (s.sessionType === 'ssh') this is a comment\n/* s.sshConfig && go() */\nfunction f() { return 1 }`)).toEqual([])
    expect(asks(`const text = "s.sessionType === 'ssh'"; const t2 = \`s.sshConfig ? a : b\``)).toEqual([])
    expect(asks(`type Where = 'local' | 'ssh'\ninterface Opts { ssh?: string }\nconst c: { sessionType: 'ssh' } = { sessionType: 'ssh' }`)).toEqual([])
  })

  it('the word on its own, set and not asked', () => {
    expect(asks(`const config = { sessionType: 'ssh', shellOnly: false }\nfunction f() { return 'ssh' }`)).toEqual([])
    expect(asks(`function f() { const kind = 'ssh'; return kind }`)).toEqual([])
  })

  it('an alias is found where it is asked on the connection, not where the alias is used', () => {
    // The scan cannot see through `remote`: it reads names, and says so in its header.
    expect(asks(`function f(s) { const remote = s.sessionType; return remote ? 1 : 2 }`)).toEqual([])
  })
})

describe('where a place is, and its number', () => {
  it('the function around it: a declaration, a variable\'s arrow, a hook\'s wrapper, a method, an object\'s property, the module', () => {
    const where = (code: string): string[] => ts(code).map((p) => p.in)
    expect(where(`function a(s) { return s.sshConfig ? 1 : 2 }`)).toEqual(['a'])
    expect(where(`const b = (s) => { return s.sshConfig ? 1 : 2 }`)).toEqual(['b'])
    expect(where(`const c = useCallback((s) => (s.sshConfig ? 1 : 2), [])`)).toEqual(['c'])
    expect(where(`class K { m(s) { return s.sshConfig ? 1 : 2 } }`)).toEqual(['K.m'])
    expect(where(`class K { h = (s) => (s.sshConfig ? 1 : 2) }`)).toEqual(['K.h'])
    expect(where(`const o = { p: (s) => (s.sshConfig ? 1 : 2), q(s) { return s.sshConfig ? 1 : 2 } }`)).toEqual(['o.p', 'o.q'])
    expect(where(`const x = s.sshConfig ? 1 : 2`)).toEqual(['<module>'])
  })

  it('a callback handed to a call is not the name: the function around it is', () => {
    expect(ts(`function outer(items) { return items.filter((s) => s.sessionType === 'ssh') }`).map((p) => p.in)).toEqual(['outer'])
    expect(ts(`function outer(api) { const unsub = api.onStatus((d) => { if (d.s.sshConfig) go() }); return unsub }`).map((p) => p.in)).toEqual(['outer'])
    expect(ts(`onStart((id, options) => { if (options.ssh) keep(id) })`).map((p) => p.in)).toEqual(['<module>'])
  })

  it('the same text twice in one function is two places, numbered in source order; one text once has no number', () => {
    const found = ts(`function f(a, b) {\n  if (a.sshConfig) one()\n  if (b.sshConfig) two()\n  if (a.sshConfig) three()\n}`)
    expect(found.map((p) => [p.asks, p.nth])).toEqual([['a.sshConfig', 1], ['b.sshConfig', undefined], ['a.sshConfig', 2]])
  })

  it('the same text in two functions is two places with no number', () => {
    const found = ts(`function f(a) { if (a.sshConfig) one() }\nfunction g(a) { if (a.sshConfig) two() }`)
    expect(found.map((p) => [p.in, p.nth])).toEqual([['f', undefined], ['g', undefined]])
  })

  it('a place carries its line, and the kind of question', () => {
    const found = ts(`function f(a) {\n  return a.sessionType === 'ssh'\n}`)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ file: 'src/main/fixture.ts', line: 2, how: 'comparison' })
  })
})

describe('the whole of src/main and src/renderer', () => {
  // A scan that finds nothing passes every comparison with an empty list. This is its control: the app asks the question in a
  // great many places (258 in 98 files when it was written), and one that asks in none would be a scan that has stopped working.
  const all = scanPlaces()

  it('finds the places the app asks in, in both sides', () => {
    expect(all.length).toBeGreaterThan(150)
    expect(new Set(all.map((p) => p.file)).size).toBeGreaterThan(50)
    expect(all.some((p) => p.file.startsWith('src/main/'))).toBe(true)
    expect(all.some((p) => p.file.startsWith('src/renderer/'))).toBe(true)
  })

  it('finds each kind of question in the app\'s own code', () => {
    for (const how of ['comparison', 'name', 'options', 'call'] as const) expect(all.filter((p) => p.how === how).length, how).toBeGreaterThan(5)
  })

  it('finds the ones the plan names: the restart kind, the helper tab, the capabilities, the options of a start', () => {
    const has = (file: string, text: string): boolean => all.some((p) => p.file === file && p.asks.includes(text))
    expect(has('src/renderer/lib/restartControl.ts', "kind !== 'local'")).toBe(true)
    expect(has('src/main/index.ts', 'isRemoteHelperTab(id)')).toBe(true)
    expect(has('src/renderer/lib/session-capabilities.ts', "session?.sessionType === 'ssh'")).toBe(true)
    expect(has('src/main/ipc/pty-handlers.ts', 'options?.ssh')).toBe(true)
  })

  it('no place has an empty function, text or a line of zero, and no two have one key', () => {
    const keys = new Set<string>()
    for (const p of all) {
      expect(p.in, `${p.file}:${p.line}`).not.toBe('')
      expect(p.asks, `${p.file}:${p.line}`).not.toBe('')
      expect(p.line, `${p.file}`).toBeGreaterThan(0)
      const key = `${p.file}\n${p.in}\n${p.asks}\n${p.nth ?? 0}`
      expect(keys.has(key), `two places have the key ${key.replace(/\n/g, ' | ')}`).toBe(false)
      keys.add(key)
    }
  })
})
