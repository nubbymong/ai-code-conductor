/**
 * [host] Linux: a terminal closes with the app (2.1.3-beta.38, #791).
 *
 * node-pty's own copy of each terminal's master, in the app, is not marked
 * close-on-exec on Linux, so every child the app starts while a terminal is
 * open holds the terminal open after the app is killed. Nothing JavaScript can
 * reach sets that flag on an open descriptor, so
 * scripts/node-pty-close-on-exec.mjs adds one line to node-pty's Linux source
 * before it is built. Two parts here:
 *
 * - The text change, applied IN MEMORY to the pinned node-pty's own
 *   src/unix/pty.cc (read, never written): the line lands once, in the
 *   parent's case of the non-Apple fork path, after its non-blocking check,
 *   inside a Linux guard; nothing else changes; applied twice it is the same
 *   text; a source already changed (a macOS or Linux CI tree, after its
 *   rebuild step) is accepted as it is; another version, or a source with the
 *   anchor missing or twice, is refused with one line that names node-pty.
 * - The guard. Every CI and release install skips scripts (npm ci
 *   --ignore-scripts), so a change made by the postinstall alone would be
 *   missing from every CI and release build. Every place that builds node-pty
 *   from source runs the script first, with the same command.
 *
 * The real binary is held by tests/unit/native/pty-master-not-inherited.native.test.ts
 * and by the crash resume check (tests/e2e/crash-keepers.spec.ts).
 */
import { describe, it, expect } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { main as postinstall } from '../../../scripts/postinstall-native.mjs'
import { recordingRunner, postInstallPath, rebuildCliPath } from '../../helpers/postinstall-native-tree'

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r\n/g, '\n')
const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string>; scripts: Record<string, string> }

/** The one command every build path runs, word for word. */
const COMMAND = 'node scripts/node-pty-close-on-exec.mjs'

/**
 * Loaded when a case runs, not at the top, so that a case that does not need
 * the script (the guard) says what it finds when the script is missing.
 */
type Script = {
  NODE_PTY_VERSION: string
  CLOSE_ON_EXEC: string
  withCloseOnExec: (source: string, version: string) => string
  main: (options: { root: string; read?: (file: string) => string; write?: (file: string, text: string) => void; remove?: (file: string) => void; log?: (line: string) => void; error?: (line: string) => void }) => number
}
const script = async (): Promise<Script> => (await import('../../../scripts/node-pty-close-on-exec.mjs')) as Script

/** The parent's case of PtyFork's non-Apple path in the pinned source, as this test expects it (not read from the script). */
const PARENT = [
  '    default:',
  '      if (pty_nonblock(master) == -1) {',
  '        throw Napi::Error::New(napiEnv, "Could not set master fd to nonblocking.");',
  '      }',
  '',
].join('\n')

/** The pinned node-pty's source as installed, with the line taken out if this tree's rebuild step already put it in. */
async function pristine(): Promise<string> {
  const { CLOSE_ON_EXEC } = await script()
  return read('node_modules/node-pty/src/unix/pty.cc').split(`${CLOSE_ON_EXEC}\n`).join('')
}
const count = (text: string, part: string) => text.split(part).length - 1
/** Whether a refusal names node-pty itself, not only through the script's own name. */
const namesNodePty = (message: string) => /node-pty/.test(message.replace(/node-pty-close-on-exec/g, ''))

describe('the text change, on node-pty\'s own source, in memory', () => {
  it('knows exactly the node-pty package.json pins and the install holds', async () => {
    const { NODE_PTY_VERSION } = await script()
    expect(pkg.dependencies['node-pty']).toBe(NODE_PTY_VERSION)
    expect(JSON.parse(read('node_modules/node-pty/package.json')).version).toBe(NODE_PTY_VERSION)
  })

  it('puts the line in once: the parent\'s case of the non-Apple fork path, after its non-blocking check, inside a Linux guard, failing as that check fails; nothing else changes', async () => {
    const { withCloseOnExec, CLOSE_ON_EXEC, NODE_PTY_VERSION } = await script()
    const source = await pristine()
    expect(count(source, PARENT), 'the pinned source has the parent\'s case once').toBe(1)
    const out = withCloseOnExec(source, NODE_PTY_VERSION)
    expect(count(out, CLOSE_ON_EXEC)).toBe(1)
    // Nothing else changes.
    expect(out.split(`${CLOSE_ON_EXEC}\n`).join('')).toBe(source)
    const at = out.indexOf(CLOSE_ON_EXEC)
    const before = out.slice(0, at)
    // Right after the parent's non-blocking check, the last thing in its case,
    // just before the switch closes and the non-Apple branch ends.
    expect(before.endsWith(PARENT)).toBe(true)
    expect(out.slice(at + CLOSE_ON_EXEC.length).startsWith('\n  }\n#endif\n')).toBe(true)
    // In the non-Apple branch of PtyFork, after its forkpty: the nearest
    // preprocessor line above, indented or not, is the #else of
    // #if defined(__APPLE__).
    const above: string[] = before.match(/^[ \t]*#.*$/gm) ?? []
    expect(above.at(-1)).toBe('#else')
    expect(above.filter((l) => /^[ \t]*#[ \t]*if/.test(l)).at(-1)).toBe('#if defined(__APPLE__)')
    expect(before.lastIndexOf('pid = forkpty(&master')).toBeGreaterThan(before.lastIndexOf('\n#else\n'))
    // Compiled on Linux only, with node-pty's own helper (defined under the
    // same guard), and failing as the line above it fails.
    const lines = CLOSE_ON_EXEC.split('\n')
    expect(lines[0]).toBe('#if defined(__linux__)')
    expect(lines.at(-1)).toBe('#endif')
    expect(lines.map((l) => l.trim())).toEqual(expect.arrayContaining([
      'if (SetCloseOnExec(master) == -1) {',
      'throw Napi::Error::New(napiEnv, "Could not set master fd to close-on-exec.");',
    ]))
    // Defined under that same guard: no preprocessor line stands between them.
    const underLinuxGuard = /\n#if defined\(__linux__\)\n(?:(?![ \t]*#)[^\n]*\n)*static int\nSetCloseOnExec\(int fd\) \{\n/
    expect(source).toMatch(underLinuxGuard)
    // node-pty indents some of its preprocessor lines: an indented #endif ends the guard too.
    const ended = source.replace('static int\nSetCloseOnExec(int fd) {', '  #endif\nstatic int\nSetCloseOnExec(int fd) {')
    expect(ended).not.toBe(source)
    expect(ended).not.toMatch(underLinuxGuard)
  })

  it('applied twice it is the same text, and a source already changed (a CI tree after its rebuild step) is accepted as it is', async () => {
    const { withCloseOnExec, NODE_PTY_VERSION } = await script()
    const once = withCloseOnExec(await pristine(), NODE_PTY_VERSION)
    expect(withCloseOnExec(once, NODE_PTY_VERSION)).toBe(once)
    expect(withCloseOnExec(read('node_modules/node-pty/src/unix/pty.cc'), NODE_PTY_VERSION)).toBe(once)
  })

  it('refuses another node-pty version with one line that names node-pty and both versions', async () => {
    const { withCloseOnExec, NODE_PTY_VERSION } = await script()
    const source = await pristine()
    for (const other of ['1.2.0-beta.16', '1.2.0', '1.1.0']) {
      let message = ''
      try { withCloseOnExec(source, other) } catch (e) { message = (e as Error).message }
      expect(namesNodePty(message), message).toBe(true)
      expect(message, other).toContain(other)
      expect(message, other).toContain(NODE_PTY_VERSION)
      expect(message, other).not.toContain('\n')
    }
  })

  it('refuses a source whose parent\'s non-blocking check is missing or there twice, and one holding the line anywhere else, with one line that names node-pty', async () => {
    const { withCloseOnExec, CLOSE_ON_EXEC, NODE_PTY_VERSION } = await script()
    const source = await pristine()
    for (const [what, bad] of [
      ['missing', source.replace(PARENT, '')],
      ['twice', `${source}\n${PARENT}`],
      ['the line elsewhere', `${CLOSE_ON_EXEC}\n${source}`],
    ] as const) {
      let message = ''
      try { withCloseOnExec(bad, NODE_PTY_VERSION) } catch (e) { message = (e as Error).message }
      expect(namesNodePty(message), message).toBe(true)
      expect(message, what).not.toContain('\n')
    }
  })

  it('refuses a source where node-pty marks the parent\'s master itself: a step with nothing left to do fails, it does not pass', async () => {
    const { withCloseOnExec, CLOSE_ON_EXEC, NODE_PTY_VERSION } = await script()
    const source = await pristine()
    const own = source.replace(PARENT, `${PARENT}      if (SetCloseOnExec(master) == -1) {}\n`)
    expect(own).not.toBe(source)
    for (const [what, bad] of [['its own line', own], ['its own line beside ours', own.replace(PARENT, `${PARENT}${CLOSE_ON_EXEC}\n`)]] as const) {
      let message = ''
      try { withCloseOnExec(bad, NODE_PTY_VERSION) } catch (e) { message = (e as Error).message }
      expect(namesNodePty(message), what).toBe(true)
      expect(message, what).toContain('delete this script')
      expect(message, what).not.toContain('\n')
    }
  })

  it('main() writes the changed source once, writes nothing on a second run, and a refusal writes nothing, says one line and exits non-zero', async () => {
    const { main, NODE_PTY_VERSION } = await script()
    const root = join(ROOT, 'no-such-tree')
    const ptyCc = join(root, 'node_modules', 'node-pty', 'src', 'unix', 'pty.cc')
    const pkgJson = join(root, 'node_modules', 'node-pty', 'package.json')
    const run = (files: Map<string, string>) => {
      const writes: string[] = []
      const out: string[] = []
      const err: string[] = []
      const status = main({
        root,
        read: (f) => { const t = files.get(f); if (t === undefined) throw new Error(`ENOENT ${f}`); return t },
        write: (f, t) => { writes.push(f); files.set(f, t) },
        remove: () => {},
        log: (l) => out.push(l),
        error: (l) => err.push(l),
      })
      return { status, writes, out, err }
    }
    const files = new Map([[ptyCc, await pristine()], [pkgJson, JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION })]])
    const first = run(files)
    expect(first).toMatchObject({ status: 0, writes: [ptyCc], err: [] })
    expect(first.out).toHaveLength(1)
    const second = run(files)
    expect(second).toMatchObject({ status: 0, writes: [], err: [] })
    expect(second.out).toHaveLength(1)
    for (const bad of [
      new Map([[ptyCc, await pristine()], [pkgJson, JSON.stringify({ name: 'node-pty', version: '1.2.0-beta.16' })]]),
      new Map([[ptyCc, (await pristine()).replace(PARENT, '')], [pkgJson, JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION })]]),
      new Map([[pkgJson, JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION })]]),
      new Map<string, string>(),
    ]) {
      const r = run(bad)
      expect(r.status).not.toBe(0)
      expect(r.writes).toEqual([])
      expect(r.err).toHaveLength(1)
      expect(namesNodePty(r.err[0]), r.err[0]).toBe(true)
      expect(r.err[0]).not.toContain('\n')
    }
  })
})

describe('a tree that was built before: the line is compiled by the next rebuild', () => {
  // @electron/rebuild, which the postinstall and electron-builder both run,
  // leaves a module alone when build/<Release|Debug>/.forge-meta says it was
  // already built for this architecture and ABI, unless it is told to force.
  // On a macOS or Linux dev tree that was built before, node-pty itself has
  // not changed, so a source change alone would be skipped: the log says the
  // line went in and the binary never carries it. The script clears that note
  // when it writes the change, so the next rebuild compiles the changed source.
  const NOTES = [['build', 'Release', '.forge-meta'], ['build', 'Debug', '.forge-meta']]
  const treeFiles = async (root: string) => ({
    ptyCc: join(root, 'node_modules', 'node-pty', 'src', 'unix', 'pty.cc'),
    pkgJson: join(root, 'node_modules', 'node-pty', 'package.json'),
    notes: NOTES.map((n) => join(root, 'node_modules', 'node-pty', ...n)),
  })

  it('the skip it guards against is what the installed @electron/rebuild does: a module whose note matches is not rebuilt unless forced', () => {
    const rebuilder = read('node_modules/@electron/rebuild/lib/module-rebuilder.js')
    expect(rebuilder).toMatch(/'build',\s*this\.rebuilder\.buildType,\s*'\.forge-meta'/)
    expect(rebuilder).toMatch(/alreadyBuiltByRebuild\(\)/)
    expect(read('node_modules/@electron/rebuild/lib/rebuild.js')).toMatch(/!this\.force && \(?await moduleRebuilder\.alreadyBuiltByRebuild\(\)/)
    // The postinstall passes no --force (electron-builder's own rebuild passes none either).
    expect(read('scripts/postinstall-native.mjs')).not.toMatch(/--force/)
  })

  it('when it writes the change it first clears the "already built" note of both build types; a second run, and a refusal, clear nothing', async () => {
    const { main, NODE_PTY_VERSION } = await script()
    const root = join(ROOT, 'no-such-tree')
    const f = await treeFiles(root)
    const events: string[] = []
    const files = new Map([[f.ptyCc, await pristine()], [f.pkgJson, JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION })]])
    const run = (map: Map<string, string>) => {
      events.length = 0
      const err: string[] = []
      const status = main({
        root,
        read: (file) => { const t = map.get(file); if (t === undefined) throw new Error(`ENOENT ${file}`); return t },
        write: (file, t) => { events.push(`write ${file}`); map.set(file, t) },
        remove: (file) => { events.push(`remove ${file}`) },
        log: () => {},
        error: (l) => err.push(l),
      })
      return { status, events: [...events], err }
    }
    const first = run(files)
    expect(first.status).toBe(0)
    // Both notes are cleared, and before the source is written: a clear that
    // fails leaves the source unchanged, so the next run tries again.
    expect(first.events).toEqual([...f.notes.map((n) => `remove ${n}`), `write ${f.ptyCc}`])
    expect(run(files).events, 'already changed: nothing to clear').toEqual([])
    const refused = run(new Map([[f.ptyCc, await pristine()], [f.pkgJson, JSON.stringify({ name: 'node-pty', version: '1.2.0-beta.16' })]]))
    expect(refused.status).not.toBe(0)
    expect(refused.events, 'refused: nothing cleared, nothing written').toEqual([])
  })

  it('a note that cannot be cleared stops it before the source is written, with one line that names node-pty', async () => {
    const { main, NODE_PTY_VERSION } = await script()
    const root = join(ROOT, 'no-such-tree')
    const f = await treeFiles(root)
    const source = await pristine()
    const writes: string[] = []
    const err: string[] = []
    const status = main({
      root,
      read: (file) => (file === f.pkgJson ? JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION }) : file === f.ptyCc ? source : ''),
      write: (file) => { writes.push(file) },
      remove: () => { throw new Error('EBUSY: resource busy') },
      log: () => {},
      error: (l) => err.push(l),
    })
    expect(status).not.toBe(0)
    expect(writes).toEqual([])
    expect(err).toHaveLength(1)
    expect(namesNodePty(err[0]), err[0]).toBe(true)
    expect(err[0]).not.toContain('\n')
  })

  it('on real files: the notes go, the source changes, nothing else in the build folder is touched, and a second run leaves it all as it was', async () => {
    const { main, NODE_PTY_VERSION } = await script()
    const root = mkdtempSync(join(tmpdir(), 'node-pty-close-on-exec-'))
    try {
      const f = await treeFiles(root)
      mkdirSync(dirname(f.ptyCc), { recursive: true })
      writeFileSync(f.ptyCc, await pristine())
      writeFileSync(f.pkgJson, JSON.stringify({ name: 'node-pty', version: NODE_PTY_VERSION }))
      const binary = join(root, 'node_modules', 'node-pty', 'build', 'Release', 'pty.node')
      for (const n of f.notes) { mkdirSync(dirname(n), { recursive: true }); writeFileSync(n, 'x64--145') }
      writeFileSync(binary, 'built')
      const log: string[] = []
      const err: string[] = []
      expect(main({ root, log: (l) => log.push(l), error: (l) => err.push(l) })).toBe(0)
      expect(err).toEqual([])
      for (const n of f.notes) expect(existsSync(n), n).toBe(false)
      expect(readFileSync(binary, 'utf8')).toBe('built')
      expect(readFileSync(f.ptyCc, 'utf8')).toContain('Could not set master fd to close-on-exec.')
      // What the rebuild writes after it compiles the change is not undone by a second run.
      for (const n of f.notes) writeFileSync(n, 'x64--145')
      expect(main({ root, log: (l) => log.push(l), error: (l) => err.push(l) })).toBe(0)
      for (const n of f.notes) expect(readFileSync(n, 'utf8'), n).toBe('x64--145')
      expect(log).toHaveLength(2)
    } finally {
      if (root.startsWith(tmpdir())) rmSync(root, { recursive: true, force: true })
    }
  })
})

type Step = { name?: string; run?: string }
type Workflow = { jobs?: Record<string, { steps?: Step[] }> }
const WORKFLOWS = readdirSync(resolve(ROOT, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f)).sort()
const workflowSteps = () => WORKFLOWS.flatMap((file) => Object.entries((yaml.load(read(`.github/workflows/${file}`)) as Workflow).jobs ?? {})
  .map(([job, j]) => ({ file, job, steps: j.steps ?? [] })))

/** A command that builds native modules from source. */
const REBUILD = /@electron\/rebuild|electron-rebuild|\bnpm (?:run )?rebuild\b|\bnode-gyp\b/
/** Whether a run block builds node-pty: a rebuild that names node-pty among its modules, or names none (so builds them all). */
function buildsNodePty(run: string): boolean {
  if (!REBUILD.test(run)) return false
  const only = /onlyModules:\s*\[([^\]]*)\]/.exec(run) ?? /--only[= ](\S+)/.exec(run)
  return !only || /\bnode-pty\b/.test(only[1])
}
/** What is wrong with a block that builds node-pty, or null: it must run COMMAND, word for word and once, on a line above its rebuild. */
function blockFault(run: string): string | null {
  const lines = run.split('\n').map((l) => l.trim())
  const named = lines.filter((l) => l.includes('node-pty-close-on-exec'))
  if (named.length === 0) return 'does not run the script'
  if (named.length > 1 || named[0] !== COMMAND) return `runs it as ${JSON.stringify(named)}, not once as "${COMMAND}"`
  const rebuild = lines.findIndex((l) => REBUILD.test(l))
  // A rebuild written across lines (node -e "...") starts at its node -e line.
  let start = rebuild
  for (let i = rebuild; i >= 0; i--) if (lines[i].startsWith('node -e')) { start = i; break }
  return lines.indexOf(COMMAND) < start ? null : 'runs the script after its rebuild, not before'
}

describe('the guard: every place that builds node-pty from source runs the script first', () => {
  it('every run block of every workflow that rebuilds node-pty runs it on an earlier line of the same block (ten in ci.yml, two in release.yml, one in screen-tests.yml)', () => {
    const found: string[] = []
    const faults: string[] = []
    for (const { file, job, steps } of workflowSteps()) {
      for (const s of steps) {
        const run = String(s.run ?? '')
        if (!buildsNodePty(run)) continue
        const where = `${file} ${job} "${s.name}"`
        found.push(where)
        const fault = blockFault(run)
        if (fault) faults.push(`${where}: ${fault}`)
      }
    }
    expect(faults).toEqual([])
    // The scan sees the blocks it is meant to (a workflow that no longer
    // parses, or a renamed rebuild, would otherwise pass on nothing).
    expect(found.filter((f) => f.startsWith('ci.yml ')), found.join('\n')).toHaveLength(10)
    expect(found.filter((f) => f.startsWith('release.yml ')), found.join('\n')).toHaveLength(2)
    expect(found.filter((f) => f.startsWith('screen-tests.yml ')), found.join('\n')).toHaveLength(1)
    expect(found).toHaveLength(13)
  })

  it('the guard\'s own reading of a block: the line above the rebuild passes; missing, after it, twice or reworded fails; a rebuild of another module alone needs nothing', () => {
    const multi = ['node -e "', "const { rebuild } = require('@electron/rebuild');", "rebuild({ onlyModules: ['node-pty', 'better-sqlite3'] })", '"'].join('\n')
    const one = "node -e \"require('@electron/rebuild').rebuild({ onlyModules: ['node-pty', 'better-sqlite3'] })\""
    for (const r of [multi, one]) {
      expect(buildsNodePty(r)).toBe(true)
      expect(blockFault(`${COMMAND}\n${r}`)).toBeNull()
      expect(blockFault(`set -euo pipefail\npip install setuptools\n${COMMAND}\n${r}`)).toBeNull()
      expect(blockFault(r)).toMatch(/does not run/)
      expect(blockFault(`${r}\n${COMMAND}`)).toMatch(/after its rebuild/)
      expect(blockFault(`${COMMAND}\n${COMMAND}\n${r}`)).toMatch(/not once/)
      expect(blockFault(`${COMMAND} || true\n${r}`)).toMatch(/not once/)
    }
    expect(buildsNodePty("node -e \"require('@electron/rebuild').rebuild({ onlyModules: ['better-sqlite3'] })\"")).toBe(false)
    expect(buildsNodePty('npx electron-rebuild')).toBe(true)
    expect(buildsNodePty('npm run rebuild')).toBe(true)
    expect(buildsNodePty('npm ci --ignore-scripts')).toBe(false)
  })

  it('a workflow step that packages for macOS or Linux (electron-builder rebuilds node-pty there) comes after a step of its job that ran the script', () => {
    const packs: string[] = []
    const faults: string[] = []
    for (const { file, job, steps } of workflowSteps()) {
      let ran = false
      for (const s of steps) {
        const run = String(s.run ?? '')
        if (/electron-builder\b[^\n]*--(?:mac|linux)\b/.test(run) && !/npmRebuild=false/.test(run)) {
          packs.push(`${file} ${job} "${s.name}"`)
          if (!ran) faults.push(`${file} ${job} "${s.name}": no earlier step of its job ran ${COMMAND}`)
        }
        if (run.split('\n').some((l) => l.trim() === COMMAND)) ran = true
      }
    }
    expect(faults).toEqual([])
    expect(packs, packs.join('\n')).toHaveLength(3)
  })

  it('package:mac and package:linux run it before electron-builder; the Windows packages, which use the shipped prebuilds, do not', () => {
    const unix = Object.keys(pkg.scripts).filter((n) => /\belectron-builder\b[^&]*--(?:mac|linux)\b/.test(pkg.scripts[n])).sort()
    expect(unix).toEqual(['package:linux', 'package:mac'])
    for (const name of unix) {
      const s = pkg.scripts[name]
      expect(s, name).toContain(`${COMMAND} && `)
      expect(s.indexOf(COMMAND), name).toBeLessThan(s.indexOf('electron-builder'))
    }
    for (const name of ['package', 'package:win', 'package:store']) expect(pkg.scripts[name], name).not.toContain('node-pty-close-on-exec')
  })

  it('the postinstall runs it before its rebuild on macOS and Linux, and never on Windows, even when Windows rebuilds node-pty from source', () => {
    const root = join(ROOT, 'no-such-tree')
    const closeOnExec = join(root, 'scripts', 'node-pty-close-on-exec.mjs')
    for (const platform of ['darwin', 'linux']) {
      const { run, calls } = recordingRunner()
      expect(postinstall({ platform, arch: 'x64', root, run }), platform).toBe(0)
      expect(calls.map((c) => [c.cmd, c.args[0]]), platform).toEqual([
        [process.execPath, closeOnExec], [process.execPath, rebuildCliPath(root)], [process.execPath, postInstallPath(root)],
      ])
    }
    // No prebuild in this tree, so Windows rebuilds both from source; node-pty's Windows build compiles no unix source.
    const { run, calls } = recordingRunner()
    expect(postinstall({ platform: 'win32', arch: 'x64', root, run })).toBe(0)
    expect(calls.map((c) => c.args[0])).toEqual([rebuildCliPath(root), postInstallPath(root)])
    expect(calls[0].args).toEqual([rebuildCliPath(root), '--only=node-pty,better-sqlite3'])
  })
})
