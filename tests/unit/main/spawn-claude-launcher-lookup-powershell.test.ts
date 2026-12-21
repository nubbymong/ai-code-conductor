// HOST QUARANTINE: starts real processes (Windows PowerShell 5.1, PowerShell 7 when present, cmd.exe). [CI] [VM] only -- never run on the owner's machine.
// Part 1 of 4 of the launcher lookup checks in real shells, and the session
// folder checks. The cases, what they prove and why they are split are in
// spawn-claude-launcher-lookup-powershell-harness.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { vi } from 'vitest'

// node.exe is never found, so a route that would start the resume list
// starts Claude Code itself; every other lookup is the real one.
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  const nodeOnly = (names: readonly string[]): boolean => names.length === 1 && names[0] === 'node.exe'
  return {
    ...actual,
    findOnWindowsPath: ((names, ...rest) => (nodeOnly(names) ? null : actual.findOnWindowsPath(names, ...rest))) as typeof actual.findOnWindowsPath,
    findOnWindowsPathAsync: (async (names, ...rest) => (nodeOnly(names) ? null : actual.findOnWindowsPathAsync(names, ...rest))) as typeof actual.findOnWindowsPathAsync,
  }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
import { describeLauncherLookup, describeSessionFolders } from './spawn-claude-launcher-lookup-powershell-harness'

describeLauncherLookup(1, 4)
describeSessionFolders()
