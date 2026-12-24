import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { main, readWire, wireProblems } from '../../../scripts/ci/check-app-switches.mjs'

/**
 * 2.1.3-beta.43 (lane WEBS43): the built-in browser keeps its sign-ins
 * encrypted with this computer's own key store. The switch for it is one of
 * Electron's fuses, set by electron-builder before the program is signed;
 * scripts/ci/check-app-switches.mjs reads each packaged program back and
 * refuses it when the switch is not on or another one moved. The key is filed
 * under the app's name (app.name: the packaged package.json's name), so the
 * name is held here: a rename of the app must not move it.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r\n/g, '\n')
const pkg = JSON.parse(read('package.json')) as {
  name: string
  productName?: string
  devDependencies: Record<string, string>
  build: { electronFuses?: Record<string, unknown>; extraMetadata?: unknown; productName?: string }
}

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(ts|tsx|js|cjs|mjs)$/.test(e.name) ? [join(dir, e.name)] : []))

describe('the packaging sets the switch', () => {
  it('sets cookie encryption, re-signs ad hoc on macOS, and sets no other switch', () => {
    expect(pkg.build.electronFuses).toEqual({ enableCookieEncryption: true, resetAdHocDarwinSignature: true })
  })

  it('declares the library the read back uses, at the version the lock holds', () => {
    expect(pkg.devDependencies['@electron/fuses']).toBe('^1.8.0')
    const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { version?: string; devDependencies?: Record<string, string> }> }
    expect(lock.packages[''].devDependencies?.['@electron/fuses']).toBe('^1.8.0')
    expect(lock.packages['node_modules/@electron/fuses'].version).toMatch(/^1\./)
  })
})

describe('the name the key is filed under does not move', () => {
  it('is the package name, and nothing gives the packaged app another', () => {
    expect(pkg.name).toBe('claude-conductor')
    // A productName at the top of package.json, or extraMetadata in the
    // packaging, would give the packaged manifest a name app.name reads first.
    expect(pkg.productName).toBeUndefined()
    expect(pkg.build.extraMetadata).toBeUndefined()
    const renames = sources(join(ROOT, 'src', 'main'))
      .filter((f) => /\bapp\.(setName\(|name\s*=[^=])/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f).split(sep).join('/'))
    expect(renames).toEqual([])
  })
})

const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
const ON = 49
const OFF = 48
/** The switches of a program as Electron ships it: cookie encryption (the second) off. */
const STOCK = [ON, OFF, ON, ON, OFF, OFF, OFF, ON, ON]
const SET = [ON, ON, ON, ON, OFF, OFF, OFF, ON, ON]

const dir = mkdtempSync(join(tmpdir(), 'aicc-switches-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let n = 0
/** A file that holds what @electron/fuses reads: the marker, the wire's version and length, then each switch. */
function program(states: number[]): string {
  const file = join(dir, `program-${++n}`)
  writeFileSync(file, Buffer.concat([Buffer.from('before '), Buffer.from(SENTINEL), Buffer.from([1, states.length, ...states]), Buffer.from(' after')]))
  return file
}
const problemsOf = async (built: number[], stock = STOCK) => wireProblems(await readWire(program(stock)), await readWire(program(built)))

describe('the read back of a packaged program', () => {
  it('passes a program whose only moved switch is cookie encryption, now on', async () => {
    expect(await problemsOf(SET)).toEqual([])
  })

  it('refuses a program whose cookie encryption switch is not on', async () => {
    expect(await problemsOf(STOCK)).toEqual(['cookie encryption is not on'])
  })

  it('refuses a program in which another switch moved, naming it', async () => {
    const moved = [...SET]
    moved[2] = OFF
    moved[8] = OFF
    expect(await problemsOf(moved)).toEqual([
      'the switch EnableNodeOptionsEnvironmentVariable moved from on to off',
      'the switch number 8 moved from on to off',
    ])
  })

  it('refuses a program with another number of switches', async () => {
    expect(await problemsOf(SET.slice(0, 8))).toEqual(['it has 8 switches, the program as Electron ships it has 9'])
  })

  it('answers 0 for programs that pass, 1 when one does not or cannot be read, 2 without both', async () => {
    const lines: string[] = []
    const say = (l: string) => { lines.push(l) }
    expect(await main(['--stock', program(STOCK), program(SET), program(SET)], say)).toBe(0)
    expect(await main(['--stock', program(STOCK), program(SET), program(STOCK)], say)).toBe(1)
    expect(await main(['--stock', program(STOCK), join(dir, 'absent')], say)).toBe(1)
    // The control: a program as Electron ships it that already passes proves nothing.
    expect(await main(['--stock', program(SET), program(SET)], say)).toBe(1)
    expect(lines.at(-1)).toContain('proves nothing')
    expect(await main(['--stock', join(dir, 'absent'), program(SET)], say)).toBe(1)
    expect(await main(['--stock', program(STOCK)], say)).toBe(2)
    expect(await main([program(SET)], say)).toBe(2)
    expect(lines.some((l) => l.includes('cookie encryption is not on'))).toBe(true)
  })
})

type Step = { name?: string; if?: string; run?: string; env?: Record<string, string> }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { jobs: Record<string, { steps: Step[] }> }
const stepsRunning = (job: string) => ci.jobs[job].steps.filter((s) => String(s.run ?? '').includes('scripts/ci/check-app-switches.mjs'))

describe('CI reads each packaged program back', () => {
  it('reads both Windows apps of the installer', () => {
    const [step, ...more] = stepsRunning('release-windows-installer')
    expect(more).toEqual([])
    expect(step.run).toContain('--stock node_modules/electron/dist/electron.exe "dist/win-unpacked/AI Code Conductor.exe" "dist/win-arm64-unpacked/AI Code Conductor.exe"')
  })

  it('packages the macOS and Linux apps in the test job and reads them back, the Mac signature with them', () => {
    const [step, ...more] = ci.jobs.test.steps.filter((s) => String(s.run ?? '').includes('scripts/ci/package-and-read-back.sh'))
    expect(more).toEqual([])
    expect(step.env).toEqual({ CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
    expect(step.if).toContain("runner.os != 'Windows'")
    expect(step.if).toContain("startsWith(github.head_ref, 'release/')")
    // A dispatch starts this job only when it asks for the macOS and Linux tests.
    expect(step.if).toContain("github.event_name == 'workflow_dispatch'")
    const script = read('scripts/ci/package-and-read-back.sh')
    expect(script).toContain('set -euo pipefail')
    expect(script).toContain('electron-builder --mac --dir --publish never --config.npmRebuild=false')
    expect(script).toContain('electron-builder --linux --dir --publish never --config.npmRebuild=false')
    expect(script).toContain('dist/mac-arm64/AI Code Conductor.app')
    expect(script).toContain('dist/linux-unpacked/claude-conductor')
    expect(script).toContain('codesign --verify --deep --strict')
    expect(script.trimEnd().endsWith('node scripts/ci/check-app-switches.mjs --stock "$stock" "$app"')).toBe(true)
  })
})

describe('CI shows the web sign-ins kept over a real update', () => {
  const proofSteps = (job: string) => ci.jobs[job].steps.filter((s) => String(s.run ?? '').includes('tests/e2e/web-signin-update.spec.ts'))

  it.each([['release-windows-installer', 'WSU_NEW_DIR', 'dist'], ['test', 'WSU_NEW_APP', 'dist/mac-arm64/AI Code Conductor.app']])('%s runs it once over its own build, with no retry', (job, name, build) => {
    const [step, ...more] = proofSteps(job)
    expect(more).toEqual([])
    expect(step.env).toEqual({ [name]: build })
    expect(step.run).toContain('--retries=0')
  })

  it('starts from the published 2.1.3-beta.42, by the sums of its release', () => {
    const spec = read('tests/e2e/web-signin-update.spec.ts')
    expect(spec).toContain("const OLD_VERSION = '2.1.3-beta.42'")
    expect(spec).toContain('42b604c7b15dd0c376286b7c9bf219cc7e7d40bdbf27352f787addb40cedafb9')
    expect(spec).toContain('7cba38485e024fc653001fff4fb4ee6347ce611f2c7c30dd3899049188cb06ca')
  })

  // GitHub takes no workflow file past this size: a run of one does not start.
  it('keeps the workflow file within the size GitHub takes', () => {
    expect(Buffer.byteLength(read('.github/workflows/ci.yml').replace(/\r\n/g, '\n'))).toBeLessThan(512_000)
  })
})
