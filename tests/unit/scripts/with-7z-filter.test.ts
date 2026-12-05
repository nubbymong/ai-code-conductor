import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

/**
 * 2.1.3-beta.30 (plan step L10.5, choice C13, planning #530): a local
 * Windows package is packed with the 7z filter release.yml and ci.yml set
 * (BCJ), through scripts/with-7z-filter.mjs. 7-Zip's own choice for an arm64
 * program is its ARM64 filter, which the installer's extractor (Nsis7z)
 * cannot undo: the installer then leaves every arm64 .exe and .dll out and
 * still exits 0 (run 47524548245). windows-install-check.test.ts pins the
 * workflows' setting and electron-builder's use of the variable.
 */

const ROOT = resolve(__dirname, '../../..')

describe('with-7z-filter: a local Windows package, packed as release.yml packs it (L10.5)', () => {
  it('a local npm run package or package:win packs with the same filter (scripts/with-7z-filter.mjs), and any other filter is refused', async () => {
    // Without it a local installer's arm64 app silently loses every .exe and
    // .dll, and verify:package and verify:helper, which read dist/*unpacked,
    // never see it (the Store package is appx, not 7z).
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    for (const name of ['package', 'package:win']) expect(pkg.scripts[name], name).toContain('node scripts/with-7z-filter.mjs electron-builder --win ')
    for (const [name, line] of Object.entries(pkg.scripts)) {
      if (/\belectron-builder --win\b(?! appx\b)/.test(line)) expect(line, name).toContain('node scripts/with-7z-filter.mjs electron-builder --win')
    }
    const { FILTER, FILTER_VAR, builderEnv, commandOf } = await import('../../../scripts/with-7z-filter.mjs')
    expect([FILTER_VAR, FILTER]).toEqual(['ELECTRON_BUILDER_7Z_FILTER', 'BCJ'])
    expect(builderEnv({ PATH: 'x' })).toEqual({ env: { PATH: 'x', ELECTRON_BUILDER_7Z_FILTER: 'BCJ' } })
    expect(builderEnv({ PATH: 'x', ELECTRON_BUILDER_7Z_FILTER: 'BCJ' })).toEqual({ env: { PATH: 'x', ELECTRON_BUILDER_7Z_FILTER: 'BCJ' } })
    expect(builderEnv({ ELECTRON_BUILDER_7Z_FILTER: '' })).toEqual({ env: { ELECTRON_BUILDER_7Z_FILTER: 'BCJ' } })
    // Any other filter, by any spelling of the name (Windows names are not case-sensitive), is refused, never overridden quietly.
    expect(builderEnv({ ELECTRON_BUILDER_7Z_FILTER: 'ARM64' })).toEqual({ problem: 'ELECTRON_BUILDER_7Z_FILTER is "ARM64": a Windows package is packed with BCJ, the one filter the installer\'s extractor (Nsis7z) undoes for every program; unset it or set it to BCJ' })
    expect(builderEnv({ electron_builder_7z_filter: 'ARM' })).toHaveProperty('problem')
    expect(builderEnv({ electron_builder_7z_filter: 'BCJ' })).toEqual({ env: { ELECTRON_BUILDER_7Z_FILTER: 'BCJ' } })
    // It starts electron-builder's own CLI with node, with the rest of the line as it is, and nothing else.
    const cmd = commandOf(['electron-builder', '--win', '--dir', '--config.npmRebuild=false'])
    expect('problem' in cmd).toBe(false)
    if (!('problem' in cmd)) {
      expect(cmd.file).toBe(process.execPath)
      expect(cmd.args[0].replace(/\\/g, '/')).toMatch(/\/electron-builder\/cli\.js$/)
      expect(cmd.args.slice(1)).toEqual(['--win', '--dir', '--config.npmRebuild=false'])
    }
    for (const bad of [[], ['npx', 'electron-builder'], ['electron-builder.cmd', '--win']]) expect(commandOf(bad), bad.join(' ')).toHaveProperty('problem')
  })
})
