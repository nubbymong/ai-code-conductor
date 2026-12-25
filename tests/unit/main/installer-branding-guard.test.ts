import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ANIM_STEPS, artManifest, bmpMaxDelta, renderAll } from '../../../scripts/gen-installer-art.mjs'

/**
 * Guards for the branded Windows installer (finding O4).
 *
 * makensis cannot run on the owner's machine. The real compile (-WX, both the
 * installer and the BUILD_UNINSTALLER pass) happens in a release build and on
 * the VM, and the makensis probes (installer-nsis-behaviour.test.ts) on CI's
 * Windows parts and the VM. This file holds what can be proved from the files
 * alone, everywhere, and it is aimed at the ways this change could ship
 * broken while every other test stayed green:
 *   - a missing or malformed bitmap (electron-builder falls back to NSIS's
 *     stock art for a default name, and MUI shows a blank panel for a bad BMP);
 *   - an interface define placed after the first page macro (MUI then bakes in
 *     its defaults without a word);
 *   - a colour of our own: every page keeps Windows' stock light dialog, and
 *     the brand is in the header bitmap and the sidebar art;
 *   - a Function or Var that one compile pass declares but never references,
 *     which -WX turns into a failed release build;
 *   - motion or a splash leaking onto the Installing page or an in-app update;
 *   - a live Back button on the elevated inner instance's first page, which
 *     would walk the wizard off its front edge and end Setup;
 *   - a plugin from outside the pinned NSIS bundles;
 *   - a call into electron-builder's own plugins (UAC, StdUtils) compiled at
 *     file scope, directly or through a helper macro a file-scope Function
 *     inserts, which fails the installer pass whenever electron-builder
 *     happens to include this file before it adds their folder;
 *   - the uninstaller's clean-up of the session helper folder running on an
 *     update or as administrator, or deleting more than its own folders.
 * Reads files only: no makensis, no registry, no installer run.
 */

const ROOT = join(__dirname, '../../..')
const NSH_PATH = join(ROOT, 'build', 'installer.nsh')
const readNsh = () => readFileSync(NSH_PATH, 'utf-8').replace(/\r\n/g, '\n')
const pkg = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))

// ---------------------------------------------------------------------------
// BMP header
// ---------------------------------------------------------------------------

interface BmpInfo {
  ok: boolean
  problems: string[]
  width: number
  height: number
}

/** A 24-bit, uncompressed, bottom-up BMP with a 40-byte BITMAPINFOHEADER. */
function inspectBmp(file: string): BmpInfo {
  const problems: string[] = []
  if (!existsSync(file)) return { ok: false, problems: ['missing'], width: 0, height: 0 }
  const b = readFileSync(file)
  if (b.length < 54) return { ok: false, problems: [`only ${b.length} bytes`], width: 0, height: 0 }
  const width = b.readInt32LE(18)
  const height = b.readInt32LE(22)
  if (b.toString('ascii', 0, 2) !== 'BM') problems.push('no BM signature')
  if (b.readUInt32LE(2) !== b.length) problems.push(`size field ${b.readUInt32LE(2)} != file length ${b.length}`)
  if (b.readUInt32LE(10) !== 54) problems.push(`pixel offset ${b.readUInt32LE(10)} != 54`)
  if (b.readUInt32LE(14) !== 40) problems.push(`DIB header ${b.readUInt32LE(14)} bytes, not BITMAPINFOHEADER (40)`)
  if (b.readUInt16LE(26) !== 1) problems.push('planes != 1')
  if (b.readUInt16LE(28) !== 24) problems.push(`${b.readUInt16LE(28)} bpp, not 24`)
  if (b.readUInt32LE(30) !== 0) problems.push(`compression ${b.readUInt32LE(30)}, not BI_RGB`)
  if (height <= 0) problems.push('not bottom-up')
  const stride = Math.ceil((width * 3) / 4) * 4
  if (b.length !== 54 + stride * Math.abs(height)) problems.push(`length ${b.length} != 54 + ${stride} x ${Math.abs(height)}`)
  return { ok: problems.length === 0, problems, width, height }
}

// ---------------------------------------------------------------------------
// A static model of the two compile passes
// ---------------------------------------------------------------------------

type Pass = 'inst' | 'un'
const BOTH: Pass[] = ['inst', 'un']

interface NshLine {
  n: number
  code: string // the line without its comment, trimmed; '' for a comment line
  passes: Pass[] // the passes that compile this line (when it is not in a macro body)
  macro: string | null // the macro whose body holds this line
  fn: string | null // the file-scope Function whose body holds this line
}

/** Drop a ; or # comment that is not inside a string. */
function stripComment(line: string): string {
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) quote = null
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c
    } else if (c === ';' || c === '#') {
      return line.slice(0, i)
    }
  }
  return line
}

/**
 * Which pass compiles each line: !ifndef BUILD_UNINSTALLER is the installer
 * only, !ifdef BUILD_UNINSTALLER the uninstaller only, any other !if* both.
 */
function analyse(src: string): NshLine[] {
  const stack: { kind: 'inst' | 'un' | 'other'; inElse: boolean }[] = []
  const out: NshLine[] = []
  let macro: string | null = null
  let fn: string | null = null
  src.split('\n').forEach((raw, idx) => {
    const code = stripComment(raw).trim()
    let m: RegExpMatchArray | null
    if ((m = code.match(/^!macro\s+(\S+)/))) macro = m[1]
    if (/^!ifndef\s+BUILD_UNINSTALLER\b/.test(code)) stack.push({ kind: 'inst', inElse: false })
    else if (/^!ifdef\s+BUILD_UNINSTALLER\b/.test(code)) stack.push({ kind: 'un', inElse: false })
    else if (/^!if/.test(code)) stack.push({ kind: 'other', inElse: false })
    else if (/^!else\b/.test(code)) stack[stack.length - 1].inElse = !stack[stack.length - 1].inElse
    else if (/^!endif\b/.test(code)) stack.pop()
    let passes = [...BOTH]
    for (const f of stack) {
      if (f.kind === 'other') continue
      const only: Pass = (f.kind === 'inst') !== f.inElse ? 'inst' : 'un'
      passes = passes.filter((p) => p === only)
    }
    if (!macro && (m = code.match(/^Function\s+"?([^\s"]+)"?/))) fn = m[1]
    out.push({ n: idx + 1, code, passes, macro, fn })
    if (!macro && /^FunctionEnd\b/.test(code)) fn = null
    if (/^!macroend\b/.test(code)) macro = null
  })
  expect(stack, 'unbalanced !if / !endif in build/installer.nsh').toEqual([])
  return out
}

/** En dash and em dash, by code point (this file stays ASCII). */
const DASHES = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`)

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** File-scope lines only: macro bodies are compiled where they are inserted, not here. */
const fileScope = (lines: NshLine[]) => lines.filter((l) => !l.macro && l.code !== '')

function functionDefs(lines: NshLine[]) {
  return fileScope(lines)
    .map((l) => ({ l, m: l.code.match(/^Function\s+"?([^\s"]+)"?/) }))
    .filter((x) => x.m)
    .map((x) => ({ name: x.m![1], passes: x.l.passes, n: x.l.n }))
}

function varDefs(lines: NshLine[]) {
  return fileScope(lines)
    .filter((l) => !l.fn)
    .map((l) => ({ l, m: l.code.match(/^Var\s+(?:\/GLOBAL\s+)?(\S+)/) }))
    .filter((x) => x.m)
    .map((x) => ({ name: x.m![1], passes: x.l.passes, n: x.l.n }))
}

/** The body of one file-scope Function (its lines, without the Function and FunctionEnd lines). */
function functionBody(lines: NshLine[], name: string): NshLine[] {
  return lines.filter((l) => !l.macro && l.fn === name && !/^Function(End)?\b/.test(l.code))
}

function macroBody(src: string, name: string): string {
  const m = src.match(new RegExp(`^!macro ${name}\\b[\\s\\S]*?^!macroend`, 'm'))
  if (!m) throw new Error(`macro ${name} not found in build/installer.nsh`)
  return m[0]
}

/** The page statements at file scope, in the order makensis numbers them. */
const PAGE_RE = /^(!insertmacro\s+(MUI_(UN)?PAGE_\w+|PAGE_INSTALL_MODE)\b|Page(Ex)?\s|UninstPage\s)/
const pageLines = (lines: NshLine[]) => fileScope(lines).filter((l) => PAGE_RE.test(l.code))

/**
 * The plugin a statement calls (`plugin::function` at the start of the
 * statement), lower-cased, or null. Only the statement head counts, so the
 * `dll::function` inside a System::Call string is not taken for a plugin.
 */
const pluginOf = (code: string): string | null => code.match(/^([A-Za-z_]\w*)::\w+/)?.[1].toLowerCase() ?? null

/**
 * A call into a plugin electron-builder ships in its own nsis-resources
 * bundle rather than in NSIS's Plugins folder: directly (`UAC::_`), or through
 * the include file that wraps it (`${UAC_IsInnerInstance}`,
 * `!insertmacro UAC_RunElevated`, `${StdUtils.TestParameter}`), or through a
 * flag define electron-builder generates (`${isUpdated}` and the other
 * `${is...}` flags, each a StdUtils.TestParameter call). electron-builder adds
 * that folder with !addplugindir from a task that runs at the same time as the
 * one that includes build/installer.nsh (app-builder-lib NsisTarget.js,
 * computeCommonInstallerScriptHeader). So when such a call is compiled at file
 * scope, the folder may not be on the plugin path yet, and makensis stops with
 * "Plugin not found". Lower-case `is`: NSIS's own WinVer and x64 defines are
 * `${IsWin10}`, `${IsNativeAMD64}`.
 */
const LATE_PLUGIN_CALLS: RegExp[] = [
  /\b(?:UAC|StdUtils|nsProcess|INetC|nsis7z|nsisunz|WinShell|SpiderBanner|EmbedHTML)::/i,
  /\$\{UAC_\w+\}/,
  /!insertmacro\s+_?UAC_\w+/,
  /\$\{StdUtils\.\w+\}/,
  /!insertmacro\s+_StdU_\w+/,
  /\$\{is[A-Z]\w*\}/,
]

const makesLateCall = (code: string) => LATE_PLUGIN_CALLS.some((re) => re.test(code))

/** Each macro this file defines, with the code lines of its body. */
function localMacros(lines: NshLine[]): Map<string, NshLine[]> {
  const out = new Map<string, NshLine[]>()
  for (const l of lines) {
    if (!l.macro || l.code === '' || /^!macro(end)?\b/.test(l.code)) continue
    out.set(l.macro, [...(out.get(l.macro) ?? []), l])
  }
  return out
}

/**
 * The !define names in this file that insert a macro when used as `${NAME}`:
 * a value that is `!insertmacro X`, or a LogicLib test (`"" X ""`, which
 * ${If} turns into `!insertmacro _X`). Name to macro.
 */
function macroWrappers(lines: NshLine[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const l of lines) {
    const d = l.code.match(/^!define\s+(?:\/\w+\s+)*(\S+)\s+(.+)$/)
    if (!d) continue
    const value = d[2].replace(/^(["'`])(.*)\1$/, '$2').trim()
    const ins = value.match(/^!insertmacro\s+"?([^\s"]+)"?/)
    const test = value.match(/^""\s+(\S+)\s+""$/)
    if (ins) out.set(d[1], ins[1])
    else if (test) out.set(d[1], `_${test[1]}`)
  }
  return out
}

/**
 * The macros one statement inserts: by !insertmacro, or through a `${NAME}`
 * wrapper. A !define line inserts nothing: it only stores the text.
 */
function insertedMacros(code: string, wrappers: Map<string, string>): string[] {
  if (/^!define\b/.test(code)) return []
  const out: string[] = []
  const direct = code.match(/^!insertmacro\s+"?([^\s"]+)"?/)
  if (direct) out.push(direct[1])
  for (const ref of code.matchAll(/\$\{([^}\s]+)\}/g)) {
    const target = wrappers.get(ref[1])
    if (target) out.push(target)
  }
  return out
}

/**
 * The late call a local macro makes, in its own body or in a local macro it
 * inserts (to any depth): the macros on the way, then the call. Null if none.
 */
function lateCallIn(
  name: string,
  macros: Map<string, NshLine[]>,
  wrappers: Map<string, string>,
  seen: Set<string> = new Set(),
): string[] | null {
  if (seen.has(name)) return null
  seen.add(name)
  for (const l of macros.get(name) ?? []) {
    if (makesLateCall(l.code)) return [name, l.code]
    for (const inner of insertedMacros(l.code, wrappers)) {
      const chain = macros.has(inner) ? lateCallIn(inner, macros, wrappers, seen) : null
      if (chain) return [name, ...chain]
    }
  }
  return null
}

interface LateCall {
  n: number
  fn: string | null
  code: string
  via: string[] // empty for a direct call; else the macros inserted on the way, then the call
}

/**
 * Each file-scope line (Function bodies included) that makes such a call,
 * itself or through a macro this file defines and the line inserts.
 *
 * A hook macro (preInit, customInit, customInstall and the rest) is exempt:
 * installer.nsi inserts it after the whole generated header, and this file
 * never inserts one. A helper macro (ReadUserPath, say) counts where it is
 * inserted: from a file-scope Function its body compiles at file scope too,
 * so the line that inserts it is reported, with the chain that leads to the
 * call. From a hook macro it compiles late, like the hook.
 */
function lateCalls(lines: NshLine[]): LateCall[] {
  const macros = localMacros(lines)
  const wrappers = macroWrappers(lines)
  const out: LateCall[] = []
  for (const l of fileScope(lines)) {
    if (makesLateCall(l.code)) {
      out.push({ n: l.n, fn: l.fn, code: l.code, via: [] })
      continue
    }
    for (const name of insertedMacros(l.code, wrappers)) {
      const chain = macros.has(name) ? lateCallIn(name, macros, wrappers) : null
      if (chain) {
        out.push({ n: l.n, fn: l.fn, code: l.code, via: chain })
        break
      }
    }
  }
  return out
}

/** The BRANDING section: from its banner to the folder pages' first Var. */
function brandingSection(src: string): string {
  const start = src.indexOf('; BRANDING:')
  const end = src.indexOf('Var DataDir')
  if (start < 0 || end < 0 || end < start) throw new Error('BRANDING section not found ahead of Var DataDir')
  return src.slice(start, end)
}

// ---------------------------------------------------------------------------

describe('installer branding: assets', () => {
  it('package.json names the sidebar, the uninstaller sidebar and the header explicitly, so a missing file fails the build', () => {
    // A DEFAULT name that is missing silently falls back to nsis3-metro.bmp
    // (platformPackager.getResource); an explicit one that is missing throws.
    const nsis = pkg().build.nsis
    expect(nsis.installerSidebar).toBe('build/installerSidebar.bmp')
    expect(nsis.uninstallerSidebar).toBe('build/installerSidebar.bmp')
    expect(nsis.installerHeader).toBe('build/installerHeader.bmp')
    for (const k of ['installerSidebar', 'uninstallerSidebar', 'installerHeader']) {
      expect(existsSync(join(ROOT, nsis[k])), `${k}: ${nsis[k]} is missing`).toBe(true)
    }
  })

  it('the three Modern UI / AdvSplash bitmaps are 24-bit BI_RGB BMPs at the wizard sizes', () => {
    // 164x314 is the Welcome/Finish panel (109x193 dialog units), 150x57 the
    // header image control (100x35 du), 720x430 the boot splash's own size.
    const want: [string, number, number][] = [
      ['build/installerSidebar.bmp', 164, 314],
      ['build/installerHeader.bmp', 150, 57],
      ['build/installerSplash.bmp', 720, 430],
    ]
    for (const [file, w, h] of want) {
      const info = inspectBmp(join(ROOT, file))
      expect(info.problems, file).toEqual([])
      expect([info.width, info.height], file).toEqual([w, h])
    }
  })

  it('every bitmap the generator owns is committed, well-formed and the right size', () => {
    for (const a of artManifest() as { file: string; width: number; height: number }[]) {
      const info = inspectBmp(join(ROOT, a.file))
      expect(info.problems, a.file).toEqual([])
      expect([info.width, info.height], a.file).toEqual([a.width, a.height])
    }
  })

  it('the committed bitmaps are what scripts/gen-installer-art.mjs draws (re-runnable, not hand-edited)', () => {
    const art = renderAll(ROOT) as Map<string, { toBmp(): Buffer }>
    expect([...art.keys()].sort()).toEqual((artManifest() as { file: string }[]).map((a) => a.file).sort())
    for (const [rel, cv] of art) {
      const file = join(ROOT, rel)
      const delta = existsSync(file) ? bmpMaxDelta(cv.toBmp(), readFileSync(file)) : Infinity
      // One rounding step of slack per channel, so another Node build cannot fail it.
      expect(delta, `${rel} differs from the generator: run node scripts/gen-installer-art.mjs`).toBeLessThanOrEqual(1)
    }
  })

  it('the header bitmap and the folder-page emblem are drawn on the light grounds they sit on', () => {
    // Every page keeps the stock light dialog. The header band is white, and
    // the emblem's SS_CENTERIMAGE strip takes the bitmap's top-left pixel, so
    // a dark corner shows as a dark tile on the header, or a dark band across
    // the folder page. The sidebar keeps the dark brand ground, as a panel.
    const corners = (file: string) => {
      const b = readFileSync(join(ROOT, file))
      const w = b.readInt32LE(18)
      const h = b.readInt32LE(22)
      const stride = Math.ceil((w * 3) / 4) * 4
      const px = (x: number, y: number) => {
        const o = 54 + (h - 1 - y) * stride + x * 3 // bottom-up rows, BGR
        return [b[o + 2], b[o + 1], b[o]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
      }
      return [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)]
    }
    expect(corners('build/installerHeader.bmp'), 'the header band is white').toEqual(Array(4).fill('FFFFFF'))
    const emblems = (artManifest() as { file: string }[]).map((a) => a.file).filter((f) => /installer-art\/emblem(-\d+)?\.bmp$/.test(f))
    expect(emblems).toHaveLength(ANIM_STEPS)
    for (const f of emblems) expect(corners(f), `${f}: the dialog face colour`).toEqual(Array(4).fill('F0F0F0'))
    expect(corners('build/installerSidebar.bmp')[0], 'the sidebar keeps its dark ground').not.toBe('FFFFFF')
  })

  it('every File the installer embeds exists under build/ as a valid BMP, and the frame set is complete', () => {
    const src = readNsh()
    const sources = [...src.matchAll(/^\s*File\s+"\/oname=\$PLUGINSDIR\\([^"]+)"\s+"([^"]+)"/gm)].map((m) => ({ oname: m[1], src: m[2] }))
    expect(sources.length).toBeGreaterThan(0)
    const manifest = new Map((artManifest() as { file: string; width: number; height: number }[]).map((a) => [a.file, a]))
    for (const s of sources) {
      const rel = s.src.replace('${CCC_ART_DIR}', 'build/installer-art').replace('${BUILD_RESOURCES_DIR}', 'build').replace(/\\/g, '/')
      expect(rel, `${s.src} must resolve under build/`).toMatch(/^build\/[\w/-]+\.bmp$/)
      const info = inspectBmp(join(ROOT, rel))
      expect(info.problems, rel).toEqual([])
      const a = manifest.get(rel)
      expect(a, `${rel} is embedded but the generator does not own it`).toBeDefined()
      expect([info.width, info.height], rel).toEqual([a!.width, a!.height])
    }
    // The animation steps agree between the script and the installer, and
    // every intermediate frame of both sequences is embedded under the name
    // CccAnimShowFrame builds ($PLUGINSDIR\<prefix><n>.bmp).
    const steps = src.match(/!define CCC_ANIM_STEPS (\d+)/)
    expect(Number(steps?.[1])).toBe(ANIM_STEPS)
    expect(ANIM_STEPS).toBeGreaterThanOrEqual(6)
    expect(ANIM_STEPS).toBeLessThanOrEqual(10)
    const onames = new Set(sources.map((s) => s.oname))
    for (let k = 1; k < ANIM_STEPS; k++) {
      expect(onames.has(`ccc-side-${k}.bmp`), `sidebar frame ${k}`).toBe(true)
      expect(onames.has(`ccc-emblem-${k}.bmp`), `emblem frame ${k}`).toBe(true)
    }
    expect(onames.has('ccc-emblem.bmp')).toBe(true)
    expect(onames.has('ccc-splash.bmp')).toBe(true)
    expect(src).toMatch(/StrCpy \$cccAnimPrefix "ccc-side-"/)
    expect(src).toMatch(/StrCpy \$cccAnimPrefix "ccc-emblem-"/)
    expect(src).toMatch(/StrCpy \$cccAnimFinal "\$PLUGINSDIR\\modern-wizard\.bmp"/)
    expect(src).toMatch(/StrCpy \$cccAnimFinal "\$PLUGINSDIR\\ccc-emblem\.bmp"/)
  })
})

describe('installer branding: page order and interface settings', () => {
  it('the new Welcome page is the FIRST page, ahead of the two folder pages', () => {
    const pages = pageLines(analyse(readNsh()))
    expect(pages[0]?.code).toBe('!insertmacro MUI_PAGE_WELCOME')
    expect(pages[0]?.passes).toEqual(['inst'])
    const data = pages.findIndex((l) => /^Page custom DataDirPage\b/.test(l.code))
    const res = pages.findIndex((l) => /^Page custom ResourcesDirPage\b/.test(l.code))
    expect(data).toBe(1)
    expect(res).toBe(2)
    // customWelcomePage would land AFTER the folder pages (assistedInstaller.nsh).
    expect(readNsh()).not.toMatch(/^!macro customWelcomePage\b/m)
  })

  it('the GUIINIT and Welcome hook defines all precede MUI_PAGE_WELCOME', () => {
    // Modern UI reads interface settings when the first page macro inserts
    // MUI_INTERFACE; a define after that point is silently ignored.
    const lines = analyse(readNsh())
    const at = (re: RegExp) => fileScope(lines).find((l) => re.test(l.code))
    const welcome = at(/^!insertmacro MUI_PAGE_WELCOME$/)!
    expect(welcome).toBeDefined()
    for (const re of [
      /^!define MUI_CUSTOMFUNCTION_GUIINIT\b/,
      /^!define MUI_WELCOMEPAGE_TITLE\b/,
      /^!define MUI_WELCOMEPAGE_TEXT\b/,
      /^!define MUI_PAGE_CUSTOMFUNCTION_PRE\b/,
      /^!define MUI_PAGE_CUSTOMFUNCTION_SHOW\b/,
      /^!define MUI_PAGE_CUSTOMFUNCTION_DESTROYED\b/,
    ]) {
      const d = at(re)
      expect(d, `${re} is not defined at file scope`).toBeDefined()
      expect(d!.n, `${re} must come before MUI_PAGE_WELCOME (line ${welcome.n})`).toBeLessThan(welcome.n)
    }
    // The GUIINIT hook and its Function are installer-pass only.
    expect(at(/^!define MUI_CUSTOMFUNCTION_GUIINIT\b/)!.passes).toEqual(['inst'])
    expect(at(/^!define MUI_CUSTOMFUNCTION_GUIINIT\b/)!.code).toBe('!define MUI_CUSTOMFUNCTION_GUIINIT CccBrandGuiInit')
  })

  it('every page keeps Windows\' stock light dialog: no colour define, no classic controls, no SetCtlColors', () => {
    // Modern UI colours only the header and the Welcome and Finish pages, and
    // NSIS cannot recolour the button strip or a Browse button without a skin
    // plugin, so a dark theme left stock light parts beside dark ones. The
    // brand is in the header bitmap and the sidebar art only, in both passes.
    // Any Modern UI colour define (MUI_BGCOLOR, MUI_TEXTCOLOR, MUI_*_COLOR,
    // MUI_*_COLORS, MUI_*_BGCOLOR), with or without a /ifndef or /redef
    // switch, classic controls, a CCC_BRAND_* colour, or SetCtlColors.
    const ownColour = (code: string) =>
      /^!define\s+(?:\/\w+\s+)*(?:MUI_\w*COLORS?\b|MUI_FORCECLASSICCONTROLS\b|CCC_BRAND_\w+)/.test(code) ||
      /^SetCtlColors\b/i.test(code)
    // The detector catches every line this file used to set: the 11 distinct
    // lines below are all 13 that the stock-dialog change removed (each folder
    // page had the same two SetCtlColors $0 lines). And it catches the other
    // ways to set a colour, which this file never used.
    for (const old of [
      '!define CCC_BRAND_BG "0B0E15"',
      '!define CCC_BRAND_TEXT "F4F7FA"',
      '!define CCC_BRAND_FIELD "161B26"',
      '!define MUI_BGCOLOR "${CCC_BRAND_BG}"',
      '!define MUI_TEXTCOLOR "${CCC_BRAND_TEXT}"',
      '!define MUI_FORCECLASSICCONTROLS',
      'SetCtlColors $cccAnimCtl "" "${CCC_BRAND_BG}"',
      'SetCtlColors $0 "" "${CCC_BRAND_BG}"',
      'SetCtlColors $0 "${CCC_BRAND_TEXT}" "${CCC_BRAND_BG}"',
      'SetCtlColors $DataDir "${CCC_BRAND_TEXT}" "${CCC_BRAND_FIELD}"',
      'SetCtlColors $ResourcesDir "${CCC_BRAND_TEXT}" "${CCC_BRAND_FIELD}"',
      '!define MUI_INSTFILESPAGE_COLORS "F4F7FA 0B0E15"',
      '!define MUI_LICENSEPAGE_BGCOLOR /grey',
      '!define MUI_FINISHPAGE_LINK_COLOR 000080',
      '!define /ifndef MUI_BGCOLOR 0B0E15',
      '!define /redef MUI_TEXTCOLOR F4F7FA',
    ]) {
      expect(ownColour(old), old).toBe(true)
    }
    for (const fine of ['!define MUI_WELCOMEPAGE_TITLE "x"', '!define MUI_CUSTOMFUNCTION_GUIINIT CccBrandGuiInit', '; SetCtlColors in a comment', '']) {
      expect(ownColour(fine), fine).toBe(false)
    }
    const found = analyse(readNsh()).filter((l) => ownColour(l.code)).map((l) => `line ${l.n}: ${l.code}`)
    expect(found).toEqual([])
  })

  it('in the elevated inner instance, the first page shown has no live Back button', () => {
    // NSIS gives every page after the first a live Back button when it
    // compiles. The inner instance aborts the Welcome page (CccWelcomePre), so
    // the first page it shows is the second, and Back from there re-enters the
    // aborted Welcome page, skips on backwards off the front of the wizard and
    // ends Setup with nothing installed. That exit bypasses .onUserAbort, so a
    // suspended uninstall record is never restored. So the page after Welcome
    // hides and disables Back in the inner instance, before nsDialogs::Show.
    // The inner-instance answer is $cccIsInnerInstance, recorded by preInit
    // (see 'installer branding: plugin calls' below).
    const lines = analyse(readNsh())
    // An update the app started (--ccc-update) skips it too: the page
    // that says what Setup will do is for a person who ran it.
    expect(functionBody(lines, 'CccWelcomePre').map((l) => l.code)).toEqual(['${If} $cccIsInnerInstance == 1', '${OrIf} $cccIsUpdated == 1', 'Abort', '${EndIf}'])
    const pages = pageLines(lines)
    expect(pages[0]?.code).toBe('!insertmacro MUI_PAGE_WELCOME')
    const creator = pages[1]?.code.match(/^Page custom (\w+)\b/)?.[1]
    expect(creator, 'the page after Welcome is a custom page').toBe('DataDirPage')
    const body = functionBody(lines, creator!)
    const codes = body.map((l) => l.code)
    const at = codes.indexOf('${If} $cccIsInnerInstance == 1')
    expect(at, `${creator} has no inner-instance branch`).toBeGreaterThanOrEqual(0)
    const block = body.slice(at, at + 5)
    const reg = block[1]?.code.match(/^GetDlgItem (\$\w+) \$HWNDPARENT 3$/)?.[1]
    expect(reg, 'GetDlgItem <reg> $HWNDPARENT 3 (the Back button) opens the branch').toBeDefined()
    expect(block[0].code).toBe('${If} $cccIsInnerInstance == 1')
    expect(block.slice(2, 4).map((l) => l.code).sort()).toEqual([`EnableWindow ${reg} 0`, `ShowWindow ${reg} \${SW_HIDE}`])
    expect(block[4].code).toBe('${EndIf}')
    // Installer pass only ($cccIsInnerInstance is declared in that pass only),
    // and in force before the page runs.
    for (const l of block) expect(l.passes, `line ${l.n}`).toEqual(['inst'])
    expect(at).toBeLessThan(codes.indexOf('nsDialogs::Show'))
    expect(codes.indexOf('nsDialogs::Create 1018')).toBeLessThan(at)
  })

  it('both folder pages carry a title and subtitle in the header band', () => {
    const lines = analyse(readNsh())
    const data = functionBody(lines, 'DataDirPage').map((l) => l.code).join('\n')
    const res = functionBody(lines, 'ResourcesDirPage').map((l) => l.code).join('\n')
    expect(data).toMatch(/^!insertmacro MUI_HEADER_TEXT "Data folder" "[^"]+"$/m)
    expect(res).toMatch(/^!insertmacro MUI_HEADER_TEXT "Resources folder" "[^"]+"$/m)
    // Stock bodies: the dialog, its label and the path field keep the system
    // colours (see the stock light dialog test above).
    for (const body of [data, res]) expect(body).not.toMatch(/SetCtlColors/i)
  })

  it('the folder-page emblem is a centred bitmap in a strip it fits', () => {
    // A way the emblem breaks that only a screen capture would show: without
    // SS_CENTERIMAGE the bitmap is drawn at the strip's top-left. Its STATIC
    // control keeps the page's own system colour around it.
    const lines = analyse(readNsh())
    const body = functionBody(lines, 'CccFolderArt').map((l) => l.code)
    const at = body.findIndex((c) => /^nsDialogs::CreateControl\s+STATIC\s/.test(c))
    expect(at, 'CccFolderArt creates a STATIC control').toBeGreaterThanOrEqual(0)
    // nsDialogs::CreateControl class style exstyle x y width height text
    const m = body[at].match(/^nsDialogs::CreateControl\s+STATIC\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+""$/)
    expect(m, body[at]).not.toBeNull()
    const [, style, , x, y, w, h] = m!
    expect(style.split('|').sort()).toEqual(['${DEFAULT_STYLES}', '${SS_BITMAP}', '${SS_CENTERIMAGE}'])
    expect(body[at + 1]).toBe('Pop $cccAnimCtl')
    expect(body.indexOf('Call CccAnimStart')).toBeGreaterThan(at + 1)
    expect(body.some((c) => /^SetCtlColors\b/i.test(c)), 'no colours of its own').toBe(false)

    // The strip: full width, from y to the bottom of the page.
    const pct = (s: string) => {
      const p = s.match(/^(\d+)%$/)
      expect(p, `${s} is a percentage`).not.toBeNull()
      return Number(p![1])
    }
    expect([x, w]).toEqual(['0', '100%'])
    expect(pct(y) + pct(h)).toBe(100)

    // Modern UI's page area is 300 x 140 dialog units. At 96 DPI the wizard's
    // MS Shell Dlg 8 pt gives 13 px per 8 vertical units, and at least 5 px per
    // 4 horizontal units. The bitmap is not scaled (SS_CENTERIMAGE), so it must
    // fit the strip at 100%; at 150% the strip only grows.
    const PAGE_W_DU = 300
    const PAGE_H_DU = 140
    const stripPx = (PAGE_H_DU * (13 / 8) * pct(h)) / 100
    const pageWPx = PAGE_W_DU * (5 / 4)
    const emblem = artManifest().find((a) => a.file === 'build/installer-art/emblem.bmp')
    expect(emblem).toBeDefined()
    expect(emblem!.height, `emblem ${emblem!.height} px in a ${stripPx.toFixed(1)} px strip`).toBeLessThanOrEqual(Math.floor(stripPx))
    expect(emblem!.width).toBeLessThanOrEqual(Math.floor(pageWPx))

    // Nothing on either folder page reaches down into the strip.
    const toDu = (v: string) => {
      if (v === '0') return 0
      const u = v.match(/^(\d+)u$/)
      if (u) return Number(u[1])
      return (pct(v) * PAGE_H_DU) / 100
    }
    for (const page of ['DataDirPage', 'ResourcesDirPage']) {
      const controls = functionBody(lines, page)
        .map((l) => l.code.match(/^\$\{NSD_Create\w+\}\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s/))
        .filter((c): c is RegExpMatchArray => c !== null)
      expect(controls.length, `${page} controls`).toBeGreaterThan(0)
      for (const c of controls) {
        expect(toDu(c[2]) + toDu(c[4]), `${page}: ${c[0]}`).toBeLessThanOrEqual((pct(y) * PAGE_H_DU) / 100)
      }
    }
  })

  it('the uninstaller has its own Welcome page, then the Your data page, through electron-builder\'s customUnWelcomePage hook', () => {
    const body = macroBody(readNsh(), 'customUnWelcomePage')
    expect(body).toMatch(/!define MUI_WELCOMEPAGE_TITLE "Uninstall AI Code Conductor"/)
    expect(body).toMatch(/!define MUI_WELCOMEPAGE_TEXT "[^"]+"/)
    expect(body).toMatch(/!insertmacro MUI_UNPAGE_WELCOME\b/)
    // The Your data page follows the Welcome page, and
    // the CONFIG question it replaces is gone from customUnInstall. The
    // Welcome page has a pre function, so the elevated copy can skip it.
    expect(bodyCode(analyse(readNsh()), 'customUnWelcomePage').slice(-3)).toEqual([
      '!define MUI_PAGE_CUSTOMFUNCTION_PRE un.CccUnWelcomePre',
      '!insertmacro MUI_UNPAGE_WELCOME',
      'UninstPage custom un.CccDataPage un.CccDataPageLeave',
    ])
    const un = macroBody(readNsh(), 'customUnInstall')
    expect(un).not.toMatch(/MessageBox/)
    expect(un).not.toMatch(/CONFIG/)
  })
})

describe('installer branding: -WX in both compile passes', () => {
  it('every file-scope Function is referenced in every pass that compiles it, and never called where it is not defined', () => {
    // makensis -WX: "install function X not referenced - zeroing code out" is
    // a warning, so a Function one pass compiles but never calls fails that
    // pass's build. Self-references (a timer killing itself) do not count.
    const lines = analyse(readNsh())
    // customUnWelcomePage is a hook electron-builder inserts at file scope,
    // in the uninstaller pass only (assistedInstaller.nsh), so the page lines
    // in it reference their Functions there.
    const hookPages = lines
      .filter((l) => l.macro === 'customUnWelcomePage' && l.code !== '' && !/^!macro(end)?\b/.test(l.code))
      .map((l) => ({ ...l, passes: ['un'] as Pass[] }))
    const scope = [...fileScope(lines), ...hookPages]
    const defs = functionDefs(lines)
    expect(defs.map((d) => d.name)).toEqual(expect.arrayContaining([
      'CccBrandGuiInit', 'CccWelcomePre', 'CccWelcomeShow', 'CccFolderArt',
      'CccAnimStart', 'CccAnimTick', 'CccAnimShowFrame', 'CccAnimStop', 'DataDirPage', 'ResourcesDirPage',
      'un.CccUnWelcomePre', 'un.CccDataPage', 'un.CccDataPageLeave',
    ]))
    const unreferenced: string[] = []
    for (const d of defs) {
      const re = new RegExp(`(?<![\\w.])${esc(d.name)}(?![\\w.])`)
      const refs = scope.filter((l) => l.n !== d.n && l.fn !== d.name && re.test(l.code))
      for (const p of d.passes) {
        if (!refs.some((r) => r.passes.includes(p))) unreferenced.push(`${d.name} (${p} pass)`)
      }
    }
    expect(unreferenced).toEqual([])
    // The other direction: a Call / timer / hook naming a Ccc* function only
    // in passes that define it. customHeader's Functions count as defined:
    // electron-builder inserts that macro at file scope (installer.nsi), so the
    // passes its own !ifndef gives them are the passes they exist in.
    const defined = new Map(defs.map((d) => [d.name, d.passes]))
    for (const l of lines.filter((x) => x.macro === 'customHeader')) {
      const m = l.code.match(/^Function\s+"?([^\s"]+)"?/)
      if (m) defined.set(m[1], l.passes)
    }
    const dangling: string[] = []
    for (const l of scope) {
      for (const m of l.code.matchAll(/(?:Call|NSD_CreateTimer\}|NSD_KillTimer\}|GetFunctionAddress\s+\S+|CUSTOMFUNCTION_\w+)\s+"?(Ccc\w+)/g)) {
        const where = defined.get(m[1])
        for (const p of l.passes) if (!where?.includes(p)) dangling.push(`line ${l.n}: ${m[1]} in the ${p} pass`)
      }
    }
    expect(dangling).toEqual([])
  })

  it('every file-scope Var is used in every pass that declares it, and ccc vars only where declared', () => {
    // "Variable X not referenced or never set, wasting memory!" is a warning too.
    const lines = analyse(readNsh())
    const scope = fileScope(lines)
    const vars = varDefs(lines)
    expect(vars.map((v) => v.name)).toEqual(expect.arrayContaining(['cccAnimCtl', 'cccAnimFrame', 'cccAnimBitmap', 'DataDir', 'ResourcesDir']))
    const unused: string[] = []
    for (const v of vars) {
      const re = new RegExp(`\\$${esc(v.name)}(?![\\w.])`)
      for (const p of v.passes) if (!scope.some((l) => l.n !== v.n && l.passes.includes(p) && re.test(l.code))) unused.push(`${v.name} (${p} pass)`)
    }
    expect(unused).toEqual([])
    const declared = new Map(vars.map((v) => [v.name, v.passes]))
    const undeclared: string[] = []
    for (const l of scope) {
      for (const m of l.code.matchAll(/\$(ccc\w+)/g)) {
        const where = declared.get(m[1])
        for (const p of l.passes) if (!where?.includes(p)) undeclared.push(`line ${l.n}: $${m[1]} in the ${p} pass`)
      }
    }
    expect(undeclared).toEqual([])
  })

  it('no variable is glued to a following ".": "$var.bmp" depends on makensis guessing where the name ends', () => {
    const lines = fileScope(analyse(readNsh()))
    const glued = lines.filter((l) => /\$ccc\w+\./.test(l.code)).map((l) => `line ${l.n}: ${l.code}`)
    expect(glued).toEqual([])
  })

  it('the makensis probe\'s lifted macros carry none of the branding', () => {
    // installer-nsis-behaviour.test.ts compiles customHeader, customInit and
    // customInstall verbatim; branding there would change what it proves.
    const src = readNsh()
    for (const name of ['customHeader', 'customInit', 'customInstall']) {
      expect(macroBody(src, name), name).not.toMatch(/advsplash|MUI_|CccAnim|CccBrand|CccWelcome|CccFolder|installer-art/i)
    }
  })
})

describe('installer branding: plugin calls compile only after electron-builder adds their folder', () => {
  it('nothing compiled at file scope calls a plugin from electron-builder\'s own bundle (UAC, StdUtils and the rest)', () => {
    // The VM build of the beta.3 candidate failed the installer pass, 2 runs
    // of 2: "Plugin not found, cannot call UAC::_" at the splash guard in
    // CccBrandGuiInit. A file-scope Function is compiled when electron-builder
    // includes this file, and the !addplugindir for UAC.dll and StdUtils.dll
    // comes from a task racing that include. A hook macro (preInit,
    // customInit and the rest) is compiled where installer.nsi inserts it,
    // after the whole generated header, so the hook macros are exempt. A
    // helper macro this file defines counts where it is inserted: inserted
    // from a file-scope Function, it compiles at file scope.
    const found = lateCalls(analyse(readNsh())).map(
      (l) => `line ${l.n} (${l.fn ?? 'outside a Function'}): ${l.code}${l.via.length ? ` via ${l.via.join(' > ')}` : ''}`,
    )
    expect(found).toEqual([])
  })

  it('a helper macro counts where it is inserted: from a file-scope Function its call compiles at file scope', () => {
    // ReadUserPath is the live case: CccBrandGuiInit inserts it at file scope,
    // customInstall inserts it late. A plugin call added to its body would
    // bring the race back through the Function.
    const sample = [
      '!macro Helper OUT',
      '  ${If} ${UAC_IsInnerInstance}',
      '    StrCpy ${OUT} 1',
      '  ${EndIf}',
      '!macroend',
      '!macro Outer',
      '  ReadRegStr $R0 HKCU "Software\\X" "Y"',
      '  !insertmacro Helper $R1',
      '!macroend',
      '!macro Plain OUT',
      '  ReadRegStr ${OUT} HKCU "Software\\X" "Y"',
      '!macroend',
      '!macro LoopA',
      '  !insertmacro LoopB',
      '!macroend',
      '!macro LoopB',
      '  !insertmacro LoopA',
      '!macroend',
      '!macro _CccTest _a _b _t _f',
      '  StdUtils::TestParameter /NOUNLOAD "updated"',
      '!macroend',
      '!define CccTest `"" CccTest ""`',
      '!define CccWrapHelper "!insertmacro Helper $R2"',
      '!macro Hook',
      '  !insertmacro Helper $R3',
      '  !insertmacro Outer',
      '  ${CccWrapHelper}',
      '!macroend',
      'Function F',
      '  !insertmacro Helper $R0',
      '  !insertmacro "Helper" $R0',
      '  !insertmacro Outer',
      '  !insertmacro Plain $R0',
      '  !insertmacro LoopA',
      '  !insertmacro MUI_HEADER_TEXT "a" "b"',
      '  ${If} ${CccTest}',
      '  ${CccWrapHelper}',
      '  ; !insertmacro Helper $R0 in a comment',
      'FunctionEnd',
    ]
    expect(lateCalls(analyse(sample.join('\n'))).map((l) => `${l.code} via ${l.via.join(' > ')}`)).toEqual([
      '!insertmacro Helper $R0 via Helper > ${If} ${UAC_IsInnerInstance}',
      '!insertmacro "Helper" $R0 via Helper > ${If} ${UAC_IsInnerInstance}',
      '!insertmacro Outer via Outer > Helper > ${If} ${UAC_IsInnerInstance}',
      '${If} ${CccTest} via _CccTest > StdUtils::TestParameter /NOUNLOAD "updated"',
      '${CccWrapHelper} via Helper > ${If} ${UAC_IsInnerInstance}',
    ])
  })

  it('the file-scope check knows every spelling of such a call, and leaves comments and macro bodies alone', () => {
    const sample = [
      'Function F',
      '  ${If} ${UAC_IsInnerInstance}',
      '  ${AndIfNot} ${UAC_IsAdmin}',
      '  ${OrIfNot} ${isUpdated}',
      '  ${If} ${isForceRun}',
      '  UAC::_ 3',
      '  uac::_ 2',
      '  !insertmacro UAC_RunElevated',
      '  ${StdUtils.TestParameter} $R9 "updated"',
      '  StdUtils::TestParameter /NOUNLOAD "updated"',
      '  !insertmacro _StdU_TestParameter $R9 "updated"',
      '  nsProcess::_FindProcess "x.exe"',
      '  nsis7z::Extract "x.7z"',
      '  ; ${UAC_IsInnerInstance} in a comment',
      '  System::Call "kernel32::GetTickCount() i .r0"',
      '  nsDialogs::Create 1018',
      '  advsplash::show 1000 350 250 -1 "x"',
      '  ${If} $cccIsInnerInstance == 1',
      '  ${If} ${IsWin10}',
      'FunctionEnd',
      '!macro M',
      '  ${If} ${UAC_IsInnerInstance}',
      '  StdUtils::TestParameter /NOUNLOAD "updated"',
      '!macroend',
    ]
    expect(lateCalls(analyse(sample.join('\n'))).map((l) => l.code)).toEqual([
      '${If} ${UAC_IsInnerInstance}',
      '${AndIfNot} ${UAC_IsAdmin}',
      '${OrIfNot} ${isUpdated}',
      '${If} ${isForceRun}',
      'UAC::_ 3',
      'uac::_ 2',
      '!insertmacro UAC_RunElevated',
      '${StdUtils.TestParameter} $R9 "updated"',
      'StdUtils::TestParameter /NOUNLOAD "updated"',
      '!insertmacro _StdU_TestParameter $R9 "updated"',
      'nsProcess::_FindProcess "x.exe"',
      'nsis7z::Extract "x.7z"',
    ])
  })

  it('preInit asks both questions once, in the installer pass, and only the three page functions read the answers', () => {
    const lines = analyse(readNsh())
    // Unconditional, in this order, in the installer pass only (the variables
    // do not exist in the uninstaller pass). $R9 is saved because
    // ${isUpdated} writes it.
    const body = lines.filter((l) => l.macro === 'preInit' && l.code !== '' && !/^!(macro|macroend|ifndef|endif)\b/.test(l.code))
    expect(body.map((l) => l.code)).toEqual([
      'Push $R9',
      'StrCpy $cccIsInnerInstance 0',
      '${If} ${UAC_IsInnerInstance}',
      'StrCpy $cccIsInnerInstance 1',
      '${EndIf}',
      'StrCpy $cccIsUpdated 0',
      '${If} ${isUpdated}',
      'StrCpy $cccIsUpdated 1',
      '${EndIf}',
      // The app's own flag: the one an update the app starts passes (installer-arguments.ts), which no electron-builder code reads.
      '${StdUtils.TestParameter} $R9 "ccc-update"',
      '${If} $R9 == "true"',
      'StrCpy $cccIsUpdated 1',
      '${EndIf}',
      'Pop $R9',
    ])
    for (const l of body) expect(l.passes, `line ${l.n}`).toEqual(['inst'])

    // Declared at file scope, installer pass only, ahead of every reader.
    const vars = varDefs(lines)
    const readers = (name: string) => fileScope(lines).filter((l) => new RegExp(`\\$${name}(?![\\w.])`).test(l.code))
    for (const name of ['cccIsInnerInstance', 'cccIsUpdated']) {
      const v = vars.find((x) => x.name === name)
      expect(v, `Var ${name}`).toBeDefined()
      expect(v!.passes, name).toEqual(['inst'])
      for (const r of readers(name)) expect(r.n, `line ${r.n} reads $${name} before it is declared`).toBeGreaterThan(v!.n)
    }
    // The splash guard, the Welcome page skip and the Data folder page's Back button.
    expect(readers('cccIsInnerInstance').map((l) => l.fn)).toEqual(['CccBrandGuiInit', 'CccWelcomePre', 'DataDirPage'])
    // (and, since the app's update skips what it has no need of, the Welcome page and the two folder pages)
    expect(readers('cccIsUpdated').map((l) => l.fn)).toEqual(['CccBrandGuiInit', 'CccWelcomePre', 'DataDirPage', 'ResourcesDirPage'])

    // preInit is the only writer, so nothing changes an answer after .onInit.
    const writers = lines.filter((l) => /^[A-Za-z]\w*\s+\$cccIs(?:InnerInstance|Updated)\b/.test(l.code))
    expect(writers.length).toBe(5)
    for (const w of writers) expect(w.macro, `line ${w.n}: ${w.code}`).toBe('preInit')

    // The readers run only from Modern UI's .onGUIInit hook and the page list,
    // both after .onInit has returned: no Call or other reference anywhere.
    const refs = (fn: string) => lines
      .filter((l) => l.code !== '' && l.fn !== fn && !/^Function\b/.test(l.code) && new RegExp(`(?<![\\w.])${fn}(?![\\w.])`).test(l.code))
      .map((l) => l.code)
    expect(refs('CccBrandGuiInit')).toEqual(['!define MUI_CUSTOMFUNCTION_GUIINIT CccBrandGuiInit'])
    expect(refs('CccWelcomePre')).toEqual(['!define MUI_PAGE_CUSTOMFUNCTION_PRE CccWelcomePre'])
    expect(refs('DataDirPage')).toEqual(['Page custom DataDirPage DataDirPageLeave'])
    expect(refs('ResourcesDirPage')).toEqual(['Page custom ResourcesDirPage ResourcesDirPageLeave'])
  })

  it('electron-builder inserts preInit first in .onInit, ahead of anything that can quit or show a page', () => {
    // The order the fix relies on, read from the pinned electron-builder. The
    // template body (installer.nsi) follows the generated header, where every
    // !addplugindir is, so a macro inserted here always finds its plugins.
    const nsi = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'installer.nsi'), 'utf-8').replace(/\r\n/g, '\n')
    const onInit = nsi.match(/^Function \.onInit\n([\s\S]*?)^FunctionEnd/m)?.[1]
    expect(onInit, 'Function .onInit in installer.nsi').toBeDefined()
    const code = onInit!.split('\n').map((l) => stripComment(l).trim()).filter((l) => l !== '')
    const at = code.indexOf('!insertmacro preInit')
    expect(at, '!insertmacro preInit in .onInit').toBeGreaterThan(0)
    expect(code[at - 1]).toBe('!ifmacrodef preInit')
    // Only plain statements ahead of it: nothing that can quit or open a page.
    expect(code.slice(0, at - 1)).toEqual(['Call setInstallSectionSpaceRequired', 'SetOutPath $INSTDIR', '${LogSet} on'])
    for (const later of ['!ifdef BUILD_UNINSTALLER', '!insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE', '!insertmacro initMultiUser', '!insertmacro customInit']) {
      expect(code.indexOf(later), later).toBeGreaterThan(at)
    }
  })

  it('electron-builder puts the generated header, with its plugin folders, ahead of installer.nsi in both passes', () => {
    // The other half of that order, read from the pinned electron-builder:
    // the header that adds every plugin folder (!addplugindir) is prepended to
    // the template body, in the installer pass and the uninstaller pass. If a
    // later electron-builder put template content first, preInit would no
    // longer be sure to find its plugins, and this fails.
    const js = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js'), 'utf-8').replace(/\r\n/g, '\n')
    const runs = [...js.matchAll(/await this\.executeMakensis\(([^\n]*)/g)].map((m) => m[1])
    expect(runs.length, 'two makensis runs: the uninstaller pass and the installer pass').toBe(2)
    for (const args of runs) expect(args).toMatch(/^defines, commands, sharedHeader \+ \(await this\.computeFinalScript\(/)
    expect(js).toContain('const sharedHeader = await this.computeCommonInstallerScriptHeader();')
    expect(js).toContain('this.computeScriptAndSignUninstaller(definesUninstaller, commandsUninstaller, installerPath, sharedHeader, archs)')
    const header = js.match(/\n {4}async computeCommonInstallerScriptHeader\(\) \{\n([\s\S]*?)\n {4}\}\n/)?.[1]
    expect(header, 'computeCommonInstallerScriptHeader in NsisTarget.js').toBeDefined()
    expect(header).toContain('scriptGenerator.addPluginDir(')
    expect(header!.trimEnd()).toMatch(/return scriptGenerator\.build\(\);$/)
  })
})

describe('installer branding: motion and splash stay where they belong', () => {
  it('the timer starts only from the Welcome page and the two folder pages, never the Installing page', () => {
    const src = readNsh()
    const lines = analyse(src)
    expect(src.match(/\$\{NSD_CreateTimer\}/g)).toHaveLength(1)
    expect(functionBody(lines, 'CccAnimStart').some((l) => /^\$\{NSD_CreateTimer\} CccAnimTick\b/.test(l.code))).toBe(true)
    const starters = fileScope(lines).filter((l) => /^Call CccAnimStart$/.test(l.code)).map((l) => l.fn).sort()
    expect(starters).toEqual(['CccFolderArt', 'CccWelcomeShow'])
    const folder = fileScope(lines).filter((l) => /^Call CccFolderArt$/.test(l.code)).map((l) => l.fn).sort()
    expect(folder).toEqual(['DataDirPage', 'ResourcesDirPage'])
    // Every page that starts the timer stops it once nsDialogs::Show returns.
    for (const page of ['DataDirPage', 'ResourcesDirPage']) {
      const body = functionBody(lines, page).map((l) => l.code)
      expect(body.indexOf('Call CccAnimStop'), page).toBeGreaterThan(body.indexOf('nsDialogs::Show'))
    }
    expect(src).toMatch(/!define MUI_PAGE_CUSTOMFUNCTION_DESTROYED CccAnimStop/)
    // No hook into the Installing page or the page after the directory page.
    expect(src).not.toMatch(/^!macro customPageAfterChangeDir\b/m)
    expect(src.match(/!define MUI_PAGE_CUSTOMFUNCTION_SHOW\b/g)).toHaveLength(1)
    expect(src).not.toMatch(/EmbedHTML|AnimGif|NewAdvSplash|nsisSlideshow/i)
  })

  it('the animation settles on the static frame: the last step shows $cccAnimFinal and the timer dies there', () => {
    // Steps 1..CCC_ANIM_STEPS-1 load $PLUGINSDIR\<prefix><n>.bmp; step
    // CCC_ANIM_STEPS loads the settled image. With ">" in place of ">=", the
    // last step would ask for a frame file that does not exist (a blank panel
    // for good, since the tick kills the timer at that same step).
    const lines = analyse(readNsh())
    const body = (name: string) => functionBody(lines, name).map((l) => l.code)
    expect(body('CccAnimStart').slice(0, 2)).toEqual(['StrCpy $cccAnimExt ".bmp"', 'StrCpy $cccAnimFrame 1'])
    expect(body('CccAnimTick')).toEqual([
      'IntOp $cccAnimFrame $cccAnimFrame + 1',
      '${If} $cccAnimFrame >= ${CCC_ANIM_STEPS}',
      '${NSD_KillTimer} CccAnimTick',
      '${EndIf}',
      'Call CccAnimShowFrame',
    ])
    expect(body('CccAnimShowFrame').slice(0, 5)).toEqual([
      '${If} $cccAnimFrame >= ${CCC_ANIM_STEPS}',
      'StrCpy $cccAnimPath "$cccAnimFinal"',
      '${Else}',
      'StrCpy $cccAnimPath "$PLUGINSDIR\\$cccAnimPrefix$cccAnimFrame$cccAnimExt"',
      '${EndIf}',
    ])
  })

  it('the splash runs from .onGUIInit only, and only on a fresh install outside the elevated instance', () => {
    // .onGUIInit never runs under /S; the in-app updater passes no arguments,
    // so an update is recognised by the data folder or the installed exe.
    const src = readNsh()
    const lines = analyse(src)
    const fileLines = fileScope(lines)
    const splash = fileLines.filter((l) => /^advsplash::show\b/i.test(l.code))
    expect(splash).toHaveLength(1)
    expect(splash[0].fn).toBe('CccBrandGuiInit')
    expect(splash[0].code).toBe('advsplash::show 1000 350 250 -1 "$PLUGINSDIR\\ccc-splash"')
    const body = functionBody(lines, 'CccBrandGuiInit').map((l) => l.code)
    const at = (s: string) => body.findIndex((c) => c === s)
    const show = at('advsplash::show 1000 350 250 -1 "$PLUGINSDIR\\ccc-splash"')
    // The first two answers are recorded by preInit (see 'installer branding:
    // plugin calls' above).
    const guards = [
      '${IfNot} $cccIsInnerInstance == 1',
      '${AndIfNot} $cccIsUpdated == 1',
      '${AndIfNot} ${FileExists} "$INSTDIR\\${PRODUCT_FILENAME}.exe"',
      '!insertmacro ReadUserPath "DataDirectory" $R0',
      '${If} $R0 == ""',
    ]
    let prev = -1
    for (const g of guards) {
      const i = at(g)
      expect(i, `missing guard: ${g}`).toBeGreaterThan(prev)
      prev = i
    }
    expect(show).toBeGreaterThan(prev)
    // Nothing between the guards and the call closes them early.
    // (ReadUserPath's own If/EndIf live in its macro body, not on these lines.)
    expect(body.slice(at(guards[0]), show).filter((c) => /^\$\{EndIf\}$/.test(c))).toHaveLength(0)
    // Not from .onInit's hooks either.
    for (const name of ['preInit', 'customInit']) {
      if (new RegExp(`^!macro ${name}\\b`, 'm').test(src)) expect(macroBody(src, name), name).not.toMatch(/advsplash/i)
    }
    // The Welcome page is skipped in the elevated inner instance, as the
    // folder-page wizard there started before this change.
    // An update the app started (--ccc-update) skips it too: the page
    // that says what Setup will do is for a person who ran it.
    expect(functionBody(lines, 'CccWelcomePre').map((l) => l.code)).toEqual(['${If} $cccIsInnerInstance == 1', '${OrIf} $cccIsUpdated == 1', 'Abort', '${EndIf}'])
  })

  it('plugins come only from the pinned NSIS bundles, with no plugin directory of our own', () => {
    const src = readNsh()
    const allowed = new Set(['nsdialogs', 'nsexec', 'system', 'advsplash'])
    const used = new Set<string>()
    for (const l of analyse(src).filter((x) => x.code !== '')) {
      const p = pluginOf(l.code)
      if (p) used.add(p)
    }
    expect([...used].filter((p) => !allowed.has(p))).toEqual([])
    expect(used.has('advsplash')).toBe(true)
    // A dll::function inside a System::Call string is not a plugin.
    expect(pluginOf(`System::Call 'user32::LoadImage(p0, t "x", i 0, i 0, i 0, i 0x10) p.r0'`)).toBe('system')
    expect(pluginOf(`StrCpy $0 "UXTHEME::SetWindowTheme"`)).toBeNull()
    expect(src).not.toMatch(/!addplugindir/i)
    expect(existsSync(join(ROOT, 'build', 'x86-unicode'))).toBe(false)
    expect(existsSync(join(ROOT, 'build', 'x86-ansi'))).toBe(false)
  })
})

describe('installer branding: copy', () => {
  it('the new user-visible strings are plain ASCII with no em or en dashes', () => {
    const src = readNsh()
    const strings = [
      ...[...src.matchAll(/!define MUI_WELCOMEPAGE_(?:TITLE|TEXT) "([^"]*)"/g)].map((m) => m[1]),
      ...[...src.matchAll(/!insertmacro MUI_HEADER_TEXT "([^"]*)" "([^"]*)"/g)].flatMap((m) => [m[1], m[2]]),
    ]
    // Four Welcome page strings (two pages), four folder page header strings,
    // and the Your data page's title with no subtitle.
    expect(strings.length).toBe(10)
    for (const s of strings) {
      expect(s, s).not.toMatch(DASHES)
      expect(s, s).toMatch(/^[\x20-\x7e]*$/)
    }
    // The Welcome page names the version it installs.
    expect(src).toMatch(/!define MUI_WELCOMEPAGE_TEXT "Setup will install AI Code Conductor \$\{VERSION\}\./)
  })

  it('the branding section and the uninstaller Welcome macro are ASCII throughout', () => {
    const src = readNsh()
    for (const [name, text] of [['BRANDING section', brandingSection(src)], ['customUnWelcomePage', macroBody(src, 'customUnWelcomePage')]]) {
      const bad = text.split('\n').filter((l) => /[^\x09\x20-\x7e]/.test(l))
      expect(bad, name).toEqual([])
    }
    const gen = readFileSync(join(ROOT, 'scripts', 'gen-installer-art.mjs'), 'utf-8')
    expect(gen.split('\n').filter((l) => /[^\x09\x0d\x20-\x7e]/.test(l))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// The uninstaller's clean-up of the session helper folder
// ---------------------------------------------------------------------------

/** The code lines of one macro's body, without comments, blanks or the !macro lines. */
const bodyCode = (lines: NshLine[], name: string) =>
  lines.filter((l) => l.macro === name && l.code !== '' && !/^!macro(end)?\b/.test(l.code)).map((l) => l.code)

/** A DetailPrint line with its text left out, so the wording can change. */
const quiet = (c: string) => c.replace(/^DetailPrint ".*"$/, 'DetailPrint "..."')

/** quiet, and a line CccUserFolderUsable hands to its ${SAY} macro, with its text left out. */
const quietSay = (c: string) => quiet(c).replace(/^!insertmacro \$\{SAY\} ".*"$/, '!insertmacro ${SAY} "..."')

/** `name` and every local macro it inserts, to any depth. */
function reachableMacros(name: string, lines: NshLine[]): Set<string> {
  const macros = localMacros(lines)
  const wrappers = macroWrappers(lines)
  const seen = new Set<string>()
  const walk = (m: string) => {
    if (seen.has(m) || !macros.has(m)) return
    seen.add(m)
    for (const l of macros.get(m)!) for (const x of insertedMacros(l.code, wrappers)) walk(x)
  }
  walk(name)
  return seen
}

/** A note line with its text left out, so the wording can change. */
const quietNote = (c: string) => quiet(c).replace(/^!insertmacro CccHelperNote ".*"$/, '!insertmacro CccHelperNote "..."')

/** The code lines of `name` and of every local macro it inserts, to any depth, with the macro each is in. */
function reachableCode(lines: NshLine[], name: string): { macro: string; code: string }[] {
  const names = reachableMacros(name, lines)
  return lines
    .filter((l) => l.macro !== null && names.has(l.macro) && l.code !== '' && !/^!macro(end)?\b/.test(l.code))
    .map((l) => ({ macro: l.macro as string, code: l.code }))
}

describe('installer: the uninstaller removes the session helper folder, and nothing more (static)', () => {
  // installer-nsis-behaviour.test.ts runs these macros for real with makensis,
  // on CI's Windows parts and the VM. These hold, everywhere, what the file
  // alone can prove: a gate dropped, a recursive delete brought back or a
  // variable moved out of the uninstaller pass fails here even where nothing
  // compiles.

  it('customUnInstall inserts the clean-up once, inside ${IfNot} ${isUpdated} and nowhere else', () => {
    const lines = analyse(readNsh())
    const body = bodyCode(lines, 'customUnInstall')
    const at = body.indexOf('!insertmacro RemoveUserHelperFolder')
    expect(at, 'customUnInstall inserts RemoveUserHelperFolder').toBeGreaterThan(0)
    // The Codex pick folders' clean-up (below), the caches
    // and the data removal when asked share the guard.
    expect(body.slice(at - 1, at + 8)).toEqual([
      '${IfNot} ${isUpdated}',
      '!insertmacro RemoveUserHelperFolder',
      '!insertmacro RemoveUserCodexPickFolders',
      'Push $R9',
      '!insertmacro RemoveUserCaches $R9',
      '!insertmacro CccRemoveUserDataIfAsked $R9',
      'Pop $R9',
      '${EndIf}',
    ])
    const inserts = lines
      .filter((l) => /^!insertmacro\s+"?RemoveUserHelperFolder(Here)?\b/.test(l.code))
      .map((l) => `${l.macro}: ${l.code}`)
    expect(inserts).toEqual([
      'RemoveUserHelperFolder: !insertmacro RemoveUserHelperFolderHere',
      'customUnInstall: !insertmacro RemoveUserHelperFolder',
    ])
  })

  it('it runs in the user\'s own copy when there is one, in this copy otherwise, and on every route shows what it did', () => {
    const lines = analyse(readNsh())
    // electron-builder's elevated copy of an all-users uninstall hands the
    // clean-up to the copy the user started. Any other copy runs it itself,
    // elevated or not, and so does the elevated copy when no notes came back.
    // The notes come back in $9, a register the UAC plugin copies back.
    expect(bodyCode(lines, 'RemoveUserHelperFolder')).toEqual([
      'Push $9',
      'StrCpy $9 ""',
      '${If} ${UAC_IsInnerInstance}',
      '!insertmacro UAC_AsUser_Call Label cccHelperFolderHere ${UAC_SYNCREGISTERS}',
      '${EndIf}',
      '${If} $9 == ""',
      'Call :cccHelperFolderHere',
      '${EndIf}',
      '!insertmacro CccPrintHelperNotes',
      'Pop $9',
      'Goto cccHelperFolderDone',
      'cccHelperFolderHere:',
      '!insertmacro RemoveUserHelperFolderHere',
      'Return',
      'cccHelperFolderDone:',
    ])
    const all = reachableCode(lines, 'RemoveUserHelperFolder')
    // No route skips the clean-up for running as administrator.
    expect(all.filter((l) => /UAC_IsAdmin/.test(l.code))).toEqual([])
    // The clean-up itself shows nothing: the first copy has no window. Only
    // the printer does, in the copy that has one.
    expect(all.filter((l) => /^DetailPrint\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccPrintHelperNotes: DetailPrint "$1"',
      'CccPrintHelperNotes: DetailPrint "$1"',
    ])
    // $9 holds the notes across the call: nothing in the clean-up saves and
    // restores it over them.
    const here = reachableCode(lines, 'RemoveUserHelperFolderHere')
    expect(here.filter((l) => /^(Push|Pop|Exch)\s+\$9\b/.test(l.code))).toEqual([])
    expect(here.filter((l) => /^StrCpy \$9\b/.test(l.code)).map((l) => l.macro)).toEqual(['CccHelperNote', 'CccHelperNote', 'CccHelperNote'])
  })

  it('it ends only this user\'s helpers, by image name, with what they started, through no WMI tool, and never loops for long', () => {
    const lines = analyse(readNsh())
    const all = reachableCode(lines, 'RemoveUserHelperFolder')
    // No taskkill or tasklist: over a non-interactive sign-in both answer
    // "Access denied" (WMI), measured on the VM. No other program is run at all.
    expect(all.filter((l) => /taskkill|tasklist|tskill|wmic|Stop-Process|KillProc|nsExec::|ExecWait|ExecShell|\bExec\b/i.test(l.code))).toEqual([])
    // TerminateProcess appears twice in the file: here, in CccEndListed, only
    // for a process checked to be this copy's own user's just before, and to
    // be still the process the scan listed; and in the app-running check's
    // CccCloseAppCopies (its own tests, below), which the clean-up never
    // reaches.
    const kills = lines.filter((l) => /TerminateProcess/.test(l.code))
    expect(kills.map((l) => l.macro)).toEqual(['CccEndListed', 'CccCloseAppCopies'])
    expect(all.filter((l) => /TerminateProcess/.test(l.code)).map((l) => l.macro)).toEqual(['CccEndListed'])
    // Each listed "pid:start" is held open (PROCESS_TERMINATE
    // and PROCESS_QUERY_LIMITED_INFORMATION) from before its user is checked
    // until it is ended, and ended only when its start, read through that
    // handle, is the listed one: a pid Windows has given to a new process
    // since the scan, or a start that cannot be read, ends nothing.
    expect(bodyCode(lines, 'CccEndListed')).toEqual([
      'StrCpy $4 1',
      '${Do}',
      '!insertmacro CccNextPair "$R1" $4 $3 $5',
      '${If} $3 == ""',
      '${ExitDo}',
      '${EndIf}',
      'System::Call \'kernel32::OpenProcess(i 0x1001, i 0, i $3) p .r7\'',
      '${If} $7 != 0',
      '!insertmacro CccProcessIsMine "$3" $6',
      '${If} $6 == 1',
      'System::Call \'kernel32::GetProcessTimes(p r7, *l .r1, *l, *l, *l) i .r2\'',
      '${If} $2 != 0',
      '${AndIf} $5 != ""',
      '${AndIf} $1 == $5',
      'System::Call \'kernel32::TerminateProcess(p r7, i 1)\'',
      '${EndIf}',
      '${EndIf}',
      'System::Call \'kernel32::CloseHandle(p r7)\'',
      '${EndIf}',
      '${Loop}',
    ])
    // "Mine" is the SID in the process's token against this copy's own.
    expect(bodyCode(lines, 'CccProcessIsMine').filter((c) => /System::Call/.test(c))).toEqual([
      'System::Call \'kernel32::OpenProcess(i 0x1000, i 0, i ${PID}) p .r0\'',
      'System::Call \'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2\'',
      'System::Call \'advapi32::GetTokenInformation(p r1, i 1, p R5, i 256, *i .r2) i .r2\'',
      'System::Call \'*$R5(p .r2)\'',
      'System::Call \'advapi32::EqualSid(p r2, p R6) i .r2\'',
      'System::Call \'kernel32::CloseHandle(p r1)\'',
      'System::Call \'kernel32::CloseHandle(p r0)\'',
    ])
    const end = bodyCode(lines, 'CccEndUserHelpers')
    const own = end.indexOf('System::Call \'kernel32::GetCurrentProcess() p .r0\'')
    expect(end.slice(own, own + 6)).toEqual([
      'System::Call \'kernel32::GetCurrentProcess() p .r0\'',
      'System::Call \'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2\'',
      '${If} $2 != 0',
      'System::Call \'advapi32::GetTokenInformation(p r1, i 1, p R0, i 256, *i .r2) i .r2\'',
      '${If} $2 != 0',
      'System::Call \'*$R0(p .R6)\'',
    ])
    // With no SID of its own, nothing is scanned or ended.
    const none = end.indexOf('${If} $R6 == 0')
    expect(none).toBeGreaterThan(own)
    expect(end.slice(none, none + 3).map(quietNote)).toEqual(['${If} $R6 == 0', '!insertmacro CccHelperNote "..."', '${Else}'])
    expect(end.findIndex((c) => /^!insertmacro CccScanProcesses\b/.test(c))).toBeGreaterThan(none)
    // Helpers by name and owner; what they started by parent, owner and start
    // time. Each goes into the list with its start ("pid:start"), which
    // CccEndListed compares before it ends anything.
    const scan = bodyCode(lines, 'CccScanProcesses')
    const byName = scan.indexOf('${If} $5 == "aicc-helper.exe"')
    expect(scan.slice(byName, byName + 5)).toEqual(['${If} $5 == "aicc-helper.exe"', '!insertmacro CccProcessIsMine "$3" $6', '${If} $6 == 1', '!insertmacro CccProcessStart "$3" $R7', 'StrCpy $R1 "$R1$3:$R7,"'])
    const byParent = scan.indexOf('!insertmacro CccInPairList "$4" $6')
    expect(scan.slice(byParent, byParent + 14)).toEqual([
      '!insertmacro CccInPairList "$4" $6',
      '${If} $6 == 1',
      '!insertmacro CccInPairList "$3" $6',
      '${If} $6 == 0',
      '!insertmacro CccProcessIsMine "$3" $6',
      '${If} $6 == 1',
      '!insertmacro CccProcessStart "$3" $R7',
      '!insertmacro CccProcessStart "$4" $R8',
      '${If} $R7 != ""',
      '${AndIf} $R8 != ""',
      'System::Int64Op $R7 < $R8',
      'Pop $6',
      '${If} $6 == 0',
      'StrCpy $R1 "$R1$3:$R7,"',
    ])
    expect(scan.filter((c) => /^StrCpy \$R1\b/.test(c))).toEqual(['StrCpy $R1 "$R1$3:$R7,"', 'StrCpy $R1 "$R1$3:$R7,"'])
    // A pid is in the list when an entry's number before its colon is that pid.
    expect(bodyCode(lines, 'CccInPairList').slice(0, 2)).toEqual(['StrCpy ${OUT} 0', 'StrCpy $2 ",${ITEM}:"'])
    // Every loop is bounded: 8 passes, 10 looks after the end.
    expect(end.filter((c) => /^\$\{OrIf\} \$R4 >= /.test(c))).toEqual(['${OrIf} $R4 >= 8', '${OrIf} $R4 >= 10'])
    // The buffers it takes are given back.
    expect(end.filter((c) => /^System::(Alloc|Free)\b/.test(c))).toEqual([
      'System::Alloc 256', 'System::Alloc 256', 'System::Alloc 556', 'System::Free $R3', 'System::Free $R5', 'System::Free $R0',
    ])
  })

  it('it never deletes recursively: files go by name, folders only when empty, and no delete waits for the next start', () => {
    const lines = analyse(readNsh())
    const all = reachableCode(lines, 'RemoveUserHelperFolder')
    expect(all.filter((l) => /^RMDir\b/i.test(l.code) && /\/r\b/i.test(l.code)), 'no RMDir /r').toEqual([])
    expect(all.some((l) => /REBOOTOK/i.test(l.code)), 'no delete is scheduled for the next start').toBe(false)
    expect(all.filter((l) => /^RMDir\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveHelperOwnFolder: RMDir "$R8\\conpty"',
      'CccRemoveHelperOwnFolder: RMDir "$R8\\$R3"',
      'CccRemoveHelperOwnFolder: RMDir "$R8"',
      'RemoveUserHelperFolderHere: RMDir "$R0"',
      'RemoveUserHelperFolderHere: RMDir "$R1"',
    ])
    expect(all.filter((l) => /^Delete\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveHelperOwnFolder: Delete "$R8\\.lock"',
      // 2.1.3-beta.38: the tray's told mark, by its own name (helper/src/tray.rs TOLD).
      'CccRemoveHelperOwnFolder: Delete "$R8\\.told"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\*.json"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\*.json.*.tmp"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\aicc-helper.exe"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\conpty\\conpty.dll"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\conpty\\OpenConsole.exe"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\$R3\\conpty.dll"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\$R3\\OpenConsole.exe"',
      'CccRemoveHelperOwnFolder: Delete "$R8\\aicc-helper.exe"',
      'RemoveUserHelperFolderHere: Delete "$R0\\bindings.json"',
      'RemoveUserHelperFolderHere: Delete "$R0\\app-running.json"',
    ])
  })

  it('it checks every folder is not a link before it touches anything in it, and walks only the helper\'s own layout', () => {
    const lines = analyse(readNsh())
    const own = bodyCode(lines, 'CccRemoveHelperOwnFolder')
    // The wildcards only in the store, by the store's own name.
    const store = own.indexOf('${If} "$R3" S== "store"')
    expect(own.slice(store, store + 6)).toEqual([
      '${If} "$R3" S== "store"',
      'Delete "$R8\\.lock"',
      'Delete "$R8\\.told"',
      'Delete "$R8\\*.json"',
      'Delete "$R8\\*.json.*.tmp"',
      '${ElseIf} $R9 S== ".new-"',
    ])
    // Windows matches a wildcard against a file's short 8.3 name too, so
    // "*.tmp" would also take notes.tmpl (short name NOTES~1.TMP). A short
    // name has at most one dot and an extension of at most three letters, so
    // a wildcard is safe only with two dots, or a longer last extension.
    const wild = reachableCode(lines, 'RemoveUserHelperFolder')
      .map((l) => /^Delete\s+"([^"]*)"/i.exec(l.code)?.[1])
      .filter((p): p is string => p !== undefined && /[*?]/.test(p.split('\\').pop() ?? ''))
      .map((p) => p.split('\\').pop() as string)
    expect(wild).toEqual(['*.json', '*.json.*.tmp'])
    for (const name of wild) {
      const dots = name.split('.').length - 1
      const ext = name.slice(name.lastIndexOf('.') + 1)
      expect(dots >= 2 || (ext.length > 3 && !/[*?]/.test(ext)), `${name} can match a short 8.3 name`).toBe(true)
    }
    // The conpty folder: checked, then its two files, then the folder. Each
    // folder is checked in the spelling it is read with.
    const conpty = own.indexOf('${If} ${FileExists} "$R8\\conpty\\*.*"')
    expect(own.slice(conpty, conpty + 6)).toEqual([
      '${If} ${FileExists} "$R8\\conpty\\*.*"',
      '${GetFileAttributes} "$R8\\conpty\\" "REPARSE_POINT" $6',
      '${If} $6 == 0',
      'Delete "$R8\\conpty\\conpty.dll"',
      'Delete "$R8\\conpty\\OpenConsole.exe"',
      'RMDir "$R8\\conpty"',
    ])
    // A ConPTY copy that stopped half way: its own name, a folder, not a link.
    const half = own.indexOf('FindFirst $R2 $R3 "$R8\\.new-*"')
    expect(own.slice(half - 3, half)).toEqual(['Push $R2', 'Push $R3', 'ClearErrors'])
    const check = own.indexOf('!insertmacro CccIsHex12 "$R9" $5')
    expect(own.slice(check, check + 7)).toEqual([
      '!insertmacro CccIsHex12 "$R9" $5',
      '${If} $5 == 1',
      '${AndIf} ${FileExists} "$R8\\$R3\\*.*"',
      '${GetFileAttributes} "$R8\\$R3\\" "REPARSE_POINT" $6',
      '${If} $6 == 0',
      'Delete "$R8\\$R3\\conpty.dll"',
      'Delete "$R8\\$R3\\OpenConsole.exe"',
    ])
    expect(own.slice(own.indexOf('FindClose $R2'), own.indexOf('FindClose $R2') + 4)).toEqual(['FindClose $R2', 'ClearErrors', 'Pop $R3', 'Pop $R2'])

    const body = bodyCode(lines, 'RemoveUserHelperFolderHere')
    // Neither the parent nor the helper folder may be a link.
    const linkCheck = body.indexOf('${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5')
    expect(linkCheck).toBeGreaterThan(-1)
    expect(body.slice(linkCheck, linkCheck + 5).map(quietNote)).toEqual([
      '${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      '${GetFileAttributes} "$R0\\" "REPARSE_POINT" $6',
      '${If} $5 != 0',
      '${OrIf} $6 != 0',
      '!insertmacro CccHelperNote "..."',
    ])
    // The force-end comes after that check.
    expect(body.indexOf('!insertmacro CccEndUserHelpers')).toBeGreaterThan(linkCheck)

    // Each entry: not "." or "..", a folder, of the helper's own name, not a
    // link, and neither the user's data or resources folder nor holding one.
    const entry = body.indexOf('${If} $R3 != "."')
    expect(entry).toBeGreaterThan(linkCheck)
    expect(body.slice(entry, entry + 20).map(quietNote)).toEqual([
      '${If} $R3 != "."',
      '${AndIf} $R3 != ".."',
      '${AndIf} ${FileExists} "$R0\\$R3\\*.*"',
      '!insertmacro IsHelperOwnFolder "$R3" $5',
      '${If} $5 == 1',
      '${GetFileAttributes} "$R0\\$R3\\" "REPARSE_POINT" $6',
      '${If} $6 != 0',
      '${If} $R4 == 0',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
      '${Else}',
      '!insertmacro HoldsUserFolder "$R0\\$R3" $6',
      '${If} $6 == 1',
      '${If} $R4 == 0',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
      '${Else}',
      'IntOp $3 $3 + 1',
      '!insertmacro CccRemoveHelperOwnFolder',
      '${If} ${FileExists} "$R0\\$R3\\*.*"',
    ])

    // The tries are bounded.
    const bound = body.indexOf('${OrIf} $R4 >= 7')
    expect(body.slice(bound - 2, bound + 2)).toEqual(['IntOp $R4 $R4 + 1', '${If} $3 == 0', '${OrIf} $R4 >= 7', '${ExitDo}'])

    // The helper folder, then the parent: plain RMDir, never when it is or holds a user folder.
    const helperAt = body.indexOf('RMDir "$R0"')
    expect(body.slice(helperAt - 4, helperAt + 1).map(quietNote)).toEqual([
      '!insertmacro HoldsUserFolder "$R0" $6',
      '${If} $6 == 1',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      'RMDir "$R0"',
    ])
    const parentAt = body.indexOf('RMDir "$R1"')
    expect(body.slice(parentAt - 2, parentAt + 1)).toEqual(['!insertmacro HoldsUserFolder "$R1" $6', '${If} $6 != 1', 'RMDir "$R1"'])
    expect(parentAt).toBeGreaterThan(helperAt)
  })

  it('the user\'s folders are the recorded ones, or the ones the app then uses (src/main/data-paths.ts)', () => {
    const body = bodyCode(analyse(readNsh()), 'RemoveUserHelperFolderHere')
    const at = body.indexOf('!insertmacro ReadUserPath "DataDirectory" $7')
    expect(body.slice(at, at + 9)).toEqual([
      '!insertmacro ReadUserPath "DataDirectory" $7',
      '${If} $7 == ""',
      'StrCpy $7 "$R1"',
      '${EndIf}',
      '!insertmacro ReadUserPath "ResourcesDirectory" $8',
      '${If} $8 == ""',
      '!insertmacro CanonPathPair "$7" $cccCanonA $cccCanonAS',
      'StrCpy $8 "$cccCanonA\\resources"',
      '${EndIf}',
    ])
  })

  it('CanonPathPair\'s eight scratch variables are declared in both passes, and each pass uses every one (-WX)', () => {
    const lines = analyse(readNsh())
    const NAMES = ['cccCanonA', 'cccCanonAS', 'cccCanonB', 'cccCanonBS', 'cccCanonWork', 'cccCanonChar', 'cccCanonIdx', 'cccCanonTmp']
    const decl = lines.filter((l) => /^Var\s+(?:\/GLOBAL\s+)?cccCanon\w*$/.test(l.code))
    expect(decl.map((l) => l.code.split(/\s+/).pop()).sort()).toEqual([...NAMES].sort())
    for (const l of decl) {
      expect(l.macro, `${l.code} is declared in customHeader`).toBe('customHeader')
      expect(l.passes, `${l.code} compiles in both passes`).toEqual(BOTH)
    }
    // "Variable X not referenced" fails a pass under -WX: the uninstaller pass
    // uses them through customUnInstall, the installer pass through customInit
    // and customInstall.
    const unused = (roots: string[], pass: Pass) => {
      const names = new Set(roots.flatMap((r) => [...reachableMacros(r, lines)]))
      const code = lines.filter((l) => l.macro !== null && names.has(l.macro) && l.passes.includes(pass)).map((l) => l.code).join('\n')
      return NAMES.filter((n) => !new RegExp(`\\$${n}(?![\\w.])`).test(code))
    }
    expect(unused(['customUnInstall'], 'un'), 'unused in the uninstaller pass').toEqual([])
    expect(unused(['customInit', 'customInstall'], 'inst'), 'unused in the installer pass').toEqual([])
  })
})

describe('installer: the uninstaller removes this user\'s Codex pick folders from the temp folder, and nothing more (static)', () => {
  // A Codex tab started through the resume list makes ccc-codex-pick-<random>
  // in the temp folder; a start removes one a kill left once it is a day old,
  // and an uninstall with no later start left them for good. These hold what
  // the file alone can prove; installer-nsis-behaviour.test.ts runs the
  // macros with makensis over a real temp folder, on CI's Windows parts.
  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf-8')
  const HERE = 'RemoveUserCodexPickFoldersHere'

  it('customUnInstall inserts it once, inside ${IfNot} ${isUpdated}, right after the helper clean-up, and nowhere else', () => {
    // After: the helper clean-up ends the terminals the session helper still
    // holds, which could still use a pick folder. Never on an update, which
    // keeps those sessions and their pick folders.
    const lines = analyse(readNsh())
    const body = bodyCode(lines, 'customUnInstall')
    const at = body.indexOf('!insertmacro RemoveUserCodexPickFolders')
    expect(at, 'customUnInstall inserts RemoveUserCodexPickFolders').toBeGreaterThan(0)
    expect(body.slice(at - 2, at + 1)).toEqual(['${IfNot} ${isUpdated}', '!insertmacro RemoveUserHelperFolder', '!insertmacro RemoveUserCodexPickFolders'])
    expect(body.slice(at + 1, at + 6)).toEqual(['Push $R9', '!insertmacro RemoveUserCaches $R9', '!insertmacro CccRemoveUserDataIfAsked $R9', 'Pop $R9', '${EndIf}'])
    const inserts = lines
      .filter((l) => /^!insertmacro\s+"?(RemoveUserCodexPickFolders(Here)?|CccIsPickFile)\b/.test(l.code))
      .map((l) => `${l.macro}: ${l.code}`)
    expect(inserts).toEqual([
      'RemoveUserCodexPickFolders: !insertmacro RemoveUserCodexPickFoldersHere',
      `${HERE}: !insertmacro CccIsPickFile "$R3" "$R8" $5`,
      `${HERE}: !insertmacro CccIsPickFile "$R3" "$R8" $5`,
      'customUnInstall: !insertmacro RemoveUserCodexPickFolders',
    ])
    // The uninstaller pass only: customUnInstall is compiled there alone, and
    // neither macro declares a Var or a Function (-WX).
    const all = reachableCode(lines, 'RemoveUserCodexPickFolders')
    expect(all.filter((l) => /^(Var|Function|FunctionEnd)\b/.test(l.code))).toEqual([])
  })

  it('it runs in the copy the user started when there is one, so it reads that user\'s temp folder, and shows what it did', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'RemoveUserCodexPickFolders')).toEqual([
      'Push $9',
      'StrCpy $9 ""',
      '${If} ${UAC_IsInnerInstance}',
      '!insertmacro UAC_AsUser_Call Label cccPickFoldersHere ${UAC_SYNCREGISTERS}',
      '${EndIf}',
      '${If} $9 == ""',
      'Call :cccPickFoldersHere',
      '${EndIf}',
      '!insertmacro CccPrintHelperNotes',
      'Pop $9',
      'Goto cccPickFoldersDone',
      'cccPickFoldersHere:',
      `!insertmacro ${HERE}`,
      'Return',
      'cccPickFoldersDone:',
    ])
    const all = reachableCode(lines, 'RemoveUserCodexPickFolders')
    expect(all.filter((l) => /UAC_IsAdmin/.test(l.code))).toEqual([])
    // Only the printer shows anything, in the copy that has a window.
    expect(all.filter((l) => /^DetailPrint\b/.test(l.code)).map((l) => l.macro)).toEqual(['CccPrintHelperNotes', 'CccPrintHelperNotes'])
    // $9 carries the notes back: the clean-up never saves it over them. It
    // starts empty there (the user's copy can still hold the helper
    // clean-up's notes), and every route adds at least one note, so the
    // elevated copy never runs it a second time after the user's did.
    const here = reachableCode(lines, HERE)
    expect(here.filter((l) => /^(Push|Pop|Exch)\s+\$9\b/.test(l.code))).toEqual([])
    const body = bodyCode(lines, HERE)
    expect(body.filter((c) => /^StrCpy \$9\b/.test(c))).toEqual(['StrCpy $9 ""'])
    expect(body.indexOf('StrCpy $9 ""')).toBeLessThan(body.indexOf('ReadEnvStr $R0 TEMP'))
    const none = body.indexOf('${If} $9 == ""')
    expect(body.slice(none, none + 3).map(quietNote)).toEqual(['${If} $9 == ""', '!insertmacro CccHelperNote "..."', '${EndIf}'])
    expect(none).toBeGreaterThan(body.indexOf('FindClose $R1'))
  })

  it('it reads only the user\'s own temp folder, inside their user folder, and in it only names with the app\'s own prefix, compared with case', () => {
    const lines = analyse(readNsh())
    const body = bodyCode(lines, HERE)
    const all = reachableCode(lines, 'RemoveUserCodexPickFolders')
    // The temp folder the app made them in, read as its os.tmpdir() reads it
    // on Windows: TEMP, then TMP, one trailing backslash dropped. Never NSIS's
    // own $TEMP, which reads TMP first, so another folder when a user has set
    // the two apart. Then a whole path, inside the user's own folder, compared
    // canonically. A shared temp folder (Windows' own, which the system
    // account gets) is left alone.
    expect(all.filter((l) => /\$TEMP\b/i.test(l.code)).map((l) => l.code), 'NSIS\'s own $TEMP is not read').toEqual([])
    expect(all.filter((l) => /^ReadEnvStr\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`), 'TEMP, then TMP').toEqual([
      `${HERE}: ReadEnvStr $R0 TEMP`,
      `${HERE}: ReadEnvStr $R0 TMP`,
    ])
    expect(all.filter((l) => /\$PROFILE\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([`${HERE}: !insertmacro IsSameOrInsideCanon "$PROFILE" "$R0" $6`])
    const temp = body.indexOf('ReadEnvStr $R0 TEMP')
    expect(temp, 'the temp folder is read from TEMP first').toBeGreaterThan(0)
    expect(body.slice(temp, temp + 26).map(quietNote)).toEqual([
      'ReadEnvStr $R0 TEMP',
      '${If} $R0 == ""',
      'ReadEnvStr $R0 TMP',
      '${EndIf}',
      // One trailing backslash goes, as os.tmpdir() drops it, but never the
      // one after a drive letter.
      'StrCpy $5 "$R0" 1 -1',
      'StrCpy $6 "$R0" 1 -2',
      '${If} $5 == "\\"',
      '${AndIf} $6 != ":"',
      'StrCpy $R0 "$R0" -1',
      '${EndIf}',
      'ClearErrors',
      'StrCpy $5 "$R0" 2 1',
      'StrCpy $6 "$R0" 2',
      '${If} $5 == ":\\"',
      '${OrIf} $6 == "\\\\"',
      '!insertmacro IsSameOrInsideCanon "$PROFILE" "$R0" $6',
      '${If} $6 != 1',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
      '${Else}',
      'StrCpy $6 0',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
      '${If} $6 == 1',
      'ClearErrors',
      'FindFirst $R1 $R2 "$R0\\ccc-codex-pick-*"',
    ])
    // Its own entries, by the prefix spawn.ts gives the folders.
    const prefix = /export const CODEX_PICK_DIR_PREFIX = '([^']+)'/.exec(read('src', 'main', 'providers', 'codex', 'spawn.ts'))?.[1]
    expect(prefix).toBe('ccc-codex-pick-')
    expect(all.filter((l) => /^Find(First|Next)\b/.test(l.code)).map((l) => l.code)).toEqual([
      `FindFirst $R1 $R2 "$R0\\${prefix}*"`,
      'FindFirst $R4 $R8 "$R3\\*.*"',
      'FindNext $R4 $R8',
      'FindFirst $R4 $R8 "$R3\\*.*"',
      'FindNext $R4 $R8',
      'FindNext $R1 $R2',
    ])
    // The wildcard ignores case, so the name is compared again with case,
    // and only a folder goes on.
    const name = body.indexOf(`StrCpy $5 "$R2" ${prefix!.length}`)
    expect(name).toBeGreaterThan(temp)
    expect(body.slice(name, name + 4)).toEqual([
      `StrCpy $5 "$R2" ${prefix!.length}`,
      `\${If} $5 S== "${prefix}"`,
      '${AndIf} ${FileExists} "$R0\\$R2\\*.*"',
      'StrCpy $R3 "$R0\\$R2"',
    ])
  })

  it('it never enters a link: each folder is checked before it is read, and again right before anything in it goes', () => {
    const body = bodyCode(analyse(readNsh()), HERE)
    // In the spelling the folder is read with, "$R3\" as in "$R3\*.*", so a
    // link whose name Windows reads otherwise (one ending in a space beside
    // a real folder of the name without it) is checked as itself.
    const first = body.indexOf('${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5')
    expect(first).toBeGreaterThan(body.indexOf('StrCpy $R3 "$R0\\$R2"'))
    // Fail closed: only a hard "0" goes on.
    expect(body.slice(first, first + 4).map(quietNote)).toEqual([
      '${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
    ])
    // Read only after that check.
    expect(body.indexOf('FindFirst $R4 $R8 "$R3\\*.*"')).toBeGreaterThan(first)
    const again = body.indexOf('${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5', first + 1)
    expect(again, 'the folder is checked again').toBeGreaterThan(body.indexOf('FindClose $R4'))
    expect(body.slice(again, again + 6).map(quietNote)).toEqual([
      '${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      'ClearErrors',
      'FindFirst $R4 $R8 "$R3\\*.*"',
    ])
    expect(body.filter((c) => /REPARSE_POINT/.test(c))).toHaveLength(2)
    expect(body.indexOf('Delete "$R3\\$R8"')).toBeGreaterThan(again)
    expect(body.indexOf('RMDir "$R3"')).toBeGreaterThan(again)
  })

  it('it keeps the whole folder unless everything in it is a plain file with the list\'s own names: pick.json, or its staging name', () => {
    const lines = analyse(readNsh())
    const body = bodyCode(lines, HERE)
    // One entry that is not the list's ends the look and keeps the folder;
    // so does a folder that cannot be listed.
    const look = body.indexOf('StrCpy $6 1')
    expect(body.slice(look, look + 21).map(quietNote)).toEqual([
      'StrCpy $6 1',
      'ClearErrors',
      'FindFirst $R4 $R8 "$R3\\*.*"',
      '${If} ${Errors}',
      'StrCpy $6 0',
      '${EndIf}',
      '${Do}',
      // The look ends on a name of no length, so a name made only of
      // characters lstrcmpi counts as nothing is looked at too, and keeps the
      // folder.
      'StrLen $5 "$R8"',
      '${If} $5 < 1',
      '${ExitDo}',
      '${EndIf}',
      '${If} $R8 != "."',
      '${AndIf} $R8 != ".."',
      '!insertmacro CccIsPickFile "$R3" "$R8" $5',
      '${If} $5 != 1',
      'StrCpy $6 0',
      '${ExitDo}',
      '${EndIf}',
      '${EndIf}',
      'FindNext $R4 $R8',
      '${Loop}',
    ])
    const kept = body.indexOf('${If} $6 != 1', look)
    expect(kept).toBe(look + 23)
    expect(body.slice(kept, kept + 3).map(quietNote)).toEqual(['${If} $6 != 1', '!insertmacro CccHelperNote "..."', '${Else}'])

    // The names are the app's: spawn.ts's pick file and staging pattern, and
    // the picker's 8 random bytes in hex (scripts/lib, writePick).
    const spawn = read('src', 'main', 'providers', 'codex', 'spawn.ts')
    expect(spawn).toContain("export const CODEX_PICK_FILE_NAME = 'pick.json'")
    expect(spawn).toContain('const PICK_STAGING_RE = /^pick\\.json\\.[0-9a-f]{16}\\.tmp$/')
    expect(read('scripts', 'lib', 'codex-resume-picker-lib.js')).toContain("const tmp = `${file}.${crypto.randomBytes(8).toString('hex')}.tmp`")
    const is = bodyCode(lines, 'CccIsPickFile')
    expect(is.slice(0, 3)).toEqual(['StrCpy ${OUT} 0', '${If} "${NAME}" S== "pick.json"', 'StrCpy ${OUT} 1'])
    const staging = is.indexOf('StrLen $R5 "${NAME}"')
    expect(is.slice(staging, staging + 12)).toEqual([
      'StrLen $R5 "${NAME}"',
      'StrCpy $R6 "${NAME}" 10',
      'StrCpy $R7 "${NAME}" "" -4',
      `\${If} $R5 == ${'pick.json.'.length + 16 + '.tmp'.length}`,
      '${AndIf} $R6 S== "pick.json."',
      '${AndIf} $R7 S== ".tmp"',
      'StrCpy ${OUT} 1',
      'StrCpy $R6 10',
      '${Do}',
      `\${If} $R6 >= ${10 + 16}`,
      '${ExitDo}',
      '${EndIf}',
    ])
    expect(is).toContain('!insertmacro CccCharIn "$R7" "0123456789abcdef" $2')
    // A plain file only: not a folder, not a link (a link to a file named
    // pick.json is not the list's), and fail closed on both.
    const plain = is.indexOf('${GetFileAttributes} "${DIR}\\${NAME}" "DIRECTORY" $R5')
    expect(is.slice(plain - 1, plain + 6)).toEqual([
      '${If} ${OUT} == 1',
      '${GetFileAttributes} "${DIR}\\${NAME}" "DIRECTORY" $R5',
      '${GetFileAttributes} "${DIR}\\${NAME}" "REPARSE_POINT" $R6',
      '${If} $R5 != 0',
      '${OrIf} $R6 != 0',
      'StrCpy ${OUT} 0',
      '${EndIf}',
    ])
  })

  it('it never deletes recursively, by a wildcard or at the next restart: each file by its checked name, then the folder with plain RMDir', () => {
    const lines = analyse(readNsh())
    const all = reachableCode(lines, 'RemoveUserCodexPickFolders')
    expect(all.filter((l) => /^RMDir\b/i.test(l.code) && /\/r\b/i.test(l.code)), 'no RMDir /r').toEqual([])
    expect(all.some((l) => /REBOOTOK/i.test(l.code)), 'no delete is set for the next start').toBe(false)
    expect(all.filter((l) => /^RMDir\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([`${HERE}: RMDir "$R3"`])
    expect(all.filter((l) => /^Delete\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([`${HERE}: Delete "$R3\\$R8"`])
    // That name has just been checked to be one of the list's own files.
    const body = bodyCode(lines, HERE)
    const del = body.indexOf('Delete "$R3\\$R8"')
    expect(body.slice(del - 2, del + 1)).toEqual(['!insertmacro CccIsPickFile "$R3" "$R8" $5', '${If} $5 == 1', 'Delete "$R3\\$R8"'])
    // The folder goes after its files, and the note says whether it did.
    const rm = body.indexOf('RMDir "$R3"')
    expect(body.slice(rm - 2, rm + 6).map(quietNote)).toEqual([
      'FindClose $R4',
      'ClearErrors',
      'RMDir "$R3"',
      '${If} ${FileExists} "$R3\\*.*"',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
    ])
    // No other program runs.
    expect(all.filter((l) => /taskkill|tasklist|wmic|powershell|nsExec::|ExecWait|ExecShell|\bExec\b|System::Call/i.test(l.code))).toEqual([])
  })

  it('it gives back every register but $9, in order', () => {
    const body = bodyCode(analyse(readNsh()), HERE)
    const pushed = body.filter((c) => /^Push\s/.test(c)).map((c) => c.split(/\s+/)[1])
    const popped = body.filter((c) => /^Pop\s/.test(c)).map((c) => c.split(/\s+/)[1])
    expect(popped).toEqual([...pushed].reverse())
    // Every register it or CccIsPickFile (with CccCharIn) writes is one of them.
    const written = new Set(
      reachableCode(analyse(readNsh()), HERE)
        .filter((l) => !['CccHelperNote'].includes(l.macro))
        .map((l) => /^(?:StrCpy|StrLen|IntOp|FindFirst|FindNext)\s+(\$\w+)/.exec(l.code)?.[1] ?? /^\$\{GetFileAttributes\}\s+"[^"]*"\s+"\w+"\s+(\$\w+)/.exec(l.code)?.[1])
        .filter((r): r is string => r !== undefined && !/^\$\{/.test(r)),
    )
    written.delete('$9')
    // $cccCanon* are CanonPathPair's scratch variables, not registers.
    for (const r of [...written]) if (/^\$cccCanon/.test(r)) written.delete(r)
    // The name a search writes, and the answers the inserted macros write.
    for (const r of ['$R2', '$R8', '$5', '$6', '$2']) written.add(r)
    expect([...written].filter((r) => !pushed.includes(r)), 'written but not saved').toEqual([])
  })
})

// ---------------------------------------------------------------------------
// The uninstaller's caches and the user's data
// ---------------------------------------------------------------------------

describe('installer: a real uninstall removes the caches, and the user\'s data only when asked, never through a link (static)', () => {
  // installer-nsis-behaviour.test.ts runs these macros with makensis over
  // real folders, junctions and a probe registry key, on CI's Windows parts
  // and the VM. These hold, everywhere, what the file alone can prove: the
  // approved wording, the gates, and a delete that cannot follow a link.
  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf-8').replace(/\r\n/g, '\n')
  /** Every code line of the macros the roots insert, to any depth, each once, in file order. */
  const reach = (lines: NshLine[], ...roots: string[]) => {
    const names = new Set(roots.flatMap((r) => [...reachableMacros(r, lines)]))
    return lines
      .filter((l) => l.macro !== null && names.has(l.macro) && l.code !== '' && !/^!macro(end)?\b/.test(l.code))
      .map((l) => ({ macro: l.macro as string, code: l.code }))
  }
  /**
   * StrCmp as NSIS runs it, for the ports below that follow pinned lines step
   * for step: lstrcmpiW, so case does not count, and some characters count as
   * nothing. Each of these compares equal to "" (measured on Windows 11):
   * soft hyphen, an unassigned Greek code point, the Arabic tatweel, the
   * zero-width non-joiner and joiner, the direction marks and embeddings, the
   * word joiner, a variation selector and the byte order mark.
   */
  const COUNT_AS_NOTHING = [0x00ad, 0x0378, 0x0640, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202c, 0x2060, 0xfe0f, 0xfeff].map((c) => String.fromCharCode(c))
  const strCmp = (a: string, b: string) => {
    const seen = (s: string) => [...s].filter((c) => !COUNT_AS_NOTHING.includes(c)).join('').toLowerCase()
    return seen(a) === seen(b)
  }

  it('the Welcome page and the Your data page say what the owner approved on 1 Dec 2026, word for word', () => {
    const src = readNsh()
    const lines = analyse(src)
    const welcome = /!define MUI_WELCOMEPAGE_TEXT "([^"]*)"/.exec(macroBody(src, 'customUnWelcomePage'))?.[1]
    expect(welcome?.split('$\\r$\\n$\\r$\\n')).toEqual([
      'Setup will remove AI Code Conductor from this computer.',
      "Downloaded updates and the in-app browser's temporary files are always removed.",
      'On the next page you choose whether to keep your settings and sessions.',
      'Any terminals the app is still running are ended.',
      'Click Next to continue.',
    ])
    const page = functionBody(lines, 'un.CccDataPage').map((l) => l.code)
    expect(page).toContain('!insertmacro MUI_HEADER_TEXT "Your data" ""')
    const shown = page
      .map((c) => /^\$\{NSD_Create(?:Label|RadioButton)\}\s+\S+\s+\S+\s+\S+\s+\S+\s+"(.*)"$/.exec(c)?.[1])
      .filter((t): t is string => t !== undefined)
    expect(shown).toEqual([
      'Your settings, sessions and logs are in:',
      'Data:',
      'Resources:',
      'Keep them.',
      'Reinstall later and pick up where you left off.',
      'Remove them.',
      'Deletes what AI Code Conductor made in these folders. Accounts you added in the app will need signing in again. Nothing else in these folders is touched, and your Claude Code, Codex and SSH folders are never touched.',
    ])
    // The two folders, as the app finds them, in fields that cannot be edited.
    expect(page).toContain('!insertmacro CccUserFolders $cccUnData $cccUnRes')
    for (const v of ['$cccUnData', '$cccUnRes']) {
      const at = page.findIndex((c) => new RegExp(`^\\$\\{NSD_CreateText\\}\\s+\\S+\\s+\\S+\\s+\\S+\\s+\\S+\\s+"\\${v}"$`).test(c))
      expect(at, `a field shows ${v}`).toBeGreaterThan(-1)
      expect(page.slice(at + 1, at + 3)).toEqual(['Pop $0', 'SendMessage $0 ${EM_SETREADONLY} 1 0'])
    }
    // Keep them. and Remove them. are in bold, as approved.
    expect(page).toContain('SendMessage $cccUnKeep ${WM_SETFONT} $cccUnBold 1')
    expect(page).toContain('SendMessage $cccUnDrop ${WM_SETFONT} $cccUnBold 1')
  })

  it('Keep them is the default; Remove them is chosen first only when the uninstaller was given --delete-app-data, and the choice is read when the page is left', () => {
    const lines = analyse(readNsh())
    const page = functionBody(lines, 'un.CccDataPage').map((l) => l.code)
    expect(page.slice(0, 15)).toEqual([
      // Skipped where the copy the user started already asked (customUnInit),
      // whether its answer was taken (2) or its Remove them refused (3).
      '${If} $cccUnAsked == 2',
      '${OrIf} $cccUnAsked == 3',
      'Abort',
      '${EndIf}',
      '${If} $cccUnAsked != 1',
      'StrCpy $cccUnAsked 1',
      'StrCpy $cccUnRemove 0',
      '${GetParameters} $0',
      'ClearErrors',
      '${GetOptions} $0 "--delete-app-data" $1',
      '${IfNot} ${Errors}',
      'StrCpy $cccUnRemove 1',
      '${EndIf}',
      'ClearErrors',
      '${EndIf}',
    ])
    const check = page.indexOf('${If} $cccUnRemove == 1')
    expect(page.slice(check, check + 6)).toEqual(['${If} $cccUnRemove == 1', '${NSD_Check} $cccUnDrop', '${Else}', '${NSD_Check} $cccUnKeep', '${EndIf}', 'nsDialogs::Show'])
    expect(functionBody(lines, 'un.CccDataPageLeave').map((l) => l.code)).toEqual([
      '${NSD_GetState} $cccUnDrop $0',
      '${If} $0 == ${BST_CHECKED}',
      'StrCpy $cccUnRemove 1',
      '${Else}',
      'StrCpy $cccUnRemove 0',
      '${EndIf}',
    ])
    // Nothing else writes the choice: the page, and the elevated copy taking
    // the answer the copy the user started gave (customUnInit), where only
    // the proven Remove them writes 1. Every way of writing a variable
    // counts (choiceWriters), not StrCpy alone.
    const writers = (v: string) => choiceWriters(lines, v).map((l) => `${l.fn ?? l.macro}: ${l.code}`)
    expect(writers('cccUnRemove')).toEqual([
      'customUnInit: StrCpy $cccUnRemove 0',
      'customUnInit: StrCpy $cccUnRemove 0',
      'customUnInit: StrCpy $cccUnRemove 1',
      'un.CccDataPage: StrCpy $cccUnRemove 0',
      'un.CccDataPage: StrCpy $cccUnRemove 1',
      'un.CccDataPageLeave: StrCpy $cccUnRemove 1',
      'un.CccDataPageLeave: StrCpy $cccUnRemove 0',
    ])
    expect(writers('cccUnAsked')).toEqual([
      'customUnInit: StrCpy $cccUnAsked 2',
      'customUnInit: StrCpy $cccUnAsked 3',
      'customUnInit: StrCpy $cccUnAsked 2',
      'un.CccDataPage: StrCpy $cccUnAsked 1',
    ])
    // The check itself sees a write by any instruction, by a function-like
    // call that answers in it, and by a macro handed the variable, and
    // leaves reads alone.
    const sample = analyse([
      '!macro M OUT',
      '  StrCpy ${OUT} 1',
      '!macroend',
      'Function F',
      '  IntOp $cccUnRemove 0 + 1',
      '  Pop $cccUnRemove',
      '  Exch $cccUnRemove',
      '  ReadRegStr $cccUnRemove HKCU "x" "y"',
      '  ${NSD_GetState} $cccUnDrop $cccUnRemove',
      '  !insertmacro M $cccUnRemove',
      '  ${If} $cccUnRemove == 1',
      '  ${EndIf}',
      '  Push $cccUnRemove',
      '  StrCpy $9 "$cccUnAsked:$cccUnRemove"',
      '  DetailPrint "$cccUnRemove"',
      'FunctionEnd',
    ].join('\n'))
    expect(choiceWriters(sample, 'cccUnRemove').map((l) => l.code)).toEqual([
      'IntOp $cccUnRemove 0 + 1',
      'Pop $cccUnRemove',
      'Exch $cccUnRemove',
      'ReadRegStr $cccUnRemove HKCU "x" "y"',
      '${NSD_GetState} $cccUnDrop $cccUnRemove',
      '!insertmacro M $cccUnRemove',
    ])
    // The page's variables exist in the uninstaller pass only.
    for (const v of varDefs(lines).filter((x) => /^cccUn/.test(x.name))) expect(v.passes, v.name).toEqual(['un'])
  })

  it('asks once: started with /allusers, as Windows\' uninstall entry starts it, or with only an install for everyone, it starts again as administrator before any page; started with no switch while one for this user is recorded too, the elevated copy takes the first copy\'s answer and skips both pages', () => {
    // Read from the pinned electron-builder: where an all-users uninstall
    // started without administrator rights starts itself again as
    // administrator depends first on the /allusers or /currentuser switch it
    // was started with, then on what is installed.
    const tpl = (f: string) => read('node_modules', 'app-builder-lib', 'templates', 'nsis', f)
    const clean = (s: string) => s.split('\n').map((l) => stripComment(l).trim()).filter((l) => l !== '')
    // This app's settings take the templates' assisted branch that reads both
    // installs, not the one forced to everyone, and start as this user when
    // both are there.
    const nsis = pkg().build.nsis
    expect(nsis.oneClick).toBe(false)
    expect(nsis.perMachine).not.toBe(true)
    expect(nsis.selectPerMachineByDefault).not.toBe(true)
    // setInstallModePerAllUsers starts the uninstaller again as administrator
    // when it is not one ...
    const mu = clean(tpl('multiUser.nsh'))
    const perAll = mu.indexOf('!macro setInstallModePerAllUsers')
    expect(perAll).toBeGreaterThan(-1)
    expect(mu.slice(perAll, perAll + 10)).toEqual([
      '!macro setInstallModePerAllUsers',
      'StrCpy $installMode all',
      'SetShellVarContext all',
      '!ifdef BUILD_UNINSTALLER',
      '${IfNot} ${UAC_IsAdmin}',
      'ShowWindow $HWNDPARENT ${SW_HIDE}',
      '!insertmacro UAC_RunElevated',
      'Quit',
      '${endif}',
      '!endif',
    ])
    // ... and initMultiUser, in un.onInit before any page, inserts it when
    // only the install for everyone is recorded. With one for this user too,
    // it starts as this user, and no page is skipped.
    const assisted = tpl('assistedInstaller.nsh')
    const ai = clean(assisted)
    const init = ai.indexOf('!macro initMultiUser')
    const initBody = ai.slice(init, ai.indexOf('!macroend', init))
    // The switch decides first: initMultiUser reads both installs from the
    // registry, then /allusers or /currentuser on the command line sets them
    // in their place, before the branch below reads them.
    const regRead = initBody.indexOf('ReadRegStr $perUserInstallationFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(regRead).toBeGreaterThan(initBody.indexOf('ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation'))
    const switches = initBody.indexOf('${GetParameters} $R0')
    expect(switches).toBeGreaterThan(regRead)
    expect(initBody.slice(switches, switches + 12)).toEqual([
      '${GetParameters} $R0',
      '${GetOptions} $R0 "/allusers" $R1',
      '${IfNot} ${Errors}',
      'StrCpy $hasPerMachineInstallation "1"',
      'StrCpy $hasPerUserInstallation "0"',
      '${EndIf}',
      '${GetOptions} $R0 "/currentuser" $R1',
      '${IfNot} ${Errors}',
      'StrCpy $hasPerMachineInstallation "0"',
      'StrCpy $hasPerUserInstallation "1"',
      '${EndIf}',
      '${if} $hasPerUserInstallation == "1"',
    ])
    // And Windows' own uninstall entry always carries one of the two: the
    // install writes /allusers or /currentuser into UninstallString.
    const inst = clean(tpl(join('include', 'installer.nsh')))
    const addInfo = inst.indexOf('!macro registryAddInstallInfo')
    const info = inst.slice(addInfo, inst.indexOf('!macroend', addInfo))
    const mode = info.indexOf('${if} $installMode == "all"')
    expect(info.slice(mode, mode + 8)).toEqual(['${if} $installMode == "all"', 'StrCpy $0 "/allusers"', 'StrCpy $1 ""', '${else}', 'StrCpy $0 "/currentuser"', 'StrCpy $1 ""', '${endIf}', 'WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayName "${UNINSTALL_DISPLAY_NAME}$1"'])
    expect(info).toContain('StrCpy $2 "$INSTDIR\\${UNINSTALL_FILENAME}"')
    expect(info).toContain('WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString \'"$2" $0\'')
    expect(info).toContain('WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" QuietUninstallString \'"$2" $0 /S\'')
    expect(info.filter((c) => /^StrCpy \$0\b/.test(c))).toEqual(['StrCpy $0 "/allusers"', 'StrCpy $0 "/currentuser"'])
    const onlyAll = initBody.indexOf('${elseif} $hasPerUserInstallation == "0"')
    expect(onlyAll).toBeGreaterThan(-1)
    expect(initBody.slice(onlyAll, onlyAll + 3)).toEqual(['${elseif} $hasPerUserInstallation == "0"', '${andif} $hasPerMachineInstallation == "1"', '!insertmacro setInstallModePerAllUsers'])
    const orElse = initBody.lastIndexOf('${else}')
    expect(initBody.slice(orElse)).toEqual([
      '${else}',
      '!ifdef INSTALL_MODE_PER_ALL_USERS',
      '!insertmacro setInstallModePerAllUsers',
      '!else',
      '!ifdef INSTALL_MODE_PER_ALL_USERS_DEFAULT',
      '!insertmacro setInstallModePerAllUsers',
      '!else',
      '!insertmacro setInstallModePerUser',
      '!endif',
      '!endif',
      '${endif}',
      '!endif',
    ])
    // With both installs, the install mode page comes after both pages, and
    // its leave function starts the copy for everyone as administrator.
    const welcome = assisted.indexOf('!insertmacro customUnWelcomePage')
    expect(welcome).toBeGreaterThan(-1)
    expect(assisted.indexOf('!insertmacro PAGE_INSTALL_MODE', welcome)).toBeGreaterThan(welcome)
    expect(assisted.indexOf('!insertmacro MUI_UNPAGE_INSTFILES', welcome)).toBeGreaterThan(assisted.indexOf('!insertmacro PAGE_INSTALL_MODE', welcome))
    const ui = clean(tpl('multiUserUi.nsh'))
    const leave = ui.indexOf('Function "${UNINSTALLER_FUNCPREFIX}${LEAVE}"')
    expect(leave).toBeGreaterThan(-1)
    expect(ui.slice(leave, ui.indexOf('FunctionEnd', leave))).toContain('!insertmacro UAC_RunElevated')
    // customUnInit is electron-builder's hook, last in un.onInit, after
    // initMultiUser and its check that quits an elevated copy without
    // administrator rights.
    const onInit = tpl('uninstaller.nsh').match(/^Function un\.onInit\n([\s\S]*?)^FunctionEnd/m)?.[1]
    const code = clean(onInit!)
    expect(code.slice(-3)).toEqual(['!ifmacrodef customUnInit', '!insertmacro customUnInit', '!endif'])
    expect(code.indexOf('!insertmacro initMultiUser')).toBeLessThan(code.indexOf('!insertmacro customUnInit'))

    // The answer comes from the first copy, and only a whole answer of the
    // page's ("1:" then Keep them or Remove them) is taken; anything else
    // leaves this copy to ask itself, Keep them first. Keep them is taken as
    // it is; Remove them only as the next case says.
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'customUnInit')).toEqual([
      'Push $6',
      'Push $7',
      'Push $8',
      'Push $9',
      'StrCpy $9 ""',
      '${If} ${UAC_IsInnerInstance}',
      '!insertmacro UAC_AsUser_Call Label cccUnAnswerThere ${UAC_SYNCREGISTERS}',
      '${EndIf}',
      '${If} $9 == "1:0"',
      'StrCpy $cccUnAsked 2',
      'StrCpy $cccUnRemove 0',
      '${ElseIf} $9 == "1:1"',
      'StrCpy $cccUnAsked 3',
      'StrCpy $cccUnRemove 0',
      // The folders that copy's page named, for the message on a refusal.
      'StrCpy $cccUnData "$7"',
      'StrCpy $cccUnRes "$6"',
      '!insertmacro CccRunsAsThisUser $8 $9',
      '${If} $9 == 1',
      '!insertmacro CccUserFolders $8 $9',
      '${If} $7 != ""',
      '${AndIf} $8 == $7',
      '${AndIf} $9 == $6',
      'StrCpy $cccUnAsked 2',
      'StrCpy $cccUnRemove 1',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      'Pop $9',
      'Pop $8',
      'Pop $7',
      'Pop $6',
      'Goto cccUnAnswerDone',
      'cccUnAnswerThere:',
      'StrCpy $9 "$cccUnAsked:$cccUnRemove"',
      "System::Call 'kernel32::GetCurrentProcessId() i .r8'",
      'StrCpy $7 "$cccUnData"',
      'StrCpy $6 "$cccUnRes"',
      'Return',
      'cccUnAnswerDone:',
    ])
    // A hook: this file never inserts it, so its UAC call compiles late.
    expect(lines.filter((l) => /^!insertmacro\s+"?customUnInit\b/.test(l.code))).toEqual([])
    // Both pages are skipped on either answer from there (2 taken, 3
    // refused), and only on those.
    expect(functionBody(lines, 'un.CccUnWelcomePre').map((l) => l.code)).toEqual(['${If} $cccUnAsked == 2', '${OrIf} $cccUnAsked == 3', 'Abort', '${EndIf}'])
    expect(lines.filter((l) => /\$cccUnAsked == [23]\b/.test(l.code)).map((l) => `${l.fn ?? l.macro}: ${l.code}`)).toEqual([
      // The refusal is said where the data would have gone (next case).
      'CccRemoveUserDataIfAsked: ${ElseIf} $cccUnAsked == 3',
      'un.CccUnWelcomePre: ${If} $cccUnAsked == 2',
      'un.CccUnWelcomePre: ${OrIf} $cccUnAsked == 3',
      'un.CccDataPage: ${If} $cccUnAsked == 2',
      'un.CccDataPage: ${OrIf} $cccUnAsked == 3',
    ])
    expect(lines.filter((l) => /^Abort\b/.test(l.code) && /^un\.Ccc/.test(l.fn ?? '')).map((l) => l.fn)).toEqual(['un.CccUnWelcomePre', 'un.CccDataPage'])
  })

  it('fails closed: the elevated copy acts on the first copy\'s Remove them only when that copy runs as the same Windows user and named the same two folders, and otherwise keeps the data and says so', () => {
    // An administrator's password typed for a standard user's uninstall makes
    // the elevated copy that administrator: another registry, other folders.
    const lines = analyse(readNsh())
    const un = bodyCode(lines, 'customUnInit')
    // The one write of Remove them there sits inside all three proofs: the
    // first copy runs as this user, its page named a data folder, and this
    // copy finds the same data and resources folders.
    const yes = un.filter((c) => c === 'StrCpy $cccUnRemove 1')
    expect(yes).toHaveLength(1)
    const at = un.indexOf('StrCpy $cccUnRemove 1')
    expect(enclosingBlocks(un, at)).toEqual([
      { open: ['${If} $7 != ""', '${AndIf} $8 == $7', '${AndIf} $9 == $6'], via: [] },
      { open: ['${If} $9 == 1'], via: [] },
      { open: ['${If} $9 == "1:0"'], via: ['${ElseIf} $9 == "1:1"'] },
    ])
    // The user is proved first, then the folders are read in this copy, and
    // the answer is marked taken (2) only beside the Remove them.
    expect(un.indexOf('!insertmacro CccRunsAsThisUser $8 $9')).toBe(un.indexOf('${If} $9 == 1') - 1)
    expect(un.indexOf('!insertmacro CccUserFolders $8 $9')).toBe(un.indexOf('${If} $9 == 1') + 1)
    expect(un[at - 1]).toBe('StrCpy $cccUnAsked 2')
    // Before any proof, the answer is Keep and marked refused (3), and the
    // two folders that page named are kept for the message on a refusal.
    const removeAnswer = un.indexOf('${ElseIf} $9 == "1:1"')
    expect(un.slice(removeAnswer, removeAnswer + 5)).toEqual(['${ElseIf} $9 == "1:1"', 'StrCpy $cccUnAsked 3', 'StrCpy $cccUnRemove 0', 'StrCpy $cccUnData "$7"', 'StrCpy $cccUnRes "$6"'])
    // What the first copy hands back: its answer, its own process id, and
    // the two folders its page named.
    const there = un.indexOf('cccUnAnswerThere:')
    expect(un.slice(there + 1, un.indexOf('Return', there))).toEqual([
      'StrCpy $9 "$cccUnAsked:$cccUnRemove"',
      "System::Call 'kernel32::GetCurrentProcessId() i .r8'",
      'StrCpy $7 "$cccUnData"',
      'StrCpy $6 "$cccUnRes"',
    ])

    // The user check: this copy's own SID, read as the app check reads it,
    // against the SID in the other process's token (CccProcessIsMine). Only
    // "this user's" is 1; "another user's" and "cannot tell" are both 0.
    const runs = bodyCode(lines, 'CccRunsAsThisUser')
    expect(runs).toEqual([
      'Push $0',
      'Push $1',
      'Push $2',
      'Push $6',
      'Push $R5',
      'Push $R6',
      'Push $R9',
      'System::Alloc 256',
      'Pop $R9',
      'System::Alloc 256',
      'Pop $R5',
      'StrCpy $R6 0',
      "System::Call 'kernel32::GetCurrentProcess() p .r0'",
      "System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2'",
      '${If} $2 != 0',
      "System::Call 'advapi32::GetTokenInformation(p r1, i 1, p R9, i 256, *i .r2) i .r2'",
      '${If} $2 != 0',
      "System::Call '*$R9(p .R6)'",
      '${EndIf}',
      "System::Call 'kernel32::CloseHandle(p r1)'",
      '${EndIf}',
      'StrCpy $2 0',
      '${If} $R6 != 0',
      '${AndIf} ${PID} > 0',
      '!insertmacro CccProcessIsMine "${PID}" $6',
      '${If} $6 == 1',
      'StrCpy $2 1',
      '${Else}',
      'StrCpy $2 0',
      '${EndIf}',
      '${EndIf}',
      'System::Free $R5',
      'System::Free $R9',
      'StrCpy ${OUT} $2',
      'Pop $R9',
      'Pop $R6',
      'Pop $R5',
      'Pop $6',
      'Pop $2',
      'Pop $1',
      'Pop $0',
    ])
    // The own-user read is the app check's, line for line.
    const close = bodyCode(lines, 'CccCloseAppCopies')
    const own = close.indexOf("System::Call 'kernel32::GetCurrentProcess() p .r0'")
    expect(own).toBeGreaterThan(-1)
    const ownRead = runs.indexOf("System::Call 'kernel32::GetCurrentProcess() p .r0'")
    expect(runs.slice(ownRead, ownRead + 9)).toEqual(close.slice(own, own + 9))

    // The refusal is said by the copy with the window, in place of the
    // removal, never beside it: in its details list, and in the message that
    // names the two folders (next cases). A refused answer has Keep
    // ($cccUnRemove 0), so the removal's own test is false on it.
    const asked = bodyCode(lines, 'CccRemoveUserDataIfAsked')
    const refusal = asked.indexOf('${ElseIf} $cccUnAsked == 3')
    expect(refusal).toBeGreaterThan(1)
    expect(asked.slice(refusal - 2, refusal + 13)).toEqual([
      '${If} $R0 == 1',
      '!insertmacro CccRemoveUserData $R8',
      '${ElseIf} $cccUnAsked == 3',
      'DetailPrint "Kept your settings, sessions and logs, although you chose Remove them. The uninstall then started again as administrator, and it could not confirm that it runs as the Windows user who chose, with the folders the page named, so it removed none of them."',
      '${If} $cccUnData != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnData"',
      '${EndIf}',
      '${If} $cccUnRes != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnRes"',
      '${EndIf}',
      '${If} $R8 == ""',
      'StrCpy $R8 "Your data and resources folders."',
      '${EndIf}',
      '${EndIf}',
      '${If} $R3 != 1',
    ])
    expect(un.filter((c) => c === 'StrCpy $cccUnAsked 3')).toHaveLength(1)
  })

  it('the page inserts no macro that uses a ccc variable: those are declared later, by customHeader, so -WX would fail the uninstaller pass', () => {
    // customHeader is inserted after this whole file, and the page is a
    // file-scope Function compiled where it stands. A $ccc variable there is
    // an unknown variable, a warning, and so a failed build.
    const lines = analyse(readNsh())
    const wrappers = macroWrappers(lines)
    const inserted = functionBody(lines, 'un.CccDataPage').flatMap((l) => insertedMacros(l.code, wrappers)).filter((m) => localMacros(lines).has(m))
    expect(inserted).toEqual(['CccUserFolders'])
    const used = reach(lines, 'CccUserFolders').filter((l) => /\$ccc/.test(l.code))
    expect(used.map((l) => `${l.macro}: ${l.code}`)).toEqual([])
  })

  it('customUnInstall removes the caches on every real uninstall and the data only when asked, never on an update, and the CONFIG question is gone', () => {
    const lines = analyse(readNsh())
    const body = bodyCode(lines, 'customUnInstall')
    const gate = body.indexOf('${IfNot} ${isUpdated}')
    expect(body.slice(gate)).toEqual([
      '${IfNot} ${isUpdated}',
      '!insertmacro RemoveUserHelperFolder',
      '!insertmacro RemoveUserCodexPickFolders',
      // The caches' folders still there come back in $R9 and go into the
      // data step's one message, whatever the data choice; $R9 is given back.
      'Push $R9',
      '!insertmacro RemoveUserCaches $R9',
      '!insertmacro CccRemoveUserDataIfAsked $R9',
      'Pop $R9',
      '${EndIf}',
    ])
    expect(body.filter((c) => /MessageBox|RMDir|CONFIG/.test(c))).toEqual([])
    // Each is inserted once, from where this says, and nowhere else.
    const inserts = lines
      .filter((l) => /^!insertmacro\s+"?(RemoveUserCaches(Here)?|CccRemoveUserData(IfAsked)?|CccRemoveInstallerCopy)\b/.test(l.code))
      .map((l) => `${l.macro}: ${l.code}`)
    expect(inserts).toEqual([
      'customInstall: !insertmacro CccRemoveInstallerCopy',
      'CccRemoveUserDataIfAsked: !insertmacro CccRemoveUserData $R8',
      'RemoveUserCaches: !insertmacro RemoveUserCachesHere ${LEFT}',
      'customUnInstall: !insertmacro RemoveUserCaches $R9',
      'customUnInstall: !insertmacro CccRemoveUserDataIfAsked $R9',
    ])
    // Between the two, nothing writes $R9: the data step's own macros leave
    // it alone, so what the caches left reaches the message whole.
    for (const m of [...reachableMacros('CccRemoveUserDataIfAsked', lines)]) {
      const b = bodyCode(lines, m)
      expect(b.filter((c) => nsisWrites(c).includes('$R9') || /^!insertmacro\b.*\s\$R9(\s|$)/.test(c)), m).toEqual([])
    }
  })

  it('the data goes only on Remove them, or on a silent run given --delete-app-data, and never on Setup\'s own run (/KEEP_APP_DATA)', () => {
    // Setup always runs the replaced version's uninstaller with
    // /KEEP_APP_DATA, and with --delete-app-data in place of --updated when
    // Setup itself was given that flag (electron-builder installUtil.nsh).
    const util = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'include', 'installUtil.nsh')
    expect(util.match(/ExecWait '"\$uninstallerFileName(?:Temp)?" \/S \/KEEP_APP_DATA \$0 _\?=\$installationDir' \$R0/g)).toHaveLength(2)
    expect(util).toContain('StrCpy $0 "$0 --delete-app-data"')
    expect(bodyCode(analyse(readNsh()), 'CccRemoveUserDataIfAsked')).toEqual([
      'Push $R0',
      'Push $R1',
      'Push $R2',
      'Push $R3',
      'Push $R8',
      'StrCpy $R0 0',
      'StrCpy $R8 ""',
      // Whether the run is silent, asked once.
      'StrCpy $R3 0',
      '${If} ${Silent}',
      'StrCpy $R3 1',
      '${EndIf}',
      '${GetParameters} $R1',
      'ClearErrors',
      '${GetOptions} $R1 "/KEEP_APP_DATA" $R2',
      '${If} ${Errors}',
      '${If} $R3 == 1',
      'ClearErrors',
      '${GetOptions} $R1 "--delete-app-data" $R2',
      '${IfNot} ${Errors}',
      'StrCpy $R0 1',
      '${EndIf}',
      '${ElseIf} $cccUnRemove == 1',
      'StrCpy $R0 1',
      '${EndIf}',
      '${EndIf}',
      'ClearErrors',
      '${If} $R0 == 1',
      '!insertmacro CccRemoveUserData $R8',
      // A Remove them the elevated copy refused (customUnInit): kept, and
      // said, naming each folder that page named, or a plain line for none.
      '${ElseIf} $cccUnAsked == 3',
      'DetailPrint "Kept your settings, sessions and logs, although you chose Remove them. The uninstall then started again as administrator, and it could not confirm that it runs as the Windows user who chose, with the folders the page named, so it removed none of them."',
      '${If} $cccUnData != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnData"',
      '${EndIf}',
      '${If} $cccUnRes != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnRes"',
      '${EndIf}',
      '${If} $R8 == ""',
      'StrCpy $R8 "Your data and resources folders."',
      '${EndIf}',
      '${EndIf}',
      // One message, on a run someone sees, when anything was kept, the
      // caches' folders still there after the removal included, whatever
      // the data choice.
      '${If} $R3 != 1',
      '!insertmacro CccAddStillThere $R8 "${CACHES}"',
      '${If} $R8 != ""',
      'MessageBox MB_OK|MB_ICONINFORMATION "Some of your data was kept because it could not be removed safely:$\\r$\\n$R8" /SD IDOK',
      '${EndIf}',
      '${EndIf}',
      'Pop $R8',
      'Pop $R3',
      'Pop $R2',
      'Pop $R1',
      'Pop $R0',
    ])
  })

  it('a drive\'s top folder holds every path on that drive: IsSameOrInside("X:\\", path) is 1 for each, so a Claude Code or Codex folder set to one refuses every folder there', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'IsSameOrInside')).toEqual([
      'StrCpy ${OUT} 0',
      '${If} "${PATH}" != ""',
      'StrLen $R7 "${DIR}"',
      'StrCpy $R6 "${PATH}" $R7',
      '${If} $R6 == "${DIR}"',
      // Where ${PATH} ends is told by its length, whatever character comes
      // after ${DIR} in it.
      'StrLen $R6 "${PATH}"',
      'StrCpy $R5 "${PATH}" 1 $R7',
      '${If} $R6 == $R7',
      '${OrIf} $R5 == "\\"',
      'StrCpy ${OUT} 1',
      // ${DIR} already ends at a separator, as "X:\" does.
      '${Else}',
      'StrCpy $R5 "${DIR}" 1 -1',
      '${If} $R5 == "\\"',
      'StrCpy ${OUT} 1',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
    ])
    // The pinned lines, step for step: StrLen, StrCpy's length (0 gives "")
    // and offset (-1 from the end), and == as StrCmp does (strCmp, above).
    const inside = (dir: string, path: string) => {
      if (strCmp(path, '')) return 0
      const head = dir.length === 0 ? '' : path.slice(0, dir.length)
      if (!strCmp(head, dir)) return 0
      const next = path.slice(dir.length, dir.length + 1)
      if (strCmp(String(path.length), String(dir.length)) || strCmp(next, '\\')) return 1
      return strCmp(dir.slice(-1), '\\') ? 1 : 0
    }
    // A folder whose name goes on past ${DIR}'s, whatever the next character
    // is, is beside it, not in it.
    const zwnj = String.fromCharCode(0x200c)
    for (const c of COUNT_AS_NOTHING) expect(inside('C:\\Users\\ab', `C:\\Users\\ab${c}cd`), `U+${c.charCodeAt(0).toString(16)}`).toBe(0)
    expect(inside(`C:\\Users\\ab${zwnj}cd`, `C:\\Users\\ab${zwnj}cd\\Data`)).toBe(1)
    expect(inside(`C:\\Users\\ab${zwnj}cd`, `C:\\Users\\ab${zwnj}cd`)).toBe(1)
    // The ports' compare is NSIS's: a test of the next character against ""
    // would take that folder for ${DIR} itself.
    expect(strCmp(zwnj, '')).toBe(true)
    expect(inside('C:\\', 'C:\\Users\\me\\Data')).toBe(1)
    expect(inside('c:\\', 'C:\\x')).toBe(1)
    expect(inside('C:\\', 'C:\\')).toBe(1)
    expect(inside('C:\\', 'D:\\x')).toBe(0)
    expect(inside('\\\\server\\share\\', '\\\\server\\share\\x')).toBe(1)
    // A folder that does not end in a separator still needs one after it.
    expect(inside('C:\\Users', 'C:\\Users\\me')).toBe(1)
    expect(inside('C:\\Users', 'C:\\Users')).toBe(1)
    expect(inside('C:\\Users', 'C:\\Users2')).toBe(0)
    expect(inside('C:\\Users', '')).toBe(0)
    // CanonPathPair keeps a drive's top folder as "X:\", so the canonical
    // comparisons (PathsOverlapCanon, IsSameOrInsideCanon) reach this case.
    const canon = bodyCode(lines, 'CanonPathPair')
    const trim = canon.indexOf('StrLen $cccCanonIdx "$cccCanonWork"')
    expect(canon.slice(trim, trim + 3)).toEqual(['StrLen $cccCanonIdx "$cccCanonWork"', '${If} $cccCanonIdx < 4', '${ExitDo}'])
    // And CccUserFolderUsable compares the folder with CLAUDE_CONFIG_DIR and
    // CODEX_HOME both ways, so one set to a drive's top folder refuses all.
    const usable = bodyCode(lines, 'CccUserFolderUsable')
    expect(usable.filter((c) => c === '!insertmacro PathsOverlapCanon "${DIR}" "$1" $0')).toHaveLength(2)
    expect(bodyCode(lines, 'PathsOverlap')).toEqual([
      '!insertmacro IsSameOrInside "${A}" "${B}" ${OUT}',
      '${If} ${OUT} != 1',
      '!insertmacro IsSameOrInside "${B}" "${A}" ${OUT}',
      '${EndIf}',
    ])
  })

  it('CanonPathPair copies the whole path, whatever characters it holds: the copy runs for the path\'s length, read once, and never hands back part of a path', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'CanonPathPair')).toEqual([
      'StrCpy ${OUT_PLAIN} ""',
      'StrCpy ${OUT_SHORT} ""',
      'StrLen $cccCanonTmp "${PATH}"',
      '${If} $cccCanonTmp > 0',
      'StrCpy $cccCanonWork ""',
      'StrCpy $cccCanonIdx 0',
      '${Do}',
      // The copy's one way out: the index reaches the length.
      '${If} $cccCanonIdx >= $cccCanonTmp',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $cccCanonChar "${PATH}" 1 $cccCanonIdx',
      '${If} $cccCanonChar == "/"',
      'StrCpy $cccCanonChar "\\"',
      '${EndIf}',
      'StrCpy $cccCanonWork "$cccCanonWork$cccCanonChar"',
      'IntOp $cccCanonIdx $cccCanonIdx + 1',
      '${Loop}',
      // Trailing separators, but never below "X:\".
      '${Do}',
      'StrLen $cccCanonIdx "$cccCanonWork"',
      '${If} $cccCanonIdx < 4',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $cccCanonChar "$cccCanonWork" 1 -1',
      '${If} $cccCanonChar != "\\"',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $cccCanonWork "$cccCanonWork" -1',
      '${Loop}',
      'StrCpy ${OUT_PLAIN} "$cccCanonWork"',
      'ClearErrors',
      'GetFullPathName /SHORT $cccCanonTmp "$cccCanonWork"',
      '${If} ${Errors}',
      '${OrIf} $cccCanonTmp == ""',
      'StrCpy ${OUT_SHORT} "$cccCanonWork"',
      '${Else}',
      'StrCpy ${OUT_SHORT} "$cccCanonTmp"',
      '${EndIf}',
      'ClearErrors',
      '${EndIf}',
    ])
    // The plain spelling, step for step: StrLen, StrCpy of one character at
    // the index, and == as StrCmp does (strCmp, above).
    const plain = (path: string) => {
      const len = path.length
      if (!(len > 0)) return ''
      let work = ''
      for (let i = 0; ; i++) {
        if (i >= len) break
        const c = path.slice(i, i + 1)
        work += strCmp(c, '/') ? '\\' : c
      }
      while (work.length >= 4 && strCmp(work.slice(-1), '\\')) work = work.slice(0, -1)
      return work
    }
    const zwnj = String.fromCharCode(0x200c)
    const data = `C:\\Users\\ab${zwnj}cd\\AppData\\Local\\AI Code Conductor`
    expect(plain(data)).toBe(data)
    for (const c of COUNT_AS_NOTHING) {
      const p = `C:\\Users\\ab${c}cd\\Data`
      expect(plain(p), `U+${c.charCodeAt(0).toString(16)}`).toBe(p)
      // Each compares equal to "", so only a copy that runs for the length
      // reads past it.
      expect(strCmp(c, '')).toBe(true)
    }
    expect(plain(`C:/Users/ab${zwnj}cd/Data/`)).toBe(`C:\\Users\\ab${zwnj}cd\\Data`)
    expect(plain('C:\\')).toBe('C:\\')
    expect(plain('')).toBe('')
    // A long path comes back whole, never a part of it: no NSIS string is
    // longer than NSIS_MAX_STRLEN, so the copy needs no other bound.
    const long = `C:\\${'a'.repeat(600)}\\Data`
    expect(plain(long)).toBe(long)
    // The scratch it writes before it reads the path is its own: no caller
    // hands it, or a macro that hands it on, one of the $cccCanon* variables.
    const inputs = lines.filter((l) => /^!insertmacro (CanonPathPair|PathsOverlapCanon|IsSameOrInsideCanon|CccSameFolder)\b/.test(l.code))
    expect(inputs.length).toBeGreaterThan(10)
    const handed = (code: string) => nsisArgs(code.replace(/^!insertmacro \S+\s*/, '')).slice(0, /^!insertmacro CanonPathPair\b/.test(code) ? 1 : 2)
    expect(inputs.filter((l) => handed(l.code).some((a) => a.includes('$cccCanon'))).map((l) => l.code)).toEqual([])
  })

  it('no loop over a path, a name, a folder\'s entries or the notes in the removal code, and no search anywhere in the file, ends on a compare with "": each runs for the length it read, so a path holding any character is read whole and a search reads every entry', () => {
    const lines = analyse(readNsh())
    // A test against "" of a value read at a moving position (one character,
    // or a few, at an index the loop moves), or of the name a search found
    // (FindFirst or FindNext): lstrcmpi counts some characters as nothing,
    // so a name made only of them compares equal to "" and would end the
    // search with the rest of the folder unread. Any
    // test LogicLib or StrCmp makes, the operands either way round, quoted
    // or not, with == or !=, case counting or not, of a variable whose last
    // write above the test is such a read.
    const endsOnEmpty = (body: string[]) => {
      const moving = (c: string) => /^StrCpy \$\w+ "[^"]*" \d+ \$\{?\w+\}?$/.test(c) || /^Find(?:First|Next)\s/.test(c)
      const operand = String.raw`("[^"]*"|'[^']*'|\x60[^\x60]*\x60|\S+)`
      const logic = new RegExp(String.raw`^\$\{(?:If|IfNot|Unless|ElseIf|ElseIfNot|ElseUnless|AndIf|AndIfNot|AndUnless|OrIf|OrIfNot|OrUnless|While|DoWhile|DoUntil|LoopWhile|LoopUntil)\} ${operand} S?[!=]= ${operand}$`)
      const cmp = new RegExp(String.raw`^StrCmpS? ${operand} ${operand}(?:\s|$)`)
      const unquote = (s: string) => /^(["'\x60])(.*)\1$/.exec(s)?.[2] ?? s
      return body.filter((c, i) => {
        const m = logic.exec(c) ?? cmp.exec(c)
        if (!m) return false
        const [a, b] = [unquote(m[1]), unquote(m[2])]
        const v = a === '' ? b : b === '' ? a : ''
        if (!/^\$(?:\w+|\{\w+\})$/.test(v)) return false
        for (let j = i - 1; j >= 0; j--) if (nsisWrites(body[j]).includes(v)) return moving(body[j])
        return false
      })
    }
    // The check itself, on the shapes it is for.
    expect(endsOnEmpty(['StrCpy $cccCanonChar "${PATH}" 1 $cccCanonIdx', '${If} $cccCanonChar == ""', '${ExitDo}', '${EndIf}'])).toEqual(['${If} $cccCanonChar == ""'])
    expect(endsOnEmpty(['StrCpy $1 "${DIR}\\" 4 $0', '${If} $1 == ""'])).toEqual(['${If} $1 == ""'])
    expect(endsOnEmpty(['StrCpy $R7 "${LIST}" 1 ${POS}', '${OrIf} $R7 == ""'])).toEqual(['${OrIf} $R7 == ""'])
    expect(endsOnEmpty(['StrCpy $2 "$9" 1 $0', 'StrCmp $2 "" done'])).toEqual(['StrCmp $2 "" done'])
    expect(endsOnEmpty(['StrLen $3 "$9"', 'StrCpy $2 "$9" 1 $0', '${If} $0 >= $3', '${ElseIf} $2 == "|"'])).toEqual([])
    // The operands turned round, quoted, case counting, != and the other
    // LogicLib tests.
    const walkedAt = 'StrCpy $1 "${DIR}" 1 $0'
    for (const test of ['${If} "" == $1', '${If} "$1" == ""', '${If} $1 S== ""', '${If} $1 == ``', '${Unless} $1 == ""', '${IfNot} $1 != ""', '${AndIf} "" S!= "$1"', '${DoWhile} $1 != ""', '${LoopUntil} $1 == ""', 'StrCmp "" $1 done', 'StrCmpS "$1" "" 0 done']) {
      expect(endsOnEmpty([walkedAt, test]), test).toEqual([test])
    }
    // A search's name, from FindFirst or FindNext.
    expect(endsOnEmpty(['FindFirst $3 $4 "$2\\*.*"', '${If} $4 == ""'])).toEqual(['${If} $4 == ""'])
    expect(endsOnEmpty(['FindNext $R2 $R3', '${If} "" == "$R3"'])).toEqual(['${If} "" == "$R3"'])
    // What is not such a test: the length read, a value no loop moves, and
    // a compare with something else.
    expect(endsOnEmpty(['FindFirst $3 $4 "$2\\*.*"', 'StrLen $5 "$4"', '${If} $5 < 1'])).toEqual([])
    expect(endsOnEmpty(['StrCpy $1 "x"', '${If} $1 == ""'])).toEqual([])
    expect(endsOnEmpty([walkedAt, 'ReadEnvStr $1 CODEX_HOME', '${If} $1 != ""'])).toEqual([])
    expect(endsOnEmpty(['FindFirst $3 $4 "$2\\*.*"', '${If} $4 == "."'])).toEqual([])
    // Everything the caches, the data removal, the hand-over, Setup's copy
    // and the leftovers report reach.
    const roots = ['RemoveUserCaches', 'CccRemoveUserDataIfAsked', 'customUnInit', 'CccRemoveInstallerCopy', 'CccReportLeftFiles']
    const names = [...new Set(roots.flatMap((r) => [...reachableMacros(r, lines)]))]
    expect(names).toEqual(expect.arrayContaining(['CanonPathPair', 'IsSameOrInside', 'CccUserFolderUsable', 'CccPrintHelperNotes', 'CccRemoveTree', 'CccRemoveAppNamesIn', 'CccAddStillThere', 'CccIsOwnFolder', 'RemoveUserCachesHere', 'CccReportLeftFiles']))
    // The searches it reaches: the climb's listing of the folder above, the
    // walk, the app's names, the staged updates twice, and once more through
    // the \\?\ spelling for an updates folder whose path is too long to read
    // otherwise, and the leftovers report.
    const removalSearches = [
      'CccUserFolderUsable: FindFirst $0 $R5 "$2\\*.*"',
      'CccRemoveTree: FindFirst $3 $4 "$2\\*.*"',
      'CccRemoveAppNamesIn: FindFirst $4 $5 "${DIR}\\*.*"',
      'RemoveUserCachesHere: FindFirst $R2 $R3 "$R0\\ccc-upd-*"',
      'RemoveUserCachesHere: FindFirst $R2 $R3 "$R0\\ccc-upd-*"',
      'RemoveUserCachesHere: FindFirst $R2 $R3 "$R1\\ccc-upd-*"',
      'CccReportLeftFiles: FindFirst $4 $5 "$3\\*.*"',
    ]
    expect(names.flatMap((m) => bodyCode(lines, m).filter((c) => /^FindFirst\b/.test(c)).map((c) => `${m}: ${c}`)).sort()).toEqual([...removalSearches].sort())
    expect(names.flatMap((m) => endsOnEmpty(bodyCode(lines, m)).map((c) => `${m}: ${c}`))).toEqual([])
    // And every other search in the file, in either pass: the helper
    // clean-up and its half-made ConPTY copies, the Codex pick folders, and
    // Setup's proof that a folder holds an old install.
    // Each ends on a name of no length too. Every search is in a macro.
    expect(lines.filter((l) => /^FindFirst\b/.test(l.code) && l.macro === null).map((l) => l.code)).toEqual([])
    const searching = [...localMacros(lines).keys()].filter((m) => bodyCode(lines, m).some((c) => /^FindFirst\b/.test(c)))
    expect(searching.flatMap((m) => bodyCode(lines, m).filter((c) => /^FindFirst\b/.test(c)).map((c) => `${m}: ${c}`)).sort()).toEqual([
      ...removalSearches,
      'customHeader: FindFirst $cccProveHandle $cccProveName "$cccProveCur\\Uninstall *.exe"',
      'customHeader: FindFirst $cccProveHandle $cccProveName "$cccProveCur\\*.*"',
      'CccRemoveHelperOwnFolder: FindFirst $R2 $R3 "$R8\\.new-*"',
      'RemoveUserHelperFolderHere: FindFirst $R2 $R3 "$R0\\*.*"',
      'RemoveUserCodexPickFoldersHere: FindFirst $R1 $R2 "$R0\\ccc-codex-pick-*"',
      'RemoveUserCodexPickFoldersHere: FindFirst $R4 $R8 "$R3\\*.*"',
      'RemoveUserCodexPickFoldersHere: FindFirst $R4 $R8 "$R3\\*.*"',
    ].sort())
    expect(searching.flatMap((m) => endsOnEmpty(bodyCode(lines, m)).map((c) => `${m}: ${c}`))).toEqual([])
    // And Setup's scan of an UninstallString for the path in its quotes
    // (CccGetInQuotes): it reads a path from the registry one character at
    // a time and runs for that path's length, read once with StrLen, so an
    // install path holding a character lstrcmpi counts as nothing still
    // names its uninstaller, and the record is not taken for one that names
    // none. Over every macro and Function in the file,
    // the only loops that read one character at a time and end on "" read
    // a string this file makes itself, never a path: CccCharIn a set of
    // characters written out in each call, and CccNextPair the "pid:start,"
    // lists the app-running check builds from process numbers.
    const everyBody = [...localMacros(lines).keys()].map((m) => [m, bodyCode(lines, m)] as const)
    const fns = [...new Set(lines.filter((l) => !l.macro && l.fn).map((l) => l.fn as string))]
    const allBodies = [...everyBody, ...fns.map((f) => [f, functionBody(lines, f).map((l) => l.code)] as const)]
    expect(fns.length).toBeGreaterThan(3)
    expect(allBodies.flatMap(([m, body]) => endsOnEmpty(body).map((c) => `${m}: ${c}`))).toEqual([
      'CccCharIn: ${If} $0 == ""',
      'CccNextPair: ${OrIf} $R7 == ""',
    ])
    expect(lines.filter((l) => /^!insertmacro CccCharIn\b/.test(l.code)).map((l) => nsisArgs(l.code.replace(/^!insertmacro CccCharIn\s+/, ''))[1]).filter((set) => !/^[0-9A-Za-z.]+$/.test(set))).toEqual([])
    expect(bodyCode(lines, 'CccGetInQuotes')).toEqual([
      'StrCpy ${OUT} ""',
      'StrCpy $cccQuoteWork "${STR}"',
      'StrCpy $cccQuoteChar "$cccQuoteWork" 1',
      '${If} $cccQuoteChar == \'"\'',
      'StrCpy $cccQuoteWork "$cccQuoteWork" "" 1',
      'StrLen $cccQuoteLen "$cccQuoteWork"',
      'StrCpy $cccQuoteIdx 0',
      '${Do}',
      // The scan's end with no closing quote: the index reaches the length.
      '${If} $cccQuoteIdx >= $cccQuoteLen',
      'StrCpy $cccQuoteIdx 0',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $cccQuoteChar "$cccQuoteWork" 1 $cccQuoteIdx',
      '${If} $cccQuoteChar == \'"\'',
      '${ExitDo}',
      '${EndIf}',
      'IntOp $cccQuoteIdx $cccQuoteIdx + 1',
      '${If} $cccQuoteIdx > 512',
      'StrCpy $cccQuoteIdx 0',
      '${ExitDo}',
      '${EndIf}',
      '${Loop}',
      '${If} $cccQuoteIdx > 0',
      'StrCpy ${OUT} "$cccQuoteWork" $cccQuoteIdx',
      '${EndIf}',
      '${EndIf}',
    ])
    // The same steps in JS, == as StrCmp does (strCmp, above): a path with a
    // zero-width non-joiner in it comes back whole, and a string with no
    // closing quote gives "".
    const inQuotes = (str: string) => {
      if (!strCmp(str.slice(0, 1), '"')) return ''
      const work = str.slice(1)
      const len = work.length
      let idx = 0
      for (;;) {
        if (idx >= len) { idx = 0; break }
        if (strCmp(work.slice(idx, idx + 1), '"')) break
        idx++
        if (idx > 512) { idx = 0; break }
      }
      return idx > 0 ? work.slice(0, idx) : ''
    }
    const zwnjPath = `C:\\Users\\ab${String.fromCharCode(0x200c)}cd\\AppData\\Local\\Programs\\AI Code Conductor\\Uninstall AI Code Conductor.exe`
    expect(inQuotes(`"${zwnjPath}" /currentuser`)).toBe(zwnjPath)
    expect(inQuotes('"C:\\x\\Uninstall AI Code Conductor.exe')).toBe('')
    expect(inQuotes('C:\\x\\Uninstall AI Code Conductor.exe')).toBe('')
    // FileFunc's GetParent and GetFileName read a path back from its end and
    // stop at a compare with "". Of all that code only CccIsOwnFolder uses
    // them, and it answers "the app's own" (2) only for an exact name of the
    // app's, so a name it does not read whole keeps more, never less.
    expect(names.flatMap((m) => bodyCode(lines, m).filter((c) => /\$\{(?:GetParent|GetFileName|GetBaseName|GetFileExt|GetRoot)\}/.test(c)).map((c) => `${m}: ${c}`))).toEqual([
      'CccIsOwnFolder: ${GetFileName} "${DIR}" $0',
      'CccIsOwnFolder: ${GetParent} "${DIR}" $2',
      'CccIsOwnFolder: ${GetFileName} "$2" $2',
    ])
    expect(bodyCode(lines, 'CccIsOwnFolder').filter((c) => /^StrCpy \$\{OUT\}/.test(c))).toEqual(['StrCpy ${OUT} 0', 'StrCpy ${OUT} 2', 'StrCpy ${OUT} 2'])
    // The notes printer the caches share with the helper clean-up, line for
    // line: it reads the notes for their length.
    expect(bodyCode(lines, 'CccPrintHelperNotes')).toEqual([
      'Push $0',
      'Push $1',
      'Push $2',
      'Push $3',
      'StrLen $3 "$9"',
      'StrCpy $0 0',
      'StrCpy $1 ""',
      '${Do}',
      'StrCpy $2 "$9" 1 $0',
      '${If} $0 >= $3',
      '${If} $1 != ""',
      'DetailPrint "$1"',
      '${EndIf}',
      '${ExitDo}',
      '${ElseIf} $2 == "|"',
      'DetailPrint "$1"',
      'StrCpy $1 ""',
      '${Else}',
      'StrCpy $1 "$1$2"',
      '${EndIf}',
      'IntOp $0 $0 + 1',
      '${Loop}',
      'Pop $3',
      'Pop $2',
      'Pop $1',
      'Pop $0',
    ])
  })

  it('electron-builder\'s own step for --delete-app-data, which runs after this file\'s, finds no flag, so the choice made here is final: Keep them, Setup\'s own run and a refused Remove them keep the data', () => {
    const tpl = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'uninstaller.nsh')
    const clean = (s: string) => s.split('\n').map((l) => stripComment(l).trim()).filter((l) => l !== '')
    const sectionAt = tpl.indexOf('Section "un.${UNINSTALL_SECTION_NAME}"')
    expect(sectionAt).toBeGreaterThan(-1)
    const section = clean(tpl.slice(sectionAt, tpl.indexOf('SectionEnd', sectionAt)))
    // The order in the uninstall section: this file's hooks, then that step,
    // then the uninstall entry goes. No hook of this file runs after the step.
    const un = section.indexOf('!insertmacro customUnInstall')
    const rf = section.indexOf('!insertmacro customRemoveFiles')
    const step = section.indexOf('Var /GLOBAL isDeleteAppData')
    expect(un).toBeGreaterThan(-1)
    expect(rf).toBeGreaterThan(un)
    expect(step).toBeGreaterThan(rf)
    expect(section.indexOf('DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"')).toBeGreaterThan(step)
    expect(section.slice(step).filter((c) => /^!insertmacro\s+custom/.test(c) || /^!ifmacrodef\s+custom/.test(c))).toEqual([])
    // The step, as pinned: it takes the flag from $CMDLINE (GetParameters,
    // then GetOptions), or from electron-builder's deleteAppDataOnUninstall
    // option, which this app does not set, and then removes with RMDir /r.
    expect(section.slice(step, step + 17)).toEqual([
      'Var /GLOBAL isDeleteAppData',
      'StrCpy $isDeleteAppData "0"',
      'ClearErrors',
      '${GetParameters} $R0',
      '${GetOptions} $R0 "--delete-app-data" $R1',
      '${if} ${Errors}',
      '!ifdef DELETE_APP_DATA_ON_UNINSTALL',
      '${ifNot} ${isUpdated}',
      'StrCpy $isDeleteAppData "1"',
      '${endif}',
      '!endif',
      '${else}',
      'StrCpy $isDeleteAppData "1"',
      '${endIf}',
      '${if} $isDeleteAppData == "1"',
      '${if} $installMode == "all"',
      'SetShellVarContext current',
    ])
    expect(section.filter((c) => /^StrCpy \$isDeleteAppData/.test(c))).toEqual(['StrCpy $isDeleteAppData "0"', 'StrCpy $isDeleteAppData "1"', 'StrCpy $isDeleteAppData "1"'])
    expect(pkg().build.nsis.deleteAppDataOnUninstall).not.toBe(true)
    // After customRemoveFiles, the step's GetParameters is the one thing in
    // the uninstall section that reads the command line.
    const readsCmdline = (c: string) => /GetParameters|GetOptions|CMDLINE/.test(c)
    expect(section.slice(rf + 1).filter(readsCmdline)).toEqual(['${GetParameters} $R0', '${GetOptions} $R0 "--delete-app-data" $R1'])
    // And nothing runs after the section that could: every line of every
    // pinned template that reads it is one of these, the rest run in
    // .onInit or un.onInit (initMultiUser is inserted only there), before
    // any section; and this file defines no hook that runs after the section.
    const tplDir = join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis')
    const tplFiles = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? tplFiles(join(d, e.name)) : /\.ns[hi]$/.test(e.name) ? [join(d, e.name)] : [])
    const readers: string[] = []
    for (const f of tplFiles(tplDir)) {
      for (const l of readFileSync(f, 'utf-8').replace(/\r\n/g, '\n').split('\n')) {
        const c = stripComment(l).trim()
        if (readsCmdline(c)) readers.push(`${f.slice(tplDir.length + 1).replace(/\\/g, '/')}: ${c}`)
      }
    }
    expect(readers.sort()).toEqual([
      'assistedInstaller.nsh: ${GetOptions} $R0 "/allusers" $R1',
      'assistedInstaller.nsh: ${GetOptions} $R0 "/currentuser" $R1',
      'assistedInstaller.nsh: ${GetParameters} $R0',
      'uninstaller.nsh: ${GetOptions} $R0 "--delete-app-data" $R1',
      'uninstaller.nsh: ${GetOptions} $R0 "/S" $R1',
      'uninstaller.nsh: ${GetParameters} $R0',
      'uninstaller.nsh: ${GetParameters} $R0',
    ])
    const assisted = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'assistedInstaller.nsh')
    const initMu = assisted.slice(assisted.indexOf('!macro initMultiUser'), assisted.indexOf('!macroend', assisted.indexOf('!macro initMultiUser')))
    expect(initMu).toContain('${GetParameters} $R0')
    expect(assisted.split('${GetParameters}').length - 1, 'GetParameters only in initMultiUser').toBe(1)
    const unOnInit = tpl.slice(tpl.indexOf('Function un.onInit'), tpl.indexOf('FunctionEnd', tpl.indexOf('Function un.onInit')))
    expect(unOnInit).toContain('${GetParameters} $R0')
    expect(unOnInit).toContain('!insertmacro initMultiUser')
    expect(tplFiles(tplDir).flatMap((f) => readFileSync(f, 'utf-8').split(/\r?\n/).filter((l) => /^\s*!insertmacro initMultiUser\b/.test(l)))).toHaveLength(2)
    expect(read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'installer.nsi')).toMatch(/Function \.onInit[\s\S]*?!insertmacro initMultiUser[\s\S]*?FunctionEnd/)
    expect(tpl.slice(tpl.indexOf('SectionEnd', sectionAt)).split('\n').map((l) => stripComment(l).trim()).filter((l) => l !== '')).toEqual(['SectionEnd', '!ifmacrodef customUnInstallSection', '!insertmacro customUnInstallSection', '!endif'])

    // customRemoveFiles ends with CccClearCommandLine, after the report,
    // which reads the flag first; nothing else inserts it.
    const lines = analyse(readNsh())
    expect(lines.filter((l) => /^!macro\s+customUnInstallSection\b/.test(l.code))).toEqual([])
    expect(bodyCode(lines, 'customRemoveFiles').slice(-2)).toEqual(['!insertmacro CccReportLeftFiles', '!insertmacro CccClearCommandLine'])
    expect(lines.filter((l) => /^!insertmacro\s+"?CccClearCommandLine\b/.test(l.code)).map((l) => l.macro)).toEqual(['customRemoveFiles'])
    // It clears the command line, and nothing else in this file writes it.
    const clearCode = bodyCode(lines, 'CccClearCommandLine')
    expect(clearCode).toEqual(['StrCpy $CMDLINE ""'])
    expect(lines.filter((l) => /\$CMDLINE\b/.test(l.code) && nsisWrites(l.code).includes('$CMDLINE')).map((l) => `${l.macro}: ${l.code}`)).toEqual(['CccClearCommandLine: StrCpy $CMDLINE ""'])
    // This file reads the command line in three places, each before the
    // clear: the Your data page, the data step in customUnInstall, and the
    // report just before it in customRemoveFiles.
    expect(lines.filter((l) => /GetParameters|\$CMDLINE/.test(l.code) && !/^StrCpy \$CMDLINE ""$/.test(l.code)).map((l) => l.fn ?? l.macro)).toEqual(['CccRemoveUserDataIfAsked', 'un.CccDataPage', 'CccReportLeftFiles'])
    // The step's view, step for step: FileFunc's GetParameters (NSIS
    // 3.0.4.1) over what is left in $CMDLINE. Before the clear it hands the
    // step whatever followed the program's path, in any spelling; after it,
    // nothing at all, whatever the command line held.
    const getParameters = (cmdline: string) => {
      if (cmdline === '') return ''
      const len = cmdline.length
      const sep = cmdline.slice(0, 1) === '"' ? '"' : ' '
      let i = 2
      while (i < len) {
        const c = cmdline.slice(i, i + 1)
        i += 1
        if (c === sep) break
      }
      while (i < len && cmdline.slice(i, i + 1) === ' ') i += 1
      let out = cmdline.slice(i)
      while (out.slice(-1) === ' ') out = out.slice(0, -1)
      return out
    }
    const cleared = /^StrCpy \$CMDLINE "(.*)"$/.exec(clearCode[0])![1]
    const exe = '"C:\\Users\\me\\AppData\\Local\\Temp\\~nsuA.tmp\\Un_A.exe"'
    for (const cmd of [
      `${exe} /S /KEEP_APP_DATA --delete-app-data`,
      `${exe} --DELETE-APP-DATA`,
      `${exe} --delete-app-\u3372ta `,
      `${exe} /allusers --updated --keep-shortcuts`,
    ]) {
      expect(getParameters(cmd), cmd).not.toBe('')
      expect(getParameters(cleared), cmd).toBe('')
    }
    expect(getParameters(`${exe} --delete-app-\u3372ta `)).toBe('--delete-app-\u3372ta')
    // electron-builder's own flag tests read the process's command line
    // through StdUtils, not $CMDLINE, so the rewrite changes none of them.
    const gen = read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'nsisScriptGenerator.js')
    expect(gen).toContain('$\\{StdUtils.TestParameter} $R9 "${flagName}"')
    const target = read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js')
    expect(target).toContain('scriptGenerator.flags(["updated", "force-run", "keep-shortcuts", "no-desktop-shortcut", "delete-app-data", "allusers", "currentuser"]);')
    // The app's own Electron folder is claude-conductor, which the data
    // removal takes on Remove them, and its data folder is in the local app
    // data folder: AI Code Conductor in the roaming one is not the app's.
    expect(read('src', 'main', 'app-menu.ts')).toContain("app.name is the npm package name ('claude-conductor', frozen for the")
    expect(read('src', 'main', 'data-paths.ts')).toContain("brand: path.join(localAppData, 'AI Code Conductor')")
  })

  it('when Remove them was chosen and anything was kept, a run someone sees says so once, before the uninstall finishes, naming the folders; a silent run keeps its details lines only', () => {
    // electron-builder never shows the uninstaller's details list, so a line
    // there is not seen: one message is.
    const common = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'common.nsh')
    expect(common).toMatch(/!ifdef BUILD_UNINSTALLER\n\s*ShowUninstDetails nevershow\n\s*!endif/)
    const lines = analyse(readNsh())
    expect(lines.filter((l) => /^(SetDetailsView|ShowUninstDetails)\b/.test(l.code) || /MUI_UNFINISHPAGE_NOAUTOCLOSE/.test(l.code))).toEqual([])
    // The only message box the uninstall reaches is that one: it asks
    // nothing, shows on a run someone sees, and is never stopped for.
    const all = reach(lines, 'RemoveUserCaches', 'CccRemoveUserDataIfAsked', 'customUnInit', 'CccClearCommandLine')
    expect(all.filter((l) => /\bMessageBox\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveUserDataIfAsked: MessageBox MB_OK|MB_ICONINFORMATION "Some of your data was kept because it could not be removed safely:$\\r$\\n$R8" /SD IDOK',
    ])
    const asked = bodyCode(lines, 'CccRemoveUserDataIfAsked')
    const box = asked.findIndex((c) => /^MessageBox\b/.test(c))
    expect(enclosingBlocks(asked, box)).toEqual([{ open: ['${If} $R8 != ""'], via: [] }, { open: ['${If} $R3 != 1'], via: [] }])
    // After the removal and the refusal, which fill $R8, and after the
    // caches' folders still there join it, on a run someone sees, whatever
    // the data choice (outside the removal's branch). Nothing writes $R8 but
    // them and its clearing at the top.
    const caches = asked.indexOf('!insertmacro CccAddStillThere $R8 "${CACHES}"')
    expect(caches).toBeGreaterThan(-1)
    expect(box).toBeGreaterThan(asked.indexOf('!insertmacro CccRemoveUserData $R8'))
    expect(box).toBeGreaterThan(asked.lastIndexOf('StrCpy $R8 "Your data and resources folders."'))
    expect(box).toBeGreaterThan(caches)
    expect(enclosingBlocks(asked, caches)).toEqual([{ open: ['${If} $R3 != 1'], via: [] }])
    expect(asked.filter((c) => nsisWrites(c).includes('$R8') || /^!insertmacro\b.*\s\$R8(\s|$)/.test(c))).toEqual([
      'StrCpy $R8 ""',
      '!insertmacro CccRemoveUserData $R8',
      '!insertmacro CccKeptFolder $R8 "$cccUnData"',
      '!insertmacro CccKeptFolder $R8 "$cccUnRes"',
      'StrCpy $R8 "Your data and resources folders."',
      '!insertmacro CccAddStillThere $R8 "${CACHES}"',
      'Pop $R8',
    ])
    // Each folder the caches left goes on only if it is still there now (the
    // removal may have taken an updates folder they left), one a line.
    expect(bodyCode(lines, 'CccAddStillThere')).toEqual([
      'Push $0',
      'Push $1',
      'Push $2',
      'Push $3',
      'StrLen $3 "${FROM}"',
      'StrCpy $0 0',
      'StrCpy $1 ""',
      '${Do}',
      'StrCpy $2 "${FROM}" 1 $0',
      '${If} $0 >= $3',
      '${OrIf} $2 == "$\\r"',
      '${If} $1 != ""',
      // Still there, or too long to check: nothing could have removed a
      // folder whose path is 260 characters or more.
      'StrLen $2 "$1\\*.*"',
      '${If} ${FileExists} "$1\\*.*"',
      '${OrIf} $2 >= 260',
      '!insertmacro CccKeptFolder ${LIST} "$1"',
      '${EndIf}',
      '${EndIf}',
      'StrCpy $1 ""',
      '${If} $0 >= $3',
      '${ExitDo}',
      '${EndIf}',
      '${ElseIf} $2 != "$\\n"',
      'StrCpy $1 "$1$2"',
      '${EndIf}',
      'IntOp $0 $0 + 1',
      '${Loop}',
      'Pop $3',
      'Pop $2',
      'Pop $1',
      'Pop $0',
    ])
    // The pinned lines, step for step, over a list as CccKeptFolder makes it.
    const stillThere = (from: string, there: (d: string) => boolean) => {
      const out: string[] = []
      let line = ''
      for (let i = 0; ; i++) {
        const c = from.slice(i, i + 1)
        if (i >= from.length || c === '\r') {
          if (line !== '' && (there(line) || `${line}\\*.*`.length >= 260)) out.push(line)
          line = ''
          if (i >= from.length) break
        } else if (c !== '\n') {
          line += c
        }
      }
      return out
    }
    const temp = 'C:\\Users\\me\\AppData\\Local\\Temp'
    const upd = 'C:\\Users\\me\\AppData\\Local\\AI Code Conductor\\updates'
    expect(stillThere(`${temp}\\chrome-debug-9222\r\n${temp}\\edge-debug-9222\r\n${upd}`, (d) => d !== upd)).toEqual([`${temp}\\chrome-debug-9222`, `${temp}\\edge-debug-9222`])
    expect(stillThere(upd, () => true)).toEqual([upd])
    expect(stillThere('', () => true)).toEqual([])
    // An updates folder too long to check stays on, though FileExists cannot see it.
    const longUpd = `C:\\Users\\me\\${'d'.repeat(230)}\\AI Code Conductor\\updates`
    expect(stillThere(`${temp}\\chrome-debug-9222\r\n${longUpd}`, () => false)).toEqual([longUpd])
    // A refused hand-over names each folder its page named, the empty ones
    // left out, and a plain line when it named none.
    const refused = asked.indexOf('${ElseIf} $cccUnAsked == 3')
    expect(asked.slice(refused + 2, refused + 11)).toEqual([
      '${If} $cccUnData != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnData"',
      '${EndIf}',
      '${If} $cccUnRes != ""',
      '!insertmacro CccKeptFolder $R8 "$cccUnRes"',
      '${EndIf}',
      '${If} $R8 == ""',
      'StrCpy $R8 "Your data and resources folders."',
      '${EndIf}',
    ])
    // The caches' folders are what RemoveUserCaches handed back, and only
    // that: customUnInstall gives the data step the same register.
    expect(bodyCode(lines, 'customUnInstall')).toEqual(expect.arrayContaining(['!insertmacro RemoveUserCaches $R9', '!insertmacro CccRemoveUserDataIfAsked $R9']))
    // $R3 is the one silent test, written only there.
    expect(asked.filter((c) => /\$\{Silent\}/.test(c))).toEqual(['${If} ${Silent}'])
    expect(asked.filter((c) => nsisWrites(c).includes('$R3'))).toEqual(['StrCpy $R3 0', 'StrCpy $R3 1', 'Pop $R3'])

    // What goes on the list: CccRemoveUserData fills it, starting empty, with
    // every folder CccUserFolderUsable refused, every folder where an entry
    // of the app's stayed, and Electron's folder when it stayed.
    const data = bodyCode(lines, 'CccRemoveUserData')
    expect(data.filter((c) => c.includes('${KEPT}'))).toEqual([
      'StrCpy ${KEPT} ""',
      '!insertmacro CccRemoveUserFolder "$R0" 3 $R4 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R1" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R0" 1 $R4 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2\\resources" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2" 1 $R4 ${KEPT} $5',
      '!insertmacro CccKeptFolder ${KEPT} "$R2"',
      '!insertmacro CccKeptFolder ${KEPT} "$R2"',
      '!insertmacro CccKeptFolder ${KEPT} "$R2"',
    ])
    expect(bodyCode(lines, 'CccRemoveUserFolder')).toEqual([
      // Refused: kept, said, and the registry key stays.
      '${If} ${ANSWER} == 0',
      'StrCpy ${REFUSED} 1',
      '!insertmacro CccKeptFolder ${KEPT} "${DIR}"',
      // Usable: the app's names go, and the folder is named when one stayed.
      '${ElseIf} ${ANSWER} == 1',
      '!insertmacro CccRemoveAppNamesIn "${DIR}" ${KIND} ${ANSWER}',
      '${If} ${ANSWER} == 1',
      '!insertmacro CccKeptFolder ${KEPT} "${DIR}"',
      '${EndIf}',
      // Not there: nothing to do.
      '${EndIf}',
    ])
    // CccRemoveAppNamesIn answers 1 exactly where it says it kept an entry:
    // one that holds a user folder, one whose path is too long to read,
    // one still there after the walk (a folder whose own listing is too
    // long to read, or anything else), and a name another program could use,
    // kept because the folder is not named after the app.
    const names = bodyCode(lines, 'CccRemoveAppNamesIn').map(quiet)
    expect(names.filter((c) => c.includes('${KEPT}'))).toEqual(['StrCpy ${KEPT} 0', 'StrCpy ${KEPT} 1', 'StrCpy ${KEPT} 1', 'StrCpy ${KEPT} 1', 'StrCpy ${KEPT} 1', 'StrCpy ${KEPT} 1'])
    for (const kept of names.map((c, i) => [c, i] as const).filter(([c]) => c === 'StrCpy ${KEPT} 1')) expect(names[kept[1] + 1]).toBe('DetailPrint "..."')
    const src = readNsh()
    expect(macroBody(src, 'CccRemoveAppNamesIn')).toContain('StrCpy ${KEPT} 1\n        DetailPrint "Kept ${DIR}\\$5, because another program could use that name and the folder is not named after AI Code Conductor."')
    expect(macroBody(src, 'CccRemoveAppNamesIn')).toContain('StrCpy ${KEPT} 1\n          DetailPrint "Kept $0, because it holds your data or resources folder."')
    expect(macroBody(src, 'CccRemoveAppNamesIn')).toContain('StrCpy ${KEPT} 1\n            DetailPrint "Kept $0, because its path is too long for the uninstaller to read."')
    // An entry still there after the walk: "too long" only for a folder whose
    // own listing could not be read, the reason picked by that listing's
    // length.
    expect(macroBody(src, 'CccRemoveAppNamesIn')).toContain([
      '${If} $1 == 1',
      '                StrCpy ${KEPT} 1',
      '                DetailPrint "Kept $0, because its path is too long for the uninstaller to read."',
      '              ${Else}',
      '                StrCpy ${KEPT} 1',
      '                DetailPrint "Kept $0, because something in it is still in use or could not be removed."',
    ].join('\n'))
    // The list: one folder a line, and a line that would not fit is left out.
    expect(bodyCode(lines, 'CccKeptFolder')).toEqual([
      'Push $0',
      'StrLen $0 "${LIST}$\\r$\\n${DIR}"',
      'IntOp $0 $0 + 128',
      '${If} $0 < ${NSIS_MAX_STRLEN}',
      '${If} ${LIST} == ""',
      'StrCpy ${LIST} "${DIR}"',
      '${Else}',
      'StrCpy ${LIST} "${LIST}$\\r$\\n${DIR}"',
      '${EndIf}',
      '${EndIf}',
      'Pop $0',
    ])
  })

  it('nothing it reaches deletes with NSIS\'s own RMDir /r, waits for the next restart, or starts a program, and every delete is one of these', () => {
    const lines = analyse(readNsh())
    const all = reach(lines, 'RemoveUserCaches', 'CccRemoveUserDataIfAsked', 'CccRemoveInstallerCopy')
    expect(all.filter((l) => /^RMDir\b/i.test(l.code) && /\/r\b/i.test(l.code)), 'no RMDir /r').toEqual([])
    expect(all.some((l) => /REBOOTOK/i.test(l.code)), 'no delete is set for the next restart').toBe(false)
    expect(all.filter((l) => /taskkill|tasklist|wmic|powershell|nsExec::|ExecWait|ExecShell|\bExec\b/i.test(l.code))).toEqual([])
    expect(all.filter((l) => /^(RMDir|Delete)\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveInstallerCopy: Delete "$R0\\installer.exe"',
      'CccRemoveInstallerCopy: RMDir "$R0"',
      'CccRemoveTree: RMDir "$2"',
      'CccRemoveTree: RMDir "$2"',
      'CccRemoveTree: RMDir "$2\\$4"',
      'CccRemoveTree: Delete "$2\\$4"',
      'CccRemoveTree: RMDir "$2\\$4"',
      'CccRemoveAppNamesIn: Delete "$0"',
      'CccRemoveAppNamesIn: RMDir "$0"',
      'CccRemoveAppNamesIn: RMDir "${DIR}"',
      'RemoveUserCachesHere: Delete "$R1\\installer.exe"',
      'RemoveUserCachesHere: RMDir "$R1"',
    ])
    // No wildcard delete: each file by the name a search found or by its own name.
    expect(all.filter((l) => /^Delete\b/i.test(l.code) && /[*?]/.test(l.code))).toEqual([])
  })

  it('the walk checks a folder is not a link right before it reads it, never pushes a link, and removes a link only with plain RMDir', () => {
    const body = bodyCode(analyse(readNsh()), 'CccRemoveTree')
    // The popped folder: a "1" entry goes with plain RMDir, after its contents,
    // and counts as progress once it is gone; a "0" entry is read only after
    // a hard "0" for its reparse attribute.
    const pop = body.indexOf('Pop $1')
    expect(body.slice(pop, pop + 25)).toEqual([
      'Pop $1',
      'IntOp $0 $0 - 1',
      'StrCpy $5 "$1" 1',
      'StrCpy $2 "$1" "" 1',
      '${If} $5 == "1"',
      'RMDir "$2"',
      '${IfNot} ${FileExists} "$2\\*.*"',
      'IntOp $8 $8 | 2',
      '${EndIf}',
      '${Continue}',
      '${EndIf}',
      // In the spelling it is read with: "$2\" as in FindFirst "$2\*.*" below.
      '${GetFileAttributes} "$2\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      'RMDir "$2"',
      '${Continue}',
      '${EndIf}',
      'IntOp $6 $6 + 1',
      'Push "1$2"',
      'IntOp $0 $0 + 1',
      'ClearErrors',
      'FindFirst $3 $4 "$2\\*.*"',
      '${Do}',
      // The search ends on a name of no length, never on a compare with "",
      // which a name lstrcmpi counts as nothing would pass.
      'StrLen $5 "$4"',
      '${If} $5 < 1',
      '${ExitDo}',
    ])
    // Each name found: "." and "..", and any other name ending in a space or
    // a dot, which the app never makes, are left alone, so nothing below
    // touches them; the rest is looked at.
    const name = body.indexOf('StrCpy $5 "$4" 1 -1')
    expect(body.slice(name - 1, name + 4)).toEqual(['${EndIf}', 'StrCpy $5 "$4" 1 -1', '${If} $5 != " "', '${AndIf} $5 != "."', '${If} ${FileExists} "$2\\$4\\*.*"'])
    expect(body.slice(body.indexOf('FindNext $3 $4') - 2, body.indexOf('FindNext $3 $4') + 1)).toEqual(['${EndIf}', '${EndIf}', 'FindNext $3 $4'])
    expect(body.filter((c) => /^\$\{(If|AndIf)\} \$4 != "\.\.?"$/.test(c))).toEqual([])
    // A folder in it: a link is removed itself, a real folder waits (bounded),
    // one past the cap is noted for another round, and anything else goes by
    // name, then plain RMDir for a link to a folder that is not there.
    const child = body.indexOf('${If} ${FileExists} "$2\\$4\\*.*"')
    expect(enclosingBlocks(body, child)[0]).toEqual({ open: ['${If} $5 != " "', '${AndIf} $5 != "."'], via: [] })
    expect(body.slice(child, child + 18)).toEqual([
      '${If} ${FileExists} "$2\\$4\\*.*"',
      // In the spelling it is read with: "$2\$4\" as in "$2\$4\*.*" above.
      '${GetFileAttributes} "$2\\$4\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      'RMDir "$2\\$4"',
      '${ElseIf} $6 < 200000',
      '${If} $0 < 1024',
      'Push "0$2\\$4"',
      'IntOp $0 $0 + 1',
      '${Else}',
      'IntOp $8 $8 | 1',
      '${EndIf}',
      '${EndIf}',
      '${Else}',
      'Delete "$2\\$4"',
      '${If} ${FileExists} "$2\\$4"',
      'RMDir "$2\\$4"',
      '${EndIf}',
      '${EndIf}',
    ])
    // Only three pushes of work, each counted, and the root once under them;
    // the saved registers come back in order.
    expect(body.filter((c) => /^Push "[01]/.test(c))).toEqual(['Push "0$2"', 'Push "1$2"', 'Push "0$2\\$4"'])
    expect(body.filter((c) => /^Push "/.test(c))).toEqual(['Push "$2"', 'Push "0$2"', 'Push "1$2"', 'Push "0$2\\$4"'])
    const saved = ['$0', '$1', '$2', '$3', '$4', '$5', '$6', '$7', '$8']
    expect(body.slice(0, 9)).toEqual(saved.map((r) => `Push ${r}`))
    expect(body.slice(-9)).toEqual([...saved].reverse().map((r) => `Pop ${r}`))
    // Only its first line reads ${DIR}, so the folder may be in a saved register.
    expect(body.filter((c) => c.includes('${DIR}'))).toEqual(['StrCpy $2 "${DIR}"'])
    expect(body[9]).toBe('StrCpy $2 "${DIR}"')
    // The rounds: the root kept on the stack under each walk, read back at the
    // start of every round, and taken off once, after the last. A root whose
    // name ends in a space or a dot is left alone: no walk at all.
    expect(body.slice(9, 24)).toEqual([
      'StrCpy $2 "${DIR}"',
      'StrCpy $6 0',
      'StrCpy $7 0',
      'StrCpy $5 "$2" 1 -1',
      '${If} $5 != " "',
      '${AndIf} $5 != "."',
      'Push "$2"',
      '${Do}',
      'IntOp $7 $7 + 1',
      'StrCpy $8 0',
      'Pop $2',
      'Push $2',
      'StrCpy $0 1',
      'Push "0$2"',
      '${Do}',
    ])
    expect(body.slice(24, 27)).toEqual(['${If} $0 < 1', '${ExitDo}', '${EndIf}'])
    // Another round only when this one left a folder unread for the cap AND
    // removed a folder (3), within 64 rounds and 200000 folders read, and
    // while the root is there. Then the root comes off, and every work entry
    // came off before it: a walk ends only once none is waiting.
    expect(body.slice(-26, -9)).toEqual([
      '${Loop}',
      'FindClose $3',
      '${Loop}',
      'Pop $2',
      'Push $2',
      '${If} $8 != 3',
      '${OrIf} $7 >= 64',
      '${OrIf} $6 >= 200000',
      '${ExitDo}',
      '${EndIf}',
      '${IfNot} ${FileExists} "$2\\*.*"',
      '${ExitDo}',
      '${EndIf}',
      '${Loop}',
      'Pop $2',
      // The end of the root's name test: nothing at all happens past it.
      '${EndIf}',
      'ClearErrors',
    ])
    // $8 is only ever these: cleared each round, and two flags set.
    expect(body.filter((c) => /\$8\b/.test(c) && !/^(Push|Pop) \$8$/.test(c))).toEqual(['StrCpy $8 0', 'IntOp $8 $8 | 2', 'IntOp $8 $8 | 1', '${If} $8 != 3'])
  })

  it('checks a folder for a link in the same spelling it reads it with: every link test the caches, the data removal, Setup\'s copy, the helper clean-up and the Codex pick folders reach names its folder with a trailing backslash, as "<folder>\\*.*" reads it', () => {
    const lines = analyse(readNsh())
    // The leftovers report too: it names a link as left and never looks into
    // one, so it checks in the spelling it reads with as well.
    const all = reach(lines, 'RemoveUserCaches', 'CccRemoveUserDataIfAsked', 'CccRemoveInstallerCopy', 'CccReportLeftFiles')
    const checks = all.filter((l) => /\bGetFileAttributes\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)
    expect(checks).toEqual([
      'CccRemoveInstallerCopy: ${GetFileAttributes} "$R0\\" "REPARSE_POINT" $R1',
      // The climb's second look for an entry that "$1" did not find: in the
      // spelling a folder is read with, so a name Windows reads otherwise as
      // a last name (ending in a space, or nul) is still found.
      'CccUserFolderUsable: ${GetFileAttributes} "$1\\" "ALL" $R7',
      'CccUserFolderUsable: ${GetFileAttributes} "${DIR}\\" "REPARSE_POINT" $0',
      'CccRemoveTree: ${GetFileAttributes} "$2\\" "REPARSE_POINT" $5',
      'CccRemoveTree: ${GetFileAttributes} "$2\\$4\\" "REPARSE_POINT" $5',
      // Not a link test: which reason an entry that stayed is given (below).
      'CccRemoveAppNamesIn: ${GetFileAttributes} "$0" "DIRECTORY" $1',
      'CccRemoveBrowserProfile: ${GetFileAttributes} "${PROFILE_DIR}\\" "REPARSE_POINT" $5',
      'RemoveUserCachesHere: ${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      'RemoveUserCachesHere: ${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      'RemoveUserCachesHere: ${GetFileAttributes} "$R0\\" "REPARSE_POINT" $6',
      'RemoveUserCachesHere: ${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      'CccReportLeftFiles: ${GetFileAttributes} "$3\\$5\\" "REPARSE_POINT" $R0',
    ])
    // The class, not the list: any read of a folder's attributes these reach,
    // a test of the reparse attribute or a look for the entry at all, ends
    // its folder in a backslash. The one read in the plain spelling is no
    // such test: whether an entry of the app's that stayed is a folder, which
    // picks only the reason its details line gives. The
    // app's names never end in a space or a dot and are no device name, so
    // that spelling reads that entry, and nothing is read or removed by it.
    expect(all.filter((l) => /\bGetFileAttributes\b/.test(l.code) && !/^\$\{GetFileAttributes\} "[^"]*\\" "(?:REPARSE_POINT|ALL)" \S+$/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveAppNamesIn: ${GetFileAttributes} "$0" "DIRECTORY" $1',
    ])
    const appNames = bodyCode(lines, 'CccRemoveAppNamesIn')
    const isDir = appNames.indexOf('${GetFileAttributes} "$0" "DIRECTORY" $1')
    expect(appNames.slice(isDir - 2, isDir + 9).map(quiet)).toEqual([
      'StrLen $1 "$0\\*.*"',
      '${If} $1 >= 260',
      '${GetFileAttributes} "$0" "DIRECTORY" $1',
      '${Else}',
      'StrCpy $1 0',
      '${EndIf}',
      '${If} $1 == 1',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${Else}',
      'StrCpy ${KEPT} 1',
    ])
    // The uninstall's other two removals, the helper clean-up and the Codex
    // pick folders, check each folder they read the same way:
    // a link named "x " beside a real "x" is checked as itself, never
    // as the real folder. The one plain spelling is CccIsPickFile's, of a
    // file it then deletes by that name: a file, never read as a folder.
    const others = reach(lines, 'RemoveUserHelperFolder', 'RemoveUserCodexPickFolders')
    expect(others.filter((l) => /\bGetFileAttributes\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveHelperOwnFolder: ${GetFileAttributes} "$R8\\conpty\\" "REPARSE_POINT" $6',
      'CccRemoveHelperOwnFolder: ${GetFileAttributes} "$R8\\$R3\\" "REPARSE_POINT" $6',
      'RemoveUserHelperFolderHere: ${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      'RemoveUserHelperFolderHere: ${GetFileAttributes} "$R0\\" "REPARSE_POINT" $6',
      'RemoveUserHelperFolderHere: ${GetFileAttributes} "$R0\\$R3\\" "REPARSE_POINT" $6',
      'CccIsPickFile: ${GetFileAttributes} "${DIR}\\${NAME}" "DIRECTORY" $R5',
      'CccIsPickFile: ${GetFileAttributes} "${DIR}\\${NAME}" "REPARSE_POINT" $R6',
      'RemoveUserCodexPickFoldersHere: ${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5',
      'RemoveUserCodexPickFoldersHere: ${GetFileAttributes} "$R3\\" "REPARSE_POINT" $5',
    ])
    expect(others.filter((l) => /\bGetFileAttributes\b/.test(l.code) && l.macro !== 'CccIsPickFile' && !/^\$\{GetFileAttributes\} "[^"]*\\" "REPARSE_POINT" \S+$/.test(l.code))).toEqual([])
    // And Setup's proof that a folder holds an old install steps only into a
    // folder that is not a link, checked the same way.
    expect(bodyCode(lines, 'customHeader').filter((c) => /\bGetFileAttributes\b/.test(c))).toEqual(['${GetFileAttributes} "$cccProveCur\\$cccProveName\\" "REPARSE_POINT" $cccProveHit'])
    // The leftovers report's check is of the folder it pushes and then reads.
    const report = bodyCode(lines, 'CccReportLeftFiles')
    const at = report.indexOf('${GetFileAttributes} "$3\\$5\\" "REPARSE_POINT" $R0')
    expect(report[at - 1]).toBe('${If} ${FileExists} "$3\\$5\\*.*"')
    expect(report.slice(at + 1, at + 4)).toEqual(['${If} $R0 == 0', '${If} $2 < 256', 'Push "$3\\$5"'])
    // And the folder each one checks is the folder read right after it:
    // CccUserFolderUsable's own, and the walk's popped folder and entry.
    const usable = bodyCode(lines, 'CccUserFolderUsable')
    expect(usable[usable.indexOf('${GetFileAttributes} "${DIR}\\" "REPARSE_POINT" $0') - 1]).toBe('${Else}')
    expect(usable.indexOf('${IfNot} ${FileExists} "${DIR}\\*.*"')).toBeLessThan(usable.indexOf('${GetFileAttributes} "${DIR}\\" "REPARSE_POINT" $0'))
    const tree = bodyCode(lines, 'CccRemoveTree')
    expect(tree.indexOf('${GetFileAttributes} "$2\\" "REPARSE_POINT" $5')).toBeLessThan(tree.indexOf('FindFirst $3 $4 "$2\\*.*"'))
    expect(tree[tree.indexOf('${GetFileAttributes} "$2\\$4\\" "REPARSE_POINT" $5') - 1]).toBe('${If} ${FileExists} "$2\\$4\\*.*"')
  })

  it('every folder is checked before the app\'s names go from it: a whole path, not a whole drive, not a link, not the user\'s folder, Windows, or the Claude Code, Codex or SSH folder', () => {
    const lines = analyse(readNsh())
    const usable = bodyCode(lines, 'CccUserFolderUsable')
    // Line for line, so no check can be dropped, turned round or made to
    // pass on an answer it could not read. The wording of each refusal may change.
    expect(usable.map(quietSay)).toEqual([
      'Push $0',
      'Push $1',
      'Push $2',
      'StrCpy ${OUT} 1',
      // A whole path: a drive letter and a backslash, or a network path; never a device path.
      'StrCpy $0 "${DIR}" 2 1',
      'StrCpy $1 "${DIR}" 2',
      'StrCpy $2 "${DIR}" 4',
      '${If} $2 == "\\\\?\\"',
      '${OrIf} $2 == "\\\\.\\"',
      'StrCpy ${OUT} 0',
      '${ElseIf} $0 != ":\\"',
      '${AndIf} $1 != "\\\\"',
      'StrCpy ${OUT} 0',
      '${EndIf}',
      '${If} ${OUT} != 1',
      '!insertmacro ${SAY} "..."',
      '${Else}',
      // No . or .. step anywhere in it, read for its whole length.
      'StrLen $R7 "${DIR}\\"',
      'StrCpy $0 0',
      '${Do}',
      '${If} $0 >= $R7',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $1 "${DIR}\\" 4 $0',
      'StrCpy $2 "$1" 3',
      '${If} $1 == "\\..\\"',
      '${OrIf} $2 == "\\.\\"',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${ExitDo}',
      '${EndIf}',
      'IntOp $0 $0 + 1',
      '${Loop}',
      '${EndIf}',
      // Not a whole drive, nor a network share's top folder.
      '${If} ${OUT} == 1',
      'StrLen $0 "${DIR}"',
      'StrCpy $1 "${DIR}" 2',
      '${If} $1 == "\\\\"',
      // The backslashes after \\, over the path's whole length.
      'StrCpy $R7 $0',
      'StrCpy $0 2',
      'StrCpy $2 0',
      '${Do}',
      '${If} $0 >= $R7',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $1 "${DIR}" 1 $0',
      '${If} $1 == "\\"',
      'IntOp $2 $2 + 1',
      '${EndIf}',
      'IntOp $0 $0 + 1',
      '${Loop}',
      '${If} $2 < 2',
      'StrCpy ${OUT} 0',
      '${EndIf}',
      '${ElseIf} $0 <= 3',
      'StrCpy ${OUT} 0',
      '${EndIf}',
      '${If} ${OUT} != 1',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      // Its name ends in neither a space nor a dot: the app never makes one.
      '${If} ${OUT} == 1',
      'StrCpy $0 "${DIR}" 1 -1',
      '${If} $0 == " "',
      '${OrIf} $0 == "."',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      // There and readable. When it cannot be read it is refused (0), and it
      // is not there (2: nothing to remove) only when the nearest folder
      // above it that can be read has no entry of its name, so a drive or
      // share that is not connected, a link to nothing, a folder this
      // account may not list or one whose path is too long to read is kept.
      // Then not a link, checked in the spelling it is read with (fail
      // closed: only a hard "0" goes on).
      '${If} ${OUT} == 1',
      '${IfNot} ${FileExists} "${DIR}\\*.*"',
      'StrCpy ${OUT} 0',
      'StrCpy $1 "${DIR}"',
      '${Do}',
      // The folder above: all before the last backslash, found by position
      // from the length, so every character of the path counts.
      'StrLen $2 "$1"',
      '${Do}',
      'IntOp $2 $2 - 1',
      '${If} $2 < 0',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $R7 "$1" 1 $2',
      '${If} $R7 == "\\"',
      '${ExitDo}',
      '${EndIf}',
      '${Loop}',
      '${If} $2 < 1',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $2 "$1" $2',
      '${If} ${FileExists} "$2\\*.*"',
      // Not there only when none of three looks finds the entry: "$1" as a
      // name, "$1\" as a folder is read, or a listing
      // of the folder above, name by name as Windows compares them, read to
      // its end. Only the listing finds an entry whose path is 260
      // characters or more, which Windows does not read for this
      // uninstaller, so a recorded folder that long is kept when it is
      // there and nothing to remove when it is not.
      '${IfNot} ${FileExists} "$1"',
      'ClearErrors',
      '${GetFileAttributes} "$1\\" "ALL" $R7',
      '${If} ${Errors}',
      'StrLen $R6 "$2\\"',
      'StrCpy $R6 "$1" "" $R6',
      'StrLen $R7 "$R6"',
      '${If} $R7 > 0',
      'ClearErrors',
      'FindFirst $0 $R5 "$2\\*.*"',
      '${IfNot} ${Errors}',
      '${Do}',
      'StrLen $R7 "$R5"',
      '${If} $R7 < 1',
      '${ExitDo}',
      '${EndIf}',
      '${If} $R5 CccNameIs $R6',
      '${ExitDo}',
      '${EndIf}',
      'FindNext $0 $R5',
      '${Loop}',
      '${EndIf}',
      'FindClose $0',
      // A name of no length is never listed: kept.
      '${Else}',
      'StrCpy $R7 1',
      '${EndIf}',
      // $R7 is 0 only after the listing's last name, which has no length.
      '${If} $R7 < 1',
      'StrCpy ${OUT} 2',
      '${EndIf}',
      '${EndIf}',
      'ClearErrors',
      '${EndIf}',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $1 "$2"',
      '${Loop}',
      '${If} ${OUT} == 2',
      '!insertmacro ${SAY} "..."',
      '${Else}',
      // Kept: said as too long to read when it is, as unreadable otherwise.
      'StrLen $1 "${DIR}\\*.*"',
      '${If} $1 >= 260',
      '!insertmacro ${SAY} "..."',
      '${Else}',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      '${Else}',
      '${GetFileAttributes} "${DIR}\\" "REPARSE_POINT" $0',
      '${If} $0 != 0',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      // Neither the user's own folder nor one that holds it.
      '${If} ${OUT} == 1',
      '!insertmacro IsSameOrInsideCanon "${DIR}" "$PROFILE" $0',
      '${If} $0 == 1',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      // Not in Windows' own folder.
      '${If} ${OUT} == 1',
      '!insertmacro IsSameOrInsideCanon "$WINDIR" "${DIR}" $0',
      '${If} $0 == 1',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      // Not, not holding and not inside the Claude Code, Codex or SSH folder.
      '${If} ${OUT} == 1',
      '!insertmacro PathsOverlapCanon "${DIR}" "$PROFILE\\.claude" $0',
      '${If} $0 != 1',
      '!insertmacro PathsOverlapCanon "${DIR}" "$PROFILE\\.codex" $0',
      '${EndIf}',
      '${If} $0 != 1',
      '!insertmacro PathsOverlapCanon "${DIR}" "$PROFILE\\.ssh" $0',
      '${EndIf}',
      '${If} $0 != 1',
      'ReadEnvStr $1 CLAUDE_CONFIG_DIR',
      '${If} $1 != ""',
      '!insertmacro PathsOverlapCanon "${DIR}" "$1" $0',
      '${EndIf}',
      '${EndIf}',
      '${If} $0 != 1',
      'ReadEnvStr $1 CODEX_HOME',
      '${If} $1 != ""',
      '!insertmacro PathsOverlapCanon "${DIR}" "$1" $0',
      '${EndIf}',
      '${EndIf}',
      'ClearErrors',
      '${If} $0 == 1',
      'StrCpy ${OUT} 0',
      '!insertmacro ${SAY} "..."',
      '${EndIf}',
      '${EndIf}',
      'Pop $2',
      'Pop $1',
      'Pop $0',
    ])
    // Fail closed: it starts at 1, every check only ever sets 0, and a folder
    // that is not there has its own answer, 2, which removes nothing either
    // and is given only after a 0, on proof that it is not there.
    expect(usable.filter((c) => /^StrCpy \$\{OUT\}/.test(c))).toEqual(['StrCpy ${OUT} 1', ...Array(7).fill('StrCpy ${OUT} 0'), 'StrCpy ${OUT} 2', ...Array(4).fill('StrCpy ${OUT} 0')])
    // What each answer says, so a folder kept for these reasons is named.
    const usableSrc = macroBody(readNsh(), 'CccUserFolderUsable')
    expect(usableSrc).toContain('!insertmacro ${SAY} "Left ${DIR} as it is, because its name ends in a space or a dot."')
    expect(usableSrc).toContain('!insertmacro ${SAY} "Nothing to remove in ${DIR}: it is not there."')
    expect(usableSrc).toContain('!insertmacro ${SAY} "Left ${DIR} as it is, because it could not be read."')
    expect(usableSrc).toContain('!insertmacro ${SAY} "Left ${DIR} as it is, because its path is too long for the uninstaller to read."')
    // A kept folder is said to be too long to read exactly when its path is.
    expect(usableSrc).toMatch(/StrLen \$1 "\$\{DIR\}\\\*\.\*"\n\s*\$\{If\} \$1 >= 260\n\s*!insertmacro \$\{SAY\} "Left \$\{DIR\} as it is, because its path is too long for the uninstaller to read\."\n\s*\$\{Else\}\n\s*!insertmacro \$\{SAY\} "Left \$\{DIR\} as it is, because it could not be read\."/)
    // The pinned walk up, step for step, over a made-up disk: the folder
    // above as the pinned lines find it (all before the last backslash, by
    // position from the length, with == as StrCmp does, or "" when there is
    // none or it is the first character), FileExists "<folder>\*.*" as "it
    // can be listed", FileExists "<path>" as "the folder above lists an
    // entry of its name", GetFileAttributes "<path>\" reading without an
    // error as "an entry of that name is there as a folder", and the
    // listing as "one of the folder's names is that name, case aside". The
    // first two differ for a name Windows reads otherwise as a last name:
    // "x " loses its space and "nul" is a device, so only the second finds
    // them. Neither reads a path of 260 characters or more: only the
    // listing finds such an entry.
    const getParent = (p: string) => {
      let at = p.length
      for (;;) {
        at -= 1
        if (at < 0) break
        if (strCmp(p.slice(at, at + 1), '\\')) break
      }
      return at < 1 ? '' : p.slice(0, at)
    }
    const zwnj = String.fromCharCode(0x200c)
    const listable = new Set(['C:', 'C:\\Users', 'C:\\Users\\me', 'C:\\Users\\me\\AppData', 'C:\\Users\\me\\AppData\\Local'])
    const entries = new Set([...listable, 'C:\\Users\\me\\AppData\\Local\\Dangling', 'C:\\Users\\me\\AppData\\Local\\Locked', `C:\\Users\\ab${zwnj}cd`])
    // Folders this account may not list, whose names the last-name spelling misses.
    const asFolders = new Set(['C:\\Users\\me\\AppData\\Local\\x ', 'C:\\Users\\me\\AppData\\Local\\nul'])
    // A folder of 220 characters' name that can be listed, holding a folder
    // whose path is 260 characters or more.
    const long = `C:\\Users\\me\\AppData\\Local\\${'d'.repeat(220)}`
    const deep = `${long}\\AI Code Conductor`
    listable.add(long)
    entries.add(long)
    entries.add(deep)
    /** A folder's names, from what the made-up disk holds. */
    const namesIn = (up: string) => [...entries, ...asFolders].filter((e) => getParent(e) === up).map((e) => e.slice(up.length + 1))
    const answer = (dir: string, listing = true) => {
      let out = 0
      let p = dir
      for (;;) {
        const up = getParent(p)
        if (up === '') break
        if (listable.has(up)) {
          // Windows reads neither spelling at 260 characters or more.
          const byName = p.length < 260 && entries.has(p)
          const asFolder = `${p}\\`.length < 260 && (entries.has(p) || asFolders.has(p))
          const name = p.slice(up.length + 1)
          const listed = listing && (name.length < 1 || namesIn(up).some((n) => n.toUpperCase() === name.toUpperCase()))
          if (!byName && !asFolder && !listed) out = 2
          break
        }
        p = up
      }
      return out
    }
    // Through a folder that cannot be listed and whose name the last-name
    // spelling misses: kept, not "not there".
    expect(answer('C:\\Users\\me\\AppData\\Local\\x \\AI Code Conductor')).toBe(0)
    expect(answer('C:\\Users\\me\\AppData\\Local\\nul\\AI Code Conductor\\resources')).toBe(0)
    expect(answer('C:\\Users\\me\\AppData\\Local\\x \\AI Code Conductor', false)).toBe(0)
    // A path of 260 characters or more: only the listing finds its entry,
    // so it is kept when it is there, as deep is, and nothing to remove when
    // it is not. Without the listing it would be taken
    // for not there.
    expect(deep.length).toBeGreaterThanOrEqual(260)
    expect(`${long}\\*.*`.length).toBeLessThan(260)
    expect(answer(deep)).toBe(0)
    expect(answer(deep, false)).toBe(2)
    expect(answer(`${long}\\resources`)).toBe(2)
    expect(answer(`${deep}\\resources`)).toBe(0)
    // Case aside, as Windows finds a name.
    expect(answer(`${long}\\ai code conductor`)).toBe(0)
    // Not there: the folder above can be read and has no such entry, also
    // two levels down (the default resources folder of a data folder that
    // is not there either).
    expect(answer('C:\\Users\\me\\AppData\\Local\\AI Code Conductor')).toBe(2)
    expect(answer('C:\\Users\\me\\AppData\\Local\\AI Code Conductor\\resources')).toBe(2)
    // Cannot be read: a drive or a share that is not connected, a link to
    // nothing or a folder this account may not list (its entry is there).
    expect(answer('E:\\CCC')).toBe(0)
    expect(answer('E:\\CCC\\resources')).toBe(0)
    expect(answer('\\\\nas\\home\\CCC')).toBe(0)
    expect(answer('C:\\Users\\me\\AppData\\Local\\Dangling')).toBe(0)
    expect(answer('C:\\Users\\me\\AppData\\Local\\Locked\\resources')).toBe(0)
    expect(getParent('E:')).toBe('')
    expect(getParent('\\\\nas')).toBe('\\')
    expect(getParent('\\')).toBe('')
    // Every character of the path counts, whatever it is.
    expect(getParent(`C:\\Users\\ab${zwnj}cd`)).toBe('C:\\Users')
    expect(answer(`C:\\Users\\ab${zwnj}cd\\AppData\\Local\\AI Code Conductor`)).toBe(0)
    expect(answer(`C:\\Users\\me\\AppData\\Local\\ab${zwnj}cd`)).toBe(2)
    // It shows no line itself: each goes to the macro its caller names.
    expect(usable.filter((c) => /^DetailPrint\b/.test(c))).toEqual([])
    expect(bodyCode(lines, 'CccDetail')).toEqual(['DetailPrint "${TEXT}"'])
    expect(bodyCode(lines, 'CccQuiet')).toEqual([])
    // The data removal checks each folder before it removes anything from it:
    // the app's names go only through CccRemoveUserFolder, which removes only
    // on 1, and each of its steps takes its own folder's answer.
    expect(lines.filter((l) => /^!insertmacro CccRemoveAppNamesIn\b/.test(l.code)).map((l) => l.macro)).toEqual(['CccRemoveUserFolder'])
    const data = bodyCode(lines, 'CccRemoveUserData')
    const steps = data.map((c, i) => [c, i] as const).filter(([c]) => /^!insertmacro CccRemoveUserFolder\b/.test(c)).map(([, i]) => i)
    expect(steps.map((i) => data[i])).toEqual([
      '!insertmacro CccRemoveUserFolder "$R0" 3 $R4 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R1" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R0" 1 $R4 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2\\resources" 2 $R3 ${KEPT} $5',
      '!insertmacro CccRemoveUserFolder "$R2" 1 $R4 ${KEPT} $5',
    ])
    const blocks = (at: number) => enclosingBlocks(data, at).map((b) => [...b.via, ...b.open].join(' '))
    /** A write of `r`, or `r` handed to a macro unquoted (as the register for an answer). */
    const writes = (r: string) => (c: string) => nsisWrites(c).includes(r) || (/^!insertmacro\b/.test(c) && new RegExp(`\\s\\${r}(\\s|$)`).test(c))
    // One folder for both: the data folder's answer, read at the top, on the
    // same-folder branch.
    expect(data.slice(steps[0] - 3, steps[0])).toEqual(['!insertmacro CccUserFolderUsable "$R0" $R4 CccDetail', '!insertmacro CccSameFolder "$R0" "$R1" $R3', '${If} $R3 == 1'])
    expect(blocks(steps[0])).toEqual(['${If} $R3 == 1'])
    // The resources folder: its own check, right before.
    expect(data[steps[1] - 1]).toBe('!insertmacro CccUserFolderUsable "$R1" $R3 CccDetail')
    expect(blocks(steps[1])).toEqual(['${Else} ${If} $R3 == 1'])
    // The data folder's own resources folder: its own check, right before,
    // only from a data folder that is the app's own and passed its check.
    expect(data.slice(steps[2] - 3, steps[2])).toEqual(['!insertmacro CccIsOwnFolder "$R0" 1 $R3', '${If} $R3 != 0', '!insertmacro CccUserFolderUsable "$R2" $R3 CccDetail'])
    expect(blocks(steps[2])).toEqual(['${If} $R3 != 0', '${If} $R3 != 1', '${If} $R4 == 1', '${Else} ${If} $R3 == 1'])
    // The data folder: the answer from the top, not written again on its branch.
    expect(blocks(steps[3])).toEqual(['${Else} ${If} $R3 == 1'])
    const elseAt = data.indexOf('${Else}', steps[0])
    expect(elseAt).toBeLessThan(steps[1])
    expect(data.slice(elseAt, steps[3]).filter(writes('$R4'))).toEqual([])
    expect(data.slice(0, steps[0]).filter(writes('$R4'))).toEqual(['!insertmacro CccUserFolderUsable "$R0" $R4 CccDetail'])
    // The default data folder's resources folder, then the default data
    // folder itself, when that is not the data folder: each its own check,
    // the resources folder also inside the default folder's.
    expect(data[steps[4] - 1]).toBe('!insertmacro CccUserFolderUsable "$R2\\resources" $R3 CccDetail')
    expect(blocks(steps[4])).toEqual(['${If} $R3 != 1', '${If} $R4 == 1', '${If} $R3 != 1'])
    expect(blocks(steps[5])).toEqual(['${If} $R3 != 1'])
    expect(data.slice(steps[3] + 1, steps[5]).filter(writes('$R4'))).toEqual(['!insertmacro CccUserFolderUsable "$R2" $R4 CccDetail'])
    // Every check in the data removal shows its lines in the details list.
    expect(data.filter((c) => /^!insertmacro CccUserFolderUsable\b/.test(c)).map((c) => c.split(/\s+/).pop())).toEqual(Array(6).fill('CccDetail'))
    // And no check waits on a test that its folder can be listed: one that
    // is there but cannot be read (no access, a link to nothing, a path too
    // long to read) is refused, kept, named and keeps the registry key, and
    // one that is not there is nothing to remove. The
    // only such test the data removal makes is whether Electron's folder is
    // still there after the walk.
    const checks = data.map((c, i) => [c, i] as const).filter(([c]) => /^!insertmacro CccUserFolderUsable\b/.test(c)).map(([, i]) => i)
    expect(checks).toHaveLength(6)
    for (const i of checks) expect(enclosingBlocks(data, i).flatMap((b) => [...b.via, ...b.open]).filter((c) => /\$\{FileExists\}/.test(c)), data[i]).toEqual([])
    expect(data.filter((c) => /\$\{FileExists\}/.test(c))).toEqual(['${If} ${FileExists} "$R2\\*.*"'])
    // Electron's folder: checked too, and kept, and named, when it is
    // refused, or is, holds or is inside a user folder.
    const electron = data.indexOf('!insertmacro CccRemoveTree "$R2"')
    expect(data.slice(electron - 15, electron).map(quiet)).toEqual([
      '!insertmacro CccUserFolderUsable "$R2" $R3 CccDetail',
      '${If} $R3 == 0',
      '!insertmacro CccKeptFolder ${KEPT} "$R2"',
      '${ElseIf} $R3 == 1',
      '!insertmacro HoldsUserFolder "$R2" $R3',
      '${If} $R3 != 1',
      '!insertmacro IsSameOrInsideCanon "$R0" "$R2" $R3',
      '${EndIf}',
      '${If} $R3 != 1',
      '!insertmacro IsSameOrInsideCanon "$R1" "$R2" $R3',
      '${EndIf}',
      '${If} $R3 == 1',
      '!insertmacro CccKeptFolder ${KEPT} "$R2"',
      'DetailPrint "..."',
      '${Else}',
    ])
    // Checked whether or not it can be listed: no test that it can be read
    // comes first, so one that is there but cannot be read (an offline
    // redirected roaming folder) is refused, kept and named, and one that is
    // not there is nothing to remove. Only the test that
    // the roaming folder is a whole path is around it.
    expect(blocks(electron - 15)).toEqual(['${If} $R3 == ":\\" ${OrIf} $R4 == "\\\\"'])
    expect(data.slice(electron - 17, electron - 15)).toEqual(['!insertmacro CanonPathPair "$R2\\claude-conductor" $cccCanonA $cccCanonAS', 'StrCpy $R2 "$cccCanonA"'])
  })

  it('a name another program could use goes only from a folder named after the app, whatever else is in a folder the user chose; an entry holding a user folder stays, and the folder itself goes only when it is named after the app', () => {
    const lines = analyse(readNsh())
    const names = bodyCode(lines, 'CccRemoveAppNamesIn').map(quiet)
    const at = names.indexOf('!insertmacro CccAppName "$5" "${KIND}" $6')
    expect(names.slice(at, at + 15)).toEqual([
      '!insertmacro CccAppName "$5" "${KIND}" $6',
      '${If} $6 == 1',
      '${AndIf} $3 == 0',
      'StrCpy $6 0',
      // Kept, and so named in the message after Remove them.
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${EndIf}',
      '${If} $6 == 1',
      '${OrIf} $6 == 2',
      'StrCpy $0 "${DIR}\\$5"',
      '!insertmacro HoldsUserFolder "$0" $1',
      '${If} $1 == 1',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${Else}',
    ])
    // A name ending in a space or a dot (and "." and "..") is left alone
    // before any list is asked.
    expect(names.slice(at - 3, at)).toEqual(['StrCpy $6 "$5" 1 -1', '${If} $6 != " "', '${AndIf} $6 != "."'])
    // Whether the folder is the app's own is settled before anything in it
    // goes, in a register CccIsOwnFolder does not save and restore, and kept
    // in $3, which nothing else in the loop writes.
    const own = names.indexOf('!insertmacro CccIsOwnFolder "${DIR}" "${KIND}" $6')
    expect(own).toBeGreaterThan(-1)
    expect(names[own + 1]).toBe('StrCpy $3 $6')
    expect(own).toBeLessThan(names.indexOf('FindFirst $4 $5 "${DIR}\\*.*"'))
    expect(names.filter((c) => /^(StrCpy|Pop|IntOp|StrLen|FindFirst|FindNext) \$3\b/.test(c) || /\s\$3$/.test(c) && /^!insertmacro\b/.test(c))).toEqual(['StrCpy $3 $6', 'Pop $3'])
    const rm = names.indexOf('RMDir "${DIR}"')
    expect(names[rm - 1]).toBe('${If} $3 == 2')
    // The app's own by name only: 2 for AI Code Conductor or a name the app
    // had before, or the resources folder inside such a folder, and 0 for
    // any other folder. It never reads what is in the folder, so a folder of
    // the user's own (a tools folder with their scripts and skills) is never
    // taken for the app's because of the names in it.
    const isOwn = bodyCode(lines, 'CccIsOwnFolder')
    expect(isOwn.filter((c) => /^StrCpy \$\{OUT\}/.test(c))).toEqual(['StrCpy ${OUT} 0', 'StrCpy ${OUT} 2', 'StrCpy ${OUT} 2'])
    expect(isOwn.filter((c) => /^Find(First|Next|Close)\b|CccAppName|CccDataName|CccResourcesName/.test(c))).toEqual([])
    expect(isOwn).toContain('${OrIf} $0 CccNameIs "AI Code Conductor"')
    expect(isOwn).toContain('${OrIf} $2 CccNameIs "AI Code Conductor"')
    // The app's default data folder always has one of those names, so its
    // resources folder is the app's own by that same rule.
    const def = bodyCode(lines, 'CccDefaultDataFolder')
    expect(def.filter((c) => /^StrCpy \$\{DATA\} "\$\{SCRATCH\}\\/.test(c))).toEqual([
      'StrCpy ${DATA} "${SCRATCH}\\AI Code Conductor"',
      'StrCpy ${DATA} "${SCRATCH}\\Claude Command Center"',
      'StrCpy ${DATA} "${SCRATCH}\\Claude Conductor"',
    ])
    const legacy = bodyCode(lines, 'IsLegacyBrandFolder')
    for (const n of ['Claude Command Center', 'Claude Conductor']) expect(legacy.some((c) => c.endsWith(`"\${NAME}" CccNameIs "${n}"`)), n).toBe(true)
  })

  it('the macros that decide what goes are pinned line for line: whose folder it is, which name list applies to which folder, which names go from it, and the in-app browser\'s profile', () => {
    // Each line is a safety decision: a turned test, a dropped check or a
    // swapped register would delete something of the user's. The wording of
    // the details lines and notes may change.
    const lines = analyse(readNsh())
    const pinned = (name: string) => bodyCode(lines, name).map(quietNote)
    expect(pinned('CccIsOwnFolder')).toEqual([
      'Push $0',
      'Push $1',
      'Push $2',
      'StrCpy ${OUT} 0',
      // Its own by its name: AI Code Conductor or a name the app had before...
      '${GetFileName} "${DIR}" $0',
      '!insertmacro IsLegacyBrandFolder "$0" $1',
      '${If} $1 == 1',
      // Each name as Windows compares file names, never lstrcmpi.
      '${OrIf} $0 CccNameIs "AI Code Conductor"',
      'StrCpy ${OUT} 2',
      // ...or, for a resources folder, resources inside such a folder.
      '${ElseIf} $0 CccNameIs "resources"',
      '${AndIf} ${KIND} != 1',
      '${GetParent} "${DIR}" $2',
      '${GetFileName} "$2" $2',
      '!insertmacro IsLegacyBrandFolder "$2" $1',
      '${If} $1 == 1',
      '${OrIf} $2 CccNameIs "AI Code Conductor"',
      'StrCpy ${OUT} 2',
      '${EndIf}',
      '${EndIf}',
      // Never by what is in it.
      'Pop $2',
      'Pop $1',
      'Pop $0',
    ])
    // Which list applies to which folder: a data folder (1) is asked only
    // the data folder's list, a resources folder (2) only the resources
    // folder's, and one folder that is both (3) the data folder's first.
    expect(pinned('CccAppName')).toEqual([
      'StrCpy ${OUT} 0',
      '${If} ${KIND} != 2',
      '!insertmacro CccDataName "${NAME}" ${OUT}',
      '${EndIf}',
      '${If} ${OUT} == 0',
      '${AndIf} ${KIND} != 1',
      '!insertmacro CccResourcesName "${NAME}" ${OUT}',
      '${EndIf}',
    ])
    // Every folder kind the removal hands it is one of those three.
    const kinds = lines.filter((l) => /^!insertmacro CccRemoveUserFolder\b/.test(l.code)).map((l) => nsisArgs(l.code.replace(/^!insertmacro CccRemoveUserFolder\s+/, ''))[1])
    expect([...new Set(kinds)].sort()).toEqual(['1', '2', '3'])
    expect(pinned('CccRemoveAppNamesIn')).toEqual([
      'Push $0',
      'Push $1',
      'Push $3',
      'Push $4',
      'Push $5',
      'Push $6',
      'StrCpy ${KEPT} 0',
      // Answered in $6, which CccIsOwnFolder does not save and restore.
      '!insertmacro CccIsOwnFolder "${DIR}" "${KIND}" $6',
      'StrCpy $3 $6',
      '${If} $3 == 0',
      'DetailPrint "..."',
      '${Else}',
      'DetailPrint "..."',
      '${EndIf}',
      'ClearErrors',
      'FindFirst $4 $5 "${DIR}\\*.*"',
      '${Do}',
      // The search ends on a name of no length.
      'StrLen $6 "$5"',
      '${If} $6 < 1',
      '${ExitDo}',
      '${EndIf}',
      // Not "." or "..", and no other name ending in a space or a dot.
      'StrCpy $6 "$5" 1 -1',
      '${If} $6 != " "',
      '${AndIf} $6 != "."',
      // 2 always goes, 1 only from the app's own folder (elsewhere it is
      // kept, and said), 0 and 3 never.
      '!insertmacro CccAppName "$5" "${KIND}" $6',
      '${If} $6 == 1',
      '${AndIf} $3 == 0',
      'StrCpy $6 0',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${EndIf}',
      '${If} $6 == 1',
      '${OrIf} $6 == 2',
      'StrCpy $0 "${DIR}\\$5"',
      // An entry that holds the other user folder stays whole.
      '!insertmacro HoldsUserFolder "$0" $1',
      '${If} $1 == 1',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${Else}',
      // An entry whose path is 260 characters or more cannot be read or
      // removed, and every test below would find it not there: it is kept,
      // and said, so the message names its folder.
      'StrLen $1 "$0"',
      '${If} $1 >= 260',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${Else}',
      // A folder (or a link to one) through the walk, which never enters a
      // link; anything else by its name, then plain RMDir for a dead link.
      '${If} ${FileExists} "$0\\*.*"',
      '!insertmacro CccRemoveTree "$0"',
      '${Else}',
      'Delete "$0"',
      '${If} ${FileExists} "$0"',
      'RMDir "$0"',
      '${EndIf}',
      '${EndIf}',
      // Still there: kept, and said with its reason. Too long to read only
      // for a folder whose own listing ("$0\*.*") is 260 characters or more,
      // as an entry of 256 to 259 has; a file of that length was read and
      // deleted above, so one still there is in use.
      '${If} ${FileExists} "$0"',
      'StrLen $1 "$0\\*.*"',
      '${If} $1 >= 260',
      '${GetFileAttributes} "$0" "DIRECTORY" $1',
      '${Else}',
      'StrCpy $1 0',
      '${EndIf}',
      '${If} $1 == 1',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${Else}',
      'StrCpy ${KEPT} 1',
      'DetailPrint "..."',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      'FindNext $4 $5',
      '${Loop}',
      'FindClose $4',
      'ClearErrors',
      // The folder itself only when it is the app's by its name, and only empty.
      '${If} $3 == 2',
      'RMDir "${DIR}"',
      '${If} ${FileExists} "${DIR}\\*.*"',
      'DetailPrint "..."',
      '${Else}',
      'DetailPrint "..."',
      '${EndIf}',
      '${ElseIf} ${FileExists} "${DIR}\\*.*"',
      'DetailPrint "..."',
      '${EndIf}',
      'Pop $6',
      'Pop $5',
      'Pop $4',
      'Pop $3',
      'Pop $1',
      'Pop $0',
    ])
    expect(pinned('CccRemoveBrowserProfile')).toEqual([
      '${If} ${FileExists} "${PROFILE_DIR}\\*.*"',
      // Fail closed: only a hard "0" goes on; a link is left as it is. In
      // the spelling the folder is read with.
      '${GetFileAttributes} "${PROFILE_DIR}\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      '!insertmacro HoldsUserFolder "${PROFILE_DIR}" $5',
      '${If} $5 == 1',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      '!insertmacro CccRemoveTree "${PROFILE_DIR}"',
      '${If} ${FileExists} "${PROFILE_DIR}\\*.*"',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      '!insertmacro CccHelperNote "..."',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
    ])
  })

  it('the names it removes are the app\'s own: the two lists hold what the app and the installer make in each folder, and every name the app joins to either folder', () => {
    const lines = analyse(readNsh())
    /** name -> answer, from the ${If}/${OrIf}/${ElseIf} "${NAME}" CccNameIs lines and the StrCpy ${OUT} that follows them. */
    const listOf = (macro: string): Record<string, number> => {
      const out: Record<string, number> = {}
      let pending: string[] = []
      for (const c of bodyCode(lines, macro)) {
        const n = /^\$\{(?:If|OrIf|ElseIf)\} "\$\{NAME\}" CccNameIs "([^"]+)"$/.exec(c)
        if (n) { pending.push(n[1]); continue }
        const s = /^StrCpy \$\{OUT\} ([0-3])$/.exec(c)
        if (s && pending.length) { for (const p of pending) out[p] = Number(s[1]); pending = [] }
      }
      return out
    }
    const data = listOf('CccDataName')
    const res = listOf('CccResourcesName')
    expect(data).toEqual({
      sessions: 1, logs: 1, debug: 1, config: 1, updates: 1,
      'transcripts.db': 1, 'transcripts.db-wal': 1, 'transcripts.db-shm': 1, 'transcripts.db-journal': 1,
      'logs.db': 1, 'logs.db-wal': 1, 'logs.db-shm': 1, 'logs.db-journal': 1,
      'account-web': 2, 'codex-hooks': 2, 'tokenomics.db': 2, 'logging-gaps.json': 2, 'codex-user-skills.json': 2,
      helper: 3, resources: 3,
    })
    expect(res).toEqual({
      CONFIG: 1, insights: 1, screenshots: 1, skills: 1, scripts: 1, status: 1, providers: 1, canvas: 1, tokenomics: 1, sentinel: 1, help: 1,
      'account-profiles': 2, 'account-homes': 2, 'codex-realms': 2, 'conductor-channels': 2, 'claude-config-backups': 2,
      'claude-versions': 2, 'canvas-plugin': 2, 'glyph-diagnostics': 2, 'secret_notes': 2,
    })
    // The prefixes of the files the app's own names leave beside them, each
    // compared at its own length.
    const body = bodyCode(lines, 'CccDataName')
    const prefixes = body.map((c, i) => [/^StrCpy \$\{OUT\} "\$\{NAME\}" (\d+)$/.exec(c)?.[1], /^\$\{If\} \$\{OUT\} CccNameIs "([^"]+)"$/.exec(body[i + 1] ?? '')?.[1]] as const).filter(([n, p]) => n && p)
    expect(prefixes).toEqual([['14', 'tokenomics.db-'], ['18', 'logging-gaps.json.'], ['23', 'codex-user-skills.json.']])
    for (const [n, p] of prefixes) expect(Number(n), p).toBe(p!.length)

    // What the app makes when a folder is chosen, and what the installer's folder pages make.
    const paths = read('src', 'main', 'data-paths.ts')
    const fnBody = (src: string, name: string) => src.slice(src.indexOf(`export function ${name}(`), src.indexOf('\n}\n', src.indexOf(`export function ${name}(`)))
    const made = (src: string, v: string) => [...(new RegExp(`makeAndSave\\(${v}, \\[([^\\]]*)\\]`).exec(src)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(made(fnBody(paths, 'setDataDirectory'), 'dataDir')).toEqual(['sessions', 'logs', 'debug', 'config'])
    // `skills` is no longer made (leftover-sweep.ts removes an empty one); it stays a name of the app's for the folders older installs hold.
    expect(made(fnBody(paths, 'setResourcesDirectory'), 'resourcesDir')).toEqual(['insights', 'screenshots', 'scripts', 'status'])
    for (const n of ['sessions', 'logs', 'debug', 'config']) expect(data[n], n).toBeGreaterThan(0)
    for (const n of ['insights', 'screenshots', 'skills', 'scripts', 'status']) expect(res[n], n).toBeGreaterThan(0)
    const nsh = readNsh()
    for (const n of [...nsh.matchAll(/^\s*CreateDirectory "\$0\\(\w+)"$/gm)].map((m) => m[1])) {
      expect((data[n] ?? 0) + (res[n] ?? 0), `the installer makes ${n}`).toBeGreaterThan(0)
    }
    // The names the app keeps in constants.
    const constant = (file: string[], name: string) => new RegExp(`(?:export )?const ${name} = '([^']+)'`).exec(read(...file))?.[1]
    expect(res[constant(['src', 'main', 'profile-id.ts'], 'PROFILES_ROOT_DIRNAME')!]).toBe(2)
    expect(res[constant(['src', 'main', 'providers', 'codex', 'realm-paths.ts'], 'CODEX_REALMS_DIRNAME')!]).toBe(2)
    expect(res[constant(['src', 'main', 'provider-account-registry.ts'], 'REGISTRY_DIRNAME')!]).toBe(1)
    expect(res[constant(['src', 'main', 'channel-storage.ts'], 'SUBDIR')!]).toBe(2)
    expect(data[constant(['src', 'main', 'providers', 'codex', 'hooks.ts'], 'CODEX_HOOK_ROOT_NAME')!]).toBe(2)
    expect(data[constant(['src', 'main', 'canvas', 'codex-user-skills.ts'], 'CODEX_USER_SKILLS_RECORD')!]).toBe(2)
    expect(read('src', 'main', 'account-profiles.ts')).toContain("return path.join(resourcesDir(), 'account-homes')")
    expect(read('src', 'main', 'claude-backup.ts')).toContain("'claude-config-backups')")
    // Every name the app joins straight onto either folder is on its list.
    const files: string[] = []
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(d, e.name))
        else if (e.name.endsWith('.ts')) files.push(join(d, e.name))
      }
    }
    walk(join(ROOT, 'src', 'main'))
    const joined = { data: new Set<string>(), res: new Set<string>() }
    for (const f of files) {
      const text = readFileSync(f, 'utf-8')
      for (const m of text.matchAll(/join\(getDataDirectory\(\), '([^']+)'/g)) joined.data.add(m[1])
      for (const m of text.matchAll(/join\(getResourcesDirectory\(\), '([^']+)'/g)) joined.res.add(m[1])
    }
    expect(joined.data.size + joined.res.size, 'the scan finds the app\'s joins').toBeGreaterThan(10)
    expect([...joined.data].filter((n) => !data[n])).toEqual([])
    expect([...joined.res].filter((n) => !res[n])).toEqual([])
  })

  it('a name is the app\'s only when it is one of the list\'s names character for character, case aside, as Windows compares file names: never by lstrcmpi, which counts some characters as nothing', () => {
    const lines = analyse(readNsh())
    // LogicLib's test `${If} <a> CccNameIs <b>`, line for line: the two names
    // on the stack (never inside the call's text), compared by
    // CompareStringOrdinal with bIgnoreCase, which answers 2 when equal.
    expect(bodyCode(lines, '_CccNameIs')).toEqual([
      '!insertmacro _LOGICLIB_TEMP',
      'System::Call `kernel32::CompareStringOrdinal(ws, i -1, ws, i -1, i 1) i .s` `${_a}` `${_b}`',
      'Pop $_LOGICLIB_TEMP',
      'StrCmp $_LOGICLIB_TEMP 2 `${_t}` `${_f}`',
    ])
    expect(lines.find((l) => /^!macro _CccNameIs\b/.test(l.code))?.code).toBe('!macro _CccNameIs _a _b _t _f')
    // Every test of a name in either list goes through it: no ==, S== or
    // StrCmp is left, so no name the app never makes passes for one of its
    // own (a zero-width non-joiner inside a name, or ss for the sharp s,
    // under lstrcmpi).
    for (const m of ['CccDataName', 'CccResourcesName']) {
      const body = bodyCode(lines, m)
      const tests = body.filter((c) => /^\$\{\w+\}\s/.test(c) && LOGIC_STATEMENT.test(c) && !/^\$\{(?:Else|EndIf)\}$/.test(c))
      expect(tests.length, m).toBeGreaterThanOrEqual(20)
      expect(tests.filter((c) => !/^\$\{(?:If|ElseIf|OrIf)\} (?:"\$\{NAME\}"|\$\{OUT\}) CccNameIs "[^"]+"$/.test(c)), m).toEqual([])
      expect(body.filter((c) => /\bStrCmpS?\b|[!=]=|\bStrCmpI\b|\bStrStr\b/.test(c)), m).toEqual([])
    }
    // The prefixes too: each the length it is compared at.
    expect(bodyCode(lines, 'CccDataName').filter((c) => /^\$\{If\} \$\{OUT\} /.test(c))).toEqual([
      '${If} ${OUT} CccNameIs "tokenomics.db-"',
      '${If} ${OUT} CccNameIs "logging-gaps.json."',
      '${If} ${OUT} CccNameIs "codex-user-skills.json."',
    ])
    // What lstrcmpi would let through, as StrCmp runs (strCmp, above): a name
    // the app never makes compares equal to one of its own.
    const zwnj = String.fromCharCode(0x200c)
    expect(strCmp(`ses${zwnj}sions`, 'sessions')).toBe(true)
    expect(strCmp(`account-profiles${zwnj}`, 'account-profiles')).toBe(true)
    // The folder names that say whose folder it is go through it too: the
    // names the app had before (IsLegacyBrandFolder, which Setup's search for
    // an old install shares), the app's own install folder name
    // (IsChainFolder, FindLegacyRoot), and CccIsOwnFolder's own names.
    // No name is compared with ==, != or S== there.
    expect(bodyCode(lines, 'IsLegacyBrandFolder').filter((c) => / CccNameIs "Claude [^"]+"$/.test(c))).toHaveLength(4)
    expect(bodyCode(lines, 'IsChainFolder')).toContain('${AndIf} "${NAME}" CccNameIs "${APP_FILENAME}"')
    expect(bodyCode(lines, 'FindLegacyRoot')).toContain('${ElseIfNot} $R7 CccNameIs "${APP_FILENAME}"')
    expect(bodyCode(lines, 'CccIsOwnFolder').filter((c) => / CccNameIs "/.test(c))).toHaveLength(3)
    for (const m of ['IsLegacyBrandFolder', 'IsChainFolder', 'FindLegacyRoot', 'CccIsOwnFolder']) {
      expect(bodyCode(lines, m).filter((c) => /[!=]= "[^"]+"/.test(c)), m).toEqual([])
    }
    // The uninstall probe lifts it with the lists, so the makensis cases run
    // it; Setup's probe lifts it with the names the app had before.
    const probe = read('tests', 'unit', 'main', 'installer-nsis-behaviour.test.ts')
    expect(probe).toMatch(/UNINSTALL_PROBE_MACROS = \[[^\]]*'_CccNameIs',[^\]]*'CccDataName',/)
    expect(probe).toMatch(/\nconst PROBE_MACROS = \[[^\]]*'_CccNameIs',[^\]]*'IsLegacyBrandFolder',/)
  })

  it('the caches are the app\'s own: the browser profiles by the app\'s port, the staged updates by the app\'s prefix, and Setup\'s copy by electron-builder\'s name', () => {
    const lines = analyse(readNsh())
    const here = bodyCode(lines, 'RemoveUserCachesHere')
    const port = /export const CDP_PORT_PROD = (\d+)/.exec(read('src', 'shared', 'cdp-ports.ts'))?.[1]
    expect(port).toBe('9222')
    const vision = read('src', 'main', 'vision-manager.ts')
    expect(vision).toContain("const tmpDir = process.env.TEMP || process.env.TMP || os.tmpdir()")
    expect(vision).toContain('const profileDir = path.join(tmpDir, `${browser}-debug-${debugPort}`)')
    expect(here).toEqual(expect.arrayContaining([
      `!insertmacro CccRemoveBrowserProfile "$R0\\chrome-debug-${port}"`,
      `!insertmacro CccRemoveBrowserProfile "$R0\\edge-debug-${port}"`,
    ]))
    // A profile still there afterwards, whatever kept it, goes on the list
    // the message names (${LEFT}), checked where the temp folder is a whole
    // path, by the same names.
    const profiles = here.indexOf(`!insertmacro CccRemoveBrowserProfile "$R0\\edge-debug-${port}"`)
    expect(here.slice(profiles + 2, profiles + 14)).toEqual([
      'StrCpy $5 "$R0" 2 1',
      'StrCpy $6 "$R0" 2',
      '${If} $5 == ":\\"',
      '${OrIf} $6 == "\\\\"',
      `\${If} \${FileExists} "$R0\\chrome-debug-${port}\\*.*"`,
      `!insertmacro CccKeptFolder \${LEFT} "$R0\\chrome-debug-${port}"`,
      '${EndIf}',
      `\${If} \${FileExists} "$R0\\edge-debug-${port}\\*.*"`,
      `!insertmacro CccKeptFolder \${LEFT} "$R0\\edge-debug-${port}"`,
      '${EndIf}',
      '${EndIf}',
      '!insertmacro CanonPathPair "$7" $cccCanonA $cccCanonAS',
    ])
    // Nothing else writes ${LEFT}: cleared first, then only the list adds to it
    // (the updates folder twice: for a staged update read as usual, and for
    // one read through \\?\ because its path is too long to read so).
    expect(here.filter((c) => c.includes('${LEFT}'))).toEqual([
      'StrCpy ${LEFT} ""',
      `!insertmacro CccKeptFolder \${LEFT} "$R0\\chrome-debug-${port}"`,
      `!insertmacro CccKeptFolder \${LEFT} "$R0\\edge-debug-${port}"`,
      '!insertmacro CccKeptFolder ${LEFT} "$R0"',
      '!insertmacro CccKeptFolder ${LEFT} "$R0"',
    ])
    const prefix = /const INSTALLER_DIR_PREFIX = '([^']+)'/.exec(read('src', 'main', 'github-update.ts'))?.[1]
    expect(prefix).toBe('ccc-upd-')
    const upd = here.indexOf(`FindFirst $R2 $R3 "$R0\\${prefix}*"`)
    expect(upd).toBeGreaterThan(-1)
    expect(here.slice(upd + 6, upd + 11)).toEqual([`StrCpy $5 "$R3" ${prefix!.length}`, 'StrLen $6 "$R0\\$R3\\*.*"', `\${If} $5 S== "${prefix}"`, '${AndIf} $6 < 260', '${AndIf} ${FileExists} "$R0\\$R3\\*.*"'])
    // electron-builder names the copy <name>-updater\installer.exe, and the app does not read it.
    const target = read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js')
    expect(target).toContain('defines.APP_INSTALLER_STORE_FILE = `${appInfo.updaterCacheDirName}\\\\${builder_util_runtime_1.CURRENT_APP_INSTALLER_FILE_NAME}`')
    expect(pkg().name).toBe('claude-conductor')
    expect(pkg().dependencies?.['electron-updater']).toBeUndefined()
    expect(here).toContain('StrCpy $R1 "$R0\\claude-conductor-updater"')
    expect(here.slice(here.indexOf('Delete "$R1\\installer.exe"') - 4, here.indexOf('Delete "$R1\\installer.exe"') + 2).map(quietNote)).toEqual([
      '${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      '${If} $5 != 0',
      '!insertmacro CccHelperNote "..."',
      '${Else}',
      'Delete "$R1\\installer.exe"',
      'RMDir "$R1"',
    ])
    // Every route adds a note, so the elevated copy never runs it again after the user's.
    expect(here.slice(-14, -11).map(quietNote)).toEqual(['${If} $9 == ""', '!insertmacro CccHelperNote "..."', '${EndIf}'])
  })

  it('the staged updates go only when neither the updates folder nor the data folder is a link, checked first so the note names the link, and only from an updates folder that passes the data removal\'s checks, so a Claude Code folder elsewhere in the data folder keeps none of them; one still there is named in the message', () => {
    const lines = analyse(readNsh())
    const raw = bodyCode(lines, 'RemoveUserCachesHere')
    const here = raw.map(quietNote)
    const at = raw.indexOf('!insertmacro CanonPathPair "$7" $cccCanonA $cccCanonAS')
    expect(at).toBeGreaterThan(-1)
    // Line for line, each note beside the test it answers.
    expect(raw.slice(at, at + 16)).toEqual([
      '!insertmacro CanonPathPair "$7" $cccCanonA $cccCanonAS',
      // Held in a register: the check below writes $cccCanonA itself.
      'StrCpy $R1 "$cccCanonA"',
      'StrCpy $R0 "$R1\\updates"',
      '${If} ${FileExists} "$R0\\*.*"',
      // First, neither the data folder nor updates is a link, each checked
      // in the spelling it is read with (fail closed: only a hard "0" for
      // both goes on). A link is named as one.
      '${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5',
      '${GetFileAttributes} "$R0\\" "REPARSE_POINT" $6',
      '${If} $5 != 0',
      '${OrIf} $6 != 0',
      '!insertmacro CccHelperNote "Left the downloaded updates in $R0 as they are, because that folder or the data folder is a link."',
      '${Else}',
      // Then the same check every data folder passes before anything goes
      // from it (a whole path, not a drive, not a link, not the user's
      // folder, Windows or the Claude Code, Codex or SSH folder), on the
      // updates folder itself, which is all this step reads: an app
      // terminal's own Claude Code folder elsewhere in the data folder holds
      // nothing back. This clean-up adds notes only, so its lines are dropped.
      '!insertmacro CccUserFolderUsable "$R0" $5 CccQuiet',
      '${If} $5 != 1',
      '!insertmacro CccHelperNote "Left the downloaded updates in $R0 as they are, because that folder did not pass the uninstaller\'s checks."',
      '${Else}',
      'ClearErrors',
      'FindFirst $R2 $R3 "$R0\\ccc-upd-*"',
    ])
    // The loop is inside both checks, the link tests outermost.
    const loop = here.indexOf('FindFirst $R2 $R3 "$R0\\ccc-upd-*"')
    expect(enclosingBlocks(here, loop).map((b) => [...b.via, ...b.open].join(' '))).toEqual([
      '${Else} ${If} $5 != 1',
      '${Else} ${If} $5 != 0 ${OrIf} $6 != 0',
      '${If} ${FileExists} "$R0\\*.*"',
    ])
    // Each staged update is checked in the spelling it is read with too.
    const entry = here.indexOf('StrCpy $R1 "$R0\\$R3"')
    expect(here.slice(entry, entry + 3)).toEqual(['StrCpy $R1 "$R0\\$R3"', '${GetFileAttributes} "$R1\\" "REPARSE_POINT" $5', '${If} $5 != 0'])
    // $R1 holds the data folder from its copy until the loop reuses it, and
    // nothing in between writes it.
    expect(raw.slice(at + 2, loop).filter((c) => nsisWrites(c).includes('$R1') || /^!insertmacro\b.*\s\$R1(\s|$)/.test(c))).toEqual([])
    // A staged update is walked only when its own path ("$R0\$R3\*.*") is
    // under 260 characters, decided by its length before anything reads it:
    // one longer cannot be read in this spelling, so nothing in it goes, and
    // the look below names it.
    const walk = here.indexOf('!insertmacro CccRemoveTree "$R1"')
    expect(enclosingBlocks(here, walk).map((b) => [...b.via, ...b.open].join(' '))).toEqual([
      '${Else} ${If} $5 != 0',
      '${If} $5 S== "ccc-upd-" ${AndIf} $6 < 260 ${AndIf} ${FileExists} "$R0\\$R3\\*.*"',
      '${Else} ${If} $5 != 1',
      '${Else} ${If} $5 != 0 ${OrIf} $6 != 0',
      '${If} ${FileExists} "$R0\\*.*"',
    ])
    expect(here[here.indexOf('${If} $5 S== "ccc-upd-"') - 1]).toBe('StrLen $6 "$R0\\$R3\\*.*"')
    // Whatever held it back, a path too long to read included, a staged
    // update still there afterwards puts the updates folder on the list the
    // message names (${LEFT}): the app's prefix, compared with case, a
    // folder, and not a name ending in a space or a dot. The look runs after
    // both checks and outside them, at every length, and reads each path in
    // the spelling its own length allows: under 260 characters as everything
    // above reads it, and otherwise through the \\?\ spelling Windows reads
    // at any length, with a note that says so. Decided for each path read, the
    // search ("$R0\ccc-upd-*") and each staged update in it ("$R0\$R3\*.*"),
    // not by the updates folder's own length: a data
    // folder of 233 to 247 characters lists its updates folder but cannot
    // read a staged update in it, and from 242 cannot even search it.
    // Nothing is removed through that spelling: no delete, walk or check that
    // leads to one follows. A network path takes \\?\UNC\ in place of its two
    // backslashes.
    const look = raw.indexOf('StrCpy $5 "$R0" 2')
    expect(look).toBeGreaterThan(loop)
    expect(raw.slice(look - 5, look + 42)).toEqual([
      'FindClose $R2',
      'ClearErrors',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      'StrCpy $5 "$R0" 2',
      '${If} $5 == "\\\\"',
      'StrCpy $R1 "$R0" "" 2',
      'StrCpy $R1 "\\\\?\\UNC\\$R1"',
      '${Else}',
      'StrCpy $R1 "\\\\?\\$R0"',
      '${EndIf}',
      // The search, in the spelling its own length allows.
      'StrLen $5 "$R0\\ccc-upd-*"',
      'ClearErrors',
      '${If} $5 < 260',
      'FindFirst $R2 $R3 "$R0\\ccc-upd-*"',
      '${Else}',
      'FindFirst $R2 $R3 "$R1\\ccc-upd-*"',
      '${EndIf}',
      '${Do}',
      // The search ends on a name of no length.
      'StrLen $5 "$R3"',
      '${If} $5 < 1',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $5 "$R3" 8',
      'StrCpy $6 "$R3" 1 -1',
      '${If} $5 S== "ccc-upd-"',
      '${AndIf} $6 != " "',
      '${AndIf} $6 != "."',
      // Each staged update, in the spelling its own length allows.
      'StrLen $5 "$R0\\$R3\\*.*"',
      '${If} $5 < 260',
      '${If} ${FileExists} "$R0\\$R3\\*.*"',
      '!insertmacro CccKeptFolder ${LEFT} "$R0"',
      '${ExitDo}',
      '${EndIf}',
      '${ElseIf} ${FileExists} "$R1\\$R3\\*.*"',
      '!insertmacro CccHelperNote "Left the downloaded updates in $R0 as they are, because its path is too long for the uninstaller to read."',
      '!insertmacro CccKeptFolder ${LEFT} "$R0"',
      '${ExitDo}',
      '${EndIf}',
      '${EndIf}',
      'FindNext $R2 $R3',
      '${Loop}',
      'FindClose $R2',
      'ClearErrors',
      '${If} $9 == ""',
      '!insertmacro CccHelperNote "Found no downloaded updates, in-app browser files or installer copy to remove."',
    ])
    // Outside every block: the look runs whether or not the updates folder
    // can be listed, is a link or passed the checks.
    expect(enclosingBlocks(here, look)).toEqual([])
    const lefts = here.map((c, i) => [c, i] as const).filter(([c]) => c === '!insertmacro CccKeptFolder ${LEFT} "$R0"').map(([, i]) => i)
    expect(lefts.map((i) => enclosingBlocks(here, i).map((b) => [...b.via, ...b.open].join(' ')))).toEqual([
      ['${If} ${FileExists} "$R0\\$R3\\*.*"', '${If} $5 < 260', '${If} $5 S== "ccc-upd-" ${AndIf} $6 != " " ${AndIf} $6 != "."'],
      ['${ElseIf} ${FileExists} "$R1\\$R3\\*.*" ${If} $5 < 260', '${If} $5 S== "ccc-upd-" ${AndIf} $6 != " " ${AndIf} $6 != "."'],
    ])
    // The arithmetic the comment gives, for a data folder of d characters:
    // its updates folder is d + 8, the search d + 18, and a staged update's
    // own listing d + 27, for the app's names (the prefix and the six
    // characters mkdtemp adds). The search turns at 242, a staged update at
    // 233, and the updates folder's own listing only at 248.
    expect(read('src', 'main', 'github-update.ts')).toContain('fs.mkdtempSync(path.join(base, INSTALLER_DIR_PREFIX))')
    const reads = (d: number) => ({
      list: d + '\\updates\\*.*'.length,
      search: d + '\\updates\\ccc-upd-*'.length,
      entry: d + '\\updates\\ccc-upd-a1B2c3\\*.*'.length,
    })
    expect(reads(232)).toEqual({ list: 244, search: 250, entry: 259 })
    expect(reads(233)).toEqual({ list: 245, search: 251, entry: 260 })
    expect(reads(241)).toEqual({ list: 253, search: 259, entry: 268 })
    expect(reads(242)).toEqual({ list: 254, search: 260, entry: 269 })
    expect(reads(248)).toEqual({ list: 260, search: 266, entry: 275 })
    // The \\?\ spelling is only ever read: $R1 holds it from its copy to
    // the end of that search, and no line that writes, removes or walks
    // names it.
    const through = here.map((c, i) => [c, i] as const).filter(([c]) => /\\\\\?\\/.test(c)).map(([, i]) => i)
    expect(through.map((i) => here[i])).toEqual(['StrCpy $R1 "\\\\?\\UNC\\$R1"', 'StrCpy $R1 "\\\\?\\$R0"'])
    const spelled = here.slice(through[0], here.indexOf('FindClose $R2', through[0]) + 1)
    expect(spelled.filter((c) => /^(Delete|RMDir|Rename|CopyFiles|SetOutPath|File)\b|CccRemoveTree|CccRemoveBrowserProfile/.test(c))).toEqual([])
    expect(spelled.filter((c) => c.includes('$R1'))).toEqual([
      'StrCpy $R1 "\\\\?\\UNC\\$R1"',
      'StrCpy $R1 "\\\\?\\$R0"',
      'FindFirst $R2 $R3 "$R1\\ccc-upd-*"',
      '${ElseIf} ${FileExists} "$R1\\$R3\\*.*"',
    ])
    expect(here.slice(here.indexOf('FindClose $R2', through[0]) + 1).filter((c) => c.includes('$R1'))).toEqual(['Pop $R1'])
  })

  it('it runs in the copy the user started when there is one, like the helper clean-up, and gives back every register but $9 and the folders it left', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'RemoveUserCaches')).toEqual([
      'Push $9',
      'StrCpy $9 ""',
      'StrCpy ${LEFT} ""',
      '${If} ${UAC_IsInnerInstance}',
      '!insertmacro UAC_AsUser_Call Label cccCachesHere ${UAC_SYNCREGISTERS}',
      '${EndIf}',
      '${If} $9 == ""',
      'Call :cccCachesHere',
      '${EndIf}',
      '!insertmacro CccPrintHelperNotes',
      'Pop $9',
      'Goto cccCachesDone',
      'cccCachesHere:',
      '!insertmacro RemoveUserCachesHere ${LEFT}',
      'Return',
      'cccCachesDone:',
    ])
    for (const name of ['RemoveUserCachesHere', 'CccRemoveUserData']) {
      const body = bodyCode(lines, name)
      const pushed = body.filter((c) => /^Push\s/.test(c)).map((c) => c.split(/\s+/)[1])
      const popped = body.filter((c) => /^Pop\s/.test(c)).map((c) => c.split(/\s+/)[1])
      expect(popped, name).toEqual([...pushed].reverse())
      expect(pushed, name).not.toContain('$9')
    }
    // The folders it left come back in the register customUnInstall gives
    // it, which the UAC plugin copies back from the copy the user started
    // with the rest (UAC_SYNCREGISTERS): one the clean-up neither saves nor
    // uses for anything else, nor anything it inserts.
    const here = bodyCode(lines, 'RemoveUserCachesHere')
    expect(here.filter((c) => /^Push\s/.test(c))).not.toContain('Push $R9')
    for (const m of [...reachableMacros('RemoveUserCachesHere', lines)].filter((x) => x !== 'RemoveUserCachesHere')) {
      expect(bodyCode(lines, m).filter((c) => nsisWrites(c).includes('$R9') || /\$R9\b/.test(c)), m).toEqual([])
    }
    expect(here.filter((c) => /\$R9\b/.test(c))).toEqual([])
    // Only the printer shows the clean-up's notes, in the copy with a window.
    expect(reach(lines, 'RemoveUserCaches').filter((l) => /^DetailPrint\b/.test(l.code)).map((l) => l.macro)).toEqual(['CccPrintHelperNotes', 'CccPrintHelperNotes'])
  })

  it('the app\'s registry keys go only with the data, last, after the folders were read from them', () => {
    const lines = analyse(readNsh())
    const keys = lines.filter((l) => /^DeleteRegKey HKCU "Software\\(AI Code Conductor|Claude Command Center)"$/.test(l.code) || /^DeleteRegKey HKCU "Software\\Claude Conductor"$/.test(l.code))
    expect(keys.map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccRemoveUserData: DeleteRegKey HKCU "Software\\AI Code Conductor"',
      'CccRemoveUserData: DeleteRegKey HKCU "Software\\Claude Command Center"',
      'CccRemoveUserData: DeleteRegKey HKCU "Software\\Claude Conductor"',
    ])
    const data = bodyCode(lines, 'CccRemoveUserData')
    const first = data.indexOf('DeleteRegKey HKCU "Software\\AI Code Conductor"')
    expect(first).toBeGreaterThan(data.lastIndexOf('!insertmacro CccRemoveTree "$R2"'))
    expect(first).toBeGreaterThan(data.lastIndexOf('!insertmacro CccRemoveUserFolder "$R0" 1 $R4 ${KEPT} $5'))
    expect(first).toBeGreaterThan(data.lastIndexOf('!insertmacro CccRemoveUserFolder "$R2" 1 $R4 ${KEPT} $5'))
    // And only when no data or resources folder was refused: $5 starts at 0,
    // only a refusal sets it (CccRemoveUserFolder's REFUSED), and the keys
    // stay otherwise, so a reinstall finds the data that stayed.
    expect(data.slice(first - 1, first + 7).map(quiet)).toEqual([
      '${If} $5 == 0',
      'DeleteRegKey HKCU "Software\\AI Code Conductor"',
      'DeleteRegKey HKCU "Software\\Claude Command Center"',
      'DeleteRegKey HKCU "Software\\Claude Conductor"',
      'DetailPrint "..."',
      '${Else}',
      'DetailPrint "..."',
      '${EndIf}',
    ])
    expect(enclosingBlocks(data, first)).toEqual([{ open: ['${If} $5 == 0'], via: [] }])
    const writes5 = (c: string) => nsisWrites(c).includes('$5') || /^!insertmacro\b.*\s\$5(\s|$)/.test(c)
    expect(data.filter(writes5)).toEqual([
      'StrCpy $5 0',
      ...data.filter((c) => /^!insertmacro CccRemoveUserFolder\b/.test(c)),
      'Pop $5',
    ])
    expect(data.filter((c) => /^!insertmacro CccRemoveUserFolder\b/.test(c)).every((c) => c.endsWith(' ${KEPT} $5'))).toBe(true)
    expect(data.slice(0, 2)).toEqual(['Push $5', 'Push $6'])
    expect(data.indexOf('StrCpy $5 0')).toBeLessThan(data.indexOf('!insertmacro CccUserFolderUsable "$R0" $R4 CccDetail'))
    expect(bodyCode(lines, 'CccRemoveUserFolder').filter((c) => c.includes('${REFUSED}'))).toEqual(['StrCpy ${REFUSED} 1'])
    expect(bodyCode(lines, 'CccRemoveUserFolder').slice(0, 2)).toEqual(['${If} ${ANSWER} == 0', 'StrCpy ${REFUSED} 1'])
    // Every macro the removal reaches that writes $5 saves and restores it.
    for (const m of [...reachableMacros('CccRemoveUserData', lines)].filter((x) => x !== 'CccRemoveUserData')) {
      const b = bodyCode(lines, m)
      if (b.some(writes5)) expect(b.includes('Push $5') && b.includes('Pop $5'), `${m} keeps $5`).toBe(true)
    }
  })

  it('when the data folder is another one, the app\'s default data folder and the resources folder in it lose the app\'s names too, through the same checks', () => {
    // A first start writes there before its setup chooses folders: its debug
    // log, and CONFIG in the resources folder inside it, which a reinstall
    // that keeps the default folders would find again.
    const lines = analyse(readNsh())
    // The default as the app finds it (data-paths.ts getDefaultDataDir), and
    // the one CccUserFolders falls back to when nothing is recorded.
    expect(bodyCode(lines, 'CccDefaultDataFolder')).toEqual([
      'ReadEnvStr ${SCRATCH} LOCALAPPDATA',
      'StrCpy ${DATA} "${SCRATCH}" 2 1',
      '${If} ${DATA} != ":\\"',
      'StrCpy ${DATA} "${SCRATCH}" 2',
      '${If} ${DATA} != "\\\\"',
      'StrCpy ${SCRATCH} "$PROFILE\\AppData\\Local"',
      '${EndIf}',
      '${EndIf}',
      'ClearErrors',
      'StrCpy ${DATA} "${SCRATCH}\\AI Code Conductor"',
      '${IfNot} ${FileExists} "${DATA}\\*.*"',
      '${If} ${FileExists} "${SCRATCH}\\Claude Command Center\\*.*"',
      'StrCpy ${DATA} "${SCRATCH}\\Claude Command Center"',
      '${ElseIf} ${FileExists} "${SCRATCH}\\Claude Conductor\\*.*"',
      'StrCpy ${DATA} "${SCRATCH}\\Claude Conductor"',
      '${EndIf}',
      '${EndIf}',
    ])
    expect(bodyCode(lines, 'CccUserFolders').slice(0, 4)).toEqual([
      '!insertmacro ReadUserPath "DataDirectory" ${DATA}',
      '${If} ${DATA} == ""',
      '!insertmacro CccDefaultDataFolder ${DATA} ${RES}',
      '${EndIf}',
    ])
    const paths = read('src', 'main', 'data-paths.ts')
    expect(paths).toContain("brand: path.join(localAppData, 'AI Code Conductor')")
    expect(paths).toContain("path.join(localAppData, 'Claude Command Center'),")
    expect(paths).toContain("path.join(localAppData, 'Claude Conductor'),")
    expect(paths).toContain("return path.join(getDefaultDataDir(), 'resources')")
    // In the data removal: read once, before anything is removed (removing
    // the data folder could otherwise turn the default into a folder of a
    // name the app had before), and kept in $6 until it is used.
    const data = bodyCode(lines, 'CccRemoveUserData')
    const read0 = data.indexOf('!insertmacro CccUserFolders $R0 $R1')
    expect(data.slice(read0, read0 + 4)).toEqual([
      '!insertmacro CccUserFolders $R0 $R1',
      '!insertmacro CccDefaultDataFolder $6 $R2',
      '!insertmacro CanonPathPair "$6" $cccCanonA $cccCanonAS',
      'StrCpy $6 "$cccCanonA"',
    ])
    expect(read0).toBeLessThan(data.findIndex((c) => /^!insertmacro CccRemove/.test(c)))
    // A write, or $6 handed to a macro unquoted (as the register for an answer).
    const writes6 = (c: string) => nsisWrites(c).includes('$6') || /^!insertmacro\b.*\s\$6(\s|$)/.test(c)
    expect(data.filter((c) => writes6(c) || /^(Push|Pop) \$6$/.test(c))).toEqual(['Push $6', '!insertmacro CccDefaultDataFolder $6 $R2', 'StrCpy $6 "$cccCanonA"', 'Pop $6'])
    expect(data[1]).toBe('Push $6')
    expect(data[data.length - 2]).toBe('Pop $6')
    // Every macro the removal reaches that writes $6 saves and restores it.
    for (const m of [...reachableMacros('CccRemoveUserData', lines)].filter((x) => x !== 'CccRemoveUserData')) {
      const b = bodyCode(lines, m)
      if (b.some(writes6)) expect(b.includes('Push $6') && b.includes('Pop $6'), `${m} keeps $6`).toBe(true)
    }
    // Used after the data folder, before Electron's folder and the registry
    // keys, and only when it is not the data folder.
    const at = data.indexOf('StrCpy $R2 "$6"')
    expect(at).toBeGreaterThan(data.indexOf('!insertmacro CccRemoveUserFolder "$R0" 1 $R4 ${KEPT} $5'))
    // Each through its check whether or not it can be listed, so one that is
    // not there is nothing to remove and one that cannot be read is kept,
    // named and keeps the key.
    expect(data.slice(at, at + 14)).toEqual([
      'StrCpy $R2 "$6"',
      '!insertmacro CccSameFolder "$R2" "$R0" $R3',
      '${If} $R3 != 1',
      '!insertmacro CccUserFolderUsable "$R2" $R4 CccDetail',
      '${If} $R4 == 1',
      '!insertmacro CccSameFolder "$R2\\resources" "$R1" $R3',
      '${If} $R3 != 1',
      '!insertmacro CccUserFolderUsable "$R2\\resources" $R3 CccDetail',
      '!insertmacro CccRemoveUserFolder "$R2\\resources" 2 $R3 ${KEPT} $5',
      '${EndIf}',
      '${EndIf}',
      '!insertmacro CccRemoveUserFolder "$R2" 1 $R4 ${KEPT} $5',
      '${EndIf}',
      'ReadEnvStr $R2 APPDATA',
    ])
  })

  it('Setup removes its own installer copy right after each install, by name, never through a link', () => {
    const lines = analyse(readNsh())
    const install = bodyCode(lines, 'customInstall')
    expect(install[install.length - 1]).toBe('!insertmacro CccRemoveInstallerCopy')
    expect(bodyCode(lines, 'CccRemoveInstallerCopy')).toEqual([
      'Push $R0',
      'Push $R1',
      'ReadEnvStr $R0 LOCALAPPDATA',
      'ClearErrors',
      'StrCpy $R1 "$R0" 2 1',
      '${If} $R1 == ":\\"',
      'StrCpy $R0 "$R0\\claude-conductor-updater"',
      '${If} ${FileExists} "$R0\\*.*"',
      // In the spelling the folder is read with.
      '${GetFileAttributes} "$R0\\" "REPARSE_POINT" $R1',
      '${If} $R1 == 0',
      'Delete "$R0\\installer.exe"',
      'RMDir "$R0"',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      'ClearErrors',
      'Pop $R1',
      'Pop $R0',
    ])
    // After electron-builder makes the copy: installApplicationFiles comes before customInstall.
    const section = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'installSection.nsh')
    expect(section.indexOf('!insertmacro installApplicationFiles')).toBeGreaterThan(-1)
    expect(section.indexOf('!insertmacro installApplicationFiles')).toBeLessThan(section.indexOf('!insertmacro customInstall'))
    const inst = read('node_modules', 'app-builder-lib', 'templates', 'nsis', 'include', 'installer.nsh')
    expect(inst).toContain('!insertmacro copyFile "$EXEPATH" "$LOCALAPPDATA\\${APP_INSTALLER_STORE_FILE}"')
  })
})

// ---------------------------------------------------------------------------
// An answer written to a register the macro itself saves and restores
// ---------------------------------------------------------------------------

/** LogicLib statements: a `${If} ... ${OUT}` reads its last word, never writes it. */
const LOGIC_STATEMENT = /^\$\{(If|IfNot|ElseIf|ElseIfNot|AndIf|AndIfNot|OrIf|OrIfNot|Unless|ElseUnless|AndUnless|OrUnless|Else|EndIf|EndUnless|Case\w*|Switch|EndSwitch|Select|EndSelect|Default|While|EndWhile|Do\w*|Loop\w*|For\w*|Next|ExitDo|ExitWhile|ExitFor|Continue|Break)\}/
/** Instructions whose first operand (after any /SWITCH) is what they write. */
const WRITES_FIRST = /^(?:StrCpy|StrLen|IntOp|IntFmt|ReadRegStr|ReadRegDWORD|ReadEnvStr|ReadINIStr|ExpandEnvStrings|Pop|Exch|FileRead|FileOpen|GetDlgItem|CreateFont|GetFullPathName)\s+(?:\/\w+\s+)?(\S+)/

/** A statement's arguments after its first word, quotes dropped. */
const nsisArgs = (rest: string) => [...rest.matchAll(/"([^"]*)"|(\S+)/g)].map((a) => a[1] ?? a[2])

/**
 * What one statement writes, as written: a register ($0, $R3) or a macro
 * parameter (${OUT}). The instructions above, both FindFirst outputs, the
 * name FindNext finds, and the last word of a `${Function} ... OUT` call
 * (${GetParent}, ${GetFileAttributes} and the like). A macro inserted with
 * !insertmacro is followed by the caller instead (lostAnswers).
 */
function nsisWrites(code: string): string[] {
  const out: string[] = []
  let m: RegExpExecArray | null
  if ((m = WRITES_FIRST.exec(code))) out.push(m[1])
  if ((m = /^FindFirst\s+(\S+)\s+(\S+)/.exec(code))) out.push(m[1], m[2])
  if ((m = /^FindNext\s+\S+\s+(\S+)/.exec(code))) out.push(m[1])
  if (/^\$\{[\w.]+\}\s/.test(code) && !LOGIC_STATEMENT.test(code)) out.push(code.split(/\s+/).pop()!)
  return out
}

/**
 * Every line that writes the variable `$<v>`, or may: one nsisWrites names
 * it in, any other instruction that has it as its first operand (all but
 * Push, which reads it), and any !insertmacro it is handed to, since a macro
 * may write what it is handed. A test (${If} and the like) and a string
 * that holds it only read it.
 */
function choiceWriters(lines: NshLine[], v: string): NshLine[] {
  const name = `$${v}`
  const mentions = new RegExp(`\\$${v}(?!\\w)`)
  return lines.filter(({ code }) => {
    if (!mentions.test(code)) return false
    if (nsisWrites(code).includes(name)) return true
    if (/^!insertmacro\b/.test(code)) return true
    if (/^[!$]/.test(code)) return false
    const m = /^(\S+)\s+(?:\/\w+\s+)?(\S+)/.exec(code)
    return m !== null && !/^Push$/i.test(m[1]) && m[2] === name
  })
}

/**
 * Every !insertmacro whose argument is a register the inserted macro writes
 * its answer to WHILE it holds that same register saved (a Push not yet
 * matched by its Pop), so the Pop puts the old value back and the answer is
 * lost when the macro ends. Followed through the macros it inserts, to any
 * depth: a parameter handed on to another macro that loses it is lost too,
 * and so is one handed on while the outer macro holds the register. Reads
 * the file only. `line N: code` for each.
 */
function lostAnswers(lines: NshLine[]): string[] {
  const macros = new Map<string, { params: string[]; body: string[] }>()
  for (const l of lines) {
    const m = /^!macro\s+(\S+)(.*)$/.exec(l.code)
    if (m && !macros.has(m[1])) macros.set(m[1], { params: m[2].trim().split(/\s+/).filter(Boolean), body: [] })
  }
  for (const l of lines) {
    if (l.macro && macros.has(l.macro) && l.code !== '' && !/^!macro(end)?\b/.test(l.code)) macros.get(l.macro)!.body.push(l.code)
  }
  const insertOf = (code: string) => {
    const m = /^!insertmacro\s+"?([^\s"]+)"?\s*(.*)$/.exec(code)
    return m && macros.has(m[1]) ? { name: m[1], args: nsisArgs(m[2]) } : null
  }
  /** For macro `name`'s parameter `k`: whether it is written, and the registers held while it is. */
  const memo = new Map<string, { writes: boolean; lost: Set<string> }>()
  const follow = (name: string, k: number, seen: Set<string> = new Set()): { writes: boolean; lost: Set<string> } => {
    const key = `${name}#${k}`
    const done = memo.get(key)
    if (done) return done
    const res = { writes: false, lost: new Set<string>() }
    const mac = macros.get(name)
    if (!mac || k >= mac.params.length || seen.has(key)) return res
    seen.add(key)
    const target = '${' + mac.params[k] + '}'
    const held = new Map<string, number>()
    const holding = () => [...held].filter(([, n]) => n > 0).map(([r]) => r)
    for (const code of mac.body) {
      if (nsisWrites(code).includes(target)) {
        res.writes = true
        for (const r of holding()) res.lost.add(r)
      }
      const ins = insertOf(code)
      if (ins) {
        ins.args.forEach((a, j) => {
          if (a !== target) return
          const inner = follow(ins.name, j, seen)
          if (!inner.writes) return
          res.writes = true
          for (const r of [...inner.lost, ...holding()]) res.lost.add(r)
        })
      }
      let r: RegExpExecArray | null
      if ((r = /^Push\s+(\$R?\d)$/.exec(code))) held.set(r[1], (held.get(r[1]) ?? 0) + 1)
      if ((r = /^Pop\s+(\$R?\d)$/.exec(code))) held.set(r[1], Math.max(0, (held.get(r[1]) ?? 0) - 1))
    }
    memo.set(key, res)
    return res
  }
  const found: string[] = []
  for (const l of lines) {
    const ins = insertOf(l.code)
    if (!ins) continue
    ins.args.forEach((a, j) => {
      if (/^\$R?\d$/.test(a) && follow(ins.name, j).lost.has(a)) found.push(`line ${l.n}: ${l.code}`)
    })
  }
  return found
}

describe('installer: no macro\'s answer is lost to a register the macro saves and restores (static)', () => {
  // CccRemoveAppNamesIn once asked CccIsOwnFolder for its answer in $3, which
  // CccIsOwnFolder saves on entry and restores on exit, so the answer never
  // arrived and a shared folder lost names another program could use. A pin
  // of the line's text cannot see that; this reads what each macro holds.
  it('no !insertmacro in installer.nsh hands a macro, as the register for its answer, one that macro holds saved while it writes the answer', () => {
    expect(lostAnswers(analyse(readNsh()))).toEqual([])
  })

  it('the check finds a lost answer directly and through a macro that hands it on, and leaves a safe call alone', () => {
    const sample = [
      '!macro Saves A OUT',
      '  Push $0',
      '  Push $1',
      '  StrCpy $0 "${A}"',
      '  StrCpy ${OUT} "$0"',
      '  Pop $1',
      '  Pop $0',
      '!macroend',
      '!macro HandsOn A OUT',
      '  Push $5',
      '  !insertmacro Saves "${A}" ${OUT}',
      '  Pop $5',
      '!macroend',
      '!macro AfterPop OUT',
      '  Push $2',
      '  StrCpy $2 x',
      '  Pop $2',
      '  StrCpy ${OUT} y',
      '!macroend',
      '!macro ReadsOnly A',
      '  Push $3',
      '  DetailPrint "${A}"',
      '  Pop $3',
      '!macroend',
      '!macro ByFunction OUT',
      '  Push $4',
      '  ${GetParent} "x" ${OUT}',
      '  ${If} $4 == ${OUT}',
      '  ${EndIf}',
      '  Pop $4',
      '!macroend',
      'Function F',
      '  !insertmacro Saves "x" $0',
      '  !insertmacro Saves "x" $R0',
      '  !insertmacro HandsOn "x" $1',
      '  !insertmacro HandsOn "x" $5',
      '  !insertmacro HandsOn "x" $6',
      '  !insertmacro AfterPop $2',
      '  !insertmacro ReadsOnly $3',
      '  !insertmacro ByFunction $4',
      '  !insertmacro ByFunction $7',
      '  ; !insertmacro Saves "x" $1 in a comment',
      'FunctionEnd',
    ]
    expect(lostAnswers(analyse(sample.join('\n')))).toEqual([
      'line 33: !insertmacro Saves "x" $0',
      'line 35: !insertmacro HandsOn "x" $1',
      'line 36: !insertmacro HandsOn "x" $5',
      'line 40: !insertmacro ByFunction $4',
    ])
  })
})

describe('installer: the uninstall record names the install folder (static)', () => {
  // electron-builder writes InstallLocation only under its own key, so the
  // installed programs list (winget, Get-Package) had no folder for the app.
  // installer-nsis-behaviour.test.ts reads the value the real macro writes.
  it('customInstall writes InstallLocation = $INSTDIR into the uninstall record, in the hive the record is in, and nothing else writes it', () => {
    const lines = analyse(readNsh())
    const writes = lines.filter((l) => /^WriteReg\w+ .*"\$\{UNINSTALL_REGISTRY_KEY\}" "?InstallLocation\b/.test(l.code))
    expect(writes.map((l) => [l.macro, l.code])).toEqual([
      ['customInstall', 'WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"'],
    ])
  })
})

// ---------------------------------------------------------------------------
// The app-running check
// ---------------------------------------------------------------------------

describe('installer: the app-running check closes only this user\'s copies from this install\'s folder (static)', () => {
  // installer-nsis-behaviour.test.ts runs these macros for real with makensis,
  // on CI's Windows parts and the VM, against running stand-ins. These hold,
  // everywhere, what the file alone can prove.

  /** The registers CccCloseAppCopies saves and restores: all but $R0, its answer. */
  const SAVED = ['$0', '$1', '$2', '$3', '$4', '$5', '$6', '$7', '$8', '$9', '$R1', '$R2', '$R3', '$R4', '$R5', '$R6', '$R7', '$R8', '$R9']

  it('no line of installer.nsh runs tasklist, taskkill, WMI or PowerShell, and the check starts no program at all', () => {
    // Over a non-interactive sign-in (SSH, a scheduled task) tasklist and
    // taskkill answer "Access denied" (measured on the VM), so the old check
    // found and closed nothing there; and an elevated `taskkill /im` asked
    // every signed-in user's copy to close. Comments may name them; code may not.
    const lines = analyse(readNsh())
    const named = lines.filter((l) => /\b(tasklist|taskkill|tskill|wmic|powershell|pwsh|Get-CimInstance|Get-WmiObject|Win32_Process|Stop-Process)\b/i.test(l.code))
    expect(named.map((l) => `line ${l.n}: ${l.code}`)).toEqual([])
    const all = reachableCode(lines, 'customCheckAppRunning')
    expect(all.filter((l) => /nsExec::|nsProcess::|ExecWait|ExecShell|ExecDos|\bExec\b/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([])
    expect(lines.some((l) => /^!macro\s+KillIfRunning\b/.test(l.code)), 'the tasklist macro is gone').toBe(false)
  })

  it('keeps the hook electron-builder calls, closes copies through CccCloseAppCopies, and keeps the boxes, the stop and the commit point', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'customCheckAppRunning')).toEqual([
      'DetailPrint "=== customCheckAppRunning: this user\'s copies from this install\'s folder ==="',
      // An all-users install first stops on a removal set for the next restart in its folder.
      '!ifndef BUILD_UNINSTALLER',
      '${If} $installMode == "all"',
      '!insertmacro CccStopOnPendingRemoval "$INSTDIR" 1',
      '${EndIf}',
      '!endif',
      'Push $R0',
      // The install this run replaces: the record in the hive it installs to.
      '!ifndef BUILD_UNINSTALLER',
      'ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "UninstallString"',
      '!insertmacro CccGetInQuotes "$R0" $cccRecordUninstaller',
      'ClearErrors',
      '!endif',
      'cccAppStillRunning:',
      '!ifndef BUILD_UNINSTALLER',
      '!insertmacro CccCloseAppCopies "$cccRecordUninstaller"',
      '!else',
      '!insertmacro CccCloseAppCopies ""',
      '!endif',
      // Still running: Retry runs the whole check again; a silent run cannot
      // answer, so it cancels. The text names no one image name: the copy
      // left can be any of the three, and the details log says which.
      '${If} $R0 == 1',
      'MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "AI Code Conductor is still running.$\\n$\\nIf it is asking whether to save your sessions, answer it first. Otherwise close it yourself.$\\n$\\nThen click Retry." /SD IDCANCEL IDRETRY cccAppStillRunning',
      '!ifndef BUILD_UNINSTALLER',
      'DetailPrint "AI Code Conductor is still running, so nothing was installed."',
      '!else',
      'DetailPrint "AI Code Conductor is still running, so nothing was removed."',
      '!endif',
      // The check could not run: only a user can choose to carry on.
      '${ElseIf} $R0 == 2',
      'MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "Could not check whether AI Code Conductor is running.$\\n$\\nClose it if it is open, then click OK to carry on." /SD IDCANCEL IDOK cccAppCheckCarryOn',
      '!ifndef BUILD_UNINSTALLER',
      'DetailPrint "Could not check whether AI Code Conductor is running, so nothing was installed."',
      '!else',
      'DetailPrint "Could not check whether AI Code Conductor is running, so nothing was removed."',
      '!endif',
      '${EndIf}',
      // A run that stops puts back what customInit changed and does not exit 0.
      '${If} $R0 != 0',
      '!ifndef BUILD_UNINSTALLER',
      'Call CccRestoreInstallLocation',
      '!endif',
      'SetErrorLevel 2',
      'Quit',
      '${EndIf}',
      'cccAppCheckCarryOn:',
      // "No copy is running" only after a check that ran and found none.
      '${If} $R0 == 0',
      'DetailPrint "No copy of AI Code Conductor is running from this install\'s folder. Proceeding."',
      '${Else}',
      'DetailPrint "Carrying on without the check, as chosen in the box."',
      '${EndIf}',
      'Pop $R0',
      '!ifndef BUILD_UNINSTALLER',
      '!insertmacro ForgetBrokenPreviousInstall',
      '!endif',
    ])
    // The folder of the install this run replaces, the cancel restore and the
    // commit point are the installer pass's; the uninstaller pass knows only $INSTDIR.
    const passesOf = (code: string) => lines.filter((l) => l.macro === 'customCheckAppRunning' && l.code === code).map((l) => l.passes)
    expect(passesOf('ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "UninstallString"')).toEqual([['inst']])
    expect(passesOf('!insertmacro CccGetInQuotes "$R0" $cccRecordUninstaller')).toEqual([['inst']])
    expect(passesOf('!insertmacro CccCloseAppCopies "$cccRecordUninstaller"')).toEqual([['inst']])
    expect(passesOf('!insertmacro CccCloseAppCopies ""')).toEqual([['un']])
    expect(passesOf('Call CccRestoreInstallLocation')).toEqual([['inst']])
    expect(passesOf('!insertmacro ForgetBrokenPreviousInstall')).toEqual([['inst']])
    // Both labels, and the stop, are in both passes.
    for (const code of ['cccAppStillRunning:', 'cccAppCheckCarryOn:', 'SetErrorLevel 2', 'Quit']) expect(passesOf(code), code).toEqual([['inst', 'un']])
    // Never customInit's capture: it falls back to the other hives (the sweep's
    // proof of ownership), so it can name an install this run does not replace.
    expect(reachableCode(lines, 'customCheckAppRunning').filter((l) => /\$cccLegacyUninstaller\b/.test(l.code))).toEqual([])
  })

  it('"mine" has three answers: this user\'s, another user\'s, or not known; the helper clean-up still acts on "this user\'s" only', () => {
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'CccProcessIsMine').filter((c) => /^StrCpy \$\{OUT\}/.test(c))).toEqual(['StrCpy ${OUT} 2', 'StrCpy ${OUT} 1', 'StrCpy ${OUT} 0'])
    const mine = bodyCode(lines, 'CccProcessIsMine')
    const equal = mine.indexOf("System::Call 'advapi32::EqualSid(p r2, p R6) i .r2'")
    expect(mine.slice(equal, equal + 6)).toEqual([
      "System::Call 'advapi32::EqualSid(p r2, p R6) i .r2'",
      '${If} $2 != 0',
      'StrCpy ${OUT} 1',
      '${Else}',
      'StrCpy ${OUT} 0',
      '${EndIf}',
    ])
    // Every caller outside the app check tests for 1, so 0 and 2 are alike there.
    const callers = lines.filter((l) => /^!insertmacro CccProcessIsMine\b/.test(l.code) && !['CccScanAppCopies', 'CccCloseAppCopies'].includes(l.macro ?? ''))
    expect(callers.length).toBeGreaterThan(0)
    for (const c of callers) {
      const next = lines.slice(lines.indexOf(c) + 1).find((l) => l.code !== '')
      expect(next?.code, `${c.macro} line ${c.n}`).toBe('${If} $6 == 1')
    }
  })

  it('a copy is one of the app\'s own image names, of this user, whose program file is in this install\'s folder or the replaced install\'s, compared canonically', () => {
    const lines = analyse(readNsh())
    const scan = bodyCode(lines, 'CccScanAppCopies')
    const byName = scan.indexOf('${If} $5 == "${APP_EXECUTABLE_FILENAME}"')
    expect(byName).toBeGreaterThan(-1)
    expect(scan.slice(byName, byName + 8)).toEqual([
      '${If} $5 == "${APP_EXECUTABLE_FILENAME}"',
      '${OrIf} $5 == "Claude Command Center.exe"',
      '${OrIf} $5 == "Claude Conductor.exe"',
      // Held open with the least access, from before the user check ...
      "System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i $3) p .R8'",
      // ... 3 when it cannot be opened at all, else CccProcessIsMine's answer.
      'StrCpy $6 3',
      '${If} $R8 != 0',
      '!insertmacro CccProcessIsMine "$3" $6',
      '${EndIf}',
    ])
    // Those three names only: never the session helper, whose held terminals
    // live through an install.
    expect(scan.filter((c) => /\$5\s*S?==/.test(c))).toHaveLength(3)
    expect(reachableCode(lines, 'customCheckAppRunning').filter((l) => /aicc-helper/i.test(l.code))).toEqual([])
    // ... through the program file, read from that same handle, and the start
    // time, to its close: the pid cannot pass to another process in between,
    // so the user, the file and the start time are one process's.
    expect(scan.filter((c) => /OpenProcess|CloseHandle\(p R8\)/.test(c))).toEqual([
      "System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i $3) p .R8'",
      "System::Call 'kernel32::CloseHandle(p R8)'",
    ])
    const read = scan.indexOf("System::Call 'kernel32::QueryFullProcessImageNameW(p R8, i 0, w .r1, *i ${NSIS_MAX_STRLEN}) i .r2'")
    expect(read).toBeGreaterThan(scan.indexOf('!insertmacro CccProcessIsMine "$3" $6'))
    expect(scan.indexOf('!insertmacro CccProcessStart "$3" $4')).toBeGreaterThan(read)
    expect(scan.indexOf("System::Call 'kernel32::CloseHandle(p R8)'")).toBeGreaterThan(scan.indexOf('!insertmacro CccProcessStart "$3" $4'))
    // The file is read only for this user's, or one whose user is not known.
    expect(scan.slice(read - 4, read)).toEqual(['StrCpy $8 ""', 'StrCpy $7 0', '${If} $6 == 1', '${OrIf} $6 == 2'])
    // $INSTDIR\<name>, then the replaced install's folder\<name>, both
    // spellings through CanonPathPair: $7 says it is this install's.
    const cmp = read + 4
    expect(scan.slice(cmp, cmp + 29)).toEqual([
      '${If} $8 != ""',
      '!insertmacro CanonPathPair "$8" $cccCanonA $cccCanonAS',
      '!insertmacro CanonPathPair "$INSTDIR\\$5" $cccCanonB $cccCanonBS',
      '${If} $cccCanonA == $cccCanonB',
      '${OrIf} $cccCanonAS == $cccCanonBS',
      'StrCpy $7 1',
      '${EndIf}',
      '!if "${OLD_UNINSTALLER}" != ""',
      '${If} $7 != 1',
      '${AndIf} "${OLD_UNINSTALLER}" != ""',
      '${GetParent} "${OLD_UNINSTALLER}" $4',
      '!insertmacro CanonPathPair "$4\\$5" $cccCanonB $cccCanonBS',
      '${If} $cccCanonA == $cccCanonB',
      '${OrIf} $cccCanonAS == $cccCanonBS',
      'StrCpy $7 1',
      '${EndIf}',
      '${EndIf}',
      '!endif',
      '${EndIf}',
      '${EndIf}',
      // Listed, with its start, only when it is this install's AND this user's.
      '${If} $7 == 1',
      '${AndIf} $6 == 1',
      'StrCpy $R1 "$R1$3,"',
      '!if "${STARTS}" != ""',
      '!insertmacro CccProcessStart "$3" $4',
      'StrCpy ${STARTS} "${STARTS}$3:$4,"',
      '!endif',
      '${EndIf}',
      '!if ${REPORT} == 1',
    ])
    // The one other way into $R1: a process from this install's folder whose
    // user is not known, only when the caller says so (never into STARTS, so
    // nothing asks it to close or ends it).
    expect(scan.filter((c) => /^StrCpy \$R1\b/.test(c))).toEqual(['StrCpy $R1 "$R1$3,"', 'StrCpy $R1 "$R1$3,"', 'StrCpy $R1 ""'])
    const unsure = scan.indexOf('!if "${UNSURE}" != ""')
    expect(scan.slice(unsure, unsure + 6)).toEqual([
      '!if "${UNSURE}" != ""',
      '${If} $7 == 1',
      '${AndIf} $6 == 2',
      '${AndIf} ${UNSURE} == 1',
      'StrCpy $R1 "$R1$3,"',
      '!if ${REPORT} != 0',
    ])
    // A snapshot that cannot be taken leaves $R1 "": the caller cannot read
    // that as "none running".
    const fail = scan.lastIndexOf('${Else}')
    expect(scan.slice(fail - 1, fail + 3)).toEqual(["System::Call 'kernel32::CloseHandle(p R2)'", '${Else}', 'StrCpy $R1 ""', '!if ${REPORT} != 0'])
  })

  it('the details log gives the true reason for each same-named process left alone', () => {
    const lines = analyse(readNsh())
    const scan = bodyCode(lines, 'CccScanAppCopies')
    const report = scan.indexOf('!if ${REPORT} == 1')
    expect(scan.slice(report, report + 15)).toEqual([
      '!if ${REPORT} == 1',
      '${If} $6 == 3',
      'DetailPrint "Left $5 (process $3) running: it could not be opened, so its user and folder are not known."',
      '${ElseIf} $6 == 0',
      'DetailPrint "Left $5 (process $3) running: it is another user\'s."',
      '${ElseIf} $8 == ""',
      'DetailPrint "Left $5 (process $3) running: its program file could not be read."',
      '${ElseIf} $7 != 1',
      'DetailPrint "Left $5 (process $3) running from $8, which is not this install\'s folder."',
      '${ElseIf} $6 == 2',
      'DetailPrint "Found $5 (process $3) running from this install\'s folder, but could not read its user, so it is not closed or ended here."',
      '${Else}',
      'DetailPrint "Found $5 (process $3) running from this install\'s folder."',
      '${EndIf}',
      '!endif',
    ])
    // The last look says what is still running.
    const last = scan.indexOf('!if ${REPORT} == 2')
    expect(scan.slice(last, last + 6).map(quiet)).toEqual(['!if ${REPORT} == 2', '${If} $7 == 1', '${AndIf} $6 == 1', 'DetailPrint "..."', '${EndIf}', '!endif'])
  })

  it('WM_CLOSE goes only to the top-level windows of the copies found, each re-checked last of all, then it waits 5 seconds at most, looking every 250 ms', () => {
    const lines = analyse(readNsh())
    const close = bodyCode(lines, 'CccCloseAppCopies')
    const find = close.indexOf('!insertmacro CccListAppWindows')
    expect(find).toBeGreaterThan(close.indexOf('!insertmacro CccScanAppCopies 1 $9 "${OLD_UNINSTALLER}" ""'))
    // The windows are listed whole, by EnumWindows, at most 20000 looked at.
    // 2.1.3-beta.34: a walk from window to window (FindWindowExW, GetWindow)
    // ends at a window another program closes while the walk stands on it, so
    // a copy whose window comes after it is never asked and is ended 5 s
    // later; installer-nsis-behaviour.test.ts lists the windows while another
    // program makes and ends windows all the time. The likely cause of CI run
    // 48623025819, which printed no details list to rule out the other one (a
    // copy asked that did not close within 5 s).
    expect(reachableCode(lines, 'customCheckAppRunning').filter((l) => /FindWindow|GetWindow\b|GetNextWindow|GetTopWindow/.test(l.code)), 'no walk from window to window').toEqual([])
    expect(bodyCode(lines, 'CccListAppWindows')).toEqual([
      'StrCpy $7 ","',
      'StrCpy $R4 0',
      "System::Get '(p .r8, p) iss'",
      'Pop $5',
      "System::Call 'user32::EnumWindows(k r5, p 0) i .s'",
      '${Do}',
      'Pop $6',
      'StrCpy $6 $6 8',
      '${If} $6 != "callback"',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $3 0',
      "System::Call 'user32::GetWindowThreadProcessId(p r8, *i .r3)'",
      '${If} $3 != 0',
      '!insertmacro CccInList "$3" $6',
      '${If} $6 == 1',
      'StrCpy $7 "$7$8:$3,"',
      '${EndIf}',
      '${EndIf}',
      'IntOp $R4 $R4 + 1',
      '${If} $R4 >= 20000',
      'Push 0',
      '${Else}',
      'Push 1',
      '${EndIf}',
      "System::Call '$5'",
      '${Loop}',
      'System::Free $5',
    ])
    // Before each WM_CLOSE: the pid, held open, still has the start time the
    // first look recorded ("pid:start" in $9); then, the last step before the
    // post, the window is still that pid's. A pid or a window handle that
    // passed to another program gets nothing. Each post that lands is
    // counted ($R2) and its pid noted ($R0).
    const post = close.indexOf('!insertmacro CccNextPair "$7" $R4 $8 $3')
    expect(post).toBeGreaterThan(find)
    expect(close.slice(post - 4, post)).toEqual(['StrCpy $R0 ","', 'StrCpy $R2 0', 'StrCpy $R4 1', '${Do}'])
    expect(close.slice(post, post + 25)).toEqual([
      '!insertmacro CccNextPair "$7" $R4 $8 $3',
      '${If} $8 == ""',
      '${ExitDo}',
      '${EndIf}',
      "System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i $3) p .r5'",
      '${If} $5 != 0',
      '!insertmacro CccProcessStart "$3" $4',
      '${If} $4 != ""',
      'Push $R1',
      'StrCpy $R1 "$9"',
      '!insertmacro CccInList "$3:$4" $6',
      'Pop $R1',
      '${If} $6 == 1',
      'StrCpy $4 0',
      "System::Call 'user32::GetWindowThreadProcessId(p r8, *i .r4)'",
      '${If} $4 == $3',
      "System::Call 'user32::PostMessageW(p r8, i 0x10, p 0, p 0) i .r6'",
      '${If} $6 != 0',
      'IntOp $R2 $R2 + 1',
      'StrCpy $R0 "$R0$3,"',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      '${EndIf}',
      "System::Call 'kernel32::CloseHandle(p r5)'",
    ])
    // The details log says how many windows were asked, or that none could be reached.
    const said = close.indexOf('${If} $R2 > 0')
    expect(said).toBeGreaterThan(post)
    expect(close.slice(said, said + 5)).toEqual([
      '${If} $R2 > 0',
      'DetailPrint "Windows of AI Code Conductor asked to close: $R2."',
      '${Else}',
      'DetailPrint "No window of AI Code Conductor could be reached from here (over a remote or scheduled sign-in its windows are on another desktop), so none was asked to close."',
      '${EndIf}',
    ])
    // The list reader: "a" before the colon, "b" after it, one entry a call.
    expect(bodyCode(lines, 'CccNextPair')).toEqual([
      'StrCpy ${A} ""',
      'StrCpy ${B} ""',
      'StrCpy $R8 0',
      '${Do}',
      'StrCpy $R7 "${LIST}" 1 ${POS}',
      'IntOp ${POS} ${POS} + 1',
      '${If} $R7 == ","',
      '${OrIf} $R7 == ""',
      '${ExitDo}',
      '${EndIf}',
      '${If} $R7 == ":"',
      'StrCpy $R8 1',
      '${ElseIf} $R8 == 0',
      'StrCpy ${A} "${A}$R7"',
      '${Else}',
      'StrCpy ${B} "${B}$R7"',
      '${EndIf}',
      '${Loop}',
    ])
    // One message, to the listed windows only, and nothing sent and waited on.
    const all = reachableCode(lines, 'customCheckAppRunning')
    expect(all.filter((l) => /PostMessage|SendMessage|SendNotifyMessage|BroadcastSystemMessage/i.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      "CccCloseAppCopies: System::Call 'user32::PostMessageW(p r8, i 0x10, p 0, p 0) i .r6'",
    ])
    // The first look reports and records start times; the waits only count;
    // the last look reports what is left, and alone may count a process whose
    // user is not known.
    expect(close.filter((c) => /^!insertmacro CccScanAppCopies\b/.test(c))).toEqual([
      '!insertmacro CccScanAppCopies 1 $9 "${OLD_UNINSTALLER}" ""',
      '!insertmacro CccScanAppCopies 0 "" "${OLD_UNINSTALLER}" ""',
      '!insertmacro CccScanAppCopies 0 "" "${OLD_UNINSTALLER}" ""',
      '!insertmacro CccScanAppCopies 2 "" "${OLD_UNINSTALLER}" $R0',
    ])
    // Every loop is bounded: 20 looks of 250 ms (5 s), then 8 more after the ends.
    expect(close.filter((c) => /^Sleep\b/.test(c))).toEqual(['Sleep 250', 'Sleep 250'])
    expect(close.filter((c) => /^\$\{OrIf\} \$R4 >= /.test(c))).toEqual(['${OrIf} $R4 >= 20', '${OrIf} $R4 >= 8'])
    // An end that failed reads the exit code 10 more times at most, 50 ms apart.
    const why = bodyCode(lines, 'CccWhyNotEnded')
    expect(why.filter((c) => /^Sleep\b|^\$\{OrIf\} \$0 >= /.test(c))).toEqual(['${OrIf} $0 >= 10', 'Sleep 50'])
  })

  it('in a run someone can see, nothing is ended while a copy that was asked to close is still open (it may be asking whether to save)', () => {
    const lines = analyse(readNsh())
    const close = bodyCode(lines, 'CccCloseAppCopies')
    // The file's one silent-run gate, after the 5 second wait and before any end.
    expect(reachableCode(lines, 'customCheckAppRunning').filter((l) => /\$\{Silent\}|IfSilent/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccCloseAppCopies: ${IfNot} ${Silent}',
    ])
    const gate = close.indexOf('${IfNot} ${Silent}')
    expect(gate).toBeGreaterThan(close.indexOf('${OrIf} $R4 >= 20'))
    expect(gate).toBeLessThan(close.indexOf("System::Call 'kernel32::OpenProcess(i 0x1001, i 0, i $3) p .r8'"))
    expect(close.slice(gate - 2, gate + 16).map(quiet)).toEqual([
      '${If} $R1 != ","',
      'StrCpy $5 0',
      '${IfNot} ${Silent}',
      'StrCpy $R4 1',
      '${Do}',
      // Each pid a WM_CLOSE reached ($R0), still running ($R1)?
      '!insertmacro CccNextPair "$R0" $R4 $3 $4',
      '${If} $3 == ""',
      '${ExitDo}',
      '${EndIf}',
      '!insertmacro CccInList "$3" $6',
      '${If} $6 == 1',
      'StrCpy $5 1',
      '${EndIf}',
      '${Loop}',
      '${EndIf}',
      '${If} $5 == 1',
      'DetailPrint "..."',
      '${Else}',
    ])
    // Everything that ends a copy is in that ${Else}.
    const otherwise = gate + 15
    expect(close.indexOf("System::Call 'kernel32::TerminateProcess(p r8, i 1) i .r6 ?e'")).toBeGreaterThan(otherwise)
  })

  it('it ends a copy only through a handle it holds, after checking that process is still this user\'s with the same start time, and logs every outcome', () => {
    const lines = analyse(readNsh())
    const close = bodyCode(lines, 'CccCloseAppCopies')
    const open = close.indexOf("System::Call 'kernel32::OpenProcess(i 0x1001, i 0, i $3) p .r8'")
    // Only after the wait, only for a copy the first look found ($9) that the
    // last wait still saw ($R1).
    expect(open).toBeGreaterThan(close.indexOf('${OrIf} $R4 >= 20'))
    expect(close.slice(open - 6, open)).toEqual(['!insertmacro CccNextPair "$9" $R4 $3 $4', '${If} $3 == ""', '${ExitDo}', '${EndIf}', '!insertmacro CccInList "$3" $6', '${If} $6 == 1'])
    expect(close.slice(open, open + 21)).toEqual([
      "System::Call 'kernel32::OpenProcess(i 0x1001, i 0, i $3) p .r8'",
      '${If} $8 != 0',
      '!insertmacro CccProcessIsMine "$3" $6',
      '!insertmacro CccProcessStart "$3" $R8',
      '${If} $6 == 1',
      '${AndIf} $4 != ""',
      '${AndIf} $R8 == $4',
      // Windows' error is taken with the call (?e) and off the stack at once.
      "System::Call 'kernel32::TerminateProcess(p r8, i 1) i .r6 ?e'",
      'Pop $7',
      '${If} $6 != 0',
      'DetailPrint "Ended process $3, which did not close within 5 seconds."',
      '${Else}',
      // An end that failed says why, through the handle
      // it was tried with, from the error the call left.
      '!insertmacro CccWhyNotEnded "$3" $8 $7',
      '${EndIf}',
      '${Else}',
      'DetailPrint "Did not end process $3: it could not be confirmed as the copy found first."',
      '${EndIf}',
      "System::Call 'kernel32::CloseHandle(p r8)'",
      '${Else}',
      'DetailPrint "Could not end process $3: it could not be opened to end it."',
      '${EndIf}',
    ])
    // $3 and $4 are the pid and start the first look recorded, read back from $9.
    const scan = bodyCode(lines, 'CccScanAppCopies')
    const start = scan.indexOf('!insertmacro CccProcessStart "$3" $4')
    expect(scan.slice(start - 1, start + 2)).toEqual(['!if "${STARTS}" != ""', '!insertmacro CccProcessStart "$3" $4', 'StrCpy ${STARTS} "${STARTS}$3:$4,"'])
    // This copy's own user, read as CccEndUserHelpers reads it.
    const own = close.indexOf("System::Call 'kernel32::GetCurrentProcess() p .r0'")
    expect(close.slice(own, own + 6)).toEqual([
      "System::Call 'kernel32::GetCurrentProcess() p .r0'",
      "System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2'",
      '${If} $2 != 0',
      "System::Call 'advapi32::GetTokenInformation(p r1, i 1, p R9, i 256, *i .r2) i .r2'",
      '${If} $2 != 0',
      "System::Call '*$R9(p .R6)'",
    ])
    // With none, nothing is looked at or ended, and the answer is "could not
    // check" ($R1 ""), never "none running".
    const none = close.indexOf('${If} $R6 == 0')
    expect(none).toBeGreaterThan(own)
    expect(close.slice(none, none + 4).map(quiet)).toEqual(['${If} $R6 == 0', 'DetailPrint "..."', 'StrCpy $R1 ""', '${Else}'])
    expect(close.findIndex((c) => /^!insertmacro CccScanAppCopies\b/.test(c))).toBeGreaterThan(none)
    // The buffers it takes are given back.
    expect(close.filter((c) => /^System::(Alloc|Free)\b/.test(c))).toEqual([
      'System::Alloc 256', 'System::Alloc 256', 'System::Alloc 556', 'System::Free $R3', 'System::Free $R5', 'System::Free $R9',
    ])
  })

  it('an end that failed says why: it had already exited, access was denied, or the error number', () => {
    // installer-nsis-behaviour.test.ts runs CccWhyNotEnded for real on each of the three.
    const lines = analyse(readNsh())
    expect(bodyCode(lines, 'CccWhyNotEnded')).toEqual([
      'StrCpy $0 0',
      '${Do}',
      // The handle the end was tried with, so the pid cannot have passed on.
      "System::Call 'kernel32::GetExitCodeProcess(p ${HANDLE}, *i .r1) i .r2'",
      '${If} $2 == 0',
      '${OrIf} $1 != 259',
      '${OrIf} $0 >= 10',
      '${ExitDo}',
      '${EndIf}',
      'Sleep 50',
      'IntOp $0 $0 + 1',
      '${Loop}',
      '${If} $2 != 0',
      '${AndIf} $1 != 259',
      'DetailPrint "Could not end process ${PID}: it had already exited."',
      '${ElseIf} ${ERROR} == 5',
      'DetailPrint "Could not end process ${PID}: access was denied."',
      '${Else}',
      'DetailPrint "Could not end process ${PID}: Windows error ${ERROR}."',
      '${EndIf}',
    ])
    // Its one caller passes the pid, the handle and the error the end left.
    expect(lines.filter((l) => /^!insertmacro CccWhyNotEnded\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual(['CccCloseAppCopies: !insertmacro CccWhyNotEnded "$3" $8 $7'])
    // No line says "Could not end process" with no reason any more.
    expect(lines.filter((l) => /"Could not end process [^:"]*\."/.test(l.code)).map((l) => l.code)).toEqual([])
  })

  it('the last look counts a copy whose user is not known only when this installer is not elevated, and the answer is 0, 1 or 2', () => {
    const lines = analyse(readNsh())
    const close = bodyCode(lines, 'CccCloseAppCopies')
    const last = close.indexOf('!insertmacro CccScanAppCopies 2 "" "${OLD_UNINSTALLER}" $R0')
    expect(close.slice(last - 12, last + 1)).toEqual([
      'StrCpy $R0 1',
      "System::Call 'kernel32::GetCurrentProcess() p .r0'",
      "System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2'",
      '${If} $2 != 0',
      // TokenElevation
      "System::Call 'advapi32::GetTokenInformation(p r1, i 20, *i .r3, i 4, *i .r2) i .r2'",
      '${If} $2 != 0',
      '${AndIf} $3 != 0',
      'StrCpy $R0 0',
      '${EndIf}',
      "System::Call 'kernel32::CloseHandle(p r1)'",
      '${EndIf}',
      'StrCpy $R1 ","',
      '!insertmacro CccScanAppCopies 2 "" "${OLD_UNINSTALLER}" $R0',
    ])
    // It runs whenever the first look could list the programs, so a copy
    // whose user is not known is seen even when no copy of this user's was.
    const first = close.indexOf('!insertmacro CccScanAppCopies 1 $9 "${OLD_UNINSTALLER}" ""')
    expect(close.slice(first + 1, first + 3)).toEqual(['${If} $R1 != ""', '${If} $R1 != ","'])
    expect(close.slice(last + 1, last + 9)).toEqual(['${EndIf}', '${EndIf}', '${If} $R1 == ","', 'StrCpy $R0 0', '${ElseIf} $R1 == ""', 'StrCpy $R0 2', '${Else}', 'StrCpy $R0 1'])
  })

  it('it saves and restores every register but $R0, its answer, and customCheckAppRunning gives $R0 back to its caller', () => {
    const lines = analyse(readNsh())
    const close = bodyCode(lines, 'CccCloseAppCopies')
    expect(close.slice(0, SAVED.length)).toEqual(SAVED.map((r) => `Push ${r}`))
    expect(close.slice(-SAVED.length)).toEqual([...SAVED].reverse().map((r) => `Pop ${r}`))
    // $R0 holds the pids asked to close, then the elevation answer, then the
    // answer; nothing it inserts touches it.
    expect(reachableCode(lines, 'CccCloseAppCopies').filter((l) => /\$R0\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'CccCloseAppCopies: StrCpy $R0 ","',
      'CccCloseAppCopies: StrCpy $R0 "$R0$3,"',
      'CccCloseAppCopies: !insertmacro CccNextPair "$R0" $R4 $3 $4',
      'CccCloseAppCopies: StrCpy $R0 1',
      'CccCloseAppCopies: StrCpy $R0 0',
      'CccCloseAppCopies: !insertmacro CccScanAppCopies 2 "" "${OLD_UNINSTALLER}" $R0',
      'CccCloseAppCopies: StrCpy $R0 0',
      'CccCloseAppCopies: StrCpy $R0 2',
      'CccCloseAppCopies: StrCpy $R0 1',
    ])
    const check = bodyCode(lines, 'customCheckAppRunning')
    expect(check.filter((c) => /^(Push|Pop|Exch)\b/.test(c))).toEqual(['Push $R0', 'Pop $R0'])
    // The Retry label sits after the Push, so a Retry leaves the stack as it
    // was; the carry-on label sits before the Pop.
    expect(check.indexOf('cccAppStillRunning:')).toBeGreaterThan(check.indexOf('Push $R0'))
    expect(check.indexOf('cccAppStillRunning:')).toBeGreaterThan(check.indexOf('ClearErrors'))
    expect(check.indexOf('cccAppCheckCarryOn:')).toBeLessThan(check.indexOf('Pop $R0'))
    expect(check.indexOf('cccAppCheckCarryOn:')).toBeGreaterThan(check.indexOf('Quit'))
  })

  it('-WX in both passes: the check declares no Var or Function, and what only the installer pass has is used only there', () => {
    // customCheckAppRunning is inserted in both passes (installSection.nsh and
    // uninstaller.nsh's un.checkAppRunning). A Var or Function one pass never
    // uses fails that pass's build under -WX.
    const lines = analyse(readNsh())
    const names = reachableMacros('customCheckAppRunning', lines)
    for (const n of ['CccCloseAppCopies', 'CccScanAppCopies', 'CccNextPair', 'CccProcessIsMine', 'CccProcessStart', 'CccInList', 'CanonPathPair', 'CccGetInQuotes']) expect(names.has(n), n).toBe(true)
    const own = lines.filter((l) => l.macro !== null && ['customCheckAppRunning', 'CccCloseAppCopies', 'CccScanAppCopies', 'CccNextPair'].includes(l.macro))
    expect(own.filter((l) => /^(Var|Function)\b/.test(l.code)).map((l) => l.code)).toEqual([])
    // Compiled in both passes, they use only CanonPathPair's scratch, which
    // customHeader declares in both.
    const bothPass = new Set(own.filter((l) => l.passes.length === 2).flatMap((l) => [...l.code.matchAll(/\$(ccc\w+)/g)].map((m) => m[1])))
    expect([...bothPass].sort()).toEqual(['cccCanonA', 'cccCanonAS', 'cccCanonB', 'cccCanonBS'])
    // The replaced install's record (an installer-only variable, and
    // CccGetInQuotes, whose scratch is installer-only too) and the cancel
    // restore: installer pass only.
    expect(own.filter((l) => /\$ccc(?!Canon)\w+|CccRestoreInstallLocation|CccGetInQuotes|CccStopOnPendingRemoval|SHELL_CONTEXT/.test(l.code)).map((l) => [l.code, l.passes])).toEqual([
      // Which calls CccRestoreInstallLocation, so it is the installer pass's too.
      ['!insertmacro CccStopOnPendingRemoval "$INSTDIR" 1', ['inst']],
      ['ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "UninstallString"', ['inst']],
      ['!insertmacro CccGetInQuotes "$R0" $cccRecordUninstaller', ['inst']],
      ['!insertmacro CccCloseAppCopies "$cccRecordUninstaller"', ['inst']],
      ['Call CccRestoreInstallLocation', ['inst']],
    ])
    // Each label is jumped to in both passes, by the box beside it.
    const check = lines.filter((l) => l.macro === 'customCheckAppRunning')
    for (const label of ['cccAppStillRunning', 'cccAppCheckCarryOn']) {
      const jumps = check.filter((l) => new RegExp(`\\b(IDRETRY|IDOK)\\s+${label}$`).test(l.code))
      expect(jumps.map((l) => l.passes), label).toEqual([['inst', 'un']])
    }
  })

  it('the elevated inner instance runs the same check and box from customInit, after the retarget and the suspend, and the commit point stays where it was', () => {
    // installSection.nsh skips CHECK_APP_RUNNING in the elevated inner
    // instance (${ifNot} ${UAC_IsInnerInstance}), so before this nothing there
    // closed a running copy before the files.
    const lines = analyse(readNsh())
    const init = bodyCode(lines, 'customInit')
    const check = init.indexOf('!insertmacro CccCloseAppCopies "$cccRecordUninstaller"')
    expect(check, 'customInit runs CccCloseAppCopies').toBeGreaterThan(-1)
    // Twice: $INSTDIR as initMultiUser left it (with the record's folder), then the folder this instance installs into.
    expect(init.filter((c) => /^!insertmacro CccCloseAppCopies\b/.test(c))).toEqual(['!insertmacro CccCloseAppCopies "$cccRecordUninstaller"', '!insertmacro CccCloseAppCopies ""'])
    // After the retarget and the suspend, so a stop can put both back.
    for (const before of [
      '!insertmacro RetargetRecordedInstallLocation HKCU "$R9" $cccSavedPerUserInstallLocation',
      '!insertmacro RetargetRecordedInstallLocation HKLM "$R9" $cccSavedPerMachineInstallLocation',
      '!insertmacro SuspendUninstallRecordIn HKCU $cccSavedPerUserUninstallString',
      '!insertmacro SuspendUninstallRecordIn HKLM $cccSavedPerMachineUninstallString',
    ]) {
      expect(init.indexOf(before), before).toBeGreaterThan(-1)
      expect(init.indexOf(before), before).toBeLessThan(check)
    }
    // Its own ${If} ${UAC_IsInnerInstance}, at the top level of customInit:
    // not inside the legacy relocation or the /D= branch, so every elevated
    // inner instance runs it.
    const open = init.lastIndexOf('${If} ${UAC_IsInnerInstance}', check)
    expect(open).toBeGreaterThan(init.indexOf('!insertmacro SuspendUninstallRecordIn HKLM $cccSavedPerMachineUninstallString'))
    expect(enclosingBlocks(init, open)).toEqual([])
    expect(init.slice(open)).toEqual([
      '${If} ${UAC_IsInnerInstance}',
      'Push $R0',
      'Push $R1',
      'Push $R2',
      // The folder setInstallModePerAllUsers moves $INSTDIR to at the
      // install-mode page (pinned against the template below).
      'ReadRegStr $R1 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"',
      '${If} $R1 == ""',
      'StrCpy $R1 "$PROGRAMFILES"',
      '!ifdef APP_64',
      '${If} ${RunningX64}',
      'StrCpy $R1 "$PROGRAMFILES64"',
      '${EndIf}',
      '!endif',
      // The arm64 app (2.1.3-beta.30, plan L10.4): the rule above already
      // gives it the 64-bit Program Files on a Windows on Arm PC (the x86
      // installer's RunningX64 is true there), exactly as multiUser.nsh does,
      // so it adds no branch of its own; it only refuses an arm64-only
      // installer, in which both would pick the 32-bit one. The per-machine
      // install on windows-11-arm (ci.yml release-windows-install, release.yml
      // install-windows) proves multiUser.nsh's own folder (HKLM, under
      // ProgramW6432), not this copy of the rule: a runner is an
      // administrator, so that install starts no elevated inner instance and
      // this block does not run there.
      '!ifdef APP_ARM64',
      '!ifndef APP_64',
      '!error "build/installer.nsh: an arm64 app without the x64 app is not built: multiUser.nsh would install it under the 32-bit Program Files"',
      '!endif',
      '!endif',
      '!ifdef MENU_FILENAME',
      'StrCpy $R1 "$R1\\${MENU_FILENAME}"',
      '!endif',
      'StrCpy $R1 "$R1\\${APP_FILENAME}"',
      '${EndIf}',
      '!insertmacro GetDParameter $R2',
      '${If} $R2 != ""',
      'StrCpy $R1 "$R2"',
      '${EndIf}',
      'ClearErrors',
      // First, a removal set for the next restart in either folder stops it
      // (no details list exists yet in .onInit, so 0).
      '!insertmacro CccStopOnPendingRemoval "$INSTDIR" 0',
      '${If} $R1 != "$INSTDIR"',
      '!insertmacro CccStopOnPendingRemoval "$R1" 0',
      '${EndIf}',
      // The install this run replaces: the all-users record, as it is or as
      // the suspend above saved it.
      'ReadRegStr $R0 HKLM "${UNINSTALL_REGISTRY_KEY}" "UninstallString"',
      '${If} $R0 == ""',
      'StrCpy $R0 "$cccSavedPerMachineUninstallString"',
      '${EndIf}',
      '!insertmacro CccGetInQuotes "$R0" $cccRecordUninstaller',
      'ClearErrors',
      'cccInnerAppStillRunning:',
      '!insertmacro CccCloseAppCopies "$cccRecordUninstaller"',
      // Then the folder it installs into, when that is another: a copy
      // running there (1) wins, then a check that could not run (2).
      '${If} $R0 != 1',
      '${AndIf} $R1 != "$INSTDIR"',
      'StrCpy $R2 $R0',
      'Push $INSTDIR',
      'StrCpy $INSTDIR "$R1"',
      '!insertmacro CccCloseAppCopies ""',
      'Pop $INSTDIR',
      '${If} $R0 == 0',
      'StrCpy $R0 $R2',
      '${EndIf}',
      '${EndIf}',
      '${If} $R0 == 1',
      'MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "AI Code Conductor is still running.$\\n$\\nIf it is asking whether to save your sessions, answer it first. Otherwise close it yourself.$\\n$\\nThen click Retry." /SD IDCANCEL IDRETRY cccInnerAppStillRunning',
      '${ElseIf} $R0 == 2',
      'MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "Could not check whether AI Code Conductor is running.$\\n$\\nClose it if it is open, then click OK to carry on." /SD IDCANCEL IDOK cccInnerAppCheckCarryOn',
      '${EndIf}',
      // A stop puts back what customInit changed and does not exit 0.
      '${If} $R0 != 0',
      'Call CccRestoreInstallLocation',
      'SetErrorLevel 2',
      'Quit',
      '${EndIf}',
      'cccInnerAppCheckCarryOn:',
      'Pop $R2',
      'Pop $R1',
      'Pop $R0',
      '${EndIf}',
      'ClearErrors',
    ])
    // .onInit has no details list yet, so the block writes none: what the user sees is the box.
    expect(init.slice(open).filter((c) => /^DetailPrint\b/.test(c))).toEqual([])
    // The folder rule is electron-builder's setInstallModePerAllUsers at the
    // pinned app-builder-lib: a change there fails here.
    const tpl = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'multiUser.nsh'), 'utf-8').replace(/\r\n/g, '\n').split('\n').map((l) => stripComment(l).trim()).filter((c) => c !== '')
    const from = tpl.indexOf('ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(from, 'setInstallModePerAllUsers reads the all-users InstallLocation').toBeGreaterThan(-1)
    expect(tpl.slice(from, from + 19)).toEqual([
      'ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation',
      '${if} $perMachineInstallationFolder != ""',
      'StrCpy $INSTDIR $perMachineInstallationFolder',
      '${else}',
      'StrCpy $0 "$PROGRAMFILES"',
      '!ifdef APP_64',
      '${if} ${RunningX64}',
      'StrCpy $0 "$PROGRAMFILES64"',
      '${endif}',
      '!endif',
      '!ifdef MENU_FILENAME',
      'StrCpy $0 "$0\\${MENU_FILENAME}"',
      '!endif',
      'StrCpy $INSTDIR "$0\\${APP_FILENAME}"',
      '${endif}',
      '!insertmacro GetDParameter $R0',
      '${If} $R0 != ""',
      'StrCpy $INSTDIR $R0',
      '${endif}',
    ])
    // 2.1.3-beta.30 (plan L10.4, C13): the installer carries the x64 app and
    // the arm64 app, so APP_64 is defined whenever APP_ARM64 is, and the
    // template installs the arm64 package exactly when the PC is natively
    // arm64 (identify_package). The folder is the APP_64 rule's on such a PC
    // too: identify_package's own `${OrIf} ${IsNativeARM64}` beside
    // RunningX64 is there for a 64-bit installer, where RunningX64 is not a
    // WOW64 read; this installer is x86, whose RunningX64 (NSIS x64.nsh:
    // IsWow64Process2 or IsWow64Process) is true under emulation on arm64.
    const pkgJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')) as { build: { win: { target: Array<{ target: string; arch: string[] }> } } }
    expect(pkgJson.build.win.target.filter((t) => t.target === 'nsis').flatMap((t) => t.arch)).toEqual(['x64', 'arm64'])
    const extract = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'include', 'extractAppPackage.nsh'), 'utf-8').replace(/\r\n/g, '\n').split('\n').map((l) => stripComment(l).trim()).filter((c) => c !== '')
    const ident = extract.indexOf('!macro identify_package')
    expect(extract.slice(ident, ident + 18)).toEqual([
      '!macro identify_package',
      '!ifdef APP_32',
      'StrCpy $packageArch "32"',
      '!endif',
      '!ifdef APP_64',
      '${if} ${RunningX64}',
      '${OrIf} ${IsNativeARM64}',
      'StrCpy $packageArch "64"',
      '${endif}',
      '!endif',
      '!ifdef APP_ARM64',
      '${if} ${IsNativeARM64}',
      'StrCpy $packageArch "ARM64"',
      '${endif}',
      '!endif',
      '!macroend',
      '!macro compute_files_for_current_arch',
      '${if} $packageArch == "ARM64"',
    ])
    // And the inner instance passes that page (multiUserUi.nsh: inner and admin, setInstallModePerAllUsers).
    const ui = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'multiUserUi.nsh'), 'utf-8').replace(/\r\n/g, '\n').split('\n').map((l) => stripComment(l).trim()).filter((c) => c !== '')
    const inner = ui.indexOf('${if} ${UAC_IsInnerInstance}')
    expect(ui.slice(inner, inner + 4)).toEqual(['${if} ${UAC_IsInnerInstance}', '${andIf} ${UAC_IsAdmin}', '!insertmacro setInstallModePerAllUsers', 'Abort'])
    // The same two boxes customCheckAppRunning shows, word for word.
    const boxes = (body: string[]) => body.filter((c) => /^MessageBox\b/.test(c)).map((c) => c.replace(/\s+(IDRETRY|IDOK)\s+\w+$/, ''))
    expect(boxes(init.slice(open))).toEqual(boxes(bodyCode(lines, 'customCheckAppRunning')))
    // The commit point does not move: customInit drops no record.
    expect(reachableCode(lines, 'customInit').filter((l) => /ForgetBrokenPreviousInstall|ForgetPreviousInstallIn/.test(l.code))).toEqual([])
    expect(bodyCode(lines, 'customCheckAppRunning').slice(-3)).toEqual(['!ifndef BUILD_UNINSTALLER', '!insertmacro ForgetBrokenPreviousInstall', '!endif'])
  })
})

/**
 * The blocks enclosing body[at], innermost first: each block's opening line
 * with the ${AndIf} / ${OrIf} lines that join it, and any ${Else} or
 * ${ElseIf} passed on the way (so a line in an else branch says so).
 */
function enclosingBlocks(body: string[], at: number): { open: string[]; via: string[] }[] {
  const out: { open: string[]; via: string[] }[] = []
  let depth = 0
  let via: string[] = []
  for (let i = at - 1; i >= 0; i--) {
    const c = body[i]
    if (/^\$\{(EndIf|EndUnless)\}$/i.test(c)) {
      depth++
    } else if (/^\$\{(Else|ElseIf|ElseIfNot|ElseUnless)\}/i.test(c)) {
      if (depth === 0) via.push(c)
    } else if (/^\$\{(If|IfNot|Unless)\}/i.test(c)) {
      if (depth > 0) {
        depth--
      } else {
        const open = [c]
        for (let j = i + 1; j < body.length && /^\$\{(AndIf|AndIfNot|AndUnless|OrIf|OrIfNot|OrUnless)\}/i.test(body[j]); j++) open.push(body[j])
        out.push({ open, via })
        via = []
      }
    }
  }
  return out
}

describe('installer: the uninstaller removes the program files as electron-builder does, then says what is left (static)', () => {
  // installer-nsis-behaviour.test.ts runs CccReportLeftFiles for real with
  // makensis, on CI's Windows parts, over a folder with a running program in it.

  /** The app-builder-lib whose uninstaller.nsh customRemoveFiles copies. 26.18.0 (beta.35):
   *  its uninstaller.nsh is the same as 26.15.3's, line for line. */
  const PINNED_APP_BUILDER_LIB = '26.18.0'
  const TEMPLATE = join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'uninstaller.nsh')

  /** The code lines of the template's own removal: the !else branch of its !ifmacrodef customRemoveFiles. */
  function templateRemoval(): string[] {
    const src = readFileSync(TEMPLATE, 'utf-8').replace(/\r\n/g, '\n').split('\n').map((l) => stripComment(l).trim())
    const at = src.indexOf('!ifmacrodef customRemoveFiles')
    expect(at, 'uninstaller.nsh asks for customRemoveFiles').toBeGreaterThan(-1)
    expect(src.slice(at, at + 3)).toEqual(['!ifmacrodef customRemoveFiles', '!insertmacro customRemoveFiles', '!else'])
    const out: string[] = []
    let depth = 0
    for (const c of src.slice(at + 3)) {
      if (/^!if/.test(c)) depth++
      if (/^!endif\b/.test(c)) {
        if (depth === 0) return out
        depth--
      }
      if (c !== '') out.push(c)
    }
    throw new Error('no !endif closes the template\'s !ifmacrodef customRemoveFiles')
  }

  it('customRemoveFiles is electron-builder\'s own removal, line for line, at the pinned app-builder-lib, then the report', () => {
    // A newer electron-builder that changes its removal fails here, so the
    // copy cannot drift silently: compare the new template's block with
    // customRemoveFiles, carry the change over, then move the pin.
    const pkgVersion = JSON.parse(readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'package.json'), 'utf-8')).version
    expect(pkgVersion, 'app-builder-lib moved: compare customRemoveFiles with its uninstaller.nsh, then update the pin').toBe(PINNED_APP_BUILDER_LIB)
    const tpl = templateRemoval()
    expect(tpl).toContain('RMDir /r $INSTDIR')
    expect(tpl).toContain('Call un.atomicRMDir')
    const lines = analyse(readNsh())
    const body = bodyCode(lines, 'customRemoveFiles')
    expect(body.slice(0, tpl.length)).toEqual(tpl)
    // Then the report, and last the clear of the command line that leaves electron-builder's own
    // --delete-app-data removal no flag.
    expect(body.slice(tpl.length)).toEqual(['!insertmacro CccReportLeftFiles', '!insertmacro CccClearCommandLine'])
  })

  it('these macros are the uninstaller pass\'s only, declare no Var or Function, and the installer pass never inserts them', () => {
    const lines = analyse(readNsh())
    for (const name of ['customRemoveFiles', 'CccReportLeftFiles', 'CccClearCommandLine']) {
      const own = lines.filter((l) => l.macro === name)
      expect(own.length, name).toBeGreaterThan(0)
      expect([...new Set(own.map((l) => l.passes.join(',')))], name).toEqual(['un'])
      expect(own.filter((l) => /^(Var|Function)\b/.test(l.code)).map((l) => l.code), name).toEqual([])
    }
    expect(lines.filter((l) => /^!insertmacro\s+"?customRemoveFiles\b/.test(l.code))).toEqual([])
    expect(lines.filter((l) => /^!insertmacro\s+"?CccReportLeftFiles\b/.test(l.code)).map((l) => l.macro)).toEqual(['customRemoveFiles'])
  })

  it('/REBOOTOK appears once, only on an all-users uninstall that no new install follows into this folder, inside Program Files; nobody is asked to restart', () => {
    const lines = analyse(readNsh())
    const reboot = lines.filter((l) => /REBOOTOK/i.test(l.code))
    expect(reboot.map((l) => `${l.macro}: ${l.code}`)).toEqual(['CccReportLeftFiles: RMDir /r /REBOOTOK "$INSTDIR"'])
    expect(reboot[0].passes).toEqual(['un'])
    const body = bodyCode(lines, 'CccReportLeftFiles')
    const at = body.indexOf('RMDir /r /REBOOTOK "$INSTDIR"')
    const blocks = enclosingBlocks(body, at)
    expect(blocks).toEqual([
      { open: ['${If} $R0 == 1'], via: [] },
      { open: ['${If} $installMode == "all"', '${AndIf} $R1 == 0'], via: [] },
      { open: ['${If} ${FileExists} "$INSTDIR\\*.*"'], via: [] },
    ])
    // $R1 is 0 only when this is not an update and the uninstall was not given
    // --delete-app-data (Setup passes it in place of --updated, installUtil.nsh
    // uninstallOldVersion; a person may pass it too): then nothing is set.
    const flag = body.indexOf('StrCpy $R1 0')
    expect(body.slice(flag, flag + 14)).toEqual([
      'StrCpy $R1 0',
      '${If} ${isUpdated}',
      'StrCpy $R1 1',
      '${Else}',
      '${GetParameters} $R2',
      'ClearErrors',
      '${GetOptions} $R2 "--delete-app-data" $R3',
      '${IfNot} ${Errors}',
      'StrCpy $R1 2',
      '${EndIf}',
      'ClearErrors',
      '${EndIf}',
      '${If} $installMode == "all"',
      '${AndIf} $R1 == 0',
    ])
    expect(body.filter((c) => /^StrCpy \$R1\b/.test(c))).toEqual(['StrCpy $R1 0', 'StrCpy $R1 1', 'StrCpy $R1 2'])
    // The template passes exactly that option name in place of --updated.
    const util = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'include', 'installUtil.nsh'), 'utf-8').replace(/\r\n/g, '\n').split('\n').map((l) => stripComment(l).trim()).filter((c) => c !== '')
    const del = util.indexOf('${if} ${isDeleteAppData}')
    expect(util.slice(del, del + 5)).toEqual(['${if} ${isDeleteAppData}', 'StrCpy $0 "$0 --delete-app-data"', '${else}', 'StrCpy $0 "$0 --updated"', '${endif}'])
    // $R0 is 1 only when $INSTDIR is inside one of the Program Files folders,
    // and never Program Files itself.
    const allUsers = body.indexOf('${If} $installMode == "all"')
    expect(body.slice(allUsers + 2, at - 2)).toEqual([
      'StrCpy $R0 0',
      '!insertmacro IsSameOrInsideCanon "$PROGRAMFILES64" "$INSTDIR" $R0',
      '${If} $R0 != 1',
      '!insertmacro IsSameOrInsideCanon "$PROGRAMFILES" "$INSTDIR" $R0',
      '${EndIf}',
      '${If} $cccCanonA == $cccCanonB',
      '${OrIf} $cccCanonAS == $cccCanonBS',
      'StrCpy $R0 0',
      '${EndIf}',
      '${If} $R0 == 1',
    ])
    expect(body.slice(at - 2, at)).toEqual(['SetRebootFlag false', 'ClearErrors'])
    // The reboot flag is cleared again before the branch ends, so the finish
    // page offers no restart; outside Program Files nothing is set.
    const again = body.indexOf('SetRebootFlag false', at)
    expect(body.slice(again - 1, again + 3).map(quiet)).toEqual(['${EndIf}', 'SetRebootFlag false', '${Else}', 'DetailPrint "..."'])
    expect(body[again + 2]).toMatch(/not inside Program Files/)
    // A per-user uninstall, or any uninstall given --delete-app-data, says the
    // files stay, and sets nothing; an update says nothing more.
    const stay = body.indexOf('${ElseIf} $R1 != 1')
    expect(stay).toBeGreaterThan(at)
    expect(body.slice(stay, stay + 3)).toEqual(['${ElseIf} $R1 != 1', 'DetailPrint "They stay until they are removed by hand, once the program that has them open has closed."', '${EndIf}'])
  })

  it('it names each file left, at most 50 and then how many more, never enters a link, is bounded, and gives back every register', () => {
    const lines = analyse(readNsh())
    const body = bodyCode(lines, 'CccReportLeftFiles')
    const left = body.indexOf('DetailPrint "Left: $3\\$5"')
    expect(left).toBeGreaterThan(-1)
    expect(body.slice(left - 3, left)).toEqual(['${If} $R0 == 1', 'IntOp $0 $0 + 1', '${If} $0 <= 50'])
    expect(body).toContain('DetailPrint "And $R0 more files."')
    // A folder is looked into only when it is not a link, checked in the
    // spelling it is read with, and it waits on the
    // stack only while fewer than 256 do; past that it is counted as not looked in.
    const attr = body.indexOf('${GetFileAttributes} "$3\\$5\\" "REPARSE_POINT" $R0')
    expect(attr).toBeGreaterThan(-1)
    expect(body.slice(attr, attr + 7)).toEqual([
      '${GetFileAttributes} "$3\\$5\\" "REPARSE_POINT" $R0',
      '${If} $R0 == 0',
      '${If} $2 < 256',
      'Push "$3\\$5"',
      'IntOp $2 $2 + 1',
      '${Else}',
      'IntOp $6 $6 + 1',
    ])
    expect(body.filter((c) => /^Push "/.test(c))).toEqual(['Push "$INSTDIR"', 'Push "$3\\$5"'])
    // At most 1000 folders are looked in: the bound is tested as each folder
    // comes off the stack, before it is counted and looked in, so a folder
    // already waiting there when the bound is reached is counted as not
    // looked in too. It is the only place $1 grows.
    const pop = body.indexOf('Pop $3')
    expect(body.slice(pop, pop + 8)).toEqual([
      'Pop $3',
      'IntOp $2 $2 - 1',
      '${If} $1 >= 1000',
      'IntOp $6 $6 + 1',
      '${Continue}',
      '${EndIf}',
      'IntOp $1 $1 + 1',
      'ClearErrors',
    ])
    expect(body.filter((c) => /^IntOp \$1\b/.test(c))).toEqual(['IntOp $1 $1 + 1'])
    expect(body.filter((c) => /\$1 (<|<=|>|>=|==|!=) /.test(c))).toEqual(['${If} $1 >= 1000'])
    // The walk pops exactly what it pushed ($2 counts them), inside the saved registers.
    const saved = ['$0', '$1', '$2', '$3', '$4', '$5', '$6', '$R0', '$R1', '$R2', '$R3', '$R5', '$R6', '$R7']
    expect(body.slice(0, saved.length)).toEqual(saved.map((r) => `Push ${r}`))
    expect(body.slice(-saved.length)).toEqual([...saved].reverse().map((r) => `Pop ${r}`))
    expect(body.filter((c) => /^Pop \$3$/.test(c))).toHaveLength(2)
    // It only reads and reports: the one removal is the /REBOOTOK one.
    expect(body.filter((c) => /^(RMDir|Delete)\b/i.test(c))).toEqual(['RMDir /r /REBOOTOK "$INSTDIR"'])
  })

  it('an all-users install stops first while a removal set for the next restart waits in its folder, in both places an all-users install checks for the app', () => {
    // A restart takes what is at those paths, so the new files too.
    // installer-nsis-behaviour.test.ts runs it for real over a stand-in for
    // the value.
    const lines = analyse(readNsh())
    const stops = lines.filter((l) => /^!insertmacro\s+CccStopOnPendingRemoval\b/.test(l.code))
    expect(stops.map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'customCheckAppRunning: !insertmacro CccStopOnPendingRemoval "$INSTDIR" 1',
      'customInit: !insertmacro CccStopOnPendingRemoval "$INSTDIR" 0',
      'customInit: !insertmacro CccStopOnPendingRemoval "$R1" 0',
    ])
    // customCheckAppRunning runs in both passes: there it is the installer pass's, for an all-users install, before the check.
    const check = bodyCode(lines, 'customCheckAppRunning')
    const at = check.indexOf('!insertmacro CccStopOnPendingRemoval "$INSTDIR" 1')
    expect(stops[0].passes).toEqual(['inst'])
    expect(check.slice(at - 2, at + 3)).toEqual(['!ifndef BUILD_UNINSTALLER', '${If} $installMode == "all"', '!insertmacro CccStopOnPendingRemoval "$INSTDIR" 1', '${EndIf}', '!endif'])
    expect(at).toBeLessThan(check.indexOf('cccAppStillRunning:'))
    // In customInit, before the app check.
    const init = bodyCode(lines, 'customInit')
    expect(init.indexOf('!insertmacro CccStopOnPendingRemoval "$R1" 0')).toBeLessThan(init.indexOf('cccInnerAppStillRunning:'))

    // The stop: a box, then what customInit changed is put back, exit code 2.
    const stop = bodyCode(lines, 'CccStopOnPendingRemoval')
    expect(stop.map(quiet)).toEqual([
      'Push $R0',
      '!insertmacro CccPendingRemovalIn "${DIR}" $R0',
      '${If} $R0 == 1',
      'MessageBox MB_OK|MB_ICONEXCLAMATION "Restart Windows before you install AI Code Conductor in this folder again.$\\n$\\nAn earlier uninstall set files in ${DIR} to be removed when Windows next restarts, and that would remove the new ones too." /SD IDOK',
      '!if ${DETAILS} == 1',
      'DetailPrint "..."',
      '!endif',
      'Call CccRestoreInstallLocation',
      'SetErrorLevel 2',
      'Quit',
      '${EndIf}',
      '!if ${DETAILS} == 1',
      '${If} $R0 == 2',
      'DetailPrint "..."',
      '${EndIf}',
      '!endif',
      'Pop $R0',
    ])

    // The read: Windows' own list, through advapi32, read-only, the key closed again.
    const read = bodyCode(lines, 'CccPendingRemovalIn')
    const calls = read.filter((c) => /^System::(Call|Alloc|Free)\b/.test(c))
    expect(calls).toEqual([
      'System::Call \'advapi32::RegOpenKeyExW(p 0x80000002, w "SYSTEM\\CurrentControlSet\\Control\\Session Manager", i 0, i 0x20119, *p .r1) i .r2\'',
      'System::Call \'advapi32::RegQueryValueExW(p r1, w "PendingFileRenameOperations", p 0, *i .r6, p 0, *i r3 r3) i .r2\'',
      'System::Alloc $8',
      'System::Call \'advapi32::RegQueryValueExW(p r1, w "PendingFileRenameOperations", p 0, *i .r6, p r4, *i r3 r3) i .r2\'',
      'System::Call \'kernel32::lstrlenW(p r9) i .r6\'',
      'System::Call \'kernel32::lstrcpynW(w .r7, p r9, i ${NSIS_MAX_STRLEN}) p\'',
      'System::Free $4',
      'System::Call \'advapi32::RegCloseKey(p r1)\'',
    ])
    // The buffer has two nulls past the size the read is given, so the walk ends inside it.
    const room = read.indexOf('IntOp $3 $3 + 4096')
    expect(read.slice(room, room + 3)).toEqual(['IntOp $3 $3 + 4096', 'IntOp $8 $3 + 4', 'System::Alloc $8'])
    // Only a REG_MULTI_SZ (7) is walked; an entry counts by IsSameOrInsideCanon, without what is in
    // front of its path: every leading "!" and every leading "*" with its digits, in either order
    // (Windows 11 was seen to write "*1\??\C:\..."), then one "\??\". The makensis probes in
    // installer-nsis-behaviour.test.ts run it over each form.
    expect(read.filter((c) => c === '${AndIf} $6 == 7')).toHaveLength(2)
    const copied = read.indexOf('System::Call \'kernel32::lstrcpynW(w .r7, p r9, i ${NSIS_MAX_STRLEN}) p\'')
    const compared = read.indexOf('!insertmacro IsSameOrInsideCanon "${DIR}" "$7" $9')
    expect(copied).toBeGreaterThan(-1)
    expect(read.slice(copied + 1, compared)).toEqual([
      '${Do}',
      'StrCpy $9 "$7" 1',
      '${If} $9 == "!"',
      'StrCpy $7 "$7" "" 1',
      '${ElseIf} $9 == "*"',
      'StrCpy $7 "$7" "" 1',
      '${Do}',
      'StrCpy $9 "$7" 1',
      'IntOp $8 $9 + 0',
      '${If} $8 != $9',
      '${ExitDo}',
      '${EndIf}',
      'StrCpy $7 "$7" "" 1',
      '${Loop}',
      '${Else}',
      '${ExitDo}',
      '${EndIf}',
      '${Loop}',
      'StrCpy $9 "$7" 4',
      '${If} $9 == "\\??\\"',
      'StrCpy $7 "$7" "" 4',
      '${EndIf}',
    ])
    // Every register comes back; the answer leaves through the stack.
    const saved = ['$0', '$1', '$2', '$3', '$4', '$5', '$6', '$7', '$8', '$9', '$R5', '$R6', '$R7']
    expect(read.slice(0, saved.length)).toEqual(saved.map((r) => `Push ${r}`))
    expect(read.slice(-(saved.length + 1))).toEqual([...saved.slice(1)].reverse().map((r) => `Pop ${r}`).concat(['Exch $0', 'Pop ${OUT}']))
    // No key is written: the only registry calls are the open, the two reads and the close.
    expect(read.filter((c) => /RegSet|RegDelete|RegCreate|WriteReg|DeleteReg/i.test(c))).toEqual([])
  })
})

describe('installer: an update the app started skips the pages it has no need of, and a first install keeps every page (static)', () => {
  it('the app tells Setup an update with its own flag, never with the one electron-builder reads to keep shortcuts, and names no kind of install', () => {
    // The ruling: the update path changes no shortcut (creation, deletion, names): the taskbar-pin fault is decided with the rename.
    // electron-builder's --updated makes Setup keep the shortcuts it finds (setIsTryToKeepShortcuts, pinned below), so the app does not pass it.
    const src = readFileSync(join(ROOT, 'src', 'main', 'installer-arguments.ts'), 'utf-8')
    const code = src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
    expect(code).toContain("export const UPDATE_ARGUMENT = '--ccc-update'")
    expect(code).not.toMatch(/--updated|--keep-shortcuts|--no-desktop-shortcut|--force-run|\/allusers|\/currentuser/)
  })

  it('electron-builder reads no flag of the app\'s own name, so the flag skips no page and changes no shortcut there', () => {
    const tplDir = join(ROOT, 'node_modules', 'app-builder-lib', 'templates', 'nsis')
    const js = readFileSync(join(ROOT, 'node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js'), 'utf-8')
    expect(js).not.toMatch(/ccc-update/)
    for (const f of ['common.nsh', 'assistedInstaller.nsh', 'multiUserUi.nsh', 'installSection.nsh', join('include', 'installUtil.nsh'), join('include', 'installer.nsh')]) {
      expect(readFileSync(join(tplDir, f), 'utf-8'), f).not.toMatch(/ccc-update/)
    }
  })

  const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf-8').replace(/\r\n/g, '\n')
  const clean = (s: string) => s.split('\n').map((l) => stripComment(l).trim()).filter((l) => l !== '')
  const tpl = (f: string) => clean(read('node_modules', 'app-builder-lib', 'templates', 'nsis', f))
  const around = (code: string[], start: string, count: number) => {
    const at = code.indexOf(start)
    expect(at, `template line: ${start}`).toBeGreaterThan(-1)
    return code.slice(at, at + count)
  }

  it('the pinned electron-builder: the flags are read by name from the command line, and the three the app passes are among them', () => {
    const js = read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'NsisTarget.js')
    expect(js).toContain('scriptGenerator.flags(["updated", "force-run", "keep-shortcuts", "no-desktop-shortcut", "delete-app-data", "allusers", "currentuser"]);')
    const gen = read('node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'nsisScriptGenerator.js')
    expect(gen).toContain('$\\{StdUtils.TestParameter} $R9 "${flagName}"')
    expect(gen).toContain('return "isForAllUsers";')
    expect(gen).toContain('return "isForCurrentUser";')
  })

  it('the pinned electron-builder: the updated flag skips the licence and the install folder pages, and nothing else, on its own', () => {
    const skip = tpl('common.nsh')
    expect(around(skip, '!macro skipPageIfUpdated', 10)).toEqual([
      '!macro skipPageIfUpdated',
      '!define UniqueID ${__LINE__}',
      'Function skipPageIfUpdated_${UniqueID}',
      '${if} ${isUpdated}',
      'Abort',
      '${endif}',
      'FunctionEnd',
      '!define MUI_PAGE_CUSTOMFUNCTION_PRE skipPageIfUpdated_${UniqueID}',
      '!undef UniqueID',
      '!macroend',
    ])
    const pages = tpl('assistedInstaller.nsh')
    const installer = pages.slice(pages.indexOf('!ifndef BUILD_UNINSTALLER'), pages.lastIndexOf('!insertmacro MUI_PAGE_FINISH') + 1)
    // The skipped pages, each right after the macro that skips it ...
    expect(installer.filter((c, i) => installer[i - 1] === '!insertmacro skipPageIfUpdated')).toEqual(['!insertmacro licensePage', '!insertmacro MUI_PAGE_DIRECTORY'])
    // ... and the pages in between and after, in order, with no skip of their own.
    expect(installer.filter((c) => /^!insertmacro (MUI_PAGE_\w+|PAGE_INSTALL_MODE|customFinishPage|customWelcomePage|customPageAfterChangeDir)$/.test(c))).toEqual([
      '!insertmacro customWelcomePage',
      '!insertmacro PAGE_INSTALL_MODE',
      '!insertmacro MUI_PAGE_DIRECTORY',
      '!insertmacro customPageAfterChangeDir',
      '!insertmacro MUI_PAGE_INSTFILES',
      '!insertmacro customFinishPage',
      '!insertmacro MUI_PAGE_FINISH',
    ])
    expect(around(installer, '!insertmacro MUI_PAGE_INSTFILES', 4)).toEqual(['!insertmacro MUI_PAGE_INSTFILES', '!ifmacrodef customFinishPage', '!insertmacro customFinishPage', '!else'])
  })

  it('the pinned electron-builder: the install mode page is passed over by a flag, and Setup reads which kinds are recorded itself, so the app names no kind', () => {
    const ui = tpl('multiUserUi.nsh')
    expect(around(ui, '${if} $isForceMachineInstall == "1"', 11)).toEqual([
      '${if} $isForceMachineInstall == "1"',
      '${OrIf} ${isForAllUsers}',
      'StrCpy $hasPerMachineInstallation "1"',
      'StrCpy $hasPerUserInstallation "0"',
      '${ifNot} ${UAC_IsAdmin}',
      'ShowWindow $HWNDPARENT ${SW_HIDE}',
      '!insertmacro UAC_RunElevated',
      'Quit',
      '${endIf}',
      '!insertmacro setInstallModePerAllUsers',
      'Abort',
    ])
    expect(around(ui, '${if} $isForceCurrentInstall == "1"', 6)).toEqual([
      '${if} $isForceCurrentInstall == "1"',
      '${OrIf} ${isForCurrentUser}',
      'StrCpy $hasPerMachineInstallation "0"',
      'StrCpy $hasPerUserInstallation "1"',
      '!insertmacro setInstallModePerUser',
      'Abort',
    ])
  })

  it('the pinned electron-builder: Setup reads which kinds of install are recorded as it starts, and its page asks every time it is not told, never just because one is recorded (that skip is the uninstaller\'s)', () => {
    const pages = tpl('assistedInstaller.nsh')
    expect(around(pages, 'StrCpy $hasPerMachineInstallation "0"', 9)).toEqual([
      'StrCpy $hasPerMachineInstallation "0"',
      'StrCpy $hasPerUserInstallation "0"',
      'ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation',
      '${if} $perMachineInstallationFolder != ""',
      'StrCpy $hasPerMachineInstallation "1"',
      '${endif}',
      'ReadRegStr $perUserInstallationFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation',
      '${if} $perUserInstallationFolder != ""',
      'StrCpy $hasPerUserInstallation "1"',
    ])
    const ui = tpl('multiUserUi.nsh')
    // The hook, called by the page before it decides, with the two answers it may set.
    expect(around(ui, 'StrCpy $isForceMachineInstall "0"', 5)).toEqual([
      'StrCpy $isForceMachineInstall "0"',
      'StrCpy $isForceCurrentInstall "0"',
      '!ifmacrodef customInstallmode',
      '!insertmacro customInstallMode',
      '!endif',
    ])
    // The skip for exactly one recorded kind is in the uninstaller pass only: the installer's page shows whenever it is not forced.
    expect(around(ui, '!ifdef BUILD_UNINSTALLER', 5)).toEqual([
      '!ifdef BUILD_UNINSTALLER',
      '${if} $hasPerUserInstallation == "1"',
      '${andif} $hasPerMachineInstallation == "0"',
      '!insertmacro setInstallModePerUser',
      'Abort',
    ])
  })

  it('an update the app started takes the kind of install it replaces from Setup\'s own records, in the hook electron-builder gives for it, and is asked only when both kinds are recorded', () => {
    const lines = analyse(readNsh())
    const body = lines.filter((l) => l.macro === 'customInstallMode' && l.code !== '' && !/^!macro(end)?\b/.test(l.code)).map((l) => l.code)
    expect(body).toEqual([
      '!ifndef BUILD_UNINSTALLER',
      '${If} $cccIsUpdated == 1',
      '${If} $hasPerMachineInstallation == "1"',
      '${AndIf} $hasPerUserInstallation == "0"',
      'StrCpy $isForceMachineInstall "1"',
      '${ElseIf} $hasPerUserInstallation == "1"',
      '${AndIf} $hasPerMachineInstallation == "0"',
      'StrCpy $isForceCurrentInstall "1"',
      '${EndIf}',
      '${EndIf}',
      '!endif',
    ])
    // A hook electron-builder inserts inside the page's own function (the variables exist there): never inserted from this file.
    expect(lines.filter((l) => !l.macro && /customInstallMode/i.test(l.code))).toEqual([])
  })

  it('the pinned electron-builder: the force-run flag does nothing in a Setup with pages (the finish page starts the app), so the app does not pass it', () => {
    const section = tpl('installSection.nsh')
    // Assisted (not one-click): the flag acts only when Setup is silent.
    expect(section.join('\n')).toContain('!else\n${if} ${isForceRun}\n${andIf} ${Silent}\n!insertmacro doStartApp\n${endIf}\n!endif')
    expect(tpl('assistedInstaller.nsh')).toContain('!ifmacrodef customFinishPage')
  })

  it('the pinned electron-builder: the updated flag makes Setup keep the shortcuts it finds instead of making them again (its own way of updating)', () => {
    // Said here so it is read, not found: the app's update has never passed the flag and still does not, so Setup makes the shortcuts again
    // every time, as it always did. With it, a shortcut the user moved or removed would stay as they left it, and one still named for an
    // older brand would be renamed: the taskbar-pin fault is decided with the rename, so the update path does not change it now. This file
    // holds no shortcut instruction of its own (below), so none of that is ours to change.
    const util = tpl(join('include', 'installUtil.nsh'))
    expect(around(util, '!macro setIsTryToKeepShortcuts', 8)).toEqual([
      '!macro setIsTryToKeepShortcuts',
      'StrCpy $isTryToKeepShortcuts "true"',
      '!ifdef allowToChangeInstallationDirectory',
      '${ifNot} ${isUpdated}',
      'StrCpy $isTryToKeepShortcuts "false"',
      '${endIf}',
      '!endif',
      '!macroend',
    ])
    expect(pkg().build.nsis.allowToChangeInstallationDirectory).toBe(true)
  })

  it('this file makes, renames and names no shortcut, and removes only the two a legacy folder\'s removal always did, so the update path changes none of it', () => {
    const lines = analyse(readNsh()).filter((l) => l.code !== '')
    const found = lines.filter((l) => /CreateShortCut|\.lnk|addStartMenuLink|addDesktopLink|keepShortcuts|isTryToKeepShortcuts|WinShell|SHELL_CONTEXT.*Shortcut/i.test(l.code))
    expect(found.map((l) => `${l.macro}: ${l.code}`)).toEqual([
      'RemoveLegacyInstall: Delete "$DESKTOP\\${NAME}.lnk"',
      'RemoveLegacyInstall: Delete "$SMPROGRAMS\\${NAME}.lnk"',
    ])
  })

  it('the Welcome page and the two folder pages are skipped by the updated answer and by nothing else', () => {
    const lines = analyse(readNsh())
    expect(functionBody(lines, 'CccWelcomePre').map((l) => l.code)).toEqual(['${If} $cccIsInnerInstance == 1', '${OrIf} $cccIsUpdated == 1', 'Abort', '${EndIf}'])
    for (const [fn, key] of [['DataDirPage', 'DataDirectory'], ['ResourcesDirPage', 'ResourcesDirectory']] as const) {
      const body = functionBody(lines, fn).map((l) => l.code).filter((c) => c !== '')
      // The skip is the first thing the page does, in the installer pass, with a recorded value read the way the page itself reads one.
      expect(body.slice(0, 11), fn).toEqual([
        '!ifndef BUILD_UNINSTALLER',
        '${If} $cccIsUpdated == 1',
        `!insertmacro ReadUserPath "${key}" $1`,
        '${If} $1 != ""',
        'Abort',
        '${EndIf}',
        '${EndIf}',
        '!endif',
        body[8],
        body[9],
        body[10],
      ])
      // One skip only, and it is that one: no other Abort, nothing that reads the answer elsewhere, and the fresh-install default
      // (the page's own when no key holds a value) comes after it.
      expect(body.filter((c) => /^Abort\b/.test(c)), fn).toHaveLength(1)
      expect(body.filter((c) => /\$cccIsUpdated/.test(c)), fn).toEqual(['${If} $cccIsUpdated == 1'])
      const fresh = body.findIndex((c) => /^StrCpy \$1 "\$LOCALAPPDATA\\AI Code Conductor/.test(c))
      expect(fresh, fn).toBeGreaterThan(body.indexOf('Abort'))
    }
  })

  it('a first run shows every page: nothing a person starts Setup with, and no empty folder key, reaches a skip', () => {
    // preInit is the only writer of the answer, and it takes it from the stock updated flag and the app's own, nothing else.
    const lines = analyse(readNsh())
    const writers = lines.filter((l) => /^StrCpy \$cccIsUpdated\b/.test(l.code)).map((l) => `${l.macro}: ${l.code}`)
    expect(writers).toEqual(['preInit: StrCpy $cccIsUpdated 0', 'preInit: StrCpy $cccIsUpdated 1', 'preInit: StrCpy $cccIsUpdated 1'])
    // Every skip in the file's own pages is under that answer: the only Aborts at file scope in the page functions.
    const aborts = fileScope(lines).filter((l) => /^Abort\b/.test(l.code) && /^(CccWelcomePre|DataDirPage|ResourcesDirPage)$/.test(l.fn ?? '')).map((l) => l.fn)
    expect(aborts).toEqual(['CccWelcomePre', 'DataDirPage', 'ResourcesDirPage'])
  })

  it('the finish page of an update starts the app and ends with no press; a person who ran Setup gets electron-builder\'s own page', () => {
    const src = readNsh()
    const lines = analyse(src)
    expect(lines.filter((l) => /^!macro\s+customFinishPage\b/.test(l.code))).toHaveLength(1)
    const body = lines.filter((l) => l.macro === 'customFinishPage' && l.code !== '' && !/^!macro(end)?\b/.test(l.code)).map((l) => l.code)
    // The two functions, as the stock page has the first, and the second skipping the page for an update.
    expect(body).toEqual([
      '!ifndef HIDE_RUN_AFTER_FINISH',
      'Function StartApp',
      '${if} ${isUpdated}',
      'StrCpy $1 "--updated"',
      '${else}',
      'StrCpy $1 ""',
      '${endif}',
      '${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"',
      'FunctionEnd',
      'Function CccFinishPre',
      '${If} $cccIsUpdated == 1',
      '${AndIfNot} ${Silent}',
      'Call StartApp',
      'Abort',
      '${EndIf}',
      'FunctionEnd',
      '!define MUI_PAGE_CUSTOMFUNCTION_PRE CccFinishPre',
      '!define MUI_FINISHPAGE_RUN',
      '!define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"',
      '!endif',
      '!insertmacro MUI_PAGE_FINISH',
    ])
    // It is a hook macro, inserted by electron-builder after its plugin folders are on the path: never inserted from this file.
    expect(lines.filter((l) => !l.macro && /customFinishPage/.test(l.code))).toEqual([])
    // A silent run is electron-builder's, untouched (the stock assisted Setup starts the app silently only for --force-run, in its own install
    // section). NSIS runs no page function in a silent run, so the Silent line in the Pre function changes nothing today: it is pinned so that a
    // future change which does call the function in a silent run still starts nothing, and a silent Setup the CI legs run with the app's flag
    // does not start the app a second time. The force-run flag is read nowhere in the macro; Silent only in that one Pre function.
    expect(body.filter((c) => /\$\{isForceRun\}/.test(c))).toEqual([])
    expect(body.filter((c) => /\$\{Silent\}/.test(c))).toEqual(['${AndIfNot} ${Silent}'])
  })

  it('the splash comment no longer says the updater passes no arguments', () => {
    const src = readNsh()
    expect(src).not.toMatch(/The in-app updater starts this\s*;?\s*installer with no arguments/)
    expect(src).toMatch(/--ccc-update/)
  })
})
