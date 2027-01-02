// How the figures records beside this file are read and compared. A record is a JSON file written from what the app
// gave for the made-up corpus (corpus.ts). A test compares what the app gives now with it, as text: keys in one
// order, slashes one way, the test's temp folder as `<root>`.
//
// FIGURES_RECORDS_OUT=<folder> writes what the app gives now there too, so a difference can be read file by file.
// No test writes a record.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect } from 'vitest'

const HERE = resolve(__dirname)

/** Keys in one order, paths one way, the run's own folders named by what they are. */
export function neutral(value: unknown, roots: ReadonlyArray<readonly [string, string]> = []): unknown {
  const forward = (s: string): string => s.replace(/\\/g, '/')
  const text = (s: string): string => {
    let out = forward(s)
    for (const [root, name] of roots) out = out.split(forward(root)).join(name)
    return out
  }
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return text(v)
    if (Array.isArray(v)) return v.map(walk)
    if (!v || typeof v !== 'object') return v
    const o = v as Record<string, unknown>
    return Object.fromEntries(Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => [text(k), walk(o[k])]))
  }
  return walk(value)
}

export const recordText = (actual: unknown): string => JSON.stringify(actual, null, 1) + '\n'

/** Compare with the record `name`, byte for byte (line ends apart). */
export function expectRecord(name: string, actual: unknown): void {
  const text = recordText(actual)
  const out = process.env.FIGURES_RECORDS_OUT
  if (out) {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, name), text)
  }
  const file = join(HERE, name)
  expect(existsSync(file), `the record ${name} is there`).toBe(true)
  expect(text).toBe(readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))
}
