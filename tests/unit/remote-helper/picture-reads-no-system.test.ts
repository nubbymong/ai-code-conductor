/**
 * Lane MACP41 (stage 6, last step; issue 813, the design's section 1.5): after the Linux switch the only two lines in the
 * app that read a machine's system for a picture are the two that ask the assistants' own key tables which key pastes (Alt+V
 * on Windows, Ctrl+V elsewhere): a fact about those assistants, kept in their packages, that their own settings can change.
 * Every other choice by system for a picture is the holder's, by what it offers.
 *
 * The search: in the places a picture on another machine goes through (the remote helper, the session helper, the provider
 * packages, the route's own file), a line of code (comments left out) that names a picture, a paste or a clipboard and, on the
 * same line, reads a system (the machine's `os`, its `flavour`, `hostFlavour`, `process.platform`, or compares with a system's
 * name). The two key-table lines are the whole result. The search is proved to find a planted line (a search that finds
 * nothing proves nothing), and two files that are only the picture's own have no system word at all.
 *
 * Mutants this must catch: a `m.os === 'Linux'` (or any system) put back on a line that names a picture, in any of those
 * places, beside the two key tables.
 *
 * WHAT THE SEARCH CANNOT SEE (stage 6 fix, review NIT). It is lexical and one line at a time: a system read on a line with no
 * picture word, whose result a later line uses for a picture, passes it. The one such choice today is in
 * `remoteLaunchSpec` (session.ts): `windows` is read from `hostFlavour(m)` on a line that names no picture, and `bin =
 * windows === undefined ? pictureBinFolder(...) : null` then gives the session's `bin` to every POSIX machine, Linux and Mac
 * alike, and to no Windows machine (a Windows machine's launch text has no POSIX form to put it in). That one is allowed, and
 * pinned by behaviour, not by this search: picture-launch-forms.test.ts ('the same launch on a Linux and a Mac record'). A
 * second choice of this kind would pass this search; it is for that row, and for review, to catch.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'

const ROOT = path.resolve(__dirname, '../../..')

/** A system read: the machine's os or flavour, the host's flavour, the app's own platform, or a system's name compared with. */
const SYSTEM = /\.os\b|\bprocess\.platform\b|\bhostFlavour\(|\.flavour\b|[=!]== '(?:Linux|Darwin|Windows|win32|darwin|linux|windows|mac|macos)'|\bisWindows\b|\bisMac\b|\bisLinux\b/
/** A line that is about a picture. */
const PICTURE = /picture|paste|clipboard|wayland|stand-?in|xclip|wl-paste|imagePaste/i

/** The lines of `src` that are code: block comments and whole-line and trailing `//` comments blanked, line numbers kept. */
function codeLines(src: string): string[] {
  const noBlocks = src.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  return noBlocks.split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/\s.*$/, ''))
}

/** Every line of `src` that names a picture and reads a system. */
function pictureSystemLines(src: string): Array<{ line: number; text: string }> {
  return codeLines(src).flatMap((text, i) => (SYSTEM.test(text) && PICTURE.test(text) ? [{ line: i + 1, text: text.trim() }] : []))
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) out.push(...walk(rel))
    else if (/\.tsx?$/.test(e.name)) out.push(rel)
  }
  return out
}

/** Where a picture bound for another machine is decided: the remote helper, the session helper and the provider packages,
 *  the route's own file, and the shared words. (The app's own computer's clipboard writer is not here: it is this computer's
 *  platform, not a machine's.) */
const PLACES = [...walk('src/main/remote-helper'), ...walk('src/main/session-helper'), ...walk('src/main/providers'), 'src/main/paste/helper-route.ts', ...walk('src/shared'), ...walk('src/renderer/lib')]

describe('the only lines in the app that read a machine\'s system for a picture are the two key tables', () => {
  it('the search finds exactly the two key-table lines', () => {
    const found = PLACES.flatMap((file) => pictureSystemLines(fs.readFileSync(path.join(ROOT, file), 'utf8')).map((h) => `${file}: ${h.text}`))
    expect(found.sort()).toEqual([
      "src/main/providers/claude/remote-launch.ts: return claudeImagePasteKey(m.flavour === 'windows' ? 'win32' : 'linux', text)",
      "src/main/providers/codex/remote-launch.ts: imagePasteKey: codexImagePasteKey(m.flavour === 'windows' ? 'win32' : 'linux'),",
    ])
  })

  it('the search covers the places that matter (a search over nothing finds nothing)', () => {
    for (const file of ['src/main/remote-helper/session.ts', 'src/main/session-helper/helper-pty.ts', 'src/main/paste/helper-route.ts', 'src/main/providers/claude/remote-launch.ts', 'src/main/providers/codex/remote-launch.ts', 'src/shared/clipboard-paste.ts']) {
      expect(PLACES, file).toContain(file)
    }
    expect(PLACES.length).toBeGreaterThan(40)
  })

  it('the search finds a system read beside a picture, in code only', () => {
    const planted = [
      "if (m.os === 'Linux') pictures = 'programs'",
      "const bin = hostFlavour(m) === 'windows' ? null : pictureBinFolder(cli, folder)",
      "return process.platform === 'darwin' ? pasteByMac() : pasteByStandIn()",
      '// a comment about the picture on a Mac: m.os === \'Darwin\'',
      '/* the clipboard, hostFlavour(m) === windows',
      ' * still a comment: m.flavour === windows, the paste */',
      "const system = m.os === 'Linux' ? 'a' : 'b'",
      'const picture = readPicture(machine)',
    ].join('\n')
    expect(pictureSystemLines(planted).map((h) => h.line)).toEqual([1, 2, 3])
  })

  it('the picture\'s own two files say no system at all, whatever the line is about', () => {
    for (const file of ['src/main/paste/helper-route.ts', 'src/main/session-helper/helper-pty.ts']) {
      const hits = codeLines(fs.readFileSync(path.join(ROOT, file), 'utf8')).flatMap((text, i) => (SYSTEM.test(text) ? [`${i + 1}: ${text.trim()}`] : []))
      expect(hits, file).toEqual([])
    }
  })

  it('the names the Linux switch took away are gone from the app', () => {
    const gone = ['clipStandInFolder', 'clipStandIn', 'asksWayland', 'readKeptWayland', 'readKeptStandIn', 'launchWayland', 'waylandLaunched', 'pasteByDataControl', 'hostClipboardPaste', 'WAYLAND_ANSWERS', 'readWaylandAnswer', 'CLIP_STAND_IN\\b']
    const sources = [...walk('src/main'), ...walk('src/shared'), ...walk('src/renderer')].map((f) => ({ f, text: fs.readFileSync(path.join(ROOT, f), 'utf8') }))
    for (const name of gone) {
      const re = new RegExp(name === 'CLIP_STAND_IN\\b' ? '\\bCLIP_STAND_IN\\b' : `\\b${name}\\b`)
      const where = sources.filter((s) => re.test(s.text)).map((s) => s.f)
      expect(where, name).toEqual([])
    }
  })
})
