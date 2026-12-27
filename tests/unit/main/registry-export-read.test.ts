// The app reads folder names from the registry as reg.exe writes them into a
// file (`export`, UTF-16), never as it prints them (FLT43). Printed, they come
// in the console's OEM code page and are read as UTF-8: an accented letter
// comes back broken, a letter of another script as `?`, and some are swapped
// for a plain look-alike, so the app looked in a folder that is not there.
//
// RECORDED below are the bytes of one run on GitHub's windows-2025 machine
// (OEM code page 437, tests/live/registry-names.live.ts, CI run 51356223074):
// what reg.exe exported for a key holding these names, and what it printed.
//
// reg.exe is never started: child_process is a fake, and the platform is
// forced to Windows so the registry branch runs.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { regExportBytes } from '../../helpers/reg-export'

const h = vi.hoisted(() => ({
  calls: [] as string[][],
  /** The bytes `export` writes, by key; a key not here makes it fail. */
  exports: new Map<string, Buffer>(),
  /** The bytes `query` prints, by key, or by "key /v name"; absent: it fails. */
  prints: new Map<string, Buffer>(),
  /** `export` is stopped at its time limit, with its file part written. */
  exportStalls: false,
  /** Every file `export` was told to write. */
  files: [] as string[],
}))

vi.mock('child_process', async () => {
  const { writeFileSync } = await import('fs')
  return {
    execFileSync: (file: string, args: string[]) => {
      h.calls.push([...args])
      const [verb, key] = args
      const none = () => new Error('ERROR: The system was unable to find the specified registry key or value.')
      if (verb === 'export') {
        h.files.push(args[2])
        if (h.exportStalls) {
          writeFileSync(args[2], Buffer.from([0xff, 0xfe, 0x57, 0x00]))
          throw Object.assign(new Error(`spawnSync ${file} ETIMEDOUT`), { code: 'ETIMEDOUT' })
        }
        const bytes = h.exports.get(key)
        if (!bytes) throw none()
        writeFileSync(args[2], bytes)
        return 'The operation completed successfully.\r\n'
      }
      if (verb === 'query') {
        const bytes = h.prints.get(args[2] === '/v' ? `${key} /v ${args[3]}` : key)
        if (!bytes) throw none()
        // As execFileSync answers with encoding utf-8.
        return bytes.toString('utf-8')
      }
      return 'The operation completed successfully.\r\n'
    },
  }
})
vi.mock('../../../src/main/windows-programs', () => ({ systemTool: (rel: string) => `C:\\Windows\\System32\\${rel}` }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.unmock('../../../src/main/data-paths')

const RECORDED_KEY = 'Software\\AICC-CI-RegistryNames-9972'
const RECORDED_EXPORT =
  '//5XAGkAbgBkAG8AdwBzACAAUgBlAGcAaQBzAHQAcgB5ACAARQBkAGkAdABvAHIAIABWAGUAcgBzAGkAbwBuACAANQAuADAAMAAN' +
  'AAoADQAKAFsASABLAEUAWQBfAEMAVQBSAFIARQBOAFQAXwBVAFMARQBSAFwAUwBvAGYAdAB3AGEAcgBlAFwAQQBJAEMAQwAtAEMA' +
  'SQAtAFIAZQBnAGkAcwB0AHIAeQBOAGEAbQBlAHMALQA5ADkANwAyAF0ADQAKACIAUABsAGEAaQBuACIAPQAiAEMAOgBcAFwAYQBp' +
  'AGMAYwAtAHIAZQBnAGkAcwB0AHIAeQAtAHIAZQBhAGQAaQBuAGcAXABcAFAAbABhAGkAbgAgAG4AYQBtAGUAIgANAAoAIgBBAGMA' +
  'dQB0AGUAIgA9ACIAQwA6AFwAXABhAGkAYwBjAC0AcgBlAGcAaQBzAHQAcgB5AC0AcgBlAGEAZABpAG4AZwBcAFwASgBvAHMA6QAi' +
  'AA0ACgAiAEEAYwBjAGUAbgB0AHMAIgA9ACIAQwA6AFwAXABhAGkAYwBjAC0AcgBlAGcAaQBzAHQAcgB5AC0AcgBlAGEAZABpAG4A' +
  'ZwBcAFwAQgBqAPYAcgBuACAARgByAGEAbgDnAG8AaQBzACIADQAKACIAUwB0AHIAbwBrAGUAIgA9ACIAQwA6AFwAXABhAGkAYwBj' +
  'AC0AcgBlAGcAaQBzAHQAcgB5AC0AcgBlAGEAZABpAG4AZwBcAFwAQQHzAGQAegEiAA0ACgAiAEMAdQByAGwAeQAiAD0AIgBDADoA' +
  'XABcAGEAaQBjAGMALQByAGUAZwBpAHMAdAByAHkALQByAGUAYQBkAGkAbgBnAFwAXABPABkgQgByAGkAZQBuACIADQAKACIASgBh' +
  'AHAAYQBuAGUAcwBlACIAPQAiAEMAOgBcAFwAYQBpAGMAYwAtAHIAZQBnAGkAcwB0AHIAeQAtAHIAZQBhAGQAaQBuAGcAXABcAOVl' +
  'LGeeiiIADQAKACIAQwBoAGkAbgBlAHMAZQAiAD0AIgBDADoAXABcAGEAaQBjAGMALQByAGUAZwBpAHMAdAByAHkALQByAGUAYQBk' +
  'AGkAbgBnAFwAXAAtTodlh2X2TiIADQAKACIAQwB5AHIAaQBsAGwAaQBjACIAPQAiAEMAOgBcAFwAYQBpAGMAYwAtAHIAZQBnAGkA' +
  'cwB0AHIAeQAtAHIAZQBhAGQAaQBuAGcAXABcAB8EQAQ4BDIENQRCBCIADQAKACIARQBtAG8AagBpACIAPQAiAEMAOgBcAFwAYQBp' +
  'AGMAYwAtAHIAZQBnAGkAcwB0AHIAeQAtAHIAZQBhAGQAaQBuAGcAXABcAEYAdQBuACAAPdgA3iIADQAKACIATQBhAHIAawBzACIA' +
  'PQAiAEMAOgBcAFwAYQBpAGMAYwAtAHIAZQBnAGkAcwB0AHIAeQAtAHIAZQBhAGQAaQBuAGcAXABcADEAMAAwACUAIAAoACUAVABF' +
  'AE0AUAAlACkAIABhACEAYgAgACYAIABjACIADQAKACIARAByAGkAdgBlACIAPQAiAEQAOgBcAFwAIgANAAoADQAKAA=='
const RECORDED_PRINTED: Readonly<Record<string, string>> = {
  Plain: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIFBsYWluICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcUGxhaW4gbmFtZQ0KDQo=',
  Acute: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEFjdXRlICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcSm9zgg0KDQo=',
  Accents: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEFjY2VudHMgICAgUkVHX1NaICAgIEM6XGFpY2MtcmVnaXN0cnktcmVhZGluZ1xCapRybiBGcmFuh29pcw0KDQo=',
  Stroke: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIFN0cm9rZSAgICBSRUdfU1ogICAgQzpcYWljYy1yZWdpc3RyeS1yZWFkaW5nXEyiZHoNCg0K',
  Curly: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEN1cmx5ICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcTydCcmllbg0KDQo=',
  Japanese: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEphcGFuZXNlICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcPz8/DQoNCg==',
  Chinese: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIENoaW5lc2UgICAgUkVHX1NaICAgIEM6XGFpY2MtcmVnaXN0cnktcmVhZGluZ1w/Pz8/DQoNCg==',
  Cyrillic: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEN5cmlsbGljICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcPz8/Pz8/DQoNCg==',
  Emoji: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIEVtb2ppICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcRnVuID8/DQoNCg==',
  Marks: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIE1hcmtzICAgIFJFR19TWiAgICBDOlxhaWNjLXJlZ2lzdHJ5LXJlYWRpbmdcMTAwJSAoJVRFTVAlKSBhIWIgJiBjDQoNCg==',
  Drive: 'DQpIS0VZX0NVUlJFTlRfVVNFUlxTb2Z0d2FyZVxBSUNDLUNJLVJlZ2lzdHJ5TmFtZXMtOTk3Mg0KICAgIERyaXZlICAgIFJFR19TWiAgICBEOlwNCg0K',
}
const FOLDER = 'C:\\aicc-registry-reading\\'
/** What the check wrote, by value name, in the key's order. */
const WRITTEN: ReadonlyArray<readonly [string, string]> = [
  ['Plain', `${FOLDER}Plain name`],
  ['Acute', `${FOLDER}Jos\u00e9`],
  ['Accents', `${FOLDER}Bj\u00f6rn Fran\u00e7ois`],
  ['Stroke', `${FOLDER}\u0141\u00f3d\u017a`],
  ['Curly', `${FOLDER}O\u2019Brien`],
  ['Japanese', `${FOLDER}\u65e5\u672c\u8a9e`],
  ['Chinese', `${FOLDER}\u4e2d\u6587\u6587\u4ef6`],
  ['Cyrillic', `${FOLDER}\u041f\u0440\u0438\u0432\u0435\u0442`],
  ['Emoji', `${FOLDER}Fun \ud83d\ude00`],
  ['Marks', `${FOLDER}100% (%TEMP%) a!b & c`],
  ['Drive', 'D:\\'],
]

const BRAND = 'HKCU\\Software\\AI Code Conductor'
const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

async function load() {
  vi.resetModules()
  return import('../../../src/main/registry')
}

beforeEach(async () => {
  const logger = await import('../../../src/main/debug-logger')
  vi.mocked(logger.logInfo).mockClear()
  vi.mocked(logger.logWarn).mockClear()
  h.calls.length = 0
  h.files.length = 0
  h.exports.clear()
  h.prints.clear()
  h.exportStalls = false
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', hostPlatform)
})

/** The recorded key, exported and printed as that run recorded it. */
function recorded(): void {
  h.exports.set(`HKCU\\${RECORDED_KEY}`, Buffer.from(RECORDED_EXPORT, 'base64'))
  for (const [name, bytes] of Object.entries(RECORDED_PRINTED)) h.prints.set(`HKCU\\${RECORDED_KEY} /v ${name}`, Buffer.from(bytes, 'base64'))
}

describe('a folder name reads back as it was written', () => {
  it('every recorded name: accented, swapped by the code page, another script, an emoji, a drive root', async () => {
    recorded()
    const { _registryKeyForTest: app } = await load()
    expect(WRITTEN.map(([name]) => [name, app.read(RECORDED_KEY, name)])).toEqual(WRITTEN.map(([name, value]) => [name, value]))
  })

  it('the stand-ins\' export is the file reg.exe writes, byte for byte', () => {
    expect(regExportBytes({ key: `HKCU\\${RECORDED_KEY}`, values: WRITTEN }).toString('base64')).toBe(RECORDED_EXPORT)
  })

  /** getDataDirectory when the export holds `written` and the printed answer is `misread`. */
  async function dataFolderFrom(written: string, misread: string): Promise<string> {
    const saved = { e2e: process.env.CCC_E2E_DATA_DIR, dev: process.env.CCC_DEV_DATA_DIR }
    h.exports.set(BRAND, regExportBytes({ key: BRAND, values: [['DataDirectory', written]] }))
    h.prints.set(`${BRAND} /v DataDirectory`, Buffer.from(`\r\n${BRAND}\r\n    DataDirectory    REG_SZ    ${misread}\r\n\r\n`, 'utf-8'))
    delete process.env.CCC_E2E_DATA_DIR
    delete process.env.CCC_DEV_DATA_DIR
    try {
      vi.resetModules()
      return (await import('../../../src/main/data-paths')).getDataDirectory()
    } finally {
      if (saved.e2e !== undefined) process.env.CCC_E2E_DATA_DIR = saved.e2e
      if (saved.dev !== undefined) process.env.CCC_DEV_DATA_DIR = saved.dev
    }
  }

  it('the data folder is the one written, not the misread one', async () => {
    expect(await dataFolderFrom(`${FOLDER}Jos\u00e9`, `${FOLDER}Jos\ufffd`)).toBe(`${FOLDER}Jos\u00e9`)
  })

  // The folder the misread name points at is there, with a CONFIG of its own
  // (an earlier start made it): it is left as it is. On a Windows host only:
  // the real folders of another system are not full paths by Windows' rules.
  it.skipIf(process.platform !== 'win32')('the misread folder beside the written one is left as it is', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-names-'))
    try {
      const written = path.join(root, 'Jos\u00e9')
      const misread = path.join(root, 'Jos\ufffd')
      fs.mkdirSync(written)
      fs.mkdirSync(path.join(misread, 'CONFIG'), { recursive: true })
      fs.writeFileSync(path.join(misread, 'CONFIG', 'settings.json'), '{"made":"meanwhile"}')

      expect(await dataFolderFrom(written, misread)).toBe(written)

      expect(fs.readdirSync(misread)).toEqual(['CONFIG'])
      expect(fs.readFileSync(path.join(misread, 'CONFIG', 'settings.json'), 'utf8')).toBe('{"made":"meanwhile"}')
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('a subkey\'s value is not taken for the key\'s own', async () => {
    h.exports.set(BRAND, regExportBytes(
      { key: BRAND, values: [['InstallPath', 'C:\\app']] },
      [{ key: `${BRAND}\\Sub`, values: [['DataDirectory', 'C:\\from-a-subkey']] }],
    ))
    const { readRegistry } = await load()
    expect(readRegistry('InstallPath')).toBe('C:\\app')
    expect(readRegistry('DataDirectory')).toBeNull()
    expect(h.calls.some((c) => c[0] === 'export')).toBe(true)
  })
})

// An export that is not this key's whole section is not used: the query of the
// key follows, and its answer is what counts.
describe('an export that does not read as the key', () => {
  const printsData = () => h.prints.set(BRAND, Buffer.from(`\r\n${BRAND}\r\n    DataDirectory    REG_SZ    D:\\printed\r\n\r\n`))
  const read = async () => {
    const { readRegistry } = await load()
    return [readRegistry('DataDirectory'), h.calls.map((c) => c[0])]
  }

  // Mutation to prove this can fail: answer the values read so far when the
  // text ends without its empty line.
  it('a file cut short after a whole line', async () => {
    const whole = regExportBytes({ key: BRAND, values: [['DataDirectory', 'D:\\cut'], ['ResourcesDirectory', 'D:\\res']] }).toString('utf16le', 2)
    const cut = whole.slice(0, whole.indexOf('\r\n', whole.indexOf('"DataDirectory"')) + 2)
    h.exports.set(BRAND, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(cut, 'utf16le')]))
    printsData()
    expect(await read()).toEqual(['D:\\printed', ['export', 'query']])
  })

  // Mutation to prove this can fail: do not compare the section's key.
  it('a file whose first section is another key', async () => {
    h.exports.set(BRAND, regExportBytes({ key: 'HKCU\\Software\\Another Program', values: [['DataDirectory', 'D:\\theirs']] }))
    printsData()
    expect(await read()).toEqual(['D:\\printed', ['export', 'query']])
  })

  // The file as reg.exe writes a key that holds more than plain text values.
  // Mutations to prove this can fail: drop the hex(1) value; end the read at a
  // value of another type, or at the default value; leave an escaped quote.
  it('a default value and other types are passed over, a value holding a line break or a quote is read, and so is what follows', async () => {
    const text = [
      'Windows Registry Editor Version 5.00',
      '',
      '[HKEY_CURRENT_USER\\Software\\AI Code Conductor]',
      '@="the default value"',
      '"Number"=dword:0000002a',
      '"Expands"=hex(2):25,00,54,00,45,00,4d,00,50,00,25,00,\\',
      '  00,00',
      '"TwoLines"=hex(1):61,00,0d,00,0a,00,\\',
      '  62,00,00,00',
      '"Quoted"="D:\\\\the \\"old\\" one"',
      '"DataDirectory"="D:\\\\data"',
      '',
      '',
    ].join('\r\n')
    h.exports.set(BRAND, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]))
    const { _registryKeyForTest: app } = await load()
    const names = ['DataDirectory', 'Quoted', 'TwoLines', 'Number', 'Expands']
    expect(names.map((n) => app.read('Software\\AI Code Conductor', n))).toEqual(['D:\\data', 'D:\\the "old" one', 'a\r\nb', null, null])
    // Every one of them came from the file: no query was needed.
    expect(h.calls.map((c) => c[0])).not.toContain('query')
  })
})

describe('the exported file is removed', () => {
  const exportsOf = () => h.calls.filter((c) => c[0] === 'export')
  const gone = () => h.files.filter((f) => fs.existsSync(f))

  it('after a read, in the temp folder, one file for each', async () => {
    h.exports.set(BRAND, regExportBytes({ key: BRAND, values: [['DataDirectory', 'D:\\data']] }))
    const { readRegistry } = await load()
    expect(readRegistry('DataDirectory')).toBe('D:\\data')
    expect(exportsOf()).toHaveLength(1)
    expect(exportsOf()[0]).toEqual(['export', BRAND, h.files[0], '/y'])
    expect(path.dirname(h.files[0])).toBe(path.resolve(os.tmpdir()))
    expect(gone()).toEqual([])
  })

  it('after an export that fails, one that is stopped at its limit, and one whose file does not parse', async () => {
    const { readRegistry } = await load()
    expect(readRegistry('DataDirectory')).toBeNull()
    h.exportStalls = true
    expect(() => readRegistry('DataDirectory')).toThrow(/did not answer/)
    h.exportStalls = false
    h.exports.set(BRAND, Buffer.from('not a registry file'))
    h.prints.set(`${BRAND}`, Buffer.from(`\r\n${BRAND}\r\n    DataDirectory    REG_SZ    D:\\printed\r\n\r\n`))
    expect(readRegistry('DataDirectory')).toBe('D:\\printed')
    expect(h.files.length).toBeGreaterThanOrEqual(3)
    expect(gone()).toEqual([])
  })
})

// An export can fail with the key there (no temp folder, a full disk, a locked
// file). What reg.exe prints is then taken only where it cannot have been
// changed: plain ASCII with no question mark. Anything else is not known:
// never "not set", and never copied.
describe('a failed export with a value that is not plain', () => {
  const LEGACY = 'HKCU\\Software\\Claude Command Center'
  const printed = (key: string, value: Buffer): Buffer =>
    Buffer.concat([Buffer.from(`\r\n${key}\r\n    DataDirectory    REG_SZ    `), value, Buffer.from('\r\n\r\n')])
  /** The value's bytes as the recorded run's reg.exe printed them. */
  const printedValue = (name: string): Buffer => {
    const bytes = Buffer.from(RECORDED_PRINTED[name], 'base64')
    const from = bytes.indexOf('REG_SZ    ') + 'REG_SZ    '.length
    return bytes.subarray(from, bytes.indexOf('\r\n', from))
  }
  const logged = async () => {
    const logger = await import('../../../src/main/debug-logger')
    return [...vi.mocked(logger.logInfo).mock.calls, ...vi.mocked(logger.logWarn).mock.calls].map((c) => String(c[0]))
  }

  it('a plain value is taken as printed', async () => {
    h.prints.set(BRAND, printed(BRAND, Buffer.from('D:\\data')))
    const { readRegistry } = await load()
    expect(readRegistry('DataDirectory')).toBe('D:\\data')
  })

  it.each(['Acute', 'Japanese', 'Stroke'])('%s, as printed: not known, never "not set" and never a legacy key\'s value', async (name) => {
    h.prints.set(BRAND, printed(BRAND, printedValue(name)))
    h.prints.set(LEGACY, printed(LEGACY, Buffer.from('D:\\older')))
    const registry = await load()
    let thrown: Error | undefined
    try { registry.readRegistry('DataDirectory') } catch (err) { thrown = err as Error }
    expect(thrown?.name).toBe('RegistryUnreadableError')
    expect(h.calls.filter((c) => c[0] === 'add')).toEqual([])
    const lines = await logged()
    expect(lines.some((l) => l.includes('export') && l.includes('DataDirectory') && l.includes(BRAND))).toBe(true)
    expect(lines.filter((l) => l.includes('did not answer'))).toEqual([])
  })

  it('the start stops with the sentence it has for a registry that did not answer', async () => {
    h.prints.set(BRAND, printed(BRAND, printedValue('Acute')))
    const saved = { e2e: process.env.CCC_E2E_DATA_DIR, dev: process.env.CCC_DEV_DATA_DIR }
    delete process.env.CCC_E2E_DATA_DIR
    delete process.env.CCC_DEV_DATA_DIR
    try {
      vi.resetModules()
      const paths = await import('../../../src/main/data-paths')
      expect(paths.dataFoldersUnreadable()).toBe(paths.DATA_FOLDERS_NO_ANSWER)
    } finally {
      if (saved.e2e !== undefined) process.env.CCC_E2E_DATA_DIR = saved.e2e
      if (saved.dev !== undefined) process.env.CCC_DEV_DATA_DIR = saved.dev
    }
  })

  it('a read that may answer "absent" reads it as not set for now, and says so', async () => {
    h.prints.set(BRAND, printed(BRAND, printedValue('Acute')))
    const { readRegistry } = await load()
    expect(readRegistry('DataDirectory', 'absent')).toBeNull()
    expect((await logged()).filter((l) => l.includes('DataDirectory') && l.includes('export'))).toHaveLength(1)
  })

  it('the migration does not copy it, keeps the original key, and says which value', async () => {
    const original = 'HKCU\\Software\\Claude Conductor'
    h.prints.set(original, printed(original, printedValue('Japanese')))
    const { migrateRegistryKeys } = await load()
    migrateRegistryKeys()
    expect(h.calls.filter((c) => c[0] === 'add' || c[0] === 'delete')).toEqual([])
    expect((await logged()).filter((l) => /Could not copy DataDirectory/.test(l))).toHaveLength(1)
  })

  it('the migration never writes over a current value that is not known', async () => {
    h.prints.set(BRAND, printed(BRAND, printedValue('Acute')))
    h.prints.set(LEGACY, printed(LEGACY, Buffer.from('D:\\older')))
    const { migrateRegistryKeys } = await load()
    expect(() => migrateRegistryKeys()).not.toThrow()
    expect(h.calls.filter((c) => c[0] === 'add')).toEqual([])
  })
})

// What reading costs, counted in reg.exe starts: a key that is there is one
// export, a key that is not is an export and the query made after it fails.
describe('the reads cost the fewest reg.exe starts', () => {
  const INTERMEDIATE = 'HKCU\\Software\\Claude Command Center'
  const ORIGINAL = 'HKCU\\Software\\Claude Conductor'
  const key = (k: string, values: Array<[string, string]>) => h.exports.set(k, regExportBytes({ key: k, values }))
  const starts = () => h.calls.filter((c) => c[0] === 'export' || c[0] === 'query')

  // 2.1.3-beta.43: one export answers every value of its key for the rest of the run.
  it('the two folders at start: one export of their key', async () => {
    key(BRAND, [['DataDirectory', 'D:\\data'], ['ResourcesDirectory', 'D:\\res']])
    const { readRegistry } = await load()
    readRegistry('DataDirectory')
    readRegistry('ResourcesDirectory')
    expect(starts()).toHaveLength(1)
  })

  it('the migration on a new install: each earlier key once, 4 starts; a value set nowhere is then 1', async () => {
    const { migrateRegistryKeys, readRegistry } = await load()
    migrateRegistryKeys()
    expect(starts()).toHaveLength(4)

    h.calls.length = 0
    key(BRAND, [['DataDirectory', 'D:\\data']])
    expect(readRegistry('GitHubRepo')).toBeNull()
    expect(starts()).toHaveLength(1)
  })

  it.each([1, 3, 7])('the migration on an upgraded install whose oldest key is gone, %i values: 4 starts, and a value set nowhere is then none', async (n) => {
    const values: Array<[string, string]> = Array.from({ length: n }, (_, i) => [`Value${i}`, `D:\\folder${i}`])
    key(INTERMEDIATE, values)
    key(BRAND, values)
    const { migrateRegistryKeys, readRegistry } = await load()
    migrateRegistryKeys()
    expect(starts()).toHaveLength(4)

    // The migration read the current key, and the earlier keys are known to hold no more.
    h.calls.length = 0
    expect(readRegistry('GitHubRepo')).toBeNull()
    expect(starts()).toHaveLength(0)
  })

  it('the migration writes the exact value, read once from each key', async () => {
    key(ORIGINAL, [['DataDirectory', 'D:\\Jos\u00e9'], ['InstallPath', 'C:\\app']])
    const { migrateRegistryKeys } = await load()
    migrateRegistryKeys()
    expect(h.calls.filter((c) => c[0] === 'add').map((c) => [c[3], c[7]])).toEqual([['DataDirectory', 'D:\\Jos\u00e9'], ['InstallPath', 'C:\\app']])
    expect(h.calls.filter((c) => c[0] === 'delete')).toHaveLength(1)
    // Each key read once: the intermediate one (not there), the original, and
    // the current one (not there yet) when the original's values are copied.
    expect(starts().map((c) => [c[0], c[1]])).toEqual([
      ['export', INTERMEDIATE], ['query', INTERMEDIATE], ['export', ORIGINAL], ['export', BRAND], ['query', BRAND],
    ])
  })

  // A folder on a drive that is away is still where the data is: nothing is
  // read from disk to choose between keys.
  it('a current key naming a folder that is away, and an earlier key naming one that is there: nothing changes', async () => {
    key(BRAND, [['DataDirectory', 'Q:\\away\\data']])
    key(INTERMEDIATE, [['DataDirectory', os.tmpdir()]])
    const { migrateRegistryKeys, readRegistry } = await load()
    migrateRegistryKeys()
    expect(readRegistry('DataDirectory')).toBe('Q:\\away\\data')
    expect(h.calls.filter((c) => c[0] === 'add')).toEqual([])
  })
})
