// The texts macOS shows in its own questions come with the built app
// (electron-builder's build.mac.extendInfo): one short line for each place
// macOS guards.
import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { build: { mac: { extendInfo?: Record<string, string> } } }

const KEYS = [
  'NSDesktopFolderUsageDescription',
  'NSDocumentsFolderUsageDescription',
  'NSDownloadsFolderUsageDescription',
  'NSRemovableVolumesUsageDescription',
  'NSNetworkVolumesUsageDescription',
  'NSLocalNetworkUsageDescription',
]

describe('the texts macOS shows', () => {
  it('has one short line for each, and besides them only the two keys that give the shown name (mac-shown-name.test.ts)', () => {
    const info = pkg.build.mac.extendInfo ?? {}
    expect(Object.keys(info).sort()).toEqual([...KEYS, 'CFBundleDisplayName', 'LSHasLocalizedDisplayName'].sort())
    for (const key of KEYS) {
      expect(info[key], key).toMatch(/^[A-Z][^\n\u2014]{10,90}\.$/)
    }
  })
})
