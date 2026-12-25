/**
 * `reg.exe export` for the unit tests' stand-ins for reg.exe: the file it
 * writes. UTF-16 with its byte order mark, the header, the key's own section,
 * a section per subkey, each section ended by an empty line; in a name and a
 * REG_SZ value a backslash is doubled and a quote is escaped.
 * tests/unit/main/registry-export-read.test.ts holds this shape to the bytes
 * GitHub's Windows machines recorded (tests/live/registry-names.live.ts).
 */
import { writeFileSync } from 'fs'

/** A key's section: its path (HKCU\...) and its REG_SZ values in order. */
export interface ExportedKey {
  key: string
  values: Iterable<readonly [string, string]>
}

const quoted = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const section = (k: ExportedKey): string =>
  `[${k.key.replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\')}]\r\n${[...k.values].map(([n, v]) => `${quoted(n)}=${quoted(v)}\r\n`).join('')}\r\n`

/** The bytes of the file, for a key and the subkeys under it. */
export function regExportBytes(key: ExportedKey, subkeys: readonly ExportedKey[] = []): Buffer {
  const text = `Windows Registry Editor Version 5.00\r\n\r\n${[key, ...subkeys].map(section).join('')}`
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
}

/**
 * A stand-in's answer to `export <key> <file> /y`: the file written from the
 * stand-in's keys and what reg.exe then prints, or, for a key that is not
 * there, the failure reg.exe gives.
 */
export function answerRegExport(args: readonly string[], keys: ReadonlyMap<string, ReadonlyMap<string, string>>): string {
  const [, key, file] = args
  const values = keys.get(key)
  if (!values || values.size === 0) throw new Error('ERROR: The system was unable to find the specified registry key or value.')
  writeFileSync(file, regExportBytes({ key, values }))
  return 'The operation completed successfully.\r\n'
}
