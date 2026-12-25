/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D45): the `plugin` fixed script of each table moves the four plugin files the `files` script
 * wrote flat into the session folder's plugin/ tree (.claude-plugin/plugin.json, skills/<name>/SKILL.md). Text only: the real shell
 * and the real PowerShell run it elsewhere (plugin-folder-sh.test.ts, windows-scripts-real-ps.test.ts). Held here:
 *  - the closed four: a value that names another name, none, or one twice too many is refused before it is sent (the value's
 *    pattern), and the script's own `case` refuses a name outside them again (bad-plugin-name), so no path is made from a name;
 *  - private folders and files: umask 077 and the private check on each folder, as the `files` script makes its own;
 *  - one removal only: the SKILL.md of a skill this start was not sent (a switch turned off since an earlier start of the tab,
 *    LEFT44 (c)), after the private check on its folders; the session's end takes the whole folder as it takes bin/;
 *  - the Windows script is inside its budget in both forms, and the two tables' names agree.
 */
import { describe, it, expect } from 'vitest'
import { PLUGIN_FLAT_NAMES, PLUGIN_TREE } from '../../../src/main/canvas/canvas-plugin-text'
import { SCRIPT_NAMES, scriptCommand, scriptText, scriptTextProblem } from '../../../src/main/remote-helper/scripts'
import { WINDOWS_SCRIPT_MAX, WINDOWS_SCRIPT_NAMES, windowsScriptSpec, windowsScriptText, windowsLoadedText, windowsScriptLoaded } from '../../../src/main/remote-helper/scripts-windows'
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

  it('makes its folders private and moves: umask 077, the private check on each folder, mv; the one rm is a skill not sent', () => {
    const text = scriptText('plugin')
    expect(text).toContain('umask 077')
    expect(text).toMatch(/mq\(\) \{[^}]*pv "\$1"/)
    expect(text).toMatch(/mv -f -- "\$Q\/\$m" "\$R\/\$d"/)
    expect(text).toContain('no file-is-a-folder')
    expect(text.match(/\brm\b/g)).toHaveLength(1)
    expect(text).toContain('case ",$L," in *",$m,"*) continue;; esac')
    for (const flat of ['sk-canvas.md', 'sk-plan.md', 'sk-vision.md']) expect(text).toContain(flat)
    expect(text).toContain('rm -f -- "$R/$d"')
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
    // LEFT44 (c): the one delete is the file of a skill not sent, behind the private check.
    expect(text.match(/Delete\(\$/g)).toHaveLength(1)
    expect(text).toContain('$L.Split(\',\') -cnotcontains $m')
  })

  it('the two tables name the same scripts', () => {
    expect(SCRIPT_NAMES.includes('plugin' as never) && WINDOWS_SCRIPT_NAMES.includes('plugin' as never)).toBe(true)
  })
})

describe('LEFT44 (c): the homeskills script of each table, for a CLI that takes skills only from its own folder', () => {
  const HOME = '.codex'
  const SKILLS = 'sk-canvas.md,sk-plan.md,sk-vision.md'
  const GOOD_SKILLS = [SKILLS, '-', 'sk-vision.md', 'sk-canvas.md,sk-plan.md']
  const BAD_SKILLS = ['', 'plugin.json', 'sk-mark', '../sk-plan.md', 'sk-plan.md,', `${SKILLS},sk-plan.md`, '-,sk-plan.md']
  const BAD_HOMES = ['codex', '.', '..', '.co/dex', '.codex/x', '.Codex', '']

  it('is in both tables, takes the session, the CLI\'s folder name and the closed three, and nothing else', () => {
    expect(SCRIPT_NAMES).toContain('homeskills')
    expect(WINDOWS_SCRIPT_NAMES).toContain('homeskills')
    expect(windowsScriptSpec('homeskills').values.map((v) => v.variable)).toEqual(['X', 'H', 'L'])
    const [, home, list] = windowsScriptSpec('homeskills').values
    for (const v of GOOD_SKILLS) { expect(() => scriptCommand('homeskills', [N, D, I, X, HOME, v]), v).not.toThrow(); expect(list.re.test(v), v).toBe(true) }
    for (const v of BAD_SKILLS) { expect(() => scriptCommand('homeskills', [N, D, I, X, HOME, v]), JSON.stringify(v)).toThrow(); expect(list.re.test(v), JSON.stringify(v)).toBe(false) }
    for (const v of BAD_HOMES) { expect(() => scriptCommand('homeskills', [N, D, I, X, v, SKILLS]), JSON.stringify(v)).toThrow(); expect(home.re.test(v), JSON.stringify(v)).toBe(false) }
  })

  it('the sh script writes through no link and touches only a folder carrying the app\'s mark', () => {
    const text = scriptText('homeskills')
    expect(scriptTextProblem(text)).toBeNull()
    expect(text).toContain('[ ! -L "$C" ] && [ ! -L "$S" ] || { r skills linked; r end ok; exit 0; }')
    expect(text).toContain('k=$d/.ai-code-conductor-skill')
    expect(text).toContain('[ -d "$d" ] && [ ! -L "$d" ] && [ -f "$k" ] && [ ! -L "$k" ] && o=1')
    expect(text).toContain('[ -n "$o" ] || { [ ! -L "$d" ] || { r linked skill; continue; }; [ ! -e "$d" ] || { r own skill; continue; }; }')
    // Removal: the skill file, then the mark only when that went (a folder that keeps its mark is taken at a later run), then
    // the folder only if that left it empty.
    expect(text).toContain('{ rm -f -- "$d/SKILL.md" && rm -f -- "$k"; } || r left skill;')
    expect(text.match(/\brm\b[^;]*/g)).toEqual(['rm -f -- "$d/SKILL.md" && rm -f -- "$k"'])
    expect(text).not.toContain('rm -r')
  })

  const loadedText = (): string => windowsLoadedText('homeskills', windowsScriptSpec('homeskills'), [N, D, I, X, HOME, SKILLS])

  it('taking away (`-`) needs neither the app\'s folder nor a session there, and goes on past a folder it cannot remove', () => {
    const text = scriptText('homeskills')
    expect(text).toContain('[ "$L" = - ] || { pv "$HOME/.aicc" || no aicc-folder-not-private; pv "$A" || no device-folder-not-private; mk || no not-this-install; }')
    expect(text).toContain('[ "$L" = - ] || { [ -d "$Q" ] && [ ! -L "$Q" ] && pv "$Q"; } || no session-folder-not-private')
    const windows = loadedText()
    expect(windows).toContain("if($L -cne '-'){foreach($v in $B,$A){")
    expect(windows).toContain("if($L -cne '-' -and (![IO.Directory]::Exists($Q) -or !(AiccPv $Q))){AiccNo 'session-folder-not-private'}")
    expect(windows).toContain('catch{AiccOut left skill}')
  })

  it('the Windows script holds the same rules; it is loaded, so its command fits the budget in both forms', () => {
    for (const form of [1, 2] as const) expect(windowsScriptText('homeskills', [N, D, I, X, HOME, SKILLS], form).length, `form ${form}`).toBeLessThanOrEqual(WINDOWS_SCRIPT_MAX)
    expect(windowsScriptLoaded('homeskills')).toBe(true)
    const text = loadedText()
    expect(text).toContain('.ai-code-conductor-skill')
    expect(text).toContain('AiccLn $C')
    expect(text).toContain('AiccLn $S')
    expect(text).not.toMatch(/Delete\([^)]*,\s*\$true\)/)
  })

  it('the Windows script replaces a skill file in one step, as the plugin script does', () => {
    const text = loadedText()
    expect(text).toContain("try{if([IO.File]::Exists($t)){[IO.File]::Replace($Q+'\\'+$m,$t,[NullString]::Value)}else{[IO.File]::Move($Q+'\\'+$m,$t)}}catch{AiccNo 'cannot-place'}")
    expect(text).not.toContain('[IO.File]::Delete($t)')
  })

  // A skill that cannot be placed refuses the script there, so nothing not named may still be waiting behind it.
  it('each script takes away every skill not named before it places a named one', () => {
    const sh = scriptText('homeskills')
    expect(sh).toContain('for p in take place; do for e in ')
    expect(sh).toContain('case ",$L," in *",$m,"*) [ $p = place ] || continue; ')
    expect(sh).toContain(' *) [ $p = take ] && [ -n "$o" ] || continue; { rm -f -- "$d/SKILL.md"')
    expect(sh.endsWith('esac; done; done; r end ok')).toBe(true)
    const windows = loadedText()
    expect(windows).toContain('foreach($put in $false,$true){foreach($e in ')
    expect(windows).toContain("if(($L.Split(',') -ccontains $m) -ne $put){continue}")
    expect(windows).toContain('if($put){if(!$y){')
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
      expect(pluginFilesExec([N, D, I, X]), os).toEqual([N, D, I, X, ALL])
      expect(remoteHelperCommands(m(os), X).folder).toContain(X)
    }
  })

  it('only the names a launch sends are moved: a skill its switches keep back is not named', () => {
    expect(pluginFilesExec([N, D, I, X], ['plugin.json', 'sk-canvas.md', 'sk-plan.md'])).toEqual([N, D, I, X, 'plugin.json,sk-canvas.md,sk-plan.md'])
  })
})
