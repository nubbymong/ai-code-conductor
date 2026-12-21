/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D45): the `plugin` fixed script of each table moves the four plugin files the `files` script
 * wrote flat into the session folder's plugin/ tree (.claude-plugin/plugin.json, skills/<name>/SKILL.md). Text only: the real shell
 * and the real PowerShell run it elsewhere (plugin-folder-sh.test.ts, windows-scripts-real-ps.test.ts). Held here:
 *  - the closed four: a value that names another name, none, or one twice too many is refused before it is sent (the value's
 *    pattern), and the script's own `case` refuses a name outside them again (bad-plugin-name), so no path is made from a name;
 *  - private folders and files: umask 077 and the private check on each folder, as the `files` script makes its own;
 *  - nothing is deleted (a move over the file there, never a removal; the session's end takes the whole folder as it takes bin/);
 *  - the Windows script is inside its budget in both forms, and the two tables' names agree.
 */
import { describe, it, expect } from 'vitest'
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE } from '../../../src/main/canvas/canvas-plugin-text'
import { SCRIPT_NAMES, scriptCommand, scriptText, scriptTextProblem } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_SCRIPT_MAX, WINDOWS_SCRIPT_NAMES, windowsScriptSpec, windowsScriptText } from '../../../src/main/remote-helper/scripts-windows'
import { pluginFilesExec, remoteHelperCommands } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const N = '0123456789abcdef0123456789abcdef'
const D = 'a'.repeat(32)
const I = 'b'.repeat(32)
const X = 'rm0123456789abcdef0123456789abcd'
const ALL = PLUGIN_FLAT_NAMES.join(',')
const BAD = ['evil.md', 'plugin.json,evil.md', '', '-', '../plugin.json', 'plugin.json;x', 'PLUGIN.JSON', 'plugin.json,', ',plugin.json', `${ALL},plugin.json`, 'sk-canvas.md/../x', 'plugin.json sk-plan.md']
const GOOD = [ALL, ...PLUGIN_FLAT_NAMES, 'sk-vision.md,plugin.json']

describe('the sh table\'s plugin script', () => {
  it('is in the table, and its value is the closed four: any of them, comma-joined, at most four; no other name', () => {
    expect(SCRIPT_NAMES).toContain('plugin')
    for (const v of GOOD) expect(() => scriptCommand('plugin', [N, D, I, X, v]), v).not.toThrow()
    for (const v of BAD) expect(() => scriptCommand('plugin', [N, D, I, X, v]), JSON.stringify(v)).toThrow()
    expect(() => scriptCommand('plugin', [N, D, I, 'bad session', ALL])).toThrow()
  })

  it('moves each of the four to its own place in the tree, and refuses any other name itself', () => {
    const text = scriptText('plugin')
    expect(scriptTextProblem(text)).toBeNull()
    for (const [flat, rel] of PLUGIN_TREE) expect(text, flat).toContain(`${flat}) d=${rel};;`)
    expect(text).toContain('*) no bad-plugin-name;;')
    // One arm for each of the four and the refusal: no other name is made into a path.
    expect(text.match(/\) d=/g)).toHaveLength(PLUGIN_TREE.length)
  })

  it('makes its folders private and moves, never deletes: umask 077, the private check on each folder, mv, no rm', () => {
    const text = scriptText('plugin')
    expect(text).toContain('umask 077')
    expect(text).toMatch(/mq\(\) \{[^}]*pv "\$1"/)
    expect(text).toMatch(/mv -f -- "\$Q\/\$m" "\$R\/\$d"/)
    expect(text).toContain('no file-is-a-folder')
    expect(text).not.toMatch(/\brm\b/)
    expect(text).toContain('no no-session-folder')
  })
})

describe('the Windows table\'s plugin script', () => {
  it('is in the table beside the sh one, takes the session and the same closed four', () => {
    expect(WINDOWS_SCRIPT_NAMES).toContain('plugin')
    expect(windowsScriptSpec('plugin').values.map((v) => v.variable)).toEqual(['X', 'L'])
    const re = windowsScriptSpec('plugin').values[1].re
    for (const v of GOOD) expect(re.test(v), v).toBe(true)
    for (const v of BAD) expect(re.test(v), JSON.stringify(v)).toBe(false)
  })

  it('fits the budget in both forms with its longest values, and holds the closed table, the private checks and no delete', () => {
    for (const form of [1, 2] as const) {
      const text = windowsScriptText('plugin', [N, D, I, X.slice(0, 32), ALL], form)
      expect(text.length, `form ${form}`).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
    }
    const text = windowsScriptText('plugin', [N, D, I, X, ALL])
    for (const [flat, rel] of PLUGIN_TREE) expect(text, flat).toContain(`'${flat}'='${rel.replace(/\//g, '\\')}'`)
    expect(text).toContain("AiccNo 'bad-plugin-name'")
    expect(text).toContain('AiccPv')
    expect(text).not.toMatch(/Delete\(\$/)
  })

  it('the two tables name the same scripts', () => {
    expect(SCRIPT_NAMES.includes('plugin' as never) && WINDOWS_SCRIPT_NAMES.includes('plugin' as never)).toBe(true)
  })
})

describe('the exec core makes: the session and the four names, the same on both flavours', () => {
  const m = (os: 'Linux' | 'Windows'): RemoteMachineRecord => ({
    did: D, host: 'h.lan', port: 22, user: 'u', label: 'L', addedAt: 1, os, arch: 'x86_64', home: os === 'Linux' ? '/home/u' : 'C:\\Users\\u', shell: '/bin/sh', shellIsSh: true,
    claudePath: null, path: '', lang: null, helper: { path: 'p', version: '0.1.0', sha256: 'a'.repeat(64), folder: '0.1.0-aaaaaaaaaaaa' }, check: { at: 1, ok: true },
    ...(os === 'Windows' ? { flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left', local: 'C:\\Users\\u\\AppData\\Local' } : {}),
  }) as unknown as RemoteMachineRecord
  it('the values after the head are the four flat names, comma-joined', () => {
    for (const os of ['Linux', 'Windows'] as const) {
      expect(pluginFilesExec(m(os), [N, D, I, X]), os).toEqual([N, D, I, X, ALL])
      expect(remoteHelperCommands(m(os), X).folder).toContain(X)
    }
  })
})
