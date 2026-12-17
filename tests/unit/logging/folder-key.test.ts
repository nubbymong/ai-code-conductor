/**
 * LOGS40: how the conversation index spells a project folder to compare two of
 * them (the key a group of the Projects list has, the folder a run's rows are
 * joined by). One spelling, in a module that names no harness, so the index can
 * use it without importing a harness-named file; the Claude folder keys of the
 * binder and the indexing gaps are built from the same function.
 */
import { describe, it, expect } from 'vitest'
import { normaliseFolder } from '../../../src/main/logging/folder-key'
import { normaliseClaudeFolder } from '../../../src/main/logging/claude-folder-key'

describe('normaliseFolder', () => {
  it('posix: absolute, no trailing slash, case kept', () => {
    expect(normaliseFolder('/work/Alpha/', 'linux')).toBe('/work/Alpha')
    expect(normaliseFolder('/work//beta/../gamma', 'darwin')).toBe('/work/gamma')
  })

  it('windows: forward slashes, no trailing slash, lower case', () => {
    expect(normaliseFolder('C:\\Work\\Alpha\\', 'win32')).toBe('c:/work/alpha')
    expect(normaliseFolder('c:/WORK/beta/', 'win32')).toBe('c:/work/beta')
  })

  it('is the spelling the Claude folder key is made of', () => {
    for (const [dir, platform] of [['/work/Alpha/', 'linux'], ['C:\\Work\\Alpha\\', 'win32']] as const) {
      expect(normaliseClaudeFolder(dir, platform)).toBe(normaliseFolder(dir, platform))
    }
  })
})
