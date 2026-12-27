// HOST QUARANTINE: starts real login shells in a home it makes and plants links there. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// Each assistant found where its own installer puts it, on macOS and Linux (assistant-install-folder.ts): a real
// login shell whose PATH lacks the folder, and a real link in it, as the installers make one. Every folder is this
// file's own: the home is one it makes, and no program of the computer is read or started but /bin/bash.
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { probeClaudeCli, claudeFoundByLastProbe, _resetClaudeCliProbeForTest } from '../../../src/main/claude-cli-probe'
import { resolveClaudeBinary } from '../../../src/main/providers/claude/spawn'
import { createClaudePackage } from '../../../src/main/providers/claude'
import { resolveCodexBinary, resolveCodexBinaryAsync } from '../../../src/main/providers/codex/spawn'
import { declareInstallFolder, programToRun, _resetInstallFoldersForTest } from '../../../src/main/assistant-install-folder'

const ON_POSIX = process.platform === 'darwin' || process.platform === 'linux'

describe.skipIf(!ON_POSIX)('found where its installer puts it', () => {
  const saved = { HOME: process.env.HOME, SHELL: process.env.SHELL, PATH: process.env.PATH }
  let root = ''
  let home = ''

  /** A file the user may run that says its name. */
  const program = (file: string, mode = 0o755): void => {
    writeFileSync(file, '#!/bin/sh\necho stand-in\n')
    chmodSync(file, mode)
  }
  /** `name` in ~/.local/bin as a link into ~/.local/share, as the installers make it. */
  const install = (name: string, mode = 0o755): string => {
    const target = join(home, '.local', 'share', name, 'versions', '9.9.9')
    mkdirSync(join(target, '..'), { recursive: true })
    program(target, mode)
    const link = join(home, '.local', 'bin', name)
    mkdirSync(join(home, '.local', 'bin'), { recursive: true })
    symlinkSync(target, link)
    return link
  }
  /** The login shell's start-up file: a PATH without the installer's folder, plus `extra`. */
  const profile = (extra = ''): void => writeFileSync(join(home, '.profile'), `PATH=${extra ? `${extra}:` : ''}/usr/bin:/bin\nexport PATH\n`)

  beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'ccc-install-folder-')) })
  afterAll(() => { rmSync(root, { recursive: true, force: true }) })
  beforeEach(() => {
    home = mkdtempSync(join(root, 'home-'))
    profile()
    process.env.HOME = home
    process.env.SHELL = '/bin/bash'
    process.env.PATH = '/usr/bin:/bin'
    _resetInstallFoldersForTest()
    _resetClaudeCliProbeForTest()
    declareInstallFolder(createClaudePackage().installFolder!)
  })
  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    _resetInstallFoldersForTest()
    _resetClaudeCliProbeForTest()
  })

  it('Claude Code: the check finds it, and a headless run and a session get its full path', async () => {
    const link = install('claude')
    const found = await probeClaudeCli()
    expect(found).toMatchObject({ installed: true, path: link })
    expect(claudeFoundByLastProbe()).toBe(link)
    expect(programToRun('claude')).toBe(link)
    expect(resolveClaudeBinary(undefined, process.env).cmd).toBe(link)
  })

  it('Codex: its lookup finds it, and keeps it for a session', async () => {
    const link = install('codex')
    const env = { HOME: home, SHELL: '/bin/bash', PATH: '/usr/bin:/bin' }
    expect(await resolveCodexBinaryAsync({ env })).toEqual({ cmd: link, args: [] })
    expect(resolveCodexBinary({ env })).toEqual({ cmd: link, args: [] })
  })

  it('a link whose target cannot be run, a link to a folder and a link to nothing are not found', async () => {
    install('claude', 0o644)
    expect((await probeClaudeCli()).installed).toBe(false)
    rmSync(join(home, '.local', 'bin', 'claude'))
    symlinkSync(join(home, '.local', 'share'), join(home, '.local', 'bin', 'claude'))
    expect((await probeClaudeCli()).installed).toBe(false)
    rmSync(join(home, '.local', 'bin', 'claude'))
    symlinkSync(join(home, 'nowhere'), join(home, '.local', 'bin', 'claude'))
    expect((await probeClaudeCli()).installed).toBe(false)
  })

  it('one the login shell names is taken, not the one in the folder', async () => {
    install('claude')
    install('codex')
    const other = join(home, 'other')
    mkdirSync(other)
    program(join(other, 'claude'))
    program(join(other, 'codex'))
    profile(other)
    expect((await probeClaudeCli()).path).toBe(join(other, 'claude'))
    expect(programToRun('claude')).toBe('claude')
    expect((await resolveCodexBinaryAsync({ env: { HOME: home, SHELL: '/bin/bash', PATH: '/usr/bin:/bin' } }))?.cmd).toBe(join(other, 'codex'))
  })
})
