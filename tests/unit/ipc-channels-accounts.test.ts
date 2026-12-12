// 2.1.3-beta.31, the beta's contract (lane L0; plan section 3.1,
// nubbymong/aicc_planning#534): the Accounts dashboard's channel names, the
// day format its throwaway write takes, and the rule that keeps a renderer
// call from reaching one of its channels before main answers it.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { IPC } from '../../src/shared/ipc-channels'
import { THROWAWAY_DATE_RE } from '../../src/shared/account-types'

const ROOT = resolve(__dirname, '../..')
const ACCOUNTS_KEYS = ['ACCOUNTS_USAGE_HISTORY', 'ACCOUNTS_SET_THROWAWAY', 'ACCOUNTS_SESSIONS', 'ACCOUNTS_CONFIG_ACCOUNTS', 'ACCOUNTS_CONFIG_ACCOUNT_FORGET', 'ACCOUNTS_USAGE_REFRESH'] as const
type ChannelKey = keyof typeof IPC

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every TypeScript file under a folder of the repo's own source. */
function sources(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...sources(p))
    else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

/**
 * The channels, among `keys`, that `preload` sends on while no handler in
 * `main` answers them. A channel is named either as `IPC.<KEY>` or by its
 * literal value (the repo does both: preload `'shell:openExternal'`, main
 * `ipcMain.handle('pty:spawn', ...)`), so both spellings count on both sides.
 * Only `handle(` and `on(` answer; a `send(` from main is not a handler.
 */
function bridgedWithoutHandler(preload: string, main: string, keys: readonly ChannelKey[]): string[] {
  const out: string[] = []
  for (const key of keys) {
    const named = `(?:\\bIPC\\.${key}\\b|['"\`]${escapeRe(IPC[key])}['"\`])`
    if (!new RegExp(named).test(preload)) continue
    if (!new RegExp(`\\b(?:handle|on)\\(\\s*${named}`).test(main)) out.push(key)
  }
  return out
}

describe('the Accounts dashboard channels (beta.31 contract)', () => {
  it('are named exactly', () => {
    expect(IPC.ACCOUNTS_USAGE_HISTORY).toBe('accounts:usage-history')
    expect(IPC.ACCOUNTS_SET_THROWAWAY).toBe('accounts:set-throwaway')
    expect(IPC.ACCOUNTS_SESSIONS).toBe('accounts:sessions')
    // 2.1.3-beta.37: each saved config's record of the account it last ran on.
    expect(IPC.ACCOUNTS_CONFIG_ACCOUNTS).toBe('accounts:config-accounts')
    expect(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET).toBe('accounts:config-account-forget')
    expect(IPC.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED).toBe('accounts:config-accounts-changed')
    // Owner, 12 Dec 2026: Refresh, one account read on the user's ask.
    expect(IPC.ACCOUNTS_USAGE_REFRESH).toBe('accounts:usage-refresh')
  })

  it("2.1.3-beta.37: the record's push is sent by main and only listened to by the preload", () => {
    const preload = readFileSync(join(ROOT, 'src/preload/index.ts'), 'utf8')
    const main = sources(join(ROOT, 'src/main')).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(main).toMatch(/\.send\(\s*IPC\.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED\b/)
    expect(preload).toMatch(/onChannel\(\s*IPC\.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED\b/)
    expect(preload).not.toMatch(/(?:invoke|send)\(\s*IPC\.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED\b/)
  })

  it("the usage history is its own channel; the token tracker's usage:history is gone with the tracker (2.1.3-beta.34)", () => {
    expect(IPC.ACCOUNTS_USAGE_HISTORY).toBe('accounts:usage-history')
    for (const k of ['USAGE_SESSION', 'USAGE_TOTAL', 'USAGE_HISTORY']) expect(k in IPC, k).toBe(false)
    expect(Object.values(IPC)).not.toContain('usage:history')
  })

  it('a preload bridge sends on one only where main registers its handler', () => {
    // The contract names the channels before anything answers them; the lane
    // that adds a handler adds its bridge with it. A bridge with no handler
    // would let a renderer call wait on a channel nobody answers.
    const preload = readFileSync(join(ROOT, 'src/preload/index.ts'), 'utf8')
    const main = sources(join(ROOT, 'src/main')).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(bridgedWithoutHandler(preload, main, ACCOUNTS_KEYS), 'a bridge in the preload with no handler in main').toEqual([])
  })

  describe('the rule the bridge pin applies', () => {
    const KEYS = ['ACCOUNTS_SESSIONS'] as const

    it('flags a bridge named IPC.<KEY> when main answers nothing', () => {
      expect(bridgedWithoutHandler('invoke(IPC.ACCOUNTS_SESSIONS)', '', KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
    })

    it("flags a bridge written as the channel's literal value (any quote) when main answers nothing", () => {
      expect(bridgedWithoutHandler("ipcRenderer.invoke('accounts:sessions')", '', KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
      expect(bridgedWithoutHandler('ipcRenderer.invoke("accounts:sessions")', '', KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
      expect(bridgedWithoutHandler('ipcRenderer.invoke(`accounts:sessions`)', '', KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
    })

    it('takes a handler named IPC.<KEY> or by its literal value, from handle( or on(', () => {
      const bridge = 'invoke(IPC.ACCOUNTS_SESSIONS)'
      expect(bridgedWithoutHandler(bridge, 'ipcMain.handle(IPC.ACCOUNTS_SESSIONS, () => [])', KEYS)).toEqual([])
      expect(bridgedWithoutHandler(bridge, "ipcMain.handle('accounts:sessions', () => [])", KEYS)).toEqual([])
      expect(bridgedWithoutHandler(bridge, "handle( 'accounts:sessions', () => [])", KEYS)).toEqual([])
      expect(bridgedWithoutHandler(bridge, "ipcMain.on('accounts:sessions', () => {})", KEYS)).toEqual([])
    })

    it('does not take main sending on the channel as an answer to it', () => {
      expect(bridgedWithoutHandler('invoke(IPC.ACCOUNTS_SESSIONS)', 'win.webContents.send(IPC.ACCOUNTS_SESSIONS, [])', KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
      expect(bridgedWithoutHandler('invoke(IPC.ACCOUNTS_SESSIONS)', "win.webContents.send('accounts:sessions', [])", KEYS)).toEqual(['ACCOUNTS_SESSIONS'])
    })

    it('says nothing about a channel the preload does not name', () => {
      expect(bridgedWithoutHandler('invoke(IPC.USAGE_HISTORY)', '', KEYS)).toEqual([])
      expect(bridgedWithoutHandler("invoke('accounts:sessions-other')", '', KEYS)).toEqual([])
    })
  })
})

describe("a throwaway account's day (account-types.ts THROWAWAY_DATE_RE)", () => {
  it('is stored and sent as YYYY-MM-DD', () => {
    for (const day of ['2026-12-09', '2027-01-01', '2026-02-28', '2028-12-31']) expect(THROWAWAY_DATE_RE.test(day), day).toBe(true)
  })

  it("never in a screen's or a locale's grammar, nor with a time", () => {
    for (const day of ['9 Dec 2026', '09/12/2026', '12/09/2026', '2026-12-9', '2026-13-01', '2026-00-10', '2026-12-32', '2026-12-09T00:00', ' 2026-12-09', '']) {
      expect(THROWAWAY_DATE_RE.test(day), day).toBe(false)
    }
  })
})
