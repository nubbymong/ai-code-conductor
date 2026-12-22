import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('../../../../src/main/debug-logger', () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
}))

// Module-under-test is imported lazily after CODEX_HOME is set in
// beforeEach so each test gets its own isolated dir. mkdtempSync hands us
// a unique path so concurrent tests do not collide.
let codexHome: string
async function importFresh() {
  vi.resetModules()
  return import('../../../../src/main/providers/codex/mcp-config')
}

// U6: CCC no longer WRITES conductor into the user's global ~/.codex/config.toml
// (Codex gets the conductor MCP per-spawn via `-c` overrides in buildCodexSpawn).
// removeConductorVisionFromCodexConfig is the boot + quit HEAL that strips any
// stale managed block a pre-U6 build left behind.
describe('removeConductorVisionFromCodexConfig (Codex config heal)', () => {
  beforeEach(() => {
    codexHome = mkdtempSync(join(tmpdir(), 'codex-mcp-'))
    process.env.CODEX_HOME = codexHome
  })

  afterEach(() => {
    delete process.env.CODEX_HOME
    try {
      rmSync(codexHome, { recursive: true, force: true })
    } catch {
      // best-effort
    }
  })

  it('strips the current managed conductor block, preserving user content', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const before = [
      '[mcp_servers.my-tool]',
      'command = "node"',
      '',
      '# Managed by Claude Command Center -- do not edit directly.',
      '[mcp_servers.conductor]',
      'url = "http://localhost:19333/mcp?source=codex&token=tok"',
      'enabled = true',
      '',
      '[mcp_servers.other-tool]',
      'command = "python"',
      '',
    ].join('\n')
    writeFileSync(tomlPath, before, 'utf-8')

    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()

    const after = readFileSync(tomlPath, 'utf-8')
    expect(after).not.toContain('[mcp_servers.conductor]')
    expect(after).not.toContain('Managed by Claude Command Center')
    expect(after).toContain('[mcp_servers.my-tool]')
    expect(after).toContain('[mcp_servers.other-tool]')
  })

  it('strips a legacy conductor-vision block, preserving surrounding user content', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const before = [
      '[mcp_servers.my-tool]',
      'command = "node"',
      'args = ["a.js"]',
      '',
      '# Managed by Claude Command Center -- do not edit directly.',
      '[mcp_servers.conductor-vision]',
      'url = "http://localhost:19333/sse"',
      'enabled = true',
      '',
      '[mcp_servers.other-tool]',
      'command = "python"',
      'args = ["b.py"]',
      '',
    ].join('\n')
    writeFileSync(tomlPath, before, 'utf-8')

    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()

    const after = readFileSync(tomlPath, 'utf-8')
    expect(after).not.toContain('[mcp_servers.conductor-vision]')
    expect(after).not.toContain('Managed by Claude Command Center')
    expect(after).toContain('[mcp_servers.my-tool]')
    expect(after).toContain('command = "node"')
    expect(after).toContain('[mcp_servers.other-tool]')
    expect(after).toContain('command = "python"')
  })

  it('is a no-op when the managed block is absent', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const userContent = '[mcp_servers.my-tool]\ncommand = "node"\n'
    writeFileSync(tomlPath, userContent, 'utf-8')

    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()

    const after = readFileSync(tomlPath, 'utf-8')
    expect(after).toBe(userContent)
  })

  it('is a no-op when config.toml does not exist', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    expect(existsSync(tomlPath)).toBe(false)

    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()

    expect(existsSync(tomlPath)).toBe(false)
  })

  it('leaves a file it cannot read as it is, the block and all', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const block = '[mcp_servers.conductor]\nurl = "http://localhost:19333/mcp"\n'
    const mod = await importFresh()
    for (const bytes of [Buffer.from(`${block}[other]\nx = \n`), Buffer.concat([Buffer.from(`${block}# `), Buffer.from([0xff, 0x0a])])]) {
      writeFileSync(tomlPath, bytes)
      mod.removeConductorVisionFromCodexConfig()
      expect(readFileSync(tomlPath)).toEqual(bytes)
    }
  })

  it('finds its table by its path, not by a line of text, and keeps every other character', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const above = [
      'developer_instructions = """',
      '[mcp_servers.conductor]',
      'keep me',
      '',
      '',
      '"""',
      '[mcp_servers.my-tool]',
      'command = "node"',
      '',
    ]
    const block = [
      '# Managed by Claude Command Center -- do not edit directly.',
      '[ mcp_servers."conductor" ]  # an older build',
      'url = "http://localhost:19333/mcp"',
      'args = [',
      '  ["x"],',
      ']',
    ]
    const below = ['', '# my other tool', '', '', '[mcp_servers.other-tool]', 'command = "python"', '']
    const mod = await importFresh()
    for (const eol of ['\n', '\r\n']) {
      writeFileSync(tomlPath, [...above, '', ...block, ...below].join(eol), 'utf-8')
      mod.removeConductorVisionFromCodexConfig()
      expect(readFileSync(tomlPath, 'utf-8')).toBe([...above, ...below].join(eol))
    }
  })

  // Codex writes [mcp_servers.<name>.tools.<tool>] when a tool is allowed for
  // good. Left alone it is a server with no command and no url, which Codex
  // does not load.
  it('takes the tables under its own table with it, at any depth, before it or after it', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const above = [
      '[mcp_servers.my-tool]',
      'command = "node"',
      '[mcp_servers.my-tool.tools.a]',
      'approval_mode = "approve"',
      '[mcp_servers.conductor-mine.tools.a]',
      'approval_mode = "approve"',
      // The same names outside mcp_servers are the user's own tables.
      '[agents.conductor]',
      'x = 1',
    ]
    const block = [
      '[mcp_servers.conductor.tools.vision_url]',
      'approval_mode = "approve"',
      '',
      '# Managed by Claude Command Center -- do not edit directly.',
      '[mcp_servers.conductor]',
      'url = "http://localhost:19333/mcp"',
      '',
      '[mcp_servers.conductor.tools.vision_click]',
      'approval_mode = "approve"',
      '',
      '[ mcp_servers."conductor".env ]',
      'A = "1"',
      '',
      '[[mcp_servers.conductor.extra.list]]',
      'b = 2',
    ]
    const below = ['', '[mcp_servers.other-tool]', 'command = "python"', '']
    const mod = await importFresh()
    for (const eol of ['\n', '\r\n']) {
      writeFileSync(tomlPath, [...above, '', ...block, ...below].join(eol), 'utf-8')
      mod.removeConductorVisionFromCodexConfig()
      expect(readFileSync(tomlPath, 'utf-8')).toBe([...above, ...below].join(eol))
    }
  })

  it('leaves tables under a name the app has no table for: they are the user\'s own entry', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const own = '[mcp_servers]\nconductor.command = "node"\n\n[mcp_servers.conductor.tools.a]\napproval_mode = "approve"\n'
    writeFileSync(tomlPath, own, 'utf-8')
    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()
    expect(readFileSync(tomlPath, 'utf-8')).toBe(own)
  })

  it('takes both blocks out of a file that holds both, and keeps a byte-order mark', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    writeFileSync(tomlPath, '\ufeff[mcp_servers.conductor-vision]\nurl = "a"\n\n[mcp_servers.conductor]\nurl = "b"\n\n[t]\nx = 1\n', 'utf-8')
    const mod = await importFresh()
    mod.removeConductorVisionFromCodexConfig()
    expect(readFileSync(tomlPath, 'utf-8')).toBe('\ufeff\n[t]\nx = 1\n')
  })

  // An earlier release cut its block at the next header and left the tools Codex had written under our name: an entry
  // with no command and no url, with which Codex loads no file at all.
  it('takes out a name of ours that holds nothing but tool approvals, with no table of its own', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const kept = ['[mcp_servers.my-tool]', 'command = "node"']
    const stray = ['[mcp_servers.conductor.tools.vision_url]', 'approval_mode = "approve"', '', '[mcp_servers.conductor.tools.vision_click]', 'approval_mode = "approve"']
    const mod = await importFresh()
    for (const eol of ['\n', '\r\n']) {
      writeFileSync(tomlPath, [...kept, '', ...stray, '', '[t]', 'x = 1', ''].join(eol), 'utf-8')
      mod.removeConductorVisionFromCodexConfig()
      expect(readFileSync(tomlPath, 'utf-8')).toBe([...kept, '', '[t]', 'x = 1', ''].join(eol))
    }
  })

  it('leaves a server of another name that holds only tool approvals, and ours once it holds anything else', async () => {
    const tomlPath = join(codexHome, 'config.toml')
    const mod = await importFresh()
    for (const own of [
      '[mcp_servers.conductor-mine.tools.a]\napproval_mode = "approve"\n',
      '[mcp_servers.conductor.tools.a]\napproval_mode = "approve"\nnote = "mine"\n',
      '[mcp_servers.conductor.tools.a]\napproval_mode = "approve"\n\n[mcp_servers.conductor.env]\nA = "1"\n',
      'mcp_servers.conductor.enabled = false\n\n[mcp_servers.conductor.tools.a]\napproval_mode = "approve"\n',
    ]) {
      writeFileSync(tomlPath, own, 'utf-8')
      mod.removeConductorVisionFromCodexConfig()
      expect(readFileSync(tomlPath, 'utf-8'), own).toBe(own)
    }
  })
})
