// The records of an account's home on this computer (tests/fixtures/account-home-record): how a value is written down
// so that one record reads the same on every machine, and the one compare. A record is text compared whole, so a
// variable, a word of a refusal or the order of either is part of it.
import { expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const DIR = path.join(__dirname, '..', 'fixtures', 'account-home-record')
/** CCC_RECORD_ACCOUNT_HOMES=1 writes the records in place of comparing them. */
export const RECORDING = process.env.CCC_RECORD_ACCOUNT_HOMES === '1'

/** Writes this machine's folders as their names (`<root>/...`), with `/` between the parts of a path under one, and a
 *  PATH as its entries with `|` between them. Keys keep their order. A PATH that starts with `/` is a macOS or Linux
 *  one on every machine: a test that plays one of them on Windows composes it with `:` too. */
export function placedBy(roots: ReadonlyArray<readonly [folder: string, name: string]>) {
  const word = (text: string): string => {
    let out = text
    for (const [folder, name] of roots) out = out.split(folder).join(name)
    return out.replace(/<[a-z]+>[^;:"'\n]*/g, (part) => part.split(path.sep).join('/'))
  }
  const place = (value: unknown, key?: string): unknown => {
    // A list of folders written as one value (JSON) is read back, so that its folders are named too.
    if (typeof value === 'string' && value.startsWith('["')) return { json: place(JSON.parse(value)) }
    if (typeof value === 'string') return key !== undefined && /^path$/i.test(key) ? value.split(value.startsWith('/') ? ':' : path.delimiter).map(word).join('|') : word(value)
    if (Array.isArray(value)) return value.map((v) => place(v))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [word(k), place(v, k)]))
    return value === undefined ? '<undefined>' : value
  }
  return place
}

/** Each different environment once, named by its place in the list. */
export function envTable(place: (value: unknown) => unknown) {
  const texts: string[] = []
  const ref = (env: unknown): string => {
    const text = JSON.stringify(place(env))
    const at = texts.indexOf(text)
    return `env ${at >= 0 ? at : texts.push(text) - 1}`
  }
  return { ref, all: (): unknown[] => texts.map((t) => JSON.parse(t) as unknown) }
}

export function matchesRecord(name: string, produced: unknown): void {
  const file = path.join(DIR, `${name}.json`)
  const text = `${JSON.stringify(produced, null, 1)}\n`
  if (RECORDING) {
    fs.mkdirSync(DIR, { recursive: true })
    fs.writeFileSync(file, text)
    return
  }
  expect(text, `the record ${name}`).toBe(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
}
