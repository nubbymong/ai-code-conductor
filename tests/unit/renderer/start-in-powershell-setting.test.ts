// beta.32 lane L3, D28: Settings, General, Terminal, "Start in
// PowerShell". Off by default; shown on Windows only (where a local Claude
// Code tab can start without PowerShell); three words and no description (the
// no-explanatory-text rule), with only the line every switch of one assistant
// carries (#875, 2.1.3-beta.43); bound to the setting main reads
// at each local Claude Code spawn (startClaudeInPowerShell,
// pty-claude-direct-start.test.ts drives what it does). Mutations to prove
// this can fail: default it on; show it off Windows; give it a description.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'

const page = readFileSync(resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8')
// The local Claude Code start is in its package (the manager hands it the shell it prepared).
const pty = readFileSync(resolve(__dirname, '../../../src/main/providers/claude/local-launch.ts'), 'utf8')

describe('the Start in PowerShell switch', () => {
  it('is off by default', () => {
    expect(DEFAULT_SETTINGS.startClaudeInPowerShell).toBe(false)
  })

  it('is one checkbox, three words, no description, bound to the setting, on Windows only, in the Terminal section', () => {
    const at = page.indexOf('data-testid="setting-start-in-powershell"')
    expect(at).toBeGreaterThan(0)
    expect(page.indexOf('data-testid="setting-start-in-powershell"', at + 1)).toBe(-1)
    const block = page.slice(at, page.indexOf('</label>', at))
    expect(block).toContain('checked={settings.startClaudeInPowerShell === true}')
    expect(block).toContain('onChange={(e) => save({ startClaudeInPowerShell: e.target.checked })}')
    expect(block).toMatch(/<span>\s*Start in PowerShell\s*<TerminalReach setting="startClaudeInPowerShell" \/>\s*<\/span>/)
    expect(block).not.toContain('text-[10px]')
    // Gated on Windows, right before the label opens.
    const before = page.slice(page.lastIndexOf('\n', page.lastIndexOf('<label', at) - 1) - 80, at)
    expect(before).toContain("{window.electronPlatform === 'win32' && (")
    // Among the Terminal section's switches: after background tasks, before the section's note.
    expect(at).toBeGreaterThan(page.indexOf('Disable background tasks'))
    expect(at).toBeLessThan(page.indexOf('Terminal settings apply to new terminals.'))
  })

  it('main reads the same name at each local Claude Code spawn', () => {
    expect(pty).toContain('startInPowerShell: appSettings?.startClaudeInPowerShell === true')
  })
})
