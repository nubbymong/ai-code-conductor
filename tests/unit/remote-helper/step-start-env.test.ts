// The environment the machine step's real-shell rows give a Windows shell (tests/helpers/step-start-env.ts). Pure: no process is
// started; the worker's environment is a plain object here.
import { describe, it, expect } from 'vitest'
import { STEP_ENV_KEEP, stepStartEnv } from '../../helpers/step-start-env'

const SYSTEM_ROOT = 'C:\\Windows'
const NODE_FOLDER = 'C:\\tools\\node'

describe('the environment the step rows give a Windows shell', () => {
  it('keeps the names of a logon the worker has, and no name the worker has not', () => {
    const env = stepStartEnv({ SystemRoot: SYSTEM_ROOT, TEMP: 'C:\\t', USERPROFILE: 'C:\\Users\\u' }, {}, SYSTEM_ROOT, NODE_FOLDER)
    expect(env.SystemRoot).toBe(SYSTEM_ROOT)
    expect(env.TEMP).toBe('C:\\t')
    expect(env.USERPROFILE).toBe('C:\\Users\\u')
    expect(Object.keys(env)).not.toContain('APPDATA')
    expect(Object.values(env)).not.toContain('undefined')
  })

  it('leaves out every other name of the worker, its own PSModulePath and NODE_OPTIONS among them', () => {
    const env = stepStartEnv({ SystemRoot: SYSTEM_ROOT, PSModulePath: 'C:\\Program Files\\PowerShell\\7\\Modules', NODE_OPTIONS: '--require x', VITEST: 'true' }, {}, SYSTEM_ROOT, NODE_FOLDER)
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
