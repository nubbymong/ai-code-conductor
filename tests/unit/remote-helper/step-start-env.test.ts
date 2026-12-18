// The environment the machine step's real-shell rows give a Windows shell (tests/helpers/step-start-env.ts). Pure: no process is
// started; the worker's environment is a plain object here.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { STEP_ENV_KEEP, STEP_START_MS, stepStartEnv, timedStart } from '../../helpers/step-start-env'

const SYSTEM_ROOT = 'C:\\Windows'
const NODE_FOLDER = 'C:\\tools\\node'

describe('the environment the step rows give a Windows shell', () => {
  it('keeps the module analysis cache\'s place, as a Windows logon with one set has it, so Windows PowerShell 5.1 reads its cache and does not analyse the machine\'s modules at every start', () => {
    const place = 'C:\\PSModuleAnalysisCachePath\\ModuleAnalysisCache'
    expect(stepStartEnv({ SystemRoot: SYSTEM_ROOT, PSModuleAnalysisCachePath: place }, {}, SYSTEM_ROOT, NODE_FOLDER).PSModuleAnalysisCachePath).toBe(place)
    expect(Object.keys(stepStartEnv({ SystemRoot: SYSTEM_ROOT }, {}, SYSTEM_ROOT, NODE_FOLDER))).not.toContain('PSModuleAnalysisCachePath')
  })

  it('keeps the names of a logon the worker has, and no name the worker has not', () => {
    const env = stepStartEnv({ SystemRoot: SYSTEM_ROOT, TEMP: 'C:\\t', USERPROFILE: 'C:\\Users\\u' }, {}, SYSTEM_ROOT, NODE_FOLDER)
    expect(env.SystemRoot).toBe(SYSTEM_ROOT)
    expect(env.TEMP).toBe('C:\\t')
    expect(env.USERPROFILE).toBe('C:\\Users\\u')
    expect(Object.keys(env)).not.toContain('APPDATA')
    expect(Object.values(env)).not.toContain('undefined')
  })

  it('keeps the module path as well as the cache\'s place: the place alone left a Windows PowerShell start on windows-11-arm at 25 s (run 50225726606)', () => {
    const modules = 'C:\\Program Files\\WindowsPowerShell\\Modules;C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules'
    const env = stepStartEnv({ PSModulePath: modules, PSModuleAnalysisCachePath: 'C:\\PSModuleAnalysisCachePath\\ModuleAnalysisCache' }, {}, SYSTEM_ROOT, NODE_FOLDER)
    expect(env.PSModulePath).toBe(modules)
    expect(Object.keys(stepStartEnv({ SystemRoot: SYSTEM_ROOT }, {}, SYSTEM_ROOT, NODE_FOLDER))).not.toContain('PSModulePath')
  })

  it('leaves out every other name of the worker, NODE_OPTIONS and VITEST among them', () => {
    const env = stepStartEnv({ SystemRoot: SYSTEM_ROOT, NODE_OPTIONS: '--require x', VITEST: 'true', PSModulePathX: 'x' /* not a PSModule* pattern */ }, {}, SYSTEM_ROOT, NODE_FOLDER)
    expect(Object.keys(env).sort()).toEqual(['Path', 'SystemRoot'])
  })

  it('has System32 and the node folder on the Path, and the launch\'s own variables win over the kept ones', () => {
    const env = stepStartEnv({ TEMP: 'C:\\worker-temp', Path: 'C:\\worker-path' }, { TEMP: 'C:\\launch-temp', AICC_X: '1' }, SYSTEM_ROOT, NODE_FOLDER)
    expect(env.Path).toBe(`${SYSTEM_ROOT}\\System32;${NODE_FOLDER}`)
    expect(env.TEMP).toBe('C:\\launch-temp')
    expect(env.AICC_X).toBe('1')
  })

  it('names no variable twice', () => {
    expect(new Set(STEP_ENV_KEEP).size).toBe(STEP_ENV_KEEP.length)
  })
})

describe('the time a step start may take', () => {
  /** A clock that reads each of `readings` once, in order. */
  const clock = (...readings: number[]) => { let i = 0; return () => readings[i++] }

  it('gives back what the start returned when it took less than the limit', () => {
    expect(timedStart('powershell: a clean command', STEP_START_MS, () => ({ status: 0 }), clock(100, 100 + STEP_START_MS - 1))).toEqual({ status: 0 })
  })

  it('fails a start that took the limit or more, naming the start and its time', () => {
    expect(() => timedStart('powershell: a clean command', STEP_START_MS, () => 0, clock(0, 25_854.4))).toThrow('powershell: a clean command took 25854 ms to start and end, the limit is 10000 ms')
    expect(() => timedStart('pwsh: exit 4', STEP_START_MS, () => 4, clock(5, 5 + STEP_START_MS))).toThrow(/pwsh: exit 4 took 10000 ms/)
  })

  it('is a limit of ten seconds or less, never one raised to let a slow start pass', () => {
    expect(STEP_START_MS).toBeLessThanOrEqual(10_000)
  })
})

describe('the PowerShell rows of the real-shell step test', () => {
  const source = readFileSync(resolve(__dirname, 'machine-step-real-shell.test.ts'), 'utf8')
  const row = source.slice(source.indexOf("describe(outer === 'powershell'"), source.indexOf('if (HAS_GIT_BASH) describe'))

  it('start the shell only through timedStart, with the limit of the helper, at every one of the four starts', () => {
    expect(row.length).toBeGreaterThan(200)
    expect(row.match(/\bquick\(/g)).toHaveLength(4)
    expect(row.match(/\bstart\(outer/g)).toHaveLength(1) // the one inside `quick`
    expect(row).toContain("timedStart(`${outer}: ${what}`, STEP_START_MS,")
  })

  it('take their environment from the helper, not a list of their own', () => {
    expect(source).toMatch(/stepStartEnv\(process\.env, own, SYSTEM_ROOT, /)
    expect(source).not.toContain("'ComSpec']")
  })
})
