/**
 * 2.1.3-beta.42 (CDXR42 PR 2): words two modules must agree on are spelled in one, and imported. A second spelling needs a test to
 * hold the two equal and still lets one change without the other. Each row: the word, and the one source file that may write it as a
 * string. A new row only for a word some other module must read back.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { parse } from '@babel/parser'

const SRC = path.resolve(__dirname, '../../../src')

const WORDS: ReadonlyArray<readonly [word: string, owner: string]> = [
  // The two account-wide windows a status frame reports, and the checks that compare them.
  ['session:', 'main/usage/reset-agreement.ts'],
  ['weekly_all:', 'main/usage/reset-agreement.ts'],
  // A picture paste's word for "it may be at the prompt all the same", which the hint reads.
  ['may-be-sent', 'shared/picture-words.ts'],
]

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name)
    return e.isDirectory() ? filesUnder(at) : /\.tsx?$/.test(e.name) ? [at] : []
  })
}

/** The string values a file writes (comments are not strings). */
function stringsOf(file: string, text: string): Set<string> {
  const out = new Set<string>()
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) { for (const n of node) visit(n); return }
    if (!node || typeof node !== 'object') return
    const n = node as Record<string, unknown>
    if (n.type === 'StringLiteral') out.add(n.value as string)
    if (n.type === 'TemplateElement') out.add((n.value as { cooked?: string }).cooked ?? '')
    for (const v of Object.values(n)) if (v && typeof v === 'object') visit(v)
  }
  visit(parse(text, { sourceType: 'module', plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'], attachComment: false }).program)
  return out
}

describe('one spelling', () => {
  const found = new Map<string, string[]>(WORDS.map(([word]) => [word, []]))
  for (const file of filesUnder(SRC)) {
    const text = fs.readFileSync(file, 'utf8')
    const here = WORDS.filter(([word]) => text.includes(word))
    if (here.length === 0) continue
    const strings = stringsOf(file, text)
    for (const [word] of here) if (strings.has(word)) found.get(word)!.push(path.relative(SRC, file).split(path.sep).join('/'))
  }

  it.each(WORDS)('%s is written in %s alone', (word, owner) => {
    expect(found.get(word)).toEqual([owner])
  })
})
