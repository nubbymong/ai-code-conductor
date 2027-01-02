// Only Claude Code writes a Claude Code
// credentials file. The usage path (the Account usage page's main side, its
// background check, the remote helper tab's reading, the status line fan-out
// and the status line script) never posts to the OAuth token address and never
// writes a credentials file. A guard over the source, with comments taken out,
// so a renewal cannot come back unseen; the behaviour itself is pinned in
// tests/unit/account-usage-no-renewal.test.ts.
import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const ROOT = path.join(__dirname, '..', '..', '..')

/** The usage path's files under src/main: every file of src/main/usage, and
 *  the files that carry a reading to it or from it. */
function usagePathFiles(): string[] {
  const usageDir = path.join(ROOT, 'src', 'main', 'usage')
  const own = fs.readdirSync(usageDir).filter((f) => f.endsWith('.ts')).map((f) => path.join('src', 'main', 'usage', f))
  return [
    ...own,
    'src/main/providers/claude/remote-launch.ts',
    'src/main/providers/claude/statusline.ts',
    'src/main/providers/claude/statusline-gather.ts',
    'src/main/session-signals/status-post.ts',
    'src/main/session-signals/helper-status.ts',
    'src/main/session-signals/status-file.ts',
    'src/main/session-signals/status.ts',
  ]
}

/** A source file with its comments taken out (a block comment, a line comment). */
function code(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/ .*$/gm, '')
}

const FILES = usagePathFiles()

describe('the usage path never renews a sign-in (#509)', () => {
  it('covers the files it means to: src/main/usage and the status line carriers', () => {
    expect(FILES).toContain(path.join('src', 'main', 'usage', 'account-usage.ts'))
    expect(FILES).toContain(path.join('src', 'main', 'usage', 'usage-checker.ts'))
    expect(FILES).toContain(path.join('src', 'main', 'usage', 'remote-tab-usage.ts'))
    for (const f of FILES) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true)
  })

  it('no file names the OAuth token address or a refresh grant', () => {
    for (const f of FILES) {
      const c = code(f)
      expect(c, f).not.toMatch(/oauth\/token/i)
      expect(c, f).not.toMatch(/grant_type/)
      expect(c, f).not.toMatch(/['"`]refresh_token['"`]|\brefresh_token\s*:/)
      expect(c, f).not.toMatch(/platform\.claude\.com|console\.anthropic\.com/)
    }
  })

  it('no file takes a credential writer from the account code', () => {
    const writers = /\b(atomicWriteSecure|writeCredentialFile|hardenCredentialFile|syncPrimaryCredentialsWithGlobal|writeRefreshedCreds|refreshProfileToken|postTokenRefresh|noteProfileRefreshInFlight)\b/
    for (const f of FILES) expect(code(f), f).not.toMatch(writers)
  })

  it('no write, rename or delete call names a credentials file', () => {
    const call = /\b(writeFileSync|writeFile|renameSync|rename|appendFileSync|copyFileSync|copyFile|rmSync|unlinkSync|unlink|atomicWrite\w*)\s*\(([^)]*)\)/g
    for (const f of FILES) {
      for (const m of code(f).matchAll(call)) expect(m[2], `${f}: ${m[0]}`).not.toMatch(/credential|creds/i)
    }
  })
})
