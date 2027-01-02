/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, owed by PR 6's recheck): ONE bound for an effort word that comes from a machine.
 *
 * Why. The effort of a session on another machine arrives in a status the machine wrote, so it is untrusted text, and it is bounded
 * by its SHAPE (a word the app has not met yet must still show, as a local line shows it) and not by a list. The Claude Code mapping
 * (providers/claude/remote-launch.ts) bounded it by one pattern (a letter, then letters, digits, `_` or `-`, 32 characters at most)
 * and the Codex mapping (providers/codex/remote-status.ts) by another (1 to 16 letters and nothing else), so one kind of word was
 * judged two ways: `x-high` or a 20-letter word showed on a Claude Code tab on a machine and was dropped on a Codex one. The word
 * can end up on a command line (a restore starts the CLI with the level the strip last showed), so the first character is a
 * letter, never a dash, and the shape holds no space, quote, sign or control character.
 *
 * What this holds. (1) The one bound is in src/shared/effort-word.ts and every known word of both assistants fits it (the
 * bundled registry's levels, Codex's own list, Claude Code's list). (2) Both mappings decide a word alike: the same words kept, the
 * same words dropped, the same for an object, a number or a word with a control character. (3) Neither remote file keeps a pattern of
 * its own again, and each takes the word through the shared function.
 *
 * Red before the change: src/shared/effort-word.ts did not exist, and the Codex mapping dropped `x-high`, `level_9` and every word
 * from 17 to 32 characters that the Claude Code mapping kept. Mutants this must catch: a shared bound that lets a leading dash, a
 * space or a newline in; a bound a known word does not fit; one mapping keeping a pattern of its own; a mapping that does not call
 * the shared function.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EFFORT_WORD_MAX, EFFORT_WORD_RE, effortWord } from '../../../src/shared/effort-word'
import { CLAUDE_STATUS_KEEP, claudeRemoteStatusLine } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteStatusLine } from '../../../src/main/providers/codex/remote-status'
import { CODEX_EFFORTS } from '../../../src/main/sanitize-restored-spawn-options'
import { CLAUDE_RECORDED_STATUS, cutToKeep } from '../../wp1/remote-parity-drivers'
import registryJson from '../../../resources/model-registry.json'

/** Claude Code's levels: a copy of the union the app types them with (shared/types.ts effortLevel), held to it by a test below. */
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'] as const

/** Every level the bundled registry lists for any model. */
function registryEfforts(): string[] {
  const out = new Set<string>()
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(walk); return }
    if (o === null || typeof o !== 'object') return
    for (const [k, v] of Object.entries(o)) {
      if (k === 'efforts' && Array.isArray(v)) v.forEach((x) => { if (typeof x === 'string') out.add(x) })
      else walk(v)
    }
  }
  walk(registryJson)
  return [...out]
}

const KNOWN: readonly string[] = [...new Set([...registryEfforts(), ...CODEX_EFFORTS, ...CLAUDE_EFFORTS])]

/** A word a machine sent, through each mapping: what the strip would be given, or undefined. */
function viaClaude(word: unknown): string | undefined {
  return claudeRemoteStatusLine(cutToKeep({ ...CLAUDE_RECORDED_STATUS, effort: { level: word } }, CLAUDE_STATUS_KEEP))?.effortLevel
}
function viaCodex(word: unknown): string | undefined {
  return codexRemoteStatusLine({ model: 'gpt-5.5', effort: word })?.reasoningEffort
}

/** Short plain words the strip shows as they are, whatever the app knows today. */
const KEPT = ['turbo', 'xxhigh', 'ultra-max', 'level_9', 'x-high', 'a', 'a'.repeat(EFFORT_WORD_MAX), 'abcdefghijklmnopq', 'effort2']
/** Not a short plain word: dropped by both. */
const DROPPED: unknown[] = [
  'HIGH', 'High', '', ' high', 'high ', 'high\n', 'high\r', 'hi gh', 'hi\tgh', 'high;rm', 'high"', "high'", 'high`', 'high$x', 'high/x', 'high.x', 'high\u0000',
  '-high', '--effort', '_high', '9high', 'hïgh', 'high\u200b', 'x'.repeat(EFFORT_WORD_MAX + 1), 'x'.repeat(5000),
  7, 0, null, undefined, true, ['high'], { level: 'high' },
]

describe('the one bound', () => {
  it('every known word of both assistants fits it, and so does every word the registry lists', () => {
    expect(KNOWN.length, 'the lists of known words were read').toBeGreaterThan(8)
    for (const w of KNOWN) {
      expect(EFFORT_WORD_RE.test(w), w).toBe(true)
      expect(effortWord(w), w).toBe(w)
    }
    // The words the two assistants name today, so a list that loses one fails here and not silently.
    for (const w of ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode', 'none', 'minimal', 'ultra']) expect(KNOWN, w).toContain(w)
  })

  it('keeps a short plain word and drops anything else, whatever its type', () => {
    for (const w of KEPT) expect(effortWord(w), w).toBe(w)
    for (const w of DROPPED) expect(effortWord(w), JSON.stringify(w)).toBeUndefined()
  })

  it('the exported maximum is the one the pattern is built from, so the two cannot drift', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src/shared/effort-word.ts'), 'utf8').split('\r\n').join('\n')
    expect(src).toMatch(/new RegExp\([^\n]*EFFORT_WORD_MAX/)
    expect(src).not.toMatch(/\{0,31\}/)
    expect(effortWord('a'.repeat(EFFORT_WORD_MAX))).toBeDefined()
    expect(effortWord('a'.repeat(EFFORT_WORD_MAX + 1))).toBeUndefined()
  })

  it('Claude Code\'s list here is the union the app types its level with, so a level added there is met here and not by a dropped word', () => {
    const types = readFileSync(join(__dirname, '..', '..', '..', 'src/shared/types.ts'), 'utf8')
    const union = /effortLevel\?: ((?:'[a-z]+'(?: \| )?)+)/.exec(types)?.[1] ?? ''
    expect([...union.matchAll(/'([a-z]+)'/g)].map((m) => m[1])).toEqual([...CLAUDE_EFFORTS])
  })

  it('starts with a letter: a word is never a command line option, and is not built from a sign, a space or a control character', () => {
    for (const w of ['-', '--', '-x', '--effort', '- high']) expect(effortWord(w), w).toBeUndefined()
    expect(EFFORT_WORD_RE.source.startsWith('^[a-z]')).toBe(true)
    expect(EFFORT_WORD_RE.flags).toBe('')
  })
})

describe('both mappings decide an effort word alike', () => {
  it('a short plain word is kept by both, as it is', () => {
    for (const w of [...KNOWN, ...KEPT]) {
      expect(viaClaude(w), `Claude Code, ${w}`).toBe(w)
      expect(viaCodex(w), `Codex, ${w}`).toBe(w)
    }
  })

  it('anything else is dropped by both, and the rest of the line stays', () => {
    for (const w of DROPPED) {
      expect(viaClaude(w), `Claude Code, ${JSON.stringify(w)}`).toBeUndefined()
      expect(viaCodex(w), `Codex, ${JSON.stringify(w)}`).toBeUndefined()
    }
    expect(claudeRemoteStatusLine(cutToKeep({ ...CLAUDE_RECORDED_STATUS, effort: { level: '-x' } }, CLAUDE_STATUS_KEEP))?.model).toBeTruthy()
    expect(codexRemoteStatusLine({ model: 'gpt-5.5', effort: '-x' })?.model).toBe('gpt-5.5')
  })

  it('is one decision: for every word in either list, the two mappings and the shared function agree', () => {
    for (const w of [...KNOWN, ...KEPT, ...DROPPED]) {
      const one = effortWord(w)
      expect(viaClaude(w), `Claude Code, ${JSON.stringify(w)}`).toBe(one)
      expect(viaCodex(w), `Codex, ${JSON.stringify(w)}`).toBe(one)
    }
  })
})

describe('neither remote file keeps a pattern of its own', () => {
  const read = (p: string): string => readFileSync(join(__dirname, '..', '..', '..', p), 'utf8').split('\r\n').join('\n')
  const FILES = ['src/main/providers/claude/remote-launch.ts', 'src/main/providers/codex/remote-status.ts'] as const

  it('each takes the word through the shared function and declares no effort pattern', () => {
    for (const f of FILES) {
      const src = read(f)
      expect(src, `${f} imports the shared bound`).toMatch(/from '(\.\.\/)+shared\/effort-word'/)
      expect(src, `${f} calls it`).toMatch(/\beffortWord\(/)
      expect(src, `${f} declares an effort pattern of its own`).not.toMatch(/\bEFFORT_RE\b/)
      expect(src, `${f} tests an effort word by a pattern written there`).not.toMatch(/effort[^\n]*\.test\(/i)
    }
  })

  it('no other file under src/main/providers keeps an effort word pattern for a status from a machine', () => {
    const owners = ['src/main/providers/claude/remote-launch.ts', 'src/main/providers/codex/remote-status.ts', 'src/main/providers/codex/remote-launch.ts']
    for (const f of owners) expect(read(f), f).not.toMatch(/EFFORT_RE\s*=/)
  })
})
