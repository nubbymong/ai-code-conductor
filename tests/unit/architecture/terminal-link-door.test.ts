// The terminal's door is for a terminal's link (2.1.3-beta.42, MACU42 pull request 1, #788).
//
// `shell.openTerminalLink` (preload; main's channel shell:openTerminalLink, ipc/terminal-link-handlers.ts)
// opens an http address as well as an https one, which the shared `shell.openExternal` never does. It is
// the one place where a window's text reaches the system browser by that looser rule, so only a
// terminal's link may use it: the renderer reaches it from ONE file, utils/hostSignIn.ts
// (openHostTabLink), which TerminalView.tsx calls with a terminal's link and its session id.
// Every other page of the renderer (artifacts, GitHub, sign-in dialogs, the in-app pages) keeps
// `shell.openExternal`, https only. Main's check does not depend on this test (it parses the
// address itself and reads where the terminal runs); this one keeps a future page from reaching
// for the looser door without the reviewer seeing it.
//
// WHAT IS READ: every .ts and .tsx file under src/renderer, with its comments taken out, so a note that
// names the door is not a use.
//
// WHAT FAILS:
//  - the door read as a property (`.openTerminalLink`, `?.openTerminalLink`, `['openTerminalLink']`)
//    in any file but utils/hostSignIn.ts;
//  - the door declared as a key (`openTerminalLink:`) in any file but types/electron.d.ts;
//  - the word in any file but those two, terminalLinks.ts (the pure rule's own function of that name, which
//    takes its opener from the caller) and TerminalView.tsx (which calls that function), so a destructured
//    `const { openTerminalLink } = window.electronAPI.shell` is found too;
//  - the channel's name (shell:openTerminalLink, SHELL_OPEN_TERMINAL_LINK) written in the renderer at all.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const RENDERER = join(ROOT, 'src', 'renderer')

const DOOR_READ_IN = ['src/renderer/utils/hostSignIn.ts']
const DOOR_KEY_IN = ['src/renderer/types/electron.d.ts']
const WORD_IN = [
  ...DOOR_READ_IN,
  ...DOOR_KEY_IN,
  'src/renderer/components/terminal/terminalLinks.ts',
  'src/renderer/components/TerminalView.tsx',
]

const DOOR_READ = /\.\s*openTerminalLink\b|\[\s*['"`]openTerminalLink['"`]\s*\]/
const DOOR_KEY = /\bopenTerminalLink\s*\??\s*:/
const WORD = /\bopenTerminalLink\b/
const CHANNEL = /shell:openTerminalLink|SHELL_OPEN_TERMINAL_LINK/

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sources(p, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p)
  }
  return out
}

/** The text with its comments taken out (a string that holds // or /* is kept: the scan steps over quoted text). */
function code(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') { while (i < text.length && text[i] !== '\n') i++; continue }
    if (c === '/' && next === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; continue }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c
      out += c
      i++
      while (i < text.length && text[i] !== q) { if (text[i] === '\\') { out += text[i]; i++ } out += text[i] ?? ''; i++ }
      out += text[i] ?? ''
      i++
      continue
    }
    out += c
    i++
  }
  return out
}

describe('the terminal\'s door is reached from a terminal\'s link only', () => {
  const files = sources(RENDERER).map((f) => ({ rel: relative(ROOT, f).split(sep).join('/'), text: code(readFileSync(f, 'utf8')) }))
  const naming = (re: RegExp): string[] => files.filter((f) => re.test(f.text)).map((f) => f.rel).sort()

  it('the scan reads the renderer\'s source, the files that use and declare the door among them', () => {
    expect(files.length).toBeGreaterThan(100)
    for (const rel of WORD_IN) expect(files.some((f) => f.rel === rel), rel).toBe(true)
  })

  it('no page but a terminal\'s link reads the door as a property, and only the type declares it as a key', () => {
    expect(naming(DOOR_READ)).toEqual(DOOR_READ_IN)
    expect(naming(DOOR_KEY)).toEqual(DOOR_KEY_IN)
  })

  it('no file names the door but the ones that use it, declare it or hold the rule\'s function of that name', () => {
    expect(naming(WORD)).toEqual([...WORD_IN].sort())
  })

  it('the channel\'s own name is not written in the renderer (the preload alone sends it)', () => {
    expect(naming(CHANNEL)).toEqual([])
  })

  it('the finder sees each way a page could reach for the door (its own check)', () => {
    for (const reach of [
      'window.electronAPI.shell.openTerminalLink(url, id)',
      'window.electronAPI.shell?.openTerminalLink?.(url, id)',
      'const api = window.electronAPI.shell; api.openTerminalLink(url, id)',
      'window.electronAPI.shell[\'openTerminalLink\'](url, id)',
    ]) expect(DOOR_READ.test(code(reach)), reach).toBe(true)
    expect(WORD.test(code('const { openTerminalLink } = window.electronAPI.shell'))).toBe(true)
    expect(DOOR_KEY.test(code('shell: { openTerminalLink: (u: string) => Promise<void> }'))).toBe(true)
    expect(CHANNEL.test(code('ipcRenderer.invoke(\'shell:openTerminalLink\', url, id)'))).toBe(true)
    // A comment that names the door is no use of it; the shared door is another name.
    expect(WORD.test(code('// the door: openTerminalLink\n/* shell.openTerminalLink */ const a = 1'))).toBe(false)
    expect(WORD.test(code('window.electronAPI.shell.openExternal(url)'))).toBe(false)
  })
})
