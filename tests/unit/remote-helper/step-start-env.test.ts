// The environment the machine step's real-shell rows give a Windows shell (tests/helpers/step-start-env.ts). Pure: no process is
// started; the worker's environment is a plain object here.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { STEP_ENV_KEEP, STEP_START_MS, WARM_UP_COMMAND, WARM_UP_STAY_S, stepStartEnv, rowStarts, warmUpLine } from '../../helpers/step-start-env'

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

  // The module path of the GitHub windows-2025 and windows-11-arm workers (probe run 50223071224): the worker's parent shell is
  // PowerShell 7, which puts its own three folders first. A Windows logon has the rest and none of those (the machines' own
  // PSModulePath, read by the same probe).
  const PWSH7_OWN = [
    'C:\\Users\\runneradmin\\Documents\\PowerShell\\Modules',
    'C:\\Program Files\\PowerShell\\Modules',
    'c:\\program files\\powershell\\7\\Modules',
  ]
  const LOGON_MODULES = [
    'C:\\\\Modules\\az_15.6.1',
    'C:\\Users\\packer\\Documents\\WindowsPowerShell\\Modules',
    'C:\\Program Files\\WindowsPowerShell\\Modules',
    'C:\\Windows\\system32\\WindowsPowerShell\\v1.0\\Modules',
    'C:\\Program Files\\Microsoft SQL Server\\130\\Tools\\PowerShell\\Modules\\',
  ]
  const modulePathOf = (value: string): string | undefined => stepStartEnv({ PSModulePath: value }, {}, SYSTEM_ROOT, NODE_FOLDER).PSModulePath

  it('gives the module path as a Windows logon has it: the worker\'s value without the three folders PowerShell 7 puts first, the rest as written (Windows PowerShell 5.1 under PowerShell 7\'s own folders loaded its 7.0.0.0 modules, and Get-ExecutionPolicy failed)', () => {
    expect(modulePathOf([...PWSH7_OWN, ...LOGON_MODULES].join(';'))).toBe(LOGON_MODULES.join(';'))
  })

  it('keeps a module path that holds none of PowerShell 7\'s folders as it is, and has no name when the worker has none', () => {
    expect(modulePathOf(LOGON_MODULES.join(';'))).toBe(LOGON_MODULES.join(';'))
    expect(Object.keys(stepStartEnv({ SystemRoot: SYSTEM_ROOT }, {}, SYSTEM_ROOT, NODE_FOLDER))).not.toContain('PSModulePath')
  })

  it('leaves the name out when every folder of the worker\'s module path is PowerShell 7\'s own', () => {
    expect(Object.keys(stepStartEnv({ PSModulePath: PWSH7_OWN.join(';') }, {}, SYSTEM_ROOT, NODE_FOLDER))).not.toContain('PSModulePath')
  })

  it('drops PowerShell 7\'s folders by what they are, not by a part of the name: a preview install, any case or slash, a trailing slash, never a Windows PowerShell folder or another product\'s PowerShell\\Modules', () => {
    const own = ['D:\\Users\\u\\Documents\\PowerShell\\Modules\\', 'C:/Program Files/PowerShell/Modules', 'C:\\PROGRAM FILES\\POWERSHELL\\7-preview\\MODULES', 'C:\\Program Files (x86)\\PowerShell\\Modules']
    const kept = ['C:\\Users\\u\\Documents\\WindowsPowerShell\\Modules', 'C:\\Program Files\\Microsoft SQL Server\\130\\Tools\\PowerShell\\Modules', 'D:\\tools\\PowerShell\\Modules', 'C:\\Program Files\\PowerShell\\Scripts', 'C:\\Program Files\\PowerShell\\7\\Modules\\Az']
    expect(modulePathOf([...own, ...kept].join(';'))).toBe(kept.join(';'))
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

  it('names exactly these fourteen variables, so a name added or taken out of the list turns this red', () => {
    expect([...STEP_ENV_KEEP]).toEqual([
      'SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramFiles', 'ProgramData', 'PATHEXT', 'ComSpec',
      'PSModuleAnalysisCachePath', 'PSModulePath',
    ])
  })

  it('names no variable twice', () => {
    expect(new Set(STEP_ENV_KEEP).size).toBe(STEP_ENV_KEEP.length)
  })
})

describe('the time the starts of a row may take', () => {
  /** A row of starts on a stand-in clock, the n-th taking `times[n]` ms, then judged. */
  const judged = (times: number[], said: string[] = []): void => {
    let at = 0
    const starts = rowStarts(STEP_START_MS, () => at, (line) => said.push(line))
    const got = times.map((ms, n) => starts.start(`powershell: start ${n + 1}`, () => { at += ms; return n }))
    expect(got, 'each start gives back what it returned').toEqual(times.map((_, n) => n))
    starts.judge()
  }

  it('fails a row in which every start is slow, naming the median and each start and its time', () => {
    expect(() => judged([17_000, 25_854.4, 35_000, 18_000])).toThrow('the median start took 21927 ms to start and end, the limit is 10000 ms (powershell: start 1 17000 ms, powershell: start 2 25854 ms, powershell: start 3 35000 ms, powershell: start 4 18000 ms)')
    expect(() => judged([STEP_START_MS, STEP_START_MS, STEP_START_MS, STEP_START_MS])).toThrow(/the median start took 10000 ms/)
  })

  it('passes a row in which one start stalled among quick ones', () => {
    expect(() => judged([430, 14_656, 470, 510])).not.toThrow()
    expect(() => judged([STEP_START_MS - 1, STEP_START_MS - 1, STEP_START_MS - 1, STEP_START_MS - 1])).not.toThrow()
  })

  it('prints each start and its time as it ends, then the median', () => {
    const said: string[] = []
    judged([430, 14_656, 470, 510], said)
    expect(said).toEqual([
      'powershell: start 1 took 430 ms to start and end',
      'powershell: start 2 took 14656 ms to start and end',
      'powershell: start 3 took 470 ms to start and end',
      'powershell: start 4 took 510 ms to start and end',
      'the median start took 490 ms, the limit is 10000 ms',
    ])
  })

  it('never passes a row that timed no start', () => {
    expect(() => judged([])).toThrow('no start was timed')
  })

  it('is a limit of ten seconds or less, never one raised to let a slow start pass', () => {
    expect(STEP_START_MS).toBeLessThanOrEqual(10_000)
  })
})

describe('the warm-up start of Windows PowerShell', () => {
  it('stays longer than the ten seconds Windows PowerShell waits before it saves its module analysis cache, and not by much', () => {
    expect(WARM_UP_STAY_S).toBeGreaterThan(10)
    expect(WARM_UP_STAY_S).toBeLessThanOrEqual(15)
  })

  it('runs a cmdlet first, so the cache changes, and then stays', () => {
    expect(WARM_UP_COMMAND).toBe(`Get-Date | Out-Null; Start-Sleep -Seconds ${WARM_UP_STAY_S}`)
  })

  it('prints its own time, and the cold-cache cost of a first start that is that time without the stay', () => {
    expect(warmUpLine(25_931.4)).toBe(`WINPS40 warm-up: the Windows PowerShell start that stays ${WARM_UP_STAY_S} s took 25931 ms; the cold-cache cost of a first start on this runner is ${25_931 - WARM_UP_STAY_S * 1000} ms`)
    expect(warmUpLine(WARM_UP_STAY_S * 1000 + 300)).toContain('is 300 ms')
    expect(warmUpLine(500)).toContain('is 0 ms') // never a negative cost
  })
})

describe('the PowerShell rows of the real-shell step test', () => {
  const source = readFileSync(resolve(__dirname, 'machine-step-real-shell.test.ts'), 'utf8')
  const row = source.slice(source.indexOf("describe(outer === 'powershell'"), source.indexOf('if (HAS_GIT_BASH) describe'))
  const warm = row.slice(row.indexOf('function warmUpWindowsPowerShell'), row.indexOf("it('a clean command"))

  it('start the shell only through the row\'s timer, with the limit of the helper, at every one of the four timed starts, and judge them after the last', () => {
    expect(row.length).toBeGreaterThan(200)
    expect(row.match(/\bquick\(/g)).toHaveLength(4)
    expect(row.match(/\bstart\(outer/g)).toHaveLength(2) // the one inside `quick`, and the warm-up's
    expect(row).toContain('const starts = rowStarts(STEP_START_MS)')
    expect(row).toContain("starts.start(`${outer}: ${what}`, () => start(outer, command))")
    expect(row.match(/\bstarts\.judge\(\)/g)).toHaveLength(1)
    expect(row.lastIndexOf('quick(')).toBeLessThan(row.indexOf('starts.judge()'))
  })

  it('warm Windows PowerShell, and only Windows PowerShell, once before its row, in a named hook that is not timed against the limit of a start', () => {
    expect(row).toMatch(/if \(outer === 'powershell'\) beforeAll\(function warmUpWindowsPowerShell\(\) \{/)
    expect(row.match(/\bbeforeAll\(/g)).toHaveLength(1)
    expect(warm).toContain('start(outer, WARM_UP_COMMAND)')
    expect(warm).toContain('console.log(warmUpLine(')
    expect(warm).not.toContain('starts.')
    expect(warm).not.toContain('STEP_START_MS')
  })

  it('give the warm-up the time a cold start takes on the slowest runner and the stay, never the default hook limit', () => {
    const limit = Number((/\n\s*\}, ([\d_]+)\)/.exec(warm)?.[1] ?? '0').replace(/_/g, ''))
    expect(limit).toBeGreaterThanOrEqual(120_000)
  })

  it('take their environment from the helper, not a list of their own', () => {
    expect(source).toMatch(/stepStartEnv\(process\.env, own, SYSTEM_ROOT, /)
    expect(source).not.toContain("'ComSpec']")
  })
})
