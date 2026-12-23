/**
 * The app log's logger is imported by most of the main process (#849), so what
 * it imports in turn must lead nowhere back to it: the module that says what a
 * line is about reads the session directory and nothing else at run time, and
 * the names of machines and accounts are handed to it.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MAIN = join(__dirname, '..', '..', '..', 'src', 'main')

/** The modules a file imports at run time: every import but the type-only ones. */
function runtimeImports(file: string): string[] {
  const text = readFileSync(join(MAIN, file), 'utf8')
  return [...text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[\s\S]*?\sfrom\s+)?'([^']+)'/gm)].map((m) => m[1])
}

describe('what the logger reads about a line', () => {
  it('imports the session directory and nothing else at run time', () => {
    expect(runtimeImports('log-facts.ts')).toEqual(['./sessions/session-directory'])
  })

  it('through the work a line is written in, which reads those two and Node', () => {
    expect(runtimeImports('log-scope.ts')).toEqual(['node:async_hooks', './log-facts', './sessions/session-directory'])
  })

  it('and the directory itself imports nothing at run time', () => {
    expect(runtimeImports('sessions/session-directory.ts')).toEqual([])
  })

  it('is handed the names at the app\'s start, and told when one of the lists changes', () => {
    const calls = (file: string, name: string): number => readFileSync(join(MAIN, file), 'utf8').split(`${name}(`).length - 1
    expect(calls('index.ts', 'setLogNames')).toBe(1)
    expect(calls('index.ts', 'logNamesChanged')).toBeGreaterThanOrEqual(1)
    // The accounts file's two writers; and the machines list, once it is there and at its file's one writer.
    expect(calls('account-profiles.ts', 'logNamesChanged')).toBe(2)
    expect(calls('ipc/remote-machines-handlers.ts', 'logNamesChanged')).toBe(2)
  })
})
