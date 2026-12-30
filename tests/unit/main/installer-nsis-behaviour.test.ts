// HOST QUARANTINE: plants junctions; writes a probe registry key; starts real processes. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, parse } from 'node:path'
import { originalHomeEnv } from '../../helpers/home-guard-core.mjs'
import { makensisIn, nsisCacheFolders, nsisCachePresent } from '../../helpers/nsis-cache'
import { escapeRegExp } from '../../helpers/escape-regexp'
import { askToStop, endSpawned, runs, runsImage, stopWhen, type SpawnedProcess, type StoppableProcess } from '../../helpers/started-processes'

/**
 * BEHAVIOURAL tests for the destructive half of build/installer.nsh.
 *
 * The sibling brand-identity-guard.test.ts asserts that the guards are PRESENT.
 * Presence is not enough and was measured not to be: every deletion mutant went
 * red, and every POLARITY mutant stayed green — including `${If} $R8 == 1`
 * rewritten to `${If} "1" == "1"` immediately before `RMDir /r`, which compiled,
 * ran, and destroyed a junction target, a source checkout and the user's
 * CONFIG/settings.json with the suite still green.
 *
 * So this compiles the REAL macros out of build/installer.nsh with the REAL
 * makensis, runs them over a real fixture tree (junction, source checkout, data
 * directory, a directory named like an uninstaller, a triple-nested legacy
 * chain) and asserts which paths survive and which do not. A flipped guard
 * changes what is on disk afterwards, which is the only thing that can catch it.
 *
 * Sandboxing, because this executes RMDir /r and writes to the registry for
 * real:
 *   - every path lives under a mkdtemp directory that is removed afterwards;
 *   - `Software\<brand>` reads/writes are rewritten to `Software\CccProbe\…`
 *     and that key is deleted afterwards;
 *   - `$DESKTOP` / `$SMPROGRAMS` are rewritten to a fixture directory so the
 *     shortcut deletion cannot reach the real user's Desktop or Start Menu.
 *
 * Skips (does not fail) when makensis is unavailable, so non-Windows CI is
 * unaffected — with a tripwire below that fails if it skips on a machine that
 * plainly does have it.
 */

const NSH = join(__dirname, '../../../build/installer.nsh')
// The name the installer's lines take (electron-builder's PRODUCT_NAME, from build.productName).
const PRODUCT_NAME = (JSON.parse(readFileSync(join(__dirname, '../../../package.json'), 'utf-8')) as { build: { productName: string } }).build.productName

/** Macros lifted verbatim out of build/installer.nsh into the probe script. */
const PROBE_MACROS = [
  // LogicLib's CccNameIs test, which the folder names below compare with;
  // a LogicLib test is not an !insertmacro, so
  // liftMacros does not find it on its own.
  '_CccNameIs',
  'IsLegacyBrandFolder',
  'IsChainFolder',
  'IsSameOrInside',
  'PathsOverlap',
  'CanonPathPair',
  'PathsOverlapCanon',
  'FindLegacyRoot',
  'ReadUserPath',
  'CccGetInQuotes',
  'RemoveLegacyInstall',
  'ProveLegacyInstallRoot',
  'ClassifyUninstallRecord',
  'ForgetPreviousInstallIn',
  'ForgetBrokenPreviousInstall',
  'SuspendUninstallRecordIn',
  'CaptureRecordedUninstaller',
  'RetargetRecordedInstallLocation',
  'customHeader',
  'customInit',
  'customInstall',
  'AdoptLegacyValue',
  // The app-running check, run by the 'apps' probe below.
  'CccProcessIsMine',
  'CccProcessStart',
  'CccInList',
  'CccNextPair',
  'CccScanAppCopies',
  'CccCloseAppCopies',
  'customCheckAppRunning',
]

/**
 * The app's image names as the probes see them: stand-ins, so a probe can
 * never ask a real copy of the app to close or end one, even on a machine
 * where the app runs. ${APP_EXECUTABLE_FILENAME} is defined as the first; the
 * two names the app had before its rename are rewritten to the others.
 */
const PROBE_APP_EXE = 'ccc-probe-app.exe'
const PROBE_LEGACY_EXES: Record<string, string> = {
  'Claude Command Center.exe': 'ccc-probe-legacy-1.exe',
  'Claude Conductor.exe': 'ccc-probe-legacy-2.exe',
}

/**
 * Lift the named macros verbatim out of build/installer.nsh, and with them
 * every macro of that file they insert, to any depth (a helper such as
 * CccWhyNotEnded), so a probe always compiles what the named ones insert.
 */
function liftMacros(names: string[]): string {
  const src = readFileSync(NSH, 'utf-8')
  const body = (name: string) => {
    const m = src.match(new RegExp(`^!macro ${name}\\b[\\s\\S]*?^!macroend`, 'm'))
    if (!m) throw new Error(`macro ${name} not found in build/installer.nsh`)
    return m[0]
  }
  const all = [...names]
  for (let i = 0; i < all.length; i++) {
    for (const ref of body(all[i]).matchAll(/^[ \t]*!insertmacro\s+"?(\w+)/gm)) {
      if (!all.includes(ref[1]) && new RegExp(`^!macro ${ref[1]}\\b`, 'm').test(src)) all.push(ref[1])
    }
  }
  return all.map(body).join('\n\n')
}

/**
 * CccCloseAppCopies's one "is this run silent?" gate. The probes are silent
 * (so the box answers itself), and a case that needs a run someone can see
 * sets `seen=1` in the probe's ini, which this gate then reads instead.
 */
const SEEN_GATE = '${IfNot} ${Silent}'

/**
 * The app check's sandbox: the old image names become stand-ins, and with
 * `details` every DetailPrint is logged too (CccProbeDetail), so a case can
 * read the details list. Fails closed on any real image name left, and on a
 * gate that is not there exactly once.
 */
function sandboxAppCheck(text: string, details: boolean): string {
  let out = sandboxPendingRemovals(text).replace(/"(Claude Command Center|Claude Conductor)\.exe"/g, (_m, name: string) => `"${PROBE_LEGACY_EXES[`${name}.exe`]}"`)
  if (details) out = out.replace(/^(\s*)DetailPrint\b/gm, '$1!insertmacro CccProbeDetail')
  const real = out.match(/(AI Code Conductor|Claude Command Center|Claude Conductor)\.exe"/)
  if (real) throw new Error(`the probe would reach a real copy of the app: ${real[0]}`)
  if (/^!macro CccCloseAppCopies\b/m.test(out)) {
    const gates = out.split(SEEN_GATE).length - 1
    if (gates !== 1) throw new Error(`expected CccCloseAppCopies's ${SEEN_GATE} gate once, found ${gates}`)
    out = out.replace(SEEN_GATE, () => '${If} $cccProbeSeen == "1"')
  }
  return out
}

const PROBE_REG_KEY = 'HKCU\\Software\\CccProbe'

/** Where the probes read the removals waiting for the next restart: a value under the probe key, never Windows' own. */
const PROBE_PENDING_SUB = 'SessionManager'
const REAL_PENDING_KEY = 'p 0x80000002, w "SYSTEM\\CurrentControlSet\\Control\\Session Manager"'

/**
 * CccPendingRemovalIn's one read of HKLM's Session Manager key becomes a read
 * of the probe key in HKCU. Fails closed on the real key left anywhere.
 */
function sandboxPendingRemovals(text: string): string {
  const out = text.split(REAL_PENDING_KEY).join(`p 0x80000001, w "Software\\CccProbe\\${PROBE_PENDING_SUB}"`)
  if (/Session Manager/i.test(out)) throw new Error('the probe would read the removals Windows really has waiting for its next restart')
  return out
}

/**
 * Writes `entries` as the probe key's PendingFileRenameOperations, a
 * REG_MULTI_SZ, through a .reg file, so empty strings (a removal's "no
 * target") are kept exactly as MoveFileEx writes them.
 */
function regSetPending(work: string, entries: string[]) {
  const bytes = Buffer.from(`${entries.join('\0')}\0\0`, 'utf16le')
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(',')
  const file = join(work, 'pending.reg')
  // regedit's format 5: UTF-16 LE with its byte order mark.
  writeFileSync(file, `﻿Windows Registry Editor Version 5.00\r\n\r\n[${PROBE_REG_KEY.replace(/^HKCU/, 'HKEY_CURRENT_USER')}\\${PROBE_PENDING_SUB}]\r\n"PendingFileRenameOperations"=hex(7):${hex}\r\n`, 'utf16le')
  execFileSync('reg', ['import', file], { stdio: 'pipe' })
}

// electron-builder's cache folder in the LOCALAPPDATA the test home guard found: the guard
// (tests/helpers/home-isolation.ts) points the variable at an isolated folder, and the
// cache is in the original one. Read only, to locate the compiler; nothing is written there.
function electronBuilderCache(): string | null {
  const local = originalHomeEnv().LOCALAPPDATA ?? process.env.LOCALAPPDATA
  return local ? join(local, 'electron-builder', 'Cache') : null
}

function findMakensis(): string | null {
  if (process.platform !== 'win32') return null
  if (process.env.MAKENSIS && existsSync(process.env.MAKENSIS)) return process.env.MAKENSIS
  const cache = electronBuilderCache()
  // Both cache layouts electron-builder has used, newest first (tests/helpers/nsis-cache.ts).
  const cached = cache ? makensisIn(nsisCacheFolders(cache)) : null
  if (cached) return cached
  for (const p of [
    'C:\\Program Files (x86)\\NSIS\\makensis.exe',
    'C:\\Program Files\\NSIS\\makensis.exe',
  ]) {
    if (existsSync(p)) return p
  }
  return null
}

const MAKENSIS = findMakensis()

describe('installer.nsh behavioural probe — availability', () => {
  it('finds makensis wherever electron-builder cached it', () => {
    // The whole point of this file is that it RUNS. If the locator quietly
    // stops finding a compiler that is obviously present, everything below
    // turns into a green no-op and the guards go back to being untested.
    // NSIS cached in ANY layout (electron-builder 26 moved it from Cache\nsis\nsis-<v>\ to
    // Cache\nsis-<v>\nsis-<v>-<random>\, and the old locator then skipped all 13 cases):
    // the compiler must have been found.
    const cache = electronBuilderCache()
    const cachePresent = process.platform === 'win32' && cache !== null && nsisCachePresent(cache)
    if (cachePresent) expect(MAKENSIS, `electron-builder caches NSIS under ${cache}, but no makensis.exe was found there`).not.toBeNull()
    else expect(true).toBe(true) // nothing to find; the suite below skips
  })

  it('on a Windows CI runner the compiler is always there, so the probes below never skip in CI', () => {
    // [CI] The Windows test parts fetch electron-builder's own NSIS compiler
    // and set MAKENSIS (scripts/ci/fetch-makensis.mjs, ci.yml). Before that,
    // CI had no compiler and skipped every probe below while staying green.
    if (process.platform === 'win32' && process.env.CI) {
      expect(process.env.MAKENSIS, 'the CI job sets MAKENSIS (scripts/ci/fetch-makensis.mjs)').toBeTruthy()
      expect(MAKENSIS, `MAKENSIS=${process.env.MAKENSIS} is not a file`).toBe(process.env.MAKENSIS)
    } else {
      expect(true).toBe(true) // not a Windows CI runner
    }
  })

  it('looks in the LOCALAPPDATA the test home guard found, not the isolated one it points the variable at', () => {
    // [host][CI] The guard (tests/helpers/home-isolation.ts) points LOCALAPPDATA at an
    // isolated folder that never holds electron-builder's cache. A locator reading the
    // variable skipped everything below, and the check above skipped with it.
    const local = originalHomeEnv().LOCALAPPDATA ?? process.env.LOCALAPPDATA
    expect(electronBuilderCache()).toBe(local ? join(local, 'electron-builder', 'Cache') : null)
  })
})

/** One probe run's inputs. Everything is read at RUNTIME from an ini file, so
 *  the two probe executables are compiled once and re-used by every scenario. */
interface ProbeConfig {
  instdir: string
  parent: string
  data: string
  res: string
  legacyUninstaller: string
  linkRoot: string
  dparam: string
  installMode: string
  inner: boolean
  repage: boolean
  shortenInstdir: boolean
  abort: boolean
  seedFromRegistry: boolean
  /** The local app data folder customInstall's removal of Setup's own copy reads. */
  localAppData: string
}

function extractMacros(details = false): string {
  const text = liftMacros(PROBE_MACROS)
    // Sandbox the app's own registry keys — the probe must never touch the real ones.
    .replace(/Software\\(AI Code Conductor|Claude Command Center|Claude Conductor)/g,
      'Software\\CccProbe\\$1')
    // ...and never the real user's shortcuts.
    .replace(/\$DESKTOP/g, '$cccProbeLinkRoot')
    .replace(/\$SMPROGRAMS/g, '$cccProbeLinkRoot')
    // ...and never the real local app data folder: Setup's copy of itself
    // goes from a fixture folder (CccRemoveInstallerCopy).
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) LOCALAPPDATA/g, 'StrCpy $1 $cccProbeLocalAppData')
  if (/LOCALAPPDATA|ReadEnvStr/.test(text)) throw new Error(`the probe would reach the real local app data folder: ${text.match(/LOCALAPPDATA|ReadEnvStr/)?.[0]}`)
  // ...and never a real copy of the app.
  return sandboxAppCheck(text, details)
}

function probeScript(mode: 'sweep' | 'e2e' | 'apps', out: string, cfg: string, log: string): string {
  const readCfg = (v: string, key: string) => `  ReadINIStr ${v} "${cfg}" "probe" "${key}"`

  const body = mode === 'apps'
    ? `
  ; installSection.nsh: CHECK_APP_RUNNING, in the installer pass, with $INSTDIR
  ; and customInit's capture of a recorded uninstaller as customInit leaves
  ; them. The replaced install's record is the case's, in the probe key, and
  ; so is the install location customInit saved for a Cancel to put back.
  StrCpy $INSTDIR $cccProbeInstDir
  StrCpy $cccLegacyUninstaller $cccProbeLegacyUninst
  StrCpy $cccSavedPerUserInstallLocation $cccProbeSavedLoc
  !insertmacro customCheckAppRunning
  FileWrite $cccProbeLog "passed=1$\\r$\\n"
`
    : mode === 'sweep'
    ? `
  StrCpy $INSTDIR $cccProbeInstDir
  \${If} $cccProbeShorten == "1"
    GetFullPathName /SHORT $R0 "$INSTDIR"
    \${If} $R0 != ""
      StrCpy $INSTDIR "$R0"
    \${EndIf}
    ClearErrors
  \${EndIf}
  FileWrite $cccProbeLog "instdir=$INSTDIR$\\r$\\n"
  StrCpy $R3 $cccProbeData
  StrCpy $R4 $cccProbeRes
  StrCpy $cccLegacyUninstaller $cccProbeLegacyUninst
  StrCpy $R2 $cccProbeParent
  !insertmacro RemoveLegacyInstall "$R2\\Claude Conductor Beta" "Claude Conductor Beta"
  !insertmacro RemoveLegacyInstall "$R2\\Claude Command Center Beta" "Claude Command Center Beta"
  !insertmacro RemoveLegacyInstall "$R2\\Claude Command Center" "Claude Command Center"
  !insertmacro RemoveLegacyInstall "$R2\\Claude Conductor" "Claude Conductor"
`
    : `
  ; initMultiUser: $INSTDIR is seeded from the recorded install location.
  StrCpy $INSTDIR $cccProbeInstDir
  \${If} $cccProbeSeedReg == "1"
    ReadRegStr $0 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
    \${If} $0 != ""
      StrCpy $INSTDIR "$0"
    \${EndIf}
  \${EndIf}
  FileWrite $cccProbeLog "seed=$INSTDIR$\\r$\\n"

  !insertmacro customInit
  ReadRegStr $9 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
  FileWrite $cccProbeLog "afterInit=$INSTDIR$\\r$\\n"
  FileWrite $cccProbeLog "installLocationAfterInit=$9$\\r$\\n"
  FileWrite $cccProbeLog "captured=$cccLegacyUninstaller$\\r$\\n"

  ; Interactive run: the install-mode page's Leave callback re-runs
  ; setInstallModePerUser, which re-seeds $INSTDIR from the same value.
  \${If} $cccProbeRepage == "1"
    ReadRegStr $0 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
    \${If} $0 != ""
      StrCpy $INSTDIR "$0"
    \${EndIf}
  \${EndIf}
  FileWrite $cccProbeLog "afterPage=$INSTDIR$\\r$\\n"

  \${If} $cccProbeAbort == "1"
    ; The wizard is cancelled after customInit — MUI's abort callback.
    Call CccRestoreInstallLocation
    ReadRegStr $7 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ReadRegStr $8 HKCU "\${UNINSTALL_REGISTRY_KEY}" "UninstallString"
    FileWrite $cccProbeLog "restoredInstallLocation=$7$\\r$\\n"
    FileWrite $cccProbeLog "restoredUninstallString=$8$\\r$\\n"
    Goto cccProbeFinished

  \${EndIf}

  ; installSection.nsh: CHECK_APP_RUNNING, guarded by \${ifNot} \${UAC_IsInnerInstance}.
  \${If} $cccProbeInner != "1"
    !insertmacro ForgetBrokenPreviousInstall
  \${EndIf}

  ; installSection.nsh: uninstallOldVersion — where the OLD uninstaller is run,
  ; with _?=<installationDir> resolved exactly as installUtil.nsh:155-176 does.
  ReadRegStr $1 HKCU "\${UNINSTALL_REGISTRY_KEY}" "UninstallString"
  StrCpy $2 ""
  \${If} $1 != ""
    !insertmacro CccGetInQuotes "$1" $3
    ReadRegStr $2 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
    \${If} $2 == ""
      \${GetParent} "$3" $2
    \${EndIf}
  \${EndIf}
  FileWrite $cccProbeLog "oldUninstallString=$1$\\r$\\n"
  FileWrite $cccProbeLog "oldUninstallTarget=$2$\\r$\\n"

  ; installApplicationFiles + registryAddInstallInfo.
  CreateDirectory "$INSTDIR"
  FileOpen $4 "$INSTDIR\\AI Code Conductor.exe" w
  FileWrite $4 "new"
  FileClose $4
  FileOpen $4 "$INSTDIR\\Uninstall AI Code Conductor.exe" w
  FileWrite $4 "new"
  FileClose $4
  WriteRegStr HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "\${UNINSTALL_REGISTRY_KEY}" "UninstallString" '"$INSTDIR\\Uninstall AI Code Conductor.exe" /currentuser'

  !insertmacro customInstall

  ReadRegStr $5 HKCU "\${UNINSTALL_REGISTRY_KEY}" "UninstallString"
  ReadRegStr $6 HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ReadRegStr $7 HKCU "\${UNINSTALL_REGISTRY_KEY}" "InstallLocation"
  FileWrite $cccProbeLog "arpUninstallString=$5$\\r$\\n"
  FileWrite $cccProbeLog "arpInstallLocation=$6$\\r$\\n"
  FileWrite $cccProbeLog "recordInstallLocation=$7$\\r$\\n"
  FileWrite $cccProbeLog "final=$INSTDIR$\\r$\\n"
  cccProbeFinished:
`

  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccInstallerProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"
!include "FileFunc.nsh"

!define APP_FILENAME "AI Code Conductor"
!define APP_EXECUTABLE_FILENAME "${PROBE_APP_EXE}"
!define INSTALL_REGISTRY_KEY "Software\\CccProbe\\Install"
!define UNINSTALL_REGISTRY_KEY "Software\\CccProbe\\Uninstall"

Var installMode
Var cccProbeLog
Var cccProbeInner
Var cccProbeRepage
Var cccProbeShorten
Var cccProbeAbort
Var cccProbeSeedReg
Var cccProbeInstDir
Var cccProbeParent
Var cccProbeData
Var cccProbeRes
Var cccProbeLegacyUninst
Var cccProbeLinkRoot
Var cccProbeD
Var cccProbeSeen
Var cccProbeSavedLoc
Var cccProbeLocalAppData

; multiUser.nsh's UAC predicate, driven by the ini instead of a real elevation.
!define UAC_IsInnerInstance \`$cccProbeInner == "1"\`

; multiUser.nsh's /D= reader, driven by the ini instead of StdUtils.
!macro GetDParameter outVar
  StrCpy \${outVar} $cccProbeD
!macroend

; In 'apps' mode, each DetailPrint of the macros under test: logged, then shown.
!macro CccProbeDetail TEXT
  FileWrite $cccProbeLog "detail=\${TEXT}$\\r$\\n"
  DetailPrint "\${TEXT}"
!macroend

${extractMacros(mode === 'apps')}

!insertmacro customHeader

Page instfiles

Section "probe"
  SetShellVarContext current
${readCfg('$cccProbeInstDir', 'instdir')}
${readCfg('$cccProbeParent', 'parent')}
${readCfg('$cccProbeData', 'data')}
${readCfg('$cccProbeRes', 'res')}
${readCfg('$cccProbeLegacyUninst', 'legacyUninstaller')}
${readCfg('$cccProbeLinkRoot', 'linkRoot')}
${readCfg('$cccProbeD', 'dparam')}
${readCfg('$cccProbeInner', 'inner')}
${readCfg('$cccProbeRepage', 'repage')}
${readCfg('$cccProbeShorten', 'shortenInstdir')}
${readCfg('$cccProbeAbort', 'abort')}
${readCfg('$cccProbeSeedReg', 'seedFromRegistry')}
${readCfg('$installMode', 'installMode')}
${readCfg('$cccProbeSeen', 'seen')}
${readCfg('$cccProbeSavedLoc', 'savedInstallLocation')}
${readCfg('$cccProbeLocalAppData', 'localAppData')}
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
${body}
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
}

// ---------------------------------------------------------------- harness ---

let work = ''
const sweepExe = () => join(work, 'probe-sweep.exe')
const e2eExe = () => join(work, 'probe-e2e.exe')
const cfgPath = () => join(work, 'probe.ini')
const logPath = () => join(work, 'probe.log')

function compile(mode: 'sweep' | 'e2e', out: string) {
  const nsi = join(work, `probe-${mode}.nsi`)
  writeFileSync(nsi, probeScript(mode, out, cfgPath(), logPath()))
  try {
    execFileSync(MAKENSIS as string, ['/V2', nsi], { encoding: 'utf-8', stdio: 'pipe' })
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string }
    throw new Error(`makensis failed for ${mode}:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
  }
}

function run(mode: 'sweep' | 'e2e', cfg: Partial<ProbeConfig>): Record<string, string> {
  const merged: ProbeConfig = {
    instdir: '', parent: '', data: '', res: '', legacyUninstaller: '', linkRoot: '',
    dparam: '', installMode: 'CurrentUser', inner: false, repage: false,
    shortenInstdir: false, abort: false, seedFromRegistry: true, localAppData: '', ...cfg,
  }
  writeFileSync(cfgPath(), [
    '[probe]',
    `instdir=${merged.instdir}`,
    `parent=${merged.parent}`,
    `data=${merged.data}`,
    `res=${merged.res}`,
    `legacyUninstaller=${merged.legacyUninstaller}`,
    `linkRoot=${merged.linkRoot}`,
    `dparam=${merged.dparam}`,
    `installMode=${merged.installMode}`,
    `inner=${merged.inner ? 1 : 0}`,
    `repage=${merged.repage ? 1 : 0}`,
    `shortenInstdir=${merged.shortenInstdir ? 1 : 0}`,
    `abort=${merged.abort ? 1 : 0}`,
    `seedFromRegistry=${merged.seedFromRegistry ? 1 : 0}`,
    `localAppData=${merged.localAppData}`,
    '',
  ].join('\r\n'))
  rmSync(logPath(), { force: true })
  execFileSync(mode === 'sweep' ? sweepExe() : e2eExe(), [], { encoding: 'utf-8', stdio: 'pipe' })
  const out: Record<string, string> = {}
  for (const line of readFileSync(logPath(), 'utf-8').split(/\r?\n/)) {
    const i = line.indexOf('=')
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1)
  }
  if (out.done !== '1') throw new Error(`probe did not complete: ${JSON.stringify(out)}`)
  return out
}

const dir = (p: string) => mkdirSync(p, { recursive: true })
const file = (p: string, c = 'x') => { dir(dirname(p)); writeFileSync(p, c) }
const junction = (link: string, target: string) =>
  execFileSync('cmd', ['/c', 'mklink', '/J', link, target], { stdio: 'pipe' })

function regClear() {
  try { execFileSync('reg', ['delete', PROBE_REG_KEY, '/f'], { stdio: 'pipe' }) } catch { /* absent */ }
}
function regSet(sub: string, name: string, value: string) {
  execFileSync('reg',
    ['add', `${PROBE_REG_KEY}\\${sub}`, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'],
    { stdio: 'pipe' })
}

/** A fresh fixture root per scenario; RMDir /r makes them single-use. */
function scenario(name: string) {
  const root = join(work, name)
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  const links = join(root, 'links')
  dir(links)
  return { root, programs: join(root, 'Programs'), links }
}

/** The triple-nested shape this whole change exists to clean up. */
function nestedChain(programs: string) {
  return join(programs, 'Claude Conductor Beta', 'Claude Command Center Beta', 'AI Code Conductor')
}

describe.skipIf(!MAKENSIS)('installer.nsh behavioural probe', () => {
  beforeAll(() => {
    work = mkdtempSync(join(tmpdir(), 'ccc-nsis-probe-'))
    regClear()
    compile('sweep', sweepExe())
    compile('e2e', e2eExe())
  }, 120_000)

  afterAll(() => {
    regClear()
    if (work) rmSync(work, { recursive: true, force: true, maxRetries: 5 })
  })

  it('sweeps the nested legacy tree and nothing else', () => {
    const { root, programs, links } = scenario('guards')
    dir(join(programs, 'AI Code Conductor'))

    // (a) the owner's real shape: the uninstaller exists ONLY at the leaf.
    const leaf = nestedChain(programs)
    dir(leaf)
    file(join(leaf, 'Uninstall AI Code Conductor.exe'))

    // (b) a junction whose target holds a perfectly good uninstaller.
    dir(join(root, 'junction-target'))
    file(join(root, 'junction-target', 'keep.txt'))
    file(join(root, 'junction-target', 'Uninstall AI Code Conductor.exe'))
    junction(join(programs, 'Claude Command Center'), join(root, 'junction-target'))

    // (c) a source checkout, with a DIRECTORY named like an uninstaller.
    file(join(programs, 'Claude Conductor', 'src', 'index.ts'))
    dir(join(programs, 'Claude Conductor', 'Uninstall trick.exe'))

    // (d) the user's data directory, which is also a legacy-named sibling AND
    //     contains a real uninstaller, so only the overlap check saves it.
    const data = join(programs, 'Claude Command Center Beta')
    file(join(data, 'CONFIG', 'settings.json'), '{}')
    file(join(data, 'Uninstall AI Code Conductor.exe'))

    file(join(links, 'Claude Conductor Beta.lnk'))
    file(join(links, 'Claude Conductor.lnk'))
    dir(join(root, 'res'))

    run('sweep', {
      instdir: join(programs, 'AI Code Conductor'),
      parent: programs,
      data,
      res: join(root, 'res'),
      linkRoot: links,
    })

    expect(existsSync(join(programs, 'Claude Conductor Beta'))).toBe(false)
    expect(existsSync(join(links, 'Claude Conductor Beta.lnk'))).toBe(false)
    // junction, and above all the tree it points at
    expect(existsSync(join(programs, 'Claude Command Center'))).toBe(true)
    expect(existsSync(join(root, 'junction-target', 'keep.txt'))).toBe(true)
    // source checkout — a directory called "Uninstall trick.exe" is not proof
    expect(existsSync(join(programs, 'Claude Conductor', 'src', 'index.ts'))).toBe(true)
    // user data
    expect(existsSync(join(data, 'CONFIG', 'settings.json'))).toBe(true)
    // and the install we just made
    expect(existsSync(join(programs, 'AI Code Conductor'))).toBe(true)
    expect(existsSync(join(links, 'Claude Conductor.lnk'))).toBe(true)
  }, 60_000)

  it('never steps into a folder whose name only looks like a chain folder\'s under lstrcmpi: an uninstaller inside it proves nothing, so the folder above it stays', () => {
    const { root, programs, links } = scenario('look-alike-chain')
    dir(join(programs, 'AI Code Conductor'))
    // "Claude Conductor" holds a checkout of the user's, and a folder named
    // as a chain folder with a zero-width non-joiner inside, which lstrcmpi
    // counts as nothing, with an uninstaller in it. Compared as Windows
    // compares file names (CccNameIs), that folder is not a chain folder, so
    // the walk never reads it and nothing proves the top folder is an install.
    const top = join(programs, 'Claude Conductor')
    const lookAlike = join(top, `Claude Command${String.fromCharCode(0x200c)} Center Beta`)
    file(join(lookAlike, 'Uninstall AI Code Conductor.exe'))
    file(join(top, 'src', 'index.ts'), 'mine')
    dir(join(root, 'data'))
    dir(join(root, 'res'))
    run('sweep', { instdir: join(programs, 'AI Code Conductor'), parent: programs, data: join(root, 'data'), res: join(root, 'res'), linkRoot: links })
    expect(readFileSync(join(top, 'src', 'index.ts'), 'utf-8')).toBe('mine')
    expect(existsSync(join(lookAlike, 'Uninstall AI Code Conductor.exe'))).toBe(true)
  }, 60_000)

  it('refuses a data directory recorded with forward slashes', () => {
    const { root, programs, links } = scenario('slash')
    dir(join(programs, 'AI Code Conductor'))
    const data = join(programs, 'Claude Command Center Beta')
    file(join(data, 'CONFIG', 'settings.json'), '{}')
    file(join(data, 'Uninstall AI Code Conductor.exe'))
    dir(join(root, 'res'))

    run('sweep', {
      instdir: join(programs, 'AI Code Conductor'),
      parent: programs,
      data: data.replace(/\\/g, '/'),
      res: join(root, 'res'),
      linkRoot: links,
    })

    expect(existsSync(join(data, 'CONFIG', 'settings.json'))).toBe(true)
  }, 60_000)

  it('refuses everything when the data/resources directories are unreadable', () => {
    // HKCU-only reads come back empty on an all-users install elevated by a
    // different admin. Empty must mean "cannot tell", not "no overlap".
    const { programs, links } = scenario('unknown-data')
    dir(join(programs, 'AI Code Conductor'))
    const data = join(programs, 'Claude Command Center Beta')
    file(join(data, 'CONFIG', 'settings.json'), '{}')
    file(join(data, 'Uninstall AI Code Conductor.exe'))
    const leaf = nestedChain(programs)
    dir(leaf)
    file(join(leaf, 'Uninstall AI Code Conductor.exe'))

    run('sweep', {
      instdir: join(programs, 'AI Code Conductor'),
      parent: programs,
      data: '',
      res: '',
      linkRoot: links,
    })

    expect(existsSync(join(data, 'CONFIG', 'settings.json'))).toBe(true)
    expect(existsSync(join(programs, 'Claude Conductor Beta'))).toBe(true)
  }, 60_000)

  it('never sweeps $INSTDIR, even spelled as an 8.3 short name', () => {
    const { root, programs, links } = scenario('shortname')
    const target = join(programs, 'Claude Conductor')
    file(join(target, 'Uninstall AI Code Conductor.exe'))
    file(join(target, 'app.asar'))
    dir(join(root, 'data'))
    dir(join(root, 'res'))

    const log = run('sweep', {
      instdir: target,
      parent: programs,
      data: join(root, 'data'),
      res: join(root, 'res'),
      linkRoot: links,
      shortenInstdir: true,
    })

    // Only meaningful where the volume actually generates 8.3 names, as CI's does.
    if (log.instdir.toLowerCase() !== target.toLowerCase() || process.env.GITHUB_ACTIONS === 'true') {
      expect(log.instdir).toMatch(/~1/)
    }
    expect(existsSync(join(target, 'app.asar'))).toBe(true)
  }, 60_000)

  it('accepts the uninstaller the replaced install recorded as proof', () => {
    // No "Uninstall *.exe" anywhere in the tree — the only evidence is the path
    // the ARP record named, captured by customInit before it was rewritten.
    const { root, programs, links } = scenario('recorded')
    dir(join(programs, 'AI Code Conductor'))
    const leaf = nestedChain(programs)
    dir(leaf)
    file(join(leaf, 'unins000.exe'))
    file(join(programs, 'Claude Conductor', 'src', 'index.ts'))
    dir(join(root, 'data'))
    dir(join(root, 'res'))

    run('sweep', {
      instdir: join(programs, 'AI Code Conductor'),
      parent: programs,
      data: join(root, 'data'),
      res: join(root, 'res'),
      linkRoot: links,
      legacyUninstaller: join(leaf, 'unins000.exe'),
    })

    expect(existsSync(join(programs, 'Claude Conductor Beta'))).toBe(false)
    // ...and the record proves nothing about a folder it does not name.
    expect(existsSync(join(programs, 'Claude Conductor', 'src', 'index.ts'))).toBe(true)
  }, 60_000)

  /** The owner's real case, start to finish. */
  function upgradeFixture(name: string, uninstallerName = 'Uninstall AI Code Conductor.exe') {
    const s = scenario(name)
    const leaf = nestedChain(s.programs)
    dir(leaf)
    file(join(leaf, uninstallerName))
    file(join(leaf, 'app.asar'))
    file(join(s.root, 'data', 'CONFIG', 'settings.json'), '{}')
    dir(join(s.root, 'res'))

    regClear()
    regSet('Install', 'InstallLocation', leaf)
    regSet('Uninstall', 'UninstallString', `"${join(leaf, uninstallerName)}" /currentuser`)
    // Only the LEGACY brand key has them, so customInstall's AdoptLegacyValue is
    // what makes the data-directory guard usable at all.
    regSet('Claude Command Center', 'DataDirectory', join(s.root, 'data'))
    regSet('Claude Command Center', 'ResourcesDirectory', join(s.root, 'res'))
    return { ...s, leaf, uninstaller: join(leaf, uninstallerName), expected: join(s.programs, 'AI Code Conductor') }
  }

  for (const [label, opts] of [
    ['silently (/S)', { repage: false }],
    ['interactively', { repage: true }],
  ] as const) {
    it(`upgrades a triple-nested install ${label}`, () => {
      const f = upgradeFixture(`e2e-${opts.repage ? 'interactive' : 'silent'}`)
      const log = run('e2e', { instdir: f.expected, parent: f.programs, linkRoot: f.links, ...opts })
      regClear()

      // relocated out of the legacy tree, and the relocation SURVIVED the
      // install-mode page re-reading InstallLocation
      expect(log.afterInit).toBe(f.expected)
      expect(log.afterPage).toBe(f.expected)
      // the old uninstaller is never run
      expect(log.oldUninstallString).toBe('')
      expect(log.oldUninstallTarget).toBe('')
      // the old tree is GONE — the regression this change exists to fix
      expect(existsSync(join(f.programs, 'Claude Conductor Beta'))).toBe(false)
      // ...and the ARP record points at the new install
      expect(log.arpInstallLocation).toBe(f.expected)
      expect(log.arpUninstallString).toContain(f.expected)
      // ...and names it, for what reads the installed programs list
      expect(log.recordInstallLocation).toBe(f.expected)
      expect(existsSync(join(f.expected, 'AI Code Conductor.exe'))).toBe(true)
      // user data untouched
      expect(existsSync(join(f.root, 'data', 'CONFIG', 'settings.json'))).toBe(true)
    }, 60_000)
  }

  it('removes Setup\'s own installer copy right after the install, by name, and never through a link', () => {
    // electron-builder copies the installer to claude-conductor-updater in the
    // local app data folder at every install, for an updater this app does
    // not use. customInstall runs after that copy is made.
    const f = upgradeFixture('e2e-installer-copy')
    const lad = join(f.root, 'Local')
    const copy = join(lad, 'claude-conductor-updater', 'installer.exe')
    file(copy, 'installer')
    const other = join(lad, 'other-app-updater', 'installer.exe')
    file(other, 'keep')
    run('e2e', { instdir: f.expected, parent: f.programs, linkRoot: f.links, localAppData: lad })
    regClear()
    expect(existsSync(copy), 'the copy goes').toBe(false)
    expect(existsSync(dirname(copy)), 'and its folder, once empty').toBe(false)
    expect(existsSync(other), 'another program\'s stays').toBe(true)
    expect(existsSync(join(f.expected, 'AI Code Conductor.exe')), 'the install itself is whole').toBe(true)

    // Something else in that folder keeps the folder; only installer.exe goes.
    const g = upgradeFixture('e2e-installer-copy-other')
    const lad2 = join(g.root, 'Local')
    file(join(lad2, 'claude-conductor-updater', 'installer.exe'), 'installer')
    file(join(lad2, 'claude-conductor-updater', 'notes.txt'), 'keep')
    run('e2e', { instdir: g.expected, parent: g.programs, linkRoot: g.links, localAppData: lad2 })
    regClear()
    expect(existsSync(join(lad2, 'claude-conductor-updater', 'installer.exe'))).toBe(false)
    expect(existsSync(join(lad2, 'claude-conductor-updater', 'notes.txt'))).toBe(true)

    // A folder of that name that is a link: what it leads to is never touched.
    const h = upgradeFixture('e2e-installer-copy-link')
    const lad3 = join(h.root, 'Local')
    const target = join(h.root, 'elsewhere')
    file(join(target, 'installer.exe'), 'keep')
    dir(lad3)
    junction(join(lad3, 'claude-conductor-updater'), target)
    run('e2e', { instdir: h.expected, parent: h.programs, linkRoot: h.links, localAppData: lad3 })
    regClear()
    expect(existsSync(join(target, 'installer.exe')), 'the file behind the link stays').toBe(true)
    expect(existsSync(join(lad3, 'claude-conductor-updater')), 'the link stays').toBe(true)
  }, 60_000)

  it('carries the recorded uninstaller across the commit point as proof', () => {
    // Nothing in the tree matches "Uninstall *.exe", so the ONLY thing that can
    // prove the folder is an install of this app is the path the ARP record
    // named — and by the time customInstall runs, the commit point has cleared
    // that record and registryAddInstallInfo has written a new one pointing at
    // $INSTDIR. customInit capturing it in .onInit is the whole mechanism.
    const f = upgradeFixture('e2e-recorded', 'unins000.exe')
    const log = run('e2e', { instdir: f.expected, parent: f.programs, linkRoot: f.links })
    regClear()

    expect(log.captured).toBe(f.uninstaller)
    expect(existsSync(join(f.programs, 'Claude Conductor Beta'))).toBe(false)
  }, 60_000)

  it('reads the recorded uninstaller whole when its path holds a character lstrcmpi counts as nothing, and carries it across the commit point as proof', () => {
    // CccGetInQuotes reads the path in an UninstallString's quotes one
    // character at a time, for the string's length. A scan that ended on a
    // compare with "" stopped at the zero-width non-joiner, read no path,
    // and the record named no uninstaller: nothing then proved the old tree,
    // which holds no "Uninstall *.exe", so it stayed. The character is in the
    // file's own name, so every folder the probe reads from its ini file
    // stays plain ASCII.
    const f = upgradeFixture('e2e-recorded-zwnj', `unins${String.fromCharCode(0x200c)}000.exe`)
    const log = run('e2e', { instdir: f.expected, parent: f.programs, linkRoot: f.links })
    regClear()

    // The probe writes its log in the ANSI code page, which has no such
    // character, so the path is compared on either side of it.
    expect(log.captured.startsWith(`${f.leaf}\\unins`), log.captured).toBe(true)
    expect(log.captured.endsWith('000.exe'), log.captured).toBe(true)
    expect(existsSync(join(f.programs, 'Claude Conductor Beta'))).toBe(false)
  }, 60_000)

  it('leaves an install location recorded OUTSIDE the legacy tree alone', () => {
    // appId is frozen, so a per-user and a per-machine install share the key
    // PATH but are two separate installations. Retargeting a record that does
    // not name the tree being replaced would point the OTHER installation's
    // uninstaller — and its own next upgrade — at this run's directory.
    const s = scenario('e2e-foreign-record')
    const leaf = nestedChain(s.programs)
    dir(leaf)
    file(join(leaf, 'Uninstall AI Code Conductor.exe'))
    const foreign = join(s.programs, 'Elsewhere', 'AI Code Conductor')
    file(join(foreign, 'Uninstall AI Code Conductor.exe'))
    file(join(s.root, 'data', 'CONFIG', 'settings.json'), '{}')
    dir(join(s.root, 'res'))

    regClear()
    regSet('Install', 'InstallLocation', foreign)
    regSet('Claude Command Center', 'DataDirectory', join(s.root, 'data'))
    regSet('Claude Command Center', 'ResourcesDirectory', join(s.root, 'res'))

    const log = run('e2e', {
      instdir: leaf, parent: s.programs, linkRoot: s.links, seedFromRegistry: false,
    })
    regClear()

    expect(log.afterInit).toBe(join(s.programs, 'AI Code Conductor'))
    expect(log.installLocationAfterInit).toBe(foreign)
  }, 60_000)

  it('never aims the old uninstaller at the new directory in the elevated inner instance', () => {
    // installSection.nsh:35-37 skips CHECK_APP_RUNNING for ${UAC_IsInnerInstance},
    // so the commit-point clear never runs there while customInit's retarget
    // does — which pointed uninstallOldVersion's _?= at the NEW directory and
    // had the old uninstaller RMDir /r it before installApplicationFiles.
    const f = upgradeFixture('e2e-inner')
    const log = run('e2e', {
      instdir: f.expected, parent: f.programs, linkRoot: f.links,
      inner: true, repage: true, installMode: 'all',
    })
    regClear()

    expect(log.afterPage).toBe(f.expected)
    expect(log.oldUninstallTarget).not.toBe(f.expected)
    expect(log.oldUninstallString).toBe('')
    expect(existsSync(join(f.programs, 'Claude Conductor Beta'))).toBe(false)
    expect(existsSync(join(f.root, 'data', 'CONFIG', 'settings.json'))).toBe(true)
  }, 60_000)

  it('puts the retargeted and suspended registry values back when the wizard is cancelled', () => {
    // customInit rewrites InstallLocation (and, in the elevated inner instance,
    // removes UninstallString) inside .onInit — long before the user commits.
    // Both are the uninstaller's only way home: a dangling InstallLocation makes
    // a later Add/Remove-Programs uninstall delete nothing and then drop the
    // entry, and a missing UninstallString removes the uninstall button.
    const f = upgradeFixture('e2e-abort')
    const log = run('e2e', {
      instdir: f.expected, parent: f.programs, linkRoot: f.links,
      inner: true, repage: true, installMode: 'all', abort: true,
    })
    regClear()

    expect(log.afterInit).toBe(f.expected) // the retarget did happen...
    expect(log.restoredInstallLocation).toBe(f.leaf) // ...and was undone
    expect(log.restoredUninstallString)
      .toBe(`"${join(f.leaf, 'Uninstall AI Code Conductor.exe')}" /currentuser`)
  }, 60_000)

  it('never relocates an explicit /D= directory', () => {
    const f = upgradeFixture('e2e-dparam-relocate')
    const log = run('e2e', {
      instdir: f.leaf, parent: f.programs, linkRoot: f.links,
      dparam: f.leaf, seedFromRegistry: false,
    })
    regClear()

    expect(log.afterInit).toBe(f.leaf)
    expect(log.recordInstallLocation).toBe(f.leaf)
  }, 60_000)

  it('a first install writes the install folder into the uninstall record as InstallLocation', () => {
    // electron-builder writes InstallLocation only under its own key, so the
    // installed programs list (winget, Get-Package, a script) found no folder.
    const s = scenario('e2e-record-location')
    const instdir = join(s.programs, 'AI Code Conductor')
    dir(join(s.root, 'data'))
    dir(join(s.root, 'res'))
    regClear()
    regSet('AI Code Conductor', 'DataDirectory', join(s.root, 'data'))
    regSet('AI Code Conductor', 'ResourcesDirectory', join(s.root, 'res'))

    const log = run('e2e', { instdir, parent: s.programs, linkRoot: s.links, seedFromRegistry: false })
    regClear()

    expect(log.final).toBe(instdir)
    expect(log.recordInstallLocation).toBe(instdir)
  }, 60_000)

  it('never sweeps the siblings of an explicit /D= directory', () => {
    // initMultiUser applies /D= last, so $INSTDIR is the operator's directory
    // and its siblings are not this installer's business — the same reasoning
    // that already suppresses the relocation.
    const f = upgradeFixture('e2e-dparam-sweep')
    const custom = join(f.programs, 'Custom Location')
    dir(custom)
    const log = run('e2e', {
      instdir: custom, parent: f.programs, linkRoot: f.links,
      dparam: custom, seedFromRegistry: false,
    })
    regClear()

    expect(log.afterInit).toBe(custom)
    expect(existsSync(join(f.programs, 'Claude Conductor Beta'))).toBe(true)
  }, 60_000)
})

// ------------------------------------------ uninstall: the helper folder ---

/**
 * The uninstaller's clean-up of the per-user session helper folder
 * (RemoveUserHelperFolder, inserted by customUnInstall). It deletes near the
 * user's data: by default the data folder has the same parent. So the
 * real macros run over a real tree, with real junctions and real running
 * stand-ins for a holder and what it starts.
 *
 * A probe of its own, so the cases above still compile against an
 * installer.nsh without these macros. It compiles as the uninstaller pass
 * does: BUILD_UNINSTALLER defined, the real customHeader lifted for the
 * variables both passes declare, and /WX, so a variable or label the
 * uninstaller pass would warn about fails here too. Sandboxed like the cases
 * above: the local app data folder, the profile folder, the temp folder (the
 * Codex pick folders' clean-up) and the registry keys
 * are rewritten to fixture paths and the probe key, and the helper's name
 * is the stand-in's everywhere (the force-end by name, the delete by
 * name), so a real holder on the machine is never touched. Every DetailPrint
 * is logged as well, so a case can read the details list. One shown by the
 * user's first copy of an all-users uninstall is logged apart: that copy has
 * no window, so nobody sees it.
 */
const UNINSTALL_PROBE_MACROS = [
  'customHeader',
  'IsSameOrInside',
  'CanonPathPair',
  'IsSameOrInsideCanon',
  'ReadUserPath',
  'CccCharIn',
  'CccIsHex12',
  'IsHelperVersionFolder',
  'IsHelperOwnFolder',
  'HoldsUserFolder',
  'CccHelperNote',
  'CccPrintHelperNotes',
  'CccProcessIsMine',
  'CccProcessStart',
  'CccInPairList',
  'CccScanProcesses',
  'CccNextPair',
  'CccEndListed',
  'CccEndUserHelpers',
  'CccRemoveHelperOwnFolder',
  'RemoveUserHelperFolderHere',
  'RemoveUserHelperFolder',
  'CccIsPickFile',
  'RemoveUserCodexPickFoldersHere',
  'RemoveUserCodexPickFolders',
  // The caches every real uninstall removes, and the user's data when they
  // ask.
  'IsLegacyBrandFolder',
  'PathsOverlap',
  'PathsOverlapCanon',
  // LogicLib's CccNameIs test, which the two name lists compare with.
  '_CccNameIs',
  'CccDataName',
  'CccResourcesName',
  'CccAppName',
  'CccDefaultDataFolder',
  'CccUserFolders',
  'CccSameFolder',
  'CccDetail',
  'CccQuiet',
  'CccUserFolderUsable',
  'CccIsOwnFolder',
  'CccRemoveTree',
  'CccRemoveAppNamesIn',
  'CccKeptFolder',
  'CccAddStillThere',
  'CccRemoveUserFolder',
  'CccRemoveUserData',
  'CccRemoveUserDataIfAsked',
  'CccRemoveBrowserProfile',
  'RemoveUserCachesHere',
  'RemoveUserCaches',
  'customUnInstall',
  // The elevated copy takes the Your data answer the copy the user started
  // gave (un.onInit's hook), and Remove them only from a copy that runs as
  // the same Windows user and named the same two folders.
  'CccRunsAsThisUser',
  'customUnInit',
  // The last step of customRemoveFiles: it clears the command line, so
  // electron-builder's own step for --delete-app-data, which the probe runs
  // after it, finds no flag.
  'CccClearCommandLine',
]

/**
 * The one message the data removal shows, on a run someone sees, when
 * anything of the app's was kept after Remove them. The probe logs it
 * instead (CccProbeBox), so a case can read it and nothing waits for a click.
 */
const KEPT_BOX_RE = /^(\s*)MessageBox MB_OK\|MB_ICONINFORMATION ("[^"\r\n]*") \/SD IDOK(\r?)$/gm

/**
 * CccRunsAsThisUser's read of this copy's own SID. With `otherSid=1` the probe
 * takes the Null SID (S-1-0-0, which no process runs as) in its place, so
 * any process, the probe's own included, reads as another Windows user,
 * whoever runs the tests and however elevated.
 */
const OWN_SID_READ = "System::Call '*$R9(p .R6)'"
const OWN_SID_SWAP = [
  '${If} $cccProbeOtherSid == "1"',
  "  System::Call 'advapi32::ConvertStringSidToSidW(w \"S-1-0-0\", *p .R6) i .r2'",
  '${Else}',
  `  ${OWN_SID_READ}`,
  '${EndIf}',
].join('\r\n')

/**
 * electron-builder's own step for --delete-app-data, as the pinned template
 * has it (uninstaller.nsh, after customRemoveFiles, before the uninstall
 * entry goes), over the probe's roaming folder instead of the real one. The
 * probe runs it after customUnInstall and CccClearCommandLine, the order of
 * the uninstall section, so a case sees whatever it would remove.
 */
function builderAppDataStep(): string {
  const tpl = readFileSync(join(__dirname, '../../../node_modules/app-builder-lib/templates/nsis/uninstaller.nsh'), 'utf-8').replace(/\r\n/g, '\n')
  const from = tpl.indexOf('  Var /GLOBAL isDeleteAppData')
  const to = tpl.indexOf('  DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"', from)
  if (from < 0 || to < from) throw new Error("electron-builder's --delete-app-data step was not found in uninstaller.nsh")
  const text = tpl.slice(from, to)
    .replace(/\$APPDATA\\/g, '$cccProbeAppData\\')
    .replace(/\$installMode\b/g, '$cccProbeInstallMode')
  // Fail closed: nothing may reach the real roaming folder.
  if (/\$APPDATA\b/.test(text)) throw new Error("the --delete-app-data step would reach the real roaming folder")
  if ((text.match(/RMDir \/r "\$cccProbeAppData\\/g) ?? []).length !== 3) throw new Error('the --delete-app-data step no longer has its three removals')
  if (!text.includes('${GetOptions} $R0 "--delete-app-data" $R1')) throw new Error('the --delete-app-data step no longer reads the flag as pinned')
  return text
}

/**
 * CccRemoveUserDataIfAsked's one "is this run silent?" gate. The probe is
 * silent, so a case says in its ini whether the run it stands for is
 * (`silent=1`), and the gate reads that instead.
 */
const UNINSTALL_SILENT_GATE = '${If} ${Silent}'

/** The name the probe's clean-up finds and ends in place of aicc-helper.exe. */
const PROBE_HELPER_EXE = 'ccc-probe-helper.exe'
/** A child a stand-in starts from its conpty folder, under the name a holder's child has there. */
const PROBE_CHILD_EXE = 'OpenConsole.exe'

function extractUninstallMacros(): string {
  const src = readFileSync(NSH, 'utf-8')
  let text = UNINSTALL_PROBE_MACROS.map((name) => {
    const m = src.match(new RegExp(`^!macro ${name}\\b[\\s\\S]*?^!macroend`, 'm'))
    if (!m) throw new Error(`macro ${name} not found in build/installer.nsh`)
    if (name !== 'CccRunsAsThisUser') return m[0]
    // The same-user proof's own SID, swappable for one no process runs as.
    if (m[0].split(OWN_SID_READ).length !== 2) throw new Error(`expected CccRunsAsThisUser to read its own SID once (${OWN_SID_READ})`)
    return m[0].replace(OWN_SID_READ, () => OWN_SID_SWAP)
  }).join('\n\n')
    .replace(/Software\\(AI Code Conductor|Claude Command Center|Claude Conductor)/g, 'Software\\CccProbe\\$1')
    .replace(/\$PROFILE/g, '$cccProbeProfile')
    // A register or a macro's own parameter (CccUserFolders reads into ${RES}).
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) LOCALAPPDATA/g, 'StrCpy $1 $cccProbeLocalAppData')
    // The pick folders' clean-up reads the temp folder as os.tmpdir() does,
    // TEMP then TMP: two fixture values, so the order shows. NSIS's own $TEMP
    // is not rewritten: one left in the macros stops the probe below.
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) TEMP\b/g, 'StrCpy $1 $cccProbeTemp')
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) TMP\b/g, 'StrCpy $1 $cccProbeTmp')
    // The data removal: Electron's folder in the roaming
    // app data folder, and the Claude Code and Codex folders the environment
    // names, are fixture values too.
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) APPDATA\b/g, 'StrCpy $1 $cccProbeAppData')
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) CLAUDE_CONFIG_DIR\b/g, 'StrCpy $1 $cccProbeClaudeDir')
    .replace(/ReadEnvStr (\$\w+|\$\{\w+\}) CODEX_HOME\b/g, 'StrCpy $1 $cccProbeCodexHome')
    .replace(/aicc-helper\.exe/gi, PROBE_HELPER_EXE)
    .replace(/^(\s*)DetailPrint\b/gm, '$1!insertmacro CccProbeDetail')
  const boxes = text.match(KEPT_BOX_RE)?.length ?? 0
  if (boxes !== 1) throw new Error(`expected the data removal's one message, found ${boxes}`)
  text = text.replace(KEPT_BOX_RE, '$1!insertmacro CccProbeBox $2$3')
  const gates = text.split(UNINSTALL_SILENT_GATE).length - 1
  if (gates !== 1) throw new Error(`expected CccRemoveUserDataIfAsked's ${UNINSTALL_SILENT_GATE} gate once, found ${gates}`)
  text = text.replace(UNINSTALL_SILENT_GATE, () => '${If} $cccProbeSilent == "1"')
  // Fail closed: anything that could still reach the real folders, the real
  // helper or the real keys stops the probe before it is compiled.
  for (const [what, re] of [
    ['the real local app data folder', /LOCALAPPDATA|ReadEnvStr/],
    ['the real roaming app data folder', /APPDATA/],
    ['the real Claude Code or Codex folder', /CLAUDE_CONFIG_DIR|CODEX_HOME/],
    ['the real profile folder', /\$PROFILE/],
    ['the real temp folder', /\$TEMP\b/i],
    ['the real helper', /aicc-helper/i],
    ['a real registry key', /Software\\(?!CccProbe\\)/],
    ['a detail line the probe cannot read', /\bDetailPrint\b/],
    ['a silent test the probe cannot drive', /\$\{Silent\}/],
    ['a message box the probe would wait on', /\bMessageBox\b/],
  ] as const) {
    if (re.test(text)) throw new Error(`the uninstall probe would reach ${what}: ${text.match(re)?.[0]}`)
  }
  if (!text.includes(PROBE_HELPER_EXE)) throw new Error('the uninstall probe has no force-end of the stand-in helper')
  return text
}

function uninstallProbeScript(out: string, cfg: string, log: string): string {
  const readCfg = (v: string, key: string) => `  ReadINIStr ${v} "${cfg}" "probe" "${key}"`
  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccUninstallProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"
!include "FileFunc.nsh"

; The uninstaller pass: customHeader declares only what both passes use.
!define BUILD_UNINSTALLER
; The two folder names electron-builder's own --delete-app-data step uses
; (NsisTarget.js defines, for this app).
!define APP_FILENAME "AI Code Conductor"
!define APP_PACKAGE_NAME "claude-conductor"

Var cccProbeLog
Var cccProbeOtherSid
Var cccProbeInstallMode
Var cccProbeUpdated
Var cccProbeAdmin
Var cccProbeInner
Var cccProbeOuterGone
Var cccProbeOuter
Var cccProbeLocalAppData
Var cccProbeProfile
Var cccProbeTemp
Var cccProbeTmp
Var cccProbeAppData
Var cccProbeClaudeDir
Var cccProbeCodexHome
Var cccProbeSilent
; The Your data page's answer (un.CccDataPage), which a case sets in its ini,
; where the question was settled, and the two folders the page named. The
; copy the user started has its own four: the values below stand in for them
; while a label runs there.
Var cccUnRemove
Var cccUnAsked
Var cccUnData
Var cccUnRes
Var cccProbeOuterAsked
Var cccProbeOuterRemove
Var cccProbeOuterData
Var cccProbeOuterRes
Var cccProbeOuterPid

; electron-builder's update flag (StdUtils) and UAC.nsh's two tests, driven by
; the ini instead of a real update or a real elevation.
!define isUpdated \`$cccProbeUpdated == "1"\`
!define UAC_IsAdmin \`$cccProbeAdmin == "1"\`
!define UAC_IsInnerInstance \`$cccProbeInner == "1"\`
!define UAC_SYNCREGISTERS 0x1

; UAC.nsh runs the label in the uninstaller's first copy, the one the user
; started, and copies the registers there and back (UAC_SYNCREGISTERS), but
; not the stack. Here: the same code, in this process, logged. While it runs,
; a detail line is logged as hidden: that copy has no window, and the Your
; data page's four variables hold that copy's values (outerAsked,
; outerRemove, outerData, outerRes), not this one's. A stack the label leaves
; changed is logged too. With outerGone the first copy is gone and the call
; does nothing. The call customUnInit makes is logged apart, so the
; clean-ups' calls still count alone. That copy's process id comes back as
; the label read it, which here is this process's own, so the same Windows
; user; outerPid stands in for another copy's (0 for none, or one no process
; has, whose user cannot be told). With otherSid, CccRunsAsThisUser takes a
; user no process runs as for this copy's own, so every process, this one
; included, reads as another user's.
!macro UAC_AsUser_Call TYPE NAME FLAGS
  !if "\${TYPE}" != "Label"
    !error "the probe's UAC_AsUser_Call takes a Label"
  !endif
  !if "\${NAME}" == "cccUnAnswerThere"
    FileWrite $cccProbeLog "asuser-answer=1$\\r$\\n"
  !else
    FileWrite $cccProbeLog "asuser=1$\\r$\\n"
  !endif
  \${If} $cccProbeOuterGone != "1"
    Push $cccUnAsked
    Push $cccUnRemove
    Push $cccUnData
    Push $cccUnRes
    StrCpy $cccUnAsked $cccProbeOuterAsked
    StrCpy $cccUnRemove $cccProbeOuterRemove
    StrCpy $cccUnData $cccProbeOuterData
    StrCpy $cccUnRes $cccProbeOuterRes
    Push "ccc-probe-stack"
    StrCpy $cccProbeOuter 1
    Call :\${NAME}
    StrCpy $cccProbeOuter 0
    Exch $0
    \${If} $0 != "ccc-probe-stack"
      FileWrite $cccProbeLog "stack=bad$\\r$\\n"
    \${EndIf}
    Pop $0
    Pop $cccUnRes
    Pop $cccUnData
    Pop $cccUnRemove
    Pop $cccUnAsked
    !if "\${NAME}" == "cccUnAnswerThere"
      \${If} $cccProbeOuterPid != ""
        StrCpy $8 $cccProbeOuterPid
      \${EndIf}
    !endif
  \${EndIf}
!macroend

; The data removal's one message: logged, with a line after it, since its
; text runs over several lines. Nothing is shown, so nothing waits.
!macro CccProbeBox TEXT
  FileWrite $cccProbeLog "box=\${TEXT}$\\r$\\nbox-end=1$\\r$\\n"
!macroend

; Each DetailPrint of the macros under test: logged, then shown.
!macro CccProbeDetail TEXT
  \${If} $cccProbeOuter == "1"
    FileWrite $cccProbeLog "hidden-detail=\${TEXT}$\\r$\\n"
  \${Else}
    FileWrite $cccProbeLog "detail=\${TEXT}$\\r$\\n"
  \${EndIf}
  DetailPrint "\${TEXT}"
!macroend

${extractUninstallMacros()}

!insertmacro customHeader

Page instfiles

Section "probe"
  SetShellVarContext current
${readCfg('$cccProbeLocalAppData', 'localAppData')}
${readCfg('$cccProbeProfile', 'profile')}
${readCfg('$cccProbeTemp', 'temp')}
${readCfg('$cccProbeTmp', 'tmp')}
${readCfg('$cccProbeUpdated', 'updated')}
${readCfg('$cccProbeAdmin', 'admin')}
${readCfg('$cccProbeInner', 'inner')}
${readCfg('$cccProbeOuterGone', 'outerGone')}
${readCfg('$cccProbeAppData', 'appData')}
${readCfg('$cccProbeClaudeDir', 'claudeDir')}
${readCfg('$cccProbeCodexHome', 'codexHome')}
${readCfg('$cccProbeSilent', 'silent')}
${readCfg('$cccUnRemove', 'remove')}
${readCfg('$cccProbeOuterAsked', 'outerAsked')}
${readCfg('$cccProbeOuterRemove', 'outerRemove')}
${readCfg('$cccProbeOuterData', 'outerData')}
${readCfg('$cccProbeOuterRes', 'outerRes')}
${readCfg('$cccProbeOuterPid', 'outerPid')}
${readCfg('$cccProbeOtherSid', 'otherSid')}
  StrCpy $cccProbeInstallMode ""
  StrCpy $cccProbeOuter 0
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
  ; un.onInit's hook, before any page: nothing has been asked in this copy.
  StrCpy $cccUnAsked ""
  !insertmacro customUnInit
  FileWrite $cccProbeLog "asked=$cccUnAsked$\\r$\\nchoice=$cccUnRemove$\\r$\\n"
  !insertmacro customUnInstall
  ; Then, as in the uninstall section: the last step of customRemoveFiles,
  ; and electron-builder's own step for --delete-app-data, over the case's
  ; roaming folder only: with none set it would name a drive's top folder,
  ; so it does not run at all.
  !insertmacro CccClearCommandLine
  \${If} $cccProbeAppData != ""
${builderAppDataStep()}
  \${EndIf}
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
}

/**
 * CccEndListed alone, over a list of one entry, as
 * CccScanProcesses writes it: a stand-in's pid, with the start this probe
 * reads for it (`start=read`); with that start one 100 ns tick later
 * (`other`), as a process Windows has given that pid since the scan would
 * have it; or with none (`none`), a start the scan could not read. This
 * copy's own user is read as CccEndUserHelpers reads it. The probe ends only
 * the pid its ini names, a stand-in the case started.
 */
function endListedProbeScript(out: string, cfg: string, log: string): string {
  const text = liftMacros(['CccEndListed', 'CccProcessStart'])
  for (const [what, re] of [
    ['the real helper', /aicc-helper/i],
    ['a registry key', /Software\\/],
    ['a detail line', /\bDetailPrint\b/],
  ] as const) {
    if (re.test(text)) throw new Error(`the end-listed probe would reach ${what}: ${text.match(re)?.[0]}`)
  }
  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccEndListedProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"

Var cccProbeLog

${text}

Page instfiles

Section "probe"
  ReadINIStr $8 "${cfg}" "probe" "pid"
  ReadINIStr $9 "${cfg}" "probe" "start"
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
  ; This copy's own user: TOKEN_USER in $R0, its SID at $R6.
  System::Alloc 256
  Pop $R0
  System::Alloc 256
  Pop $R5
  StrCpy $R6 0
  System::Call 'kernel32::GetCurrentProcess() p .r0'
  System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p .r1) i .r2'
  \${If} $2 != 0
    System::Call 'advapi32::GetTokenInformation(p r1, i 1, p R0, i 256, *i .r2) i .r2'
    \${If} $2 != 0
      System::Call '*$R0(p .R6)'
    \${EndIf}
    System::Call 'kernel32::CloseHandle(p r1)'
  \${EndIf}
  FileWrite $cccProbeLog "sid=$R6$\\r$\\n"
  !insertmacro CccProcessStart "$8" $R9
  FileWrite $cccProbeLog "start=$R9$\\r$\\n"
  \${If} $9 == "other"
    System::Int64Op $R9 + 1
    Pop $R9
  \${ElseIf} $9 == "none"
    StrCpy $R9 ""
  \${EndIf}
  StrCpy $R1 ",$8:$R9,"
  FileWrite $cccProbeLog "list=$R1$\\r$\\n"
  !insertmacro CccEndListed
  System::Free $R5
  System::Free $R0
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
}

/**
 * Every process the probes below started, by pid: its ChildProcess, or for one
 * known only by a pid read from a file (a stand-in's child, the respawned
 * copy), that pid, its image name and the stop file it ends itself on. The
 * probes end most of these processes themselves, and Windows gives a freed pid
 * to another process within seconds (in CI, a vitest worker running another
 * file: "Worker exited unexpectedly"), so none of them is ever ended by its
 * bare pid (tests/helpers/started-processes.ts). A pid can be ours more than
 * once (one stand-in's, then a later one's), so each pid keeps every record.
 */
type Ours = ({ spawned: SpawnedProcess } | { stoppable: StoppableProcess }) & { ended?: boolean }
const ours = new Map<number, Ours[]>()
function own(pid: number, p: Ours): void {
  ours.set(pid, [...(ours.get(pid) ?? []), p])
}
/**
 * Ends every process of ours that had this pid and is not ended yet: a spawned
 * one through its handle, the others through their stop files. One ended once
 * is left alone after (an earlier describe's, whose folder is gone by now).
 */
async function endOurs(pid: number): Promise<void> {
  for (const p of ours.get(pid) ?? []) {
    if (p.ended) continue
    p.ended = 'spawned' in p ? await endSpawned(p.spawned) : await askToStop(p.stoppable)
  }
}
/**
 * Whether the process of ours with this pid still runs: the latest one with
 * it, as a case asks only about the processes it started itself, and no case
 * starts one after its probe has run. A spawned one through its ChildProcess,
 * one known only by number through its image name, never by the bare pid.
 */
const isAlive = (pid: number) => {
  const list = ours.get(pid)
  if (!list?.length) throw new Error(`process ${pid} is not one this file started`)
  const p = list[list.length - 1]
  return 'spawned' in p ? runs(p.spawned) : runsImage(p.stoppable.pid, p.stoppable.image)
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
async function waitGone(pid: number, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (!isAlive(pid)) return true
    await pause(100)
  }
  return !isAlive(pid)
}
async function waitFor(check: () => boolean, ms = 5000): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (check()) return true
    await pause(100)
  }
  return check()
}

/**
 * How long a stand-in has to start its child and write the child's pid
 * (startStandIn). A loaded windows-11-arm runner once took longer than the
 * 5 seconds waitFor gives: the stand-in and its child are two new copies of
 * node.exe, each read by the runner's virus scanner as it first starts. The
 * wait ends as soon as the pid is written, or as soon as the stand-in has
 * ended, so the bound only counts for a stand-in that never writes it.
 */
const STAND_IN_CHILD_WAIT_MS = 30_000

/**
 * The pid a stand-in (STARTS_CHILD) wrote to `pidFile` once it started its
 * child: read as soon as the file holds a whole number, never part of one.
 * Undefined when the stand-in ended first (its own exit event), or once `ms`
 * has passed with nothing written. The file is looked at every 100 ms.
 */
async function childPidWritten(pidFile: string, standIn: ChildProcess, ms = STAND_IN_CHILD_WAIT_MS): Promise<number | undefined> {
  let ended = standIn.exitCode !== null || standIn.signalCode !== null
  const onExit = (): void => { ended = true }
  standIn.once('exit', onExit)
  const written = (): number | undefined => {
    try {
      const text = readFileSync(pidFile, 'utf-8')
      return /^[1-9][0-9]*$/.test(text) ? Number(text) : undefined
    } catch {
      return undefined
    }
  }
  try {
    const end = Date.now() + ms
    while (!ended && Date.now() < end) {
      const pid = written()
      if (pid !== undefined) return pid
      await pause(100)
    }
    return written()
  } finally {
    standIn.off('exit', onExit)
  }
}

/**
 * The idle script a stand-in runs; with a child exe, a pid file and a stop
 * file, it first starts that child. Detached: Node otherwise puts a child in a
 * job that ends it with its parent (measured on the VM: the no-/T mutant
 * stayed green). Nothing promises that for a holder's OpenConsole.exe, and
 * #317 records a console process outliving a forced end, so the child here has
 * to be able to outlive a stand-in ended alone. The test knows the child only
 * by number, so the child ends itself once its stop file exists (askToStop).
 */
const IDLE = 'setInterval(() => {}, 1000)'
const STARTS_CHILD = [
  "const { spawn } = require('child_process')",
  `const c = spawn(process.argv[1], ['-e', ${JSON.stringify(stopWhen(1))}, process.argv[3]], { detached: true, stdio: 'ignore', windowsHide: true, env: { SystemRoot: process.env.SystemRoot } })`,
  'c.unref()',
  "require('fs').writeFileSync(process.argv[2], String(c.pid))",
  IDLE,
].join('\n')

describe.skipIf(!MAKENSIS)('installer.nsh behavioural probe: uninstall removes the per-user helper folder', () => {
  let uwork = ''
  const uexe = () => join(uwork, 'probe-uninstall.exe')
  const ucfg = () => join(uwork, 'probe-uninstall.ini')
  const ulog = () => join(uwork, 'probe-uninstall.log')
  const started: number[] = []

  beforeAll(() => {
    uwork = mkdtempSync(join(tmpdir(), 'ccc-nsis-unprobe-'))
    regClear()
    const nsi = join(uwork, 'probe-uninstall.nsi')
    writeFileSync(nsi, uninstallProbeScript(uexe(), ucfg(), ulog()))
    try {
      // /WX as electron-builder compiles both passes.
      execFileSync(MAKENSIS as string, ['/V2', '/WX', nsi], { encoding: 'utf-8', stdio: 'pipe' })
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string }
      throw new Error(`makensis failed for the uninstall probe:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
    }
  }, 120_000)

  // Each case's processes are ended once it is over, whatever it did. A case
  // that failed part way left its stand-in running, and the next case's
  // uninstall found it: a running helper it ended, where that case says none
  // ran. One ended already, by the uninstall or by the case, is left alone
  // (endOurs).
  afterEach(async () => {
    for (const pid of started) await endOurs(pid)
  }, 60_000)

  afterAll(async () => {
    for (const pid of started) await endOurs(pid)
    regClear()
    if (uwork) rmSync(uwork, { recursive: true, force: true, maxRetries: 5 })
  }, 60_000)

  /** One uninstall over the tree. `data` and `res` are the folders recorded
   *  under the (sandboxed) brand key; left out, nothing is recorded. `inner`
   *  is the elevated copy of an all-users uninstall, with a user copy behind
   *  it; `outerGone`, that copy did not run the call. `admin` alone is an
   *  uninstall started elevated, with no user copy behind it. `temp` and
   *  `tmp` are the TEMP and TMP the Codex pick folders' clean-up reads (TEMP
   *  first, as os.tmpdir() does); left out, `temp` is an empty folder of its
   *  own inside `profile` and `tmp` is not set. `appData` is the roaming
   *  app data folder, `claudeDir` and `codexHome` what CLAUDE_CONFIG_DIR and
   *  CODEX_HOME name (unset when left out); `silent` says the run stands for
   *  a silent one, `remove` is the Your data page's Remove them, and `args`
   *  is the uninstaller's command line. `legacyData`
   *  records a data folder under a name the app had before as well. The
   *  `outer` values are the user copy's, for customUnInit to fetch: whether
   *  its Your data page was shown (`outerAsked`), its answer
   *  (`outerRemove`), the two folders it named (`outerData`, `outerRes`)
   *  and, left out for this process's own, its process id (`outerPid`).
   *  `otherSid` makes this copy's own Windows user one no process runs as,
   *  so any process reads as another user's. The message the data removal
   *  shows on a run someone sees comes back as `box`, its lines joined with
   *  "\n" (null when none was shown). `rawArgs`, in place of `args`, is
   *  the rest of the command line exactly as written, after the probe's
   *  own quoted path: nothing is quoted or added, so it can end in a space.
   *  Returns the probe's log, the details list of the helper clean-up
   *  (`details`), of the pick folders' (`pickDetails`, after it), of the
   *  caches' (`cacheDetails`, after that) and of the data removal
   *  (`dataDetails`, last), the brand key's two folder values and the legacy
   *  key's data folder as the uninstall left them (`key`), what customUnInit
   *  left (`asked`, `choice`), and how long the uninstall took. A loop that
   *  never ends fails at 30 seconds instead of hanging the suite. */
  function runUninstall(cfg: { localAppData: string; profile: string; temp?: string; tmp?: string; updated?: boolean; admin?: boolean; inner?: boolean; outerGone?: boolean; data?: string; res?: string; appData?: string; claudeDir?: string; codexHome?: string; silent?: boolean; remove?: boolean; args?: string[]; rawArgs?: string; legacyData?: string; outerAsked?: boolean; outerRemove?: boolean; outerData?: string; outerRes?: string; outerPid?: number; otherSid?: boolean }) {
    regClear()
    if (cfg.data !== undefined) regSet('AI Code Conductor', 'DataDirectory', cfg.data)
    if (cfg.res !== undefined) regSet('AI Code Conductor', 'ResourcesDirectory', cfg.res)
    if (cfg.legacyData !== undefined) regSet('Claude Command Center', 'DataDirectory', cfg.legacyData)
    const temp = cfg.temp ?? mkdtempSync(join(cfg.profile, 'Temp-'))
    writeFileSync(ucfg(), [
      '[probe]',
      `localAppData=${cfg.localAppData}`,
      `profile=${cfg.profile}`,
      `temp=${temp}`,
      `tmp=${cfg.tmp ?? ''}`,
      `updated=${cfg.updated ? 1 : 0}`,
      `admin=${cfg.admin ? 1 : 0}`,
      `inner=${cfg.inner ? 1 : 0}`,
      `outerGone=${cfg.outerGone ? 1 : 0}`,
      `appData=${cfg.appData ?? ''}`,
      `claudeDir=${cfg.claudeDir ?? ''}`,
      `codexHome=${cfg.codexHome ?? ''}`,
      `silent=${cfg.silent ? 1 : 0}`,
      `remove=${cfg.remove ? 1 : 0}`,
      `outerAsked=${cfg.outerAsked ? 1 : ''}`,
      `outerRemove=${cfg.outerRemove === undefined ? '' : cfg.outerRemove ? 1 : 0}`,
      `outerData=${cfg.outerData ?? ''}`,
      `outerRes=${cfg.outerRes ?? ''}`,
      `outerPid=${cfg.outerPid ?? ''}`,
      `otherSid=${cfg.otherSid ? 1 : ''}`,
      '',
    ].join('\r\n'))
    rmSync(ulog(), { force: true })
    const t0 = Date.now()
    let key: { data: string | null; res: string | null; legacyData: string | null }
    try {
      if (cfg.rawArgs !== undefined) {
        // Node joins the arguments with spaces and quotes none of them.
        const raw = spawnSync(uexe(), [cfg.rawArgs], { argv0: `"${uexe()}"`, windowsVerbatimArguments: true, encoding: 'utf-8', stdio: 'pipe', timeout: 30_000 })
        if (raw.error) throw raw.error
        if (raw.status !== 0) throw new Error(`the uninstall probe exited with ${raw.status}: ${raw.stdout ?? ''}${raw.stderr ?? ''}`)
      } else {
        execFileSync(uexe(), cfg.args ?? [], { encoding: 'utf-8', stdio: 'pipe', timeout: 30_000 })
      }
    } finally {
      key = {
        data: regGet('AI Code Conductor', 'DataDirectory'),
        res: regGet('AI Code Conductor', 'ResourcesDirectory'),
        legacyData: regGet('Claude Command Center', 'DataDirectory'),
      }
      regClear()
    }
    const ms = Date.now() - t0
    const log = readFileSync(ulog(), 'utf-8')
    expect(log).toContain('done=1')
    // What the user can read: the details list of the copy with a window.
    // Nothing is shown in the windowless first copy, and the stack is as it was.
    expect(log, 'a detail line was shown where nobody sees it').not.toContain('hidden-detail=')
    expect(log, 'the user copy\'s call left the stack changed').not.toContain('stack=bad')
    const all = log.split(/\r?\n/).filter((l) => l.startsWith('detail=')).map((l) => l.slice('detail='.length))
    const isPick = (d: string) => /Codex pick folder/.test(d)
    const isCache = (d: string) => /installer copy|in-app browser|downloaded update/.test(d)
    const pickDetails = all.filter(isPick)
    const cacheDetails = all.filter(isCache)
    let firstOther = all.findIndex((d) => isPick(d) || isCache(d))
    if (firstOther < 0) firstOther = all.length
    let lastCache = -1
    all.forEach((d, i) => { if (isCache(d)) lastCache = i })
    const details = all.slice(0, firstOther)
    const dataDetails = lastCache < 0 ? [] : all.slice(lastCache + 1)
    // The helper clean-up's notes, then the pick folders', then the caches',
    // then the data removal's lines, each all together.
    expect([...details, ...pickDetails, ...cacheDetails, ...dataDetails], all.join('\n')).toEqual(all)
    // What customUnInit left: where this copy found the question settled
    // (3: the user copy's Remove them, refused here), and the answer it uses.
    const val = (k: string) => log.split(/\r?\n/).find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1)
    // The message, if one was shown: at most one per uninstall.
    const boxAt = log.indexOf('box=')
    expect(log.indexOf('box=', boxAt + 1), 'more than one message').toBe(-1)
    const box = boxAt < 0 ? null : log.slice(boxAt + 'box='.length, log.indexOf('\r\nbox-end=1', boxAt)).replace(/\r\n/g, '\n')
    return { log, ms, details, pickDetails, cacheDetails, dataDetails, key: key!, asked: val('asked'), choice: val('choice'), box }
  }

  /**
   * A running stand-in: a copy of this Node under `name`, idling in `folder`.
   * While it runs, its program file cannot be deleted, so that folder goes
   * only once it is ended. With `child`, it first starts a second copy from
   * that path, as a holder starts OpenConsole.exe from its conpty folder, and
   * the child's pid is returned too. Each gets an environment of its own,
   * never this one.
   */
  async function startStandIn(folder: string, name = PROBE_HELPER_EXE, child?: string): Promise<{ pid: number; childPid?: number }> {
    dir(folder)
    const exe = join(folder, name)
    copyFileSync(process.execPath, exe)
    let pidFile: string | undefined
    let stopFile: string | undefined
    if (child) {
      dir(dirname(child))
      copyFileSync(process.execPath, child)
      pidFile = join(uwork, `child-${started.length}.pid`)
      stopFile = join(uwork, `child-${started.length}.stop`)
      rmSync(pidFile, { force: true })
      rmSync(stopFile, { force: true })
    }
    const proc = spawn(exe, child ? ['-e', STARTS_CHILD, child, pidFile!, stopFile!] : ['-e', IDLE], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' },
    })
    proc.unref()
    expect(proc.pid, 'the stand-in started').toBeDefined()
    started.push(proc.pid!)
    own(proc.pid!, { spawned: proc })
    let childPid: number | undefined
    if (pidFile) {
      const written = await childPidWritten(pidFile, proc)
      // None written: a child the stand-in starts after all ends itself at
      // once (its stop file is there), and the stand-in is ended with the
      // case (afterEach), so neither is left for the next case to find.
      if (written === undefined) writeFileSync(stopFile!, '')
      expect(written, 'the stand-in started its child').toBeDefined()
      childPid = written!
      started.push(childPid)
      own(childPid, { stoppable: { pid: childPid, stopFile: stopFile!, image: basename(child!) } })
      expect(isAlive(childPid), 'the child is running before the uninstall').toBe(true)
    } else {
      await pause(500)
    }
    expect(isAlive(proc.pid!), 'the stand-in is running before the uninstall').toBe(true)
    return { pid: proc.pid!, childPid }
  }

  /**
   * The helper folder as the app and the helper leave it (install.ts,
   * manager.ts, helper/src/store.rs), with what is not the app's beside it.
   * The helper's program file has the stand-in's name, as everywhere in the probe.
   */
  function helperTree(name: string) {
    const root = join(uwork, name)
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const lad = join(root, 'Local')
    const parent = join(lad, 'AI Code Conductor')
    const helper = join(parent, 'helper')
    const own = {
      version: join(helper, '0.1.0-abcdef123456'),
      tagged: join(helper, '2.1.3-beta.7-0123456789ab'),
      staging: join(helper, '.new-0123456789ab'),
      store: join(helper, 'store'),
      bindings: join(helper, 'bindings.json'),
      crashMark: join(helper, 'app-running.json'),
    }
    file(join(own.version, PROBE_HELPER_EXE))
    file(join(own.version, 'conpty', 'conpty.dll'))
    file(join(own.version, 'conpty', 'OpenConsole.exe'))
    // A ConPTY copy that stopped half way, inside the version folder.
    file(join(own.version, '.new-89abcdef0123', 'conpty.dll'))
    file(join(own.version, '.new-89abcdef0123', 'OpenConsole.exe'))
    file(join(own.tagged, PROBE_HELPER_EXE))
    file(join(own.staging, PROBE_HELPER_EXE))
    file(join(own.store, 'sess-0001.json'), '{}')
    file(join(own.store, 'sess-0002.json.4242.tmp'), '{}')
    file(join(own.store, '.lock'), '')
    // 2.1.3-beta.38: the tray's told mark (helper/src/tray.rs TOLD).
    file(join(own.store, '.told'), '')
    file(own.bindings, '{"v":1,"bindings":{}}')
    file(own.crashMark, '{}')
    const keep = {
      // a folder the user made, and a development run's copies
      notes: join(helper, 'notes', 'keep.txt'),
      dev: join(helper, 'dev', '0.1.0-abcdef123456', 'aicc-helper.exe'),
      // the default Data folder is this same parent
      sessions: join(parent, 'sessions', 'keep.json'),
    }
    for (const p of Object.values(keep)) file(p)
    return { root, lad, parent, helper, own, keep }
  }

  /** The details list of a clean-up that ended one helper and removed `t`'s own folders. */
  function expectCleanupDetails(details: string[], t: ReturnType<typeof helperTree>) {
    expect(details[0]).toBe(`Session helper folder: ${t.helper}`)
    expect(details.filter((d) => /^Ended the running session helpers of .+\\.+\.$/.test(d)), details.join('\n')).toHaveLength(1)
    for (const n of ['0.1.0-abcdef123456', '2.1.3-beta.7-0123456789ab', '.new-0123456789ab', 'store']) expect(details).toContain(`Removed ${n}`)
    // A folder the user made is still in it.
    expect(details).toContain('Kept the session helper folder, because something in it is still in use or was not made by the app.')
  }

  it('ends the running helpers, then removes the copies, a half-made copy and the records, and nothing else', async () => {
    const t = helperTree('un-main')
    const { pid } = await startStandIn(t.own.version)
    const { log, details } = runUninstall({ localAppData: t.lad, profile: t.root })

    expect(await waitGone(pid), 'the running helper was ended').toBe(true)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.keep)) expect(existsSync(p), `${k} stays`).toBe(true)
    // Not empty, so neither goes.
    expect(existsSync(t.helper)).toBe(true)
    expect(existsSync(t.parent)).toBe(true)
    // A per-user uninstall runs the clean-up itself, and the details list says what it did.
    expect(log).not.toContain('asuser=1')
    expectCleanupDetails(details, t)
  }, 60_000)

  it('started already elevated, with no user copy behind it (Settings, Apps on an all-users install), ends this user\'s helpers and removes the copies in this copy', async () => {
    // electron-builder skips UAC_RunElevated when the uninstaller starts as
    // administrator, so no first copy waits to take UAC_AsUser_Call.
    const t = helperTree('un-admin')
    const { pid } = await startStandIn(t.own.version)
    const { log, details } = runUninstall({ localAppData: t.lad, profile: t.root, admin: true })

    expect(log).not.toContain('asuser=1')
    expect(await waitGone(pid), 'the running helper was ended').toBe(true)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.keep)) expect(existsSync(p), `${k} stays`).toBe(true)
    expectCleanupDetails(details, t)
  }, 60_000)

  it('ends what a running helper started too, so its conpty folder is not left locked', async () => {
    // A holder on the bundled ConPTY starts OpenConsole.exe from the copy's
    // conpty folder. Ending only the holder leaves that child running, its
    // program file locked, and the copy's folder behind for good.
    const t = helperTree('un-child')
    const child = join(t.own.version, 'conpty', PROBE_CHILD_EXE)
    const { pid, childPid } = await startStandIn(t.own.version, PROBE_HELPER_EXE, child)
    runUninstall({ localAppData: t.lad, profile: t.root })

    expect(await waitGone(pid), 'the running helper was ended').toBe(true)
    expect(await waitGone(childPid!), 'what it started was ended').toBe(true)
    expect(existsSync(t.own.version), 'its copy is removed').toBe(false)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
    // The time its stand-in may take to start its child, on top of the rest.
  }, 60_000 + STAND_IN_CHILD_WAIT_MS)

  it('leaves a folder another program holds open, and still finishes, after about 3 seconds of tries', async () => {
    // A program that is not a holder's, running from a file the clean-up
    // deletes by name: that file cannot go, so its copy stays, the others
    // go, and the tries are bounded.
    const t = helperTree('un-locked')
    const { pid } = await startStandIn(join(t.own.tagged, 'conpty'), 'OpenConsole.exe')
    const { ms, details } = runUninstall({ localAppData: t.lad, profile: t.root })

    expect(isAlive(pid), 'the other program was not ended').toBe(true)
    expect(existsSync(join(t.own.tagged, 'conpty', 'OpenConsole.exe')), 'the file in use stays').toBe(true)
    for (const [k, p] of Object.entries(t.own).filter(([name]) => name !== 'tagged')) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.keep)) expect(existsSync(p), `${k} stays`).toBe(true)
    expect(ms, 'it tried again for a while').toBeGreaterThanOrEqual(2500)
    expect(ms, 'and then stopped').toBeLessThan(20_000)
    expect(details).toContain('Kept 2.1.3-beta.7-0123456789ab, because a file in it is still in use or was not made by the app.')
    // No holder ran, and the other program is not one.
    expect(details.some((d) => /^No session helper of .+ was running\.$/.test(d)), details.join('\n')).toBe(true)
    await endOurs(pid)
  }, 60_000)

  it('leaves every name that only looks like one of the helper folder\'s own', () => {
    const t = helperTree('un-lookalike')
    // Names are case-blind on Windows, so the upper-case ones must not match
    // one of the app's own folders above in any case: they would be that folder.
    const lookalikes = [
      '0.4.0-ABCDEF123456', // hex in upper case
      '0.1.0-abcdef12345', // 11 hex digits
      '0.1.0-abcdef1234567', // 13
      '0.1-abcdef123456', // two numbers
      '0.1.0.1-abcdef123456', // four
      '0..1.0-abcdef123456', // an empty number
      'v0.1.0-abcdef123456', // a letter in front
      '0.1.0--abcdef123456', // an empty tag
      '0.1.0-be_ta-abcdef123456', // a character a tag cannot have
      '.new-ABCDEF012345',
      '.new-0123456789a',
      'store.old',
      'stores',
    ]
    for (const n of lookalikes) file(join(t.helper, n, 'keep.txt'))
    // A FILE with a version folder's name is not a version folder, and only
    // the app's two files go by name.
    const files = ['0.3.0-abcdef123456', 'bindings.json.bak', 'notes.json']
    for (const n of files) file(join(t.helper, n))

    runUninstall({ localAppData: t.lad, profile: t.root })

    for (const n of lookalikes) expect(existsSync(join(t.helper, n, 'keep.txt')), n).toBe(true)
    for (const n of files) expect(existsSync(join(t.helper, n)), n).toBe(true)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
  }, 60_000)

  /** Only the app's own things in the helper folder, and nothing else in its parent. */
  function bareTree(name: string) {
    const root = join(uwork, name)
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const lad = join(root, 'Local')
    const parent = join(lad, 'AI Code Conductor')
    const helper = join(parent, 'helper')
    file(join(helper, '0.1.0-abcdef123456', PROBE_HELPER_EXE))
    file(join(helper, 'store', 'x.json'), '{}')
    file(join(helper, 'bindings.json'), '{}')
    file(join(helper, 'app-running.json'), '{}')
    file(join(lad, 'Other App', 'keep.txt'))
    return { root, lad, parent, helper }
  }

  it('removes the helper folder and its parent once nothing else is in them', () => {
    const t = bareTree('un-empty')
    // The user's folders are elsewhere.
    const { details } = runUninstall({ localAppData: t.lad, profile: t.root, data: join(t.root, 'My Data'), res: join(t.root, 'My Resources') })

    expect(existsSync(t.parent)).toBe(false)
    // The local app data folder itself, and every other app's folder, stay.
    expect(existsSync(join(t.lad, 'Other App', 'keep.txt'))).toBe(true)
    expect(details.slice(-2)).toEqual(['Removed the session helper folder.', `Removed the empty folder ${t.parent}`])
  }, 60_000)

  it('with only the data folder recorded, elsewhere, takes the resources folder inside it, as the app does, and removes the empty parent', () => {
    // src/main/data-paths.ts: no resources folder recorded is <data>\resources.
    // Recorded with a trailing slash, so the join has to use the plain spelling.
    const t = bareTree('un-data-only')
    const data = join(t.root, 'My Data')
    file(join(data, 'resources', 'CONFIG', 'settings.json'), '{}')
    runUninstall({ localAppData: t.lad, profile: t.root, data: `${data}\\` })

    expect(existsSync(t.parent), 'nothing of the user\'s is in it, so it goes').toBe(false)
    expect(existsSync(join(data, 'resources', 'CONFIG', 'settings.json'))).toBe(true)
  }, 60_000)

  it('keeps the parent, even empty, when nothing is recorded: the app then uses it as the data folder', () => {
    const t = bareTree('un-default-data')
    runUninstall({ localAppData: t.lad, profile: t.root })

    expect(existsSync(t.helper)).toBe(false)
    expect(existsSync(t.parent)).toBe(true)
  }, 60_000)

  it('never removes the user\'s data or resources folder, or a folder of the helper\'s that holds one', () => {
    // An older install can have recorded any path. Recorded in another spelling (forward
    // slashes, a trailing separator), so only the canonical compare matches.
    const a = helperTree('un-user-folder-inside')
    const data = join(a.own.store, 'My Data')
    const res = join(a.own.version, 'My Resources')
    file(join(data, 'sessions', 'keep.json'))
    file(join(res, 'CONFIG', 'settings.json'), '{}')
    runUninstall({ localAppData: a.lad, profile: a.root, data: `${data.replace(/\\/g, '/')}/`, res })

    expect(existsSync(join(data, 'sessions', 'keep.json')), 'the data folder').toBe(true)
    expect(existsSync(join(res, 'CONFIG', 'settings.json')), 'the resources folder').toBe(true)
    expect(existsSync(a.own.tagged)).toBe(false)
    expect(existsSync(a.own.staging)).toBe(false)

    // The helper folder itself recorded as the data folder: what is the
    // app's in it goes, and the folder stays, even once it is empty.
    const b = bareTree('un-user-folder-is-helper')
    runUninstall({ localAppData: b.lad, profile: b.root, data: `${b.helper}\\`, res: join(b.root, 'My Resources') })

    expect(existsSync(join(b.helper, 'store'))).toBe(false)
    expect(existsSync(join(b.helper, 'bindings.json'))).toBe(false)
    expect(existsSync(b.helper), 'the data folder stays').toBe(true)
  }, 60_000)

  for (const [label, flags] of [
    ['on an update', { updated: true }],
    ['on an update started as administrator', { updated: true, admin: true }],
    ['on an update, even in the elevated copy', { updated: true, admin: true, inner: true }],
  ] as const) {
    it(`keeps the whole tree, and running helpers, ${label}`, async () => {
      const t = helperTree(`un-keep-${Object.keys(flags).join('-')}`)
      const { pid } = await startStandIn(t.own.version)
      const { log, details } = runUninstall({ localAppData: t.lad, profile: t.root, ...flags })

      expect(isAlive(pid), 'the running helper was not ended').toBe(true)
      for (const [k, p] of Object.entries({ ...t.own, ...t.keep })) expect(existsSync(p), `${k} stays`).toBe(true)
      expect(log).not.toContain('asuser=1')
      expect(details).toEqual([])
      await endOurs(pid)
    }, 60_000)
  }

  it('in the elevated copy of an all-users uninstall, runs the clean-up as the user who started it, and shows what it did', async () => {
    // electron-builder's uninstaller starts itself again as administrator and
    // the user's first copy waits; the clean-up runs there. That copy has no
    // window, so its notes come back in a register and show here.
    const t = helperTree('un-elevated')
    const { pid } = await startStandIn(t.own.version)
    const { log, details } = runUninstall({ localAppData: t.lad, profile: t.root, admin: true, inner: true })

    expect(log).toContain('asuser=1')
    expect(await waitGone(pid), 'the running helper was ended').toBe(true)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.keep)) expect(existsSync(p), `${k} stays`).toBe(true)
    expectCleanupDetails(details, t)
  }, 60_000)

  it('runs the clean-up in the elevated copy when the user copy did not', async () => {
    const t = helperTree('un-elevated-outer-gone')
    const { pid } = await startStandIn(t.own.version)
    const { log, details } = runUninstall({ localAppData: t.lad, profile: t.root, admin: true, inner: true, outerGone: true })

    expect(log).toContain('asuser=1')
    expect(await waitGone(pid), 'the running helper was ended').toBe(true)
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
    expectCleanupDetails(details, t)
  }, 60_000)

  it('never enters a link inside a helper copy or the store, and leaves what it points at', () => {
    // An elevated clean-up must not follow a link anywhere in the folder: in
    // a copy's conpty folder, a half-made ConPTY copy, or the store. Each
    // link points at files with the very names the clean-up deletes.
    const t = helperTree('un-link-inside')
    const outside = join(t.root, 'outside')
    const targets = ['conpty', 'newcopy', 'store']
    for (const n of targets) {
      for (const f of ['conpty.dll', 'OpenConsole.exe', PROBE_HELPER_EXE, 'sess-0009.json', '.lock']) file(join(outside, n, f))
    }
    rmSync(join(t.own.version, 'conpty'), { recursive: true, force: true })
    junction(join(t.own.version, 'conpty'), join(outside, 'conpty'))
    junction(join(t.own.tagged, '.new-89abcdef0123'), join(outside, 'newcopy'))
    junction(join(t.own.store, 'sub'), join(outside, 'store'))

    const { details } = runUninstall({ localAppData: t.lad, profile: t.root })

    for (const n of targets) {
      for (const f of ['conpty.dll', 'OpenConsole.exe', PROBE_HELPER_EXE, 'sess-0009.json', '.lock']) expect(existsSync(join(outside, n, f)), `${n}\\${f}`).toBe(true)
    }
    // Each folder with a link in it stays, with the link; what the app made around it goes.
    for (const k of ['version', 'tagged', 'store'] as const) expect(existsSync(t.own[k]), k).toBe(true)
    expect(existsSync(join(t.own.version, PROBE_HELPER_EXE))).toBe(false)
    expect(existsSync(join(t.own.version, '.new-89abcdef0123'))).toBe(false)
    expect(existsSync(join(t.own.store, 'sess-0001.json'))).toBe(false)
    expect(existsSync(t.own.staging)).toBe(false)
    for (const n of ['0.1.0-abcdef123456', '2.1.3-beta.7-0123456789ab', 'store']) expect(details).toContain(`Kept ${n}, because a file in it is still in use or was not made by the app.`)
  }, 60_000)

  it('keeps a file the app did not make, and the folders above it, and says so', () => {
    const t = helperTree('un-unknown')
    const unknown = [
      join(t.own.version, 'notes.txt'),
      join(t.own.version, 'conpty', 'notes.txt'),
      join(t.own.store, 'notes.txt'),
      join(t.own.store, 'sub', 'sess-0003.json'),
      // The helper's only temporary name is <session>.json.<digits>.tmp
      // (helper/src/store.rs, is_tmp_name), so these are not the app's.
      // Windows matches a wildcard against the short 8.3 name too, so a
      // "*.tmp" in the store also takes the last three (short names such as
      // NOTES~1.TMP), but only on a volume that makes short names: only
      // there do they fail against it. notes.tmp fails against it everywhere.
      join(t.own.store, 'notes.tmp'),
      join(t.own.store, 'notes.tmpx'),
      join(t.own.store, 'x.tmp1'),
      join(t.own.store, 'a.tmp_old'),
    ]
    for (const p of unknown) file(p)

    const { details } = runUninstall({ localAppData: t.lad, profile: t.root })

    for (const p of unknown) expect(existsSync(p), p).toBe(true)
    // What the app made goes, around them.
    for (const p of [join(t.own.version, PROBE_HELPER_EXE), join(t.own.version, 'conpty', 'OpenConsole.exe'), join(t.own.version, '.new-89abcdef0123'), join(t.own.store, 'sess-0001.json'), join(t.own.store, 'sess-0002.json.4242.tmp'), join(t.own.store, '.lock'), join(t.own.store, '.told')]) {
      expect(existsSync(p), p).toBe(false)
    }
    expect(existsSync(t.own.tagged)).toBe(false)
    expect(existsSync(t.own.staging)).toBe(false)
    for (const n of ['0.1.0-abcdef123456', 'store']) expect(details).toContain(`Kept ${n}, because a file in it is still in use or was not made by the app.`)
    expect(details).toContain('Kept the session helper folder, because something in it is still in use or was not made by the app.')
  }, 60_000)

  it('says why it kept the helper folder when the only thing left is a copy still in use', async () => {
    // Nothing of the user's in it: only a copy another program holds open
    // keeps the folder, so the note must not say the user put something there.
    const t = bareTree('un-locked-only')
    const version = join(t.helper, '0.1.0-abcdef123456')
    const { pid } = await startStandIn(join(version, 'conpty'), 'OpenConsole.exe')
    const { details } = runUninstall({ localAppData: t.lad, profile: t.root, data: join(t.root, 'My Data'), res: join(t.root, 'My Resources') })

    expect(isAlive(pid), 'the other program was not ended').toBe(true)
    expect(existsSync(join(version, 'conpty', 'OpenConsole.exe')), 'the file in use stays').toBe(true)
    // Everything else the app made is gone, so the copy in use is the only reason.
    expect(existsSync(join(version, PROBE_HELPER_EXE))).toBe(false)
    expect(readdirSync(t.helper)).toEqual(['0.1.0-abcdef123456'])
    expect(readdirSync(version)).toEqual(['conpty'])
    expect(readdirSync(join(version, 'conpty'))).toEqual(['OpenConsole.exe'])
    expect(details).toContain('Kept 0.1.0-abcdef123456, because a file in it is still in use or was not made by the app.')
    expect(details).toContain('Kept the session helper folder, because something in it is still in use or was not made by the app.')
    expect(details.some((d) => /did not make is still in it/.test(d)), details.join('\n')).toBe(false)
    expect(existsSync(t.parent), 'the helper folder is still in it').toBe(true)
    await endOurs(pid)
  }, 60_000)

  it('never follows a version folder that is a link', () => {
    const t = helperTree('un-link-version')
    const outside = join(t.root, 'outside')
    file(join(outside, 'keep.txt'))
    junction(join(t.helper, '0.2.0-abcdef123456'), outside)

    runUninstall({ localAppData: t.lad, profile: t.root })

    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
    // The real copies still go.
    for (const [k, p] of Object.entries(t.own)) expect(existsSync(p), `${k} is removed`).toBe(false)
  }, 60_000)

  for (const which of ['parent', 'helper'] as const) {
    it(`leaves everything alone when the ${which} folder is a link`, () => {
      const root = join(uwork, `un-link-${which}`)
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
      const lad = join(root, 'Local')
      const target = join(root, 'moved')
      // The folders behind the link, and the link itself.
      const behind = which === 'parent' ? join(target, 'helper') : target
      file(join(behind, '0.1.0-abcdef123456', 'aicc-helper.exe'))
      file(join(behind, 'store', 'x.json'), '{}')
      const link = which === 'parent' ? join(lad, 'AI Code Conductor') : join(lad, 'AI Code Conductor', 'helper')
      dir(dirname(link))
      junction(link, target)

      const { details } = runUninstall({ localAppData: lad, profile: root })

      expect(existsSync(link), 'the link stays').toBe(true)
      expect(existsSync(join(behind, '0.1.0-abcdef123456', 'aicc-helper.exe'))).toBe(true)
      expect(existsSync(join(behind, 'store', 'x.json'))).toBe(true)
      expect(details).toEqual([`Left the session helper folder as it is, because it or its parent is a link: ${join(lad, 'AI Code Conductor', 'helper')}`])
    }, 60_000)
  }

  // ----------------------------- the Codex pick folders

  /**
   * A temp folder as Codex tabs started through the resume list leave it when
   * they end without their own end (spawn.ts makes ccc-codex-pick-<random>,
   * with pick.json and the list's pick.json.<16 hex>.tmp staging files), with
   * what only looks like one beside them. `gone` are the app's own, which an
   * uninstall removes; `stays` holds one path in each folder or file that is
   * not, which stays, with everything in its folder. The temp folder is the
   * user's own: inside `profile`, as Windows puts it, unless `at` says where.
   */
  function pickTemp(profile: string, at = join(profile, 'Local', 'Temp')) {
    const temp = at
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
    dir(temp)
    const gone = {
      empty: join(temp, 'ccc-codex-pick-Ab12Cd'),
      picked: join(temp, 'ccc-codex-pick-Ef34Gh'),
      staged: join(temp, 'ccc-codex-pick-Ij56Kl'),
    }
    dir(gone.empty)
    file(join(gone.picked, 'pick.json'), '{"decided":{"fresh":1}}')
    file(join(gone.staged, 'pick.json'), '{}')
    file(join(gone.staged, 'pick.json.0123456789abcdef.tmp'), '{}')
    file(join(gone.staged, 'pick.json.fedcba9876543210.tmp'), '{}')
    const folder = (n: string) => join(temp, n)
    const stays = {
      // something else beside the pick file
      other: join(folder('ccc-codex-pick-other'), 'notes.txt'),
      // a folder inside, even one holding only a pick file
      sub: join(folder('ccc-codex-pick-sub'), 'sub', 'pick.json'),
      // a folder named like the pick file
      dirNamedPick: join(folder('ccc-codex-pick-dirpick'), 'pick.json', 'keep.txt'),
      // staging names the list never writes: hex in upper case, 15 digits, 17
      upperHex: join(folder('ccc-codex-pick-upperhex'), 'pick.json.0123456789ABCDEF.tmp'),
      shortHex: join(folder('ccc-codex-pick-shorthex'), 'pick.json.0123456789abcde.tmp'),
      longHex: join(folder('ccc-codex-pick-longhex'), 'pick.json.0123456789abcdef0.tmp'),
      // the pick file's name in another case
      upperName: join(folder('ccc-codex-pick-uppername'), 'PICK.JSON'),
    }
    file(join(folder('ccc-codex-pick-other'), 'pick.json'), '{}')
    for (const p of Object.values(stays)) file(p)
    // Not a pick folder at all: the prefix in another case, another prefix, a file.
    const ignored = {
      upperPrefix: join(temp, 'CCC-CODEX-PICK-Mn78Op', 'pick.json'),
      hookFolder: join(temp, 'ccc-codex-hook-Qr90St', 'pick.json'),
      fileNamedLikeOne: join(temp, 'ccc-codex-pick-file'),
    }
    for (const p of Object.values(ignored)) file(p)
    return { temp, gone, stays, ignored, folder }
  }

  /** The folder of each path `stays` names in `t`, as a pick folder's note names it. */
  const stayFolders = (t: ReturnType<typeof pickTemp>) =>
    [...new Set(Object.values(t.stays).map((p) => p.slice(0, t.temp.length + 1) + p.slice(t.temp.length + 1).split('\\')[0]))]

  it('removes the Codex pick folders that hold nothing but the resume list\'s own files, and leaves every other folder whole', () => {
    const h = bareTree('un-pick-main')
    const t = pickTemp(h.root)
    const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    for (const [k, p] of Object.entries(t.gone)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.stays)) expect(existsSync(p), `${k} stays`).toBe(true)
    for (const [k, p] of Object.entries(t.ignored)) expect(existsSync(p), `${k} stays`).toBe(true)
    // Nothing in a folder that stays is taken, the pick file beside notes.txt included.
    expect(existsSync(join(t.folder('ccc-codex-pick-other'), 'pick.json'))).toBe(true)
    expect(existsSync(t.temp), 'the temp folder itself stays').toBe(true)
    expect([...pickDetails].sort()).toEqual([
      ...Object.values(t.gone).map((p) => `Removed the Codex pick folder ${p}`),
      ...stayFolders(t).map((f) => `Kept the Codex pick folder ${f}, because it holds something the app did not put there.`),
    ].sort())
  }, 60_000)

  it('never follows a pick folder that is a link, or a link inside one, and leaves what each points at', () => {
    const h = bareTree('un-pick-link')
    const t = pickTemp(h.root)
    const outside = join(uwork, 'un-pick-link-outside')
    rmSync(outside, { recursive: true, force: true, maxRetries: 5 })
    // Each target holds files with the very names the clean-up deletes.
    for (const n of ['a', 'b']) {
      file(join(outside, n, 'pick.json'), '{}')
      file(join(outside, n, 'pick.json.0123456789abcdef.tmp'), '{}')
    }
    const linked = join(t.temp, 'ccc-codex-pick-link')
    junction(linked, join(outside, 'a'))
    const holder = join(t.temp, 'ccc-codex-pick-holder')
    dir(holder)
    junction(join(holder, 'pick.json'), join(outside, 'b'))

    const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    for (const n of ['a', 'b']) {
      for (const f of ['pick.json', 'pick.json.0123456789abcdef.tmp']) expect(existsSync(join(outside, n, f)), `${n}\\${f}`).toBe(true)
    }
    expect(existsSync(linked), 'the link stays').toBe(true)
    expect(existsSync(join(holder, 'pick.json')), 'the link inside stays').toBe(true)
    expect(pickDetails).toContain(`Left the Codex pick folder ${linked} as it is, because it is a link.`)
    expect(pickDetails).toContain(`Kept the Codex pick folder ${holder}, because it holds something the app did not put there.`)
    // The real ones still go.
    for (const [k, p] of Object.entries(t.gone)) expect(existsSync(p), `${k} is removed`).toBe(false)
  }, 60_000)

  for (const [label, flags] of [
    ['on an update', { updated: true }],
    ['on an update, even in the elevated copy', { updated: true, admin: true, inner: true }],
  ] as const) {
    it(`keeps every Codex pick folder ${label}: the sessions the helper holds keep running, with theirs`, () => {
      const h = bareTree(`un-pick-keep-${Object.keys(flags).join('-')}`)
      const t = pickTemp(h.root)
      const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, ...flags })

      for (const [k, p] of Object.entries({ ...t.gone, ...t.stays })) expect(existsSync(p), `${k} stays`).toBe(true)
      expect(pickDetails).toEqual([])
    }, 60_000)
  }

  it('in the elevated copy of an all-users uninstall, removes them in the copy the user started, and shows what it did', () => {
    const h = bareTree('un-pick-elevated')
    const t = pickTemp(h.root)
    const { log, pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, admin: true, inner: true, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    // Once for the helper clean-up, once for this one, once for the caches,
    // and none ran again here.
    expect(log.match(/asuser=1/g)).toHaveLength(3)
    for (const [k, p] of Object.entries(t.gone)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.stays)) expect(existsSync(p), `${k} stays`).toBe(true)
    expect(pickDetails.filter((d) => d.startsWith('Removed '))).toHaveLength(Object.keys(t.gone).length)
  }, 60_000)

  it('leaves a temp folder outside the user\'s own folder alone: a shared one, such as the one the system account gets', () => {
    // Windows' own temp folder is where an uninstall run as the system account
    // looks, and any user can make folders there.
    const h = bareTree('un-pick-shared')
    const shared = join(uwork, 'un-pick-shared-temp')
    const t = pickTemp(h.root, shared)
    const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    for (const [k, p] of Object.entries({ ...t.gone, ...t.stays })) expect(existsSync(p), `${k} stays`).toBe(true)
    expect(pickDetails).toEqual([`Left the Codex pick folders in ${shared} as they are, because that temp folder is not inside your user folder.`])
    // The user folder in another spelling still holds its own temp folder.
    const own = pickTemp(h.root)
    const again = runUninstall({ localAppData: h.lad, profile: `${h.root.replace(/\\/g, '/')}/`, temp: own.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })
    for (const [k, p] of Object.entries(own.gone)) expect(existsSync(p), `${k} is removed`).toBe(false)
    expect(again.pickDetails.filter((d) => d.startsWith('Removed '))).toHaveLength(Object.keys(own.gone).length)
  }, 60_000)

  it('says when there was none to remove, and removes nothing without a whole path for the temp folder', () => {
    const h = bareTree('un-pick-none')
    const empty = join(h.root, 'Local', 'Temp')
    file(join(empty, 'other-app', 'keep.txt'))
    expect(runUninstall({ localAppData: h.lad, profile: h.root, temp: empty }).pickDetails).toEqual([`No Codex pick folders to remove in the temp folder: ${empty}`])
    expect(existsSync(join(empty, 'other-app', 'keep.txt'))).toBe(true)

    for (const temp of ['', 'relative-temp']) {
      const b = bareTree('un-pick-no-temp')
      expect(runUninstall({ localAppData: b.lad, profile: b.root, temp }).pickDetails, JSON.stringify(temp)).toEqual(['No temp folder is set as a whole path, so there are no Codex pick folders to remove.'])
    }
  }, 60_000)

  it('reads TEMP before TMP, as the app\'s os.tmpdir() does, and TMP only when TEMP is not set', () => {
    // NSIS's own temp folder reads TMP first. A user can set the two apart
    // (TMP on a RAM disk, say, and TEMP left in the user folder), and the
    // app made its folders in TEMP's.
    const h = bareTree('un-pick-tmp')
    const t = pickTemp(h.root)
    const other = pickTemp(h.root, join(h.root, 'Local', 'Tmp'))
    const both = runUninstall({ localAppData: h.lad, profile: h.root, temp: t.temp, tmp: other.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    for (const [k, p] of Object.entries(t.gone)) expect(existsSync(p), `TEMP's ${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries({ ...other.gone, ...other.stays })) expect(existsSync(p), `TMP's ${k} stays`).toBe(true)
    expect(both.pickDetails.filter((d) => d.includes(other.temp)), both.pickDetails.join('\n')).toEqual([])

    // With TEMP not set, TMP is the one.
    const only = runUninstall({ localAppData: h.lad, profile: h.root, temp: '', tmp: other.temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })
    for (const [k, p] of Object.entries(other.gone)) expect(existsSync(p), `TMP's ${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(other.stays)) expect(existsSync(p), `TMP's ${k} stays`).toBe(true)
    expect(only.pickDetails.filter((d) => d.startsWith('Removed ')).sort()).toEqual(Object.values(other.gone).map((p) => `Removed the Codex pick folder ${p}`).sort())
  }, 60_000)

  it('reads a temp folder set with a trailing backslash as the app does, without it: in the folders it removes and in every note', () => {
    // os.tmpdir() drops one trailing backslash (never the one after a drive
    // letter), so the app made its folders under the path without it.
    const h = bareTree('un-pick-slash')
    const t = pickTemp(h.root)
    const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp: `${t.temp}\\`, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })

    for (const [k, p] of Object.entries(t.gone)) expect(existsSync(p), `${k} is removed`).toBe(false)
    for (const [k, p] of Object.entries(t.stays)) expect(existsSync(p), `${k} stays`).toBe(true)
    expect([...pickDetails].sort()).toEqual([
      ...Object.values(t.gone).map((p) => `Removed the Codex pick folder ${p}`),
      ...stayFolders(t).map((f) => `Kept the Codex pick folder ${f}, because it holds something the app did not put there.`),
    ].sort())

    // With none there, the note names it without the backslash too.
    const empty = join(h.root, 'Local', 'Empty')
    dir(empty)
    expect(runUninstall({ localAppData: h.lad, profile: h.root, temp: `${empty}\\` }).pickDetails).toEqual([`No Codex pick folders to remove in the temp folder: ${empty}`])
  }, 60_000)

  // --------------- the caches, and the user's data when asked

  /** The registry key's two details lines: removed, or kept because a folder was. */
  const KEYS_GONE = `Removed ${PRODUCT_NAME}'s settings from the registry.`
  const KEYS_KEPT = `Kept ${PRODUCT_NAME}'s settings in the registry, because a data or resources folder was left as it is, so a reinstall finds it again.`
  /** The first line of the one message a run someone sees gets when anything was kept. */
  const KEPT_BOX = 'Some of your data was kept because it could not be removed safely:'

  /**
   * A user's folders as the app leaves them: the data folder at its default,
   * the resources folder inside it, with what the app makes in each; a
   * profile home with a junction into the user's own .claude folder and a
   * file hard-linked from it; an app-named folder that is itself a junction,
   * and a junction deep inside an app-named tree; Electron's folder; the
   * caches (Setup's installer copy, the in-app browser's two profiles with a
   * junction inside one, a staged update); and things the app did not make
   * beside all of them. `canary` is what every junction leads to: it must
   * survive whatever runs. With `own`, the user has put a file of their own
   * in the data and resources folders too.
   */
  function appTree(name: string, own = false) {
    const root = join(uwork, name)
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    const lad = join(profile, 'AppData', 'Local')
    const roaming = join(profile, 'AppData', 'Roaming')
    const temp = join(lad, 'Temp')
    const data = join(lad, 'AI Code Conductor')
    const res = join(data, 'resources')
    const claude = join(profile, '.claude')
    const canary = join(root, 'elsewhere')
    const userClaude = { conversation: join(claude, 'projects', 'p1', 'conversation.jsonl'), settings: join(claude, 'settings.json') }
    file(userClaude.conversation, 'keep')
    file(userClaude.settings, '{"keep":true}')
    const canaryFiles = [join(canary, 'keep.txt'), join(canary, 'installer.exe'), join(canary, 'settings.json')]
    for (const p of canaryFiles) file(p, 'keep')
    const dataApp = {
      sessions: join(data, 'sessions', 'tabs.json'),
      logs: join(data, 'logs', 'app.log'),
      debug: join(data, 'debug', 'debug.log'),
      config: join(data, 'config', 'x.json'),
      transcripts: join(data, 'transcripts.db'),
      wal: join(data, 'transcripts.db-wal'),
      tokenomics: join(data, 'tokenomics.db'),
      tokenomicsWal: join(data, 'tokenomics.db-wal'),
      gaps: join(data, 'logging-gaps.json'),
      staged: join(data, 'logging-gaps.json.0f8fad5b-d9cb-469f-a165-70867728950e.tmp'),
      keptAside: join(data, 'codex-user-skills.json.damaged.1'),
      web: join(data, 'account-web', 'Partitions', 'acct', 'Cookies'),
      hooks: join(data, 'codex-hooks', 'h1', 'hook.cmd'),
      machineCopies: join(data, 'machine-conversations', 'm1', 'c1.jsonl'),
      setupNote: join(data, '.first-run-move-pending.json'),
      otherUpdate: join(data, 'updates', 'mine', 'notes.txt'),
    }
    for (const p of Object.values(dataApp)) file(p)
    const home = join(res, 'account-profiles', 'profile-abc123-def456', '.claude')
    const resApp = {
      config: join(res, 'CONFIG', 'settings.json'),
      scripts: join(res, 'scripts', 'resume-picker.js'),
      lib: join(res, 'scripts', 'lib', 'helper.js'),
      screenshots: join(res, 'screenshots', 'shot.png'),
      skills: join(res, 'skills', 'mine', 'SKILL.md'),
      backups: join(res, 'claude-config-backups', 'initial', 'settings.json'),
      askMod: join(res, 'ask-mod', 'mod', 'register.mjs'),
      canvasNoVision: join(res, 'canvas-plugin-no-vision', 'skills', 'agent-canvas', 'SKILL.md'),
      credentials: join(home, '.credentials.json'),
    }
    for (const p of Object.values(resApp)) file(p)
    junction(join(home, 'projects'), join(claude, 'projects'))
    linkSync(userClaude.settings, join(home, 'settings.json'))
    junction(join(res, 'account-homes'), canary)
    junction(join(res, 'CONFIG', 'linked'), canary)
    const electron = join(roaming, 'claude-conductor')
    file(join(electron, 'Partitions', 'acct', 'Cookies'))
    const caches = {
      updaterCopy: join(lad, 'claude-conductor-updater'),
      chrome: join(temp, 'chrome-debug-9222'),
      edge: join(temp, 'edge-debug-9222'),
      update: join(data, 'updates', 'ccc-upd-a1B2c3'),
    }
    file(join(caches.updaterCopy, 'installer.exe'), 'copy')
    file(join(caches.chrome, 'Default', 'Preferences'))
    junction(join(caches.chrome, 'Default', 'linked'), canary)
    file(join(caches.edge, 'Default', 'Preferences'))
    file(join(caches.update, 'AI-Code-Conductor-2.1.3.exe'), 'installer')
    const others = {
      otherTemp: join(temp, 'chrome-debug-9223', 'keep.txt'),
      otherLad: join(lad, 'Other App', 'keep.txt'),
      otherRoaming: join(roaming, 'Other App', 'keep.txt'),
      // A folder of the app's name in the roaming folder, which the app never
      // makes (its data folder is in the local one), so nothing in it is the
      // app's: electron-builder's own --delete-app-data step names it.
      brandRoaming: join(roaming, 'AI Code Conductor', 'keep.txt'),
      // Not the app's prefix, by case.
      upperUpdate: join(data, 'updates', 'CCC-UPD-Xy', 'keep.txt'),
      ...(own ? { dataNote: join(data, 'my-notes.txt'), resNote: join(res, 'my-stuff', 'keep.txt') } : {}),
    }
    for (const p of Object.values(others)) file(p)
    junction(join(roaming, 'AI Code Conductor', 'linked'), canary)
    return { root, profile, lad, roaming, temp, data, res, claude, userClaude, canary, canaryFiles, dataApp, resApp, home, electron, caches, others }
  }
  type AppTree = ReturnType<typeof appTree>

  /** The run's folders, recorded as the installer records them. */
  const runOn = (t: AppTree, more: Partial<Parameters<typeof runUninstall>[0]> = {}) =>
    runUninstall({ localAppData: t.lad, profile: t.profile, temp: t.temp, appData: t.roaming, data: t.data, res: t.res, ...more })

  /** Nothing behind a link was touched, and the user's own Claude Code folder is whole. */
  function expectLinksNeverFollowed(t: AppTree) {
    for (const p of t.canaryFiles) expect(readFileSync(p, 'utf-8'), p).toBe('keep')
    expect(readFileSync(t.userClaude.conversation, 'utf-8')).toBe('keep')
    // The hard link's other name: the user's own settings file.
    expect(readFileSync(t.userClaude.settings, 'utf-8')).toBe('{"keep":true}')
  }

  function expectCachesGone(t: AppTree, cacheDetails: string[]) {
    for (const [k, p] of Object.entries(t.caches)) expect(existsSync(p), `${k} is removed`).toBe(false)
    expect(cacheDetails).toEqual(expect.arrayContaining([
      `Removed Setup's installer copy: ${t.caches.updaterCopy}`,
      `Removed the in-app browser's files: ${t.caches.chrome}`,
      `Removed the in-app browser's files: ${t.caches.edge}`,
      `Removed the downloaded update ${t.caches.update}`,
    ]))
  }

  function expectDataKept(t: AppTree, r: ReturnType<typeof runUninstall>) {
    for (const [k, p] of Object.entries({ ...t.dataApp, ...t.resApp })) expect(existsSync(p), `${k} stays`).toBe(true)
    expect(existsSync(join(t.electron, 'Partitions', 'acct', 'Cookies')), 'Electron\'s folder stays').toBe(true)
    expect(existsSync(join(t.home, 'projects')), 'the profile home\'s junction stays').toBe(true)
    expect(r.key.data, 'the data folder stays recorded').toBe(t.data)
    expect(r.key.res, 'the resources folder stays recorded').toBe(t.res)
    expect(r.dataDetails).toEqual([])
    // Nothing asked to go stayed, so no message; and electron-builder's own
    // --delete-app-data step, after this file's, removed nothing either.
    expect(r.box).toBeNull()
    expect(existsSync(t.others.brandRoaming), 'the roaming folder of the app\'s name stays').toBe(true)
  }

  function expectDataGone(t: AppTree, r: ReturnType<typeof runUninstall>) {
    for (const [k, p] of Object.entries({ ...t.dataApp, ...t.resApp })) expect(existsSync(p), `${k} is removed`).toBe(false)
    expect(existsSync(t.res), 'the resources folder, named by the app and emptied, goes').toBe(false)
    expect(existsSync(t.data), 'the data folder, named by the app and emptied, goes').toBe(false)
    expect(existsSync(t.electron), 'Electron\'s folder goes').toBe(false)
    expect(r.key.data, 'the brand key goes').toBeNull()
    expect(r.key.res).toBeNull()
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `Removing your settings, sessions and logs: data folder ${t.data}, resources folder ${t.res}`,
      `Removing what ${PRODUCT_NAME} made in ${t.res}`,
      `Removed the folder ${t.res}`,
      `Removing what ${PRODUCT_NAME} made in ${t.data}`,
      `Removed the folder ${t.data}`,
      `Removed ${t.electron}`,
      `Removed ${PRODUCT_NAME}'s settings from the registry.`,
    ]))
    // Everything asked for went, so no message. electron-builder's own
    // --delete-app-data step, after this file's, removed nothing more: the
    // roaming folder of the app's name, which the app never makes, stays
    // with what is in it.
    expect(r.box).toBeNull()
    expect(existsSync(t.others.brandRoaming), 'the roaming folder of the app\'s name stays').toBe(true)
    expect(existsSync(join(t.roaming, 'AI Code Conductor', 'linked')), 'and the link in it').toBe(true)
  }

  it('a silent uninstall removes the caches and keeps the data, Electron\'s folder and the registry key, and never follows a link', () => {
    const t = appTree('un468-silent-keep')
    const r = runOn(t, { silent: true })

    expectCachesGone(t, r.cacheDetails)
    expectDataKept(t, r)
    expectLinksNeverFollowed(t)
    for (const [k, p] of Object.entries(t.others)) expect(existsSync(p), `${k} stays`).toBe(true)
    expect(existsSync(t.dataApp.otherUpdate), 'only ccc-upd-* goes from the updates folder').toBe(true)
  }, 60_000)

  it('a silent uninstall given --delete-app-data removes what the app made in both folders, the folders, Electron\'s folder and the key, and nothing behind a link', () => {
    const t = appTree('un468-silent-remove')
    const r = runOn(t, { silent: true, args: ['--delete-app-data'], legacyData: 'C:\\old-brand-data' })

    expectCachesGone(t, r.cacheDetails)
    expectDataGone(t, r)
    expect(r.key.legacyData, 'the key of a name the app had before goes too').toBeNull()
    expectLinksNeverFollowed(t)
    for (const [k, p] of Object.entries(t.others).filter(([n]) => n !== 'upperUpdate')) expect(existsSync(p), `${k} stays`).toBe(true)
  }, 60_000)

  it('Remove them on the Your data page removes the data; Keep them, the default, keeps it', () => {
    const removed = appTree('un468-page-remove')
    const r = runOn(removed, { remove: true })
    expectCachesGone(removed, r.cacheDetails)
    expectDataGone(removed, r)
    expectLinksNeverFollowed(removed)

    const kept = appTree('un468-page-keep')
    const k = runOn(kept, { remove: false, args: ['--delete-app-data'] })
    // On a run someone sees, the page decides, whatever the command line says.
    expectCachesGone(kept, k.cacheDetails)
    expectDataKept(kept, k)
  }, 60_000)

  it('Setup\'s own run of this uninstaller never removes the data, even given --delete-app-data, and an update removes nothing at all', () => {
    // installUtil.nsh: /S /KEEP_APP_DATA, then --delete-app-data in place of
    // --updated when Setup itself was given that flag.
    const setup = appTree('un468-setup-run')
    const s = runOn(setup, { silent: true, args: ['/KEEP_APP_DATA', '--delete-app-data'] })
    expectCachesGone(setup, s.cacheDetails)
    expectDataKept(setup, s)

    const update = appTree('un468-update')
    const u = runOn(update, { silent: true, updated: true, args: ['/KEEP_APP_DATA', '--updated'] })
    for (const [k, p] of Object.entries(update.caches)) expect(existsSync(p), `${k} stays on an update`).toBe(true)
    expectDataKept(update, u)
    expect(u.cacheDetails).toEqual([])
  }, 60_000)

  it('a shared folder loses only what no other program makes, and keeps the user\'s own things and the folder itself', () => {
    const root = join(uwork, 'un468-shared')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    const canary = join(root, 'elsewhere')
    file(join(canary, 'keep.txt'), 'keep')
    const shared = join(root, 'Shared')
    const sharedRes = join(root, 'SharedRes')
    const generic = [join(shared, 'sessions', 'tabs.json'), join(shared, 'logs', 'app.log'), join(shared, 'config', 'x.json'), join(shared, 'transcripts.db'), join(sharedRes, 'CONFIG', 'settings.json'), join(sharedRes, 'scripts', 'mine.ps1'), join(sharedRes, 'providers', 'accounts.json')]
    const distinct = [join(shared, 'account-web', 'Cookies'), join(shared, 'tokenomics.db'), join(shared, 'codex-hooks', 'h1', 'hook.cmd'), join(sharedRes, 'account-profiles', 'profile-abc123-def456', '.claude', '.credentials.json'), join(sharedRes, 'claude-versions', 'v', 'cli.js'), join(shared, 'machine-conversations', 'm1', 'c1.jsonl'), join(shared, '.first-run-move.json'), join(sharedRes, 'ask-mod', 'mod', 'register.mjs'), join(sharedRes, 'canvas-plugin-no-vision', 'skills', 'x', 'SKILL.md')]
    const users = [join(shared, 'notes.txt'), join(shared, 'Projects', 'x.txt'), join(sharedRes, 'my-stuff', 'keep.txt')]
    for (const p of [...generic, ...distinct, ...users]) file(p)
    junction(join(sharedRes, 'account-profiles', 'profile-abc123-def456', '.claude', 'projects'), canary)

    const r = runUninstall({ localAppData: lad, profile, appData: join(profile, 'AppData', 'Roaming'), data: shared, res: sharedRes, silent: true, args: ['--delete-app-data'] })

    for (const p of generic) expect(existsSync(p), `${p} stays: another program could have made it`).toBe(true)
    for (const p of distinct) expect(existsSync(p), `${p} is removed`).toBe(false)
    for (const p of users) expect(existsSync(p), `${p} stays`).toBe(true)
    expect(readFileSync(join(canary, 'keep.txt'), 'utf-8')).toBe('keep')
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `${shared} does not have the app's own folder name, AI Code Conductor, so only what no other program makes is removed from it.`,
      `${sharedRes} does not have the app's own folder name, AI Code Conductor, so only what no other program makes is removed from it.`,
      `Left the folder ${shared} in place: you chose it, and it does not have the app's own folder name, AI Code Conductor.`,
    ]))
  }, 60_000)

  it('a folder of the user\'s choosing keeps every name another program could use, even when it holds nothing else, and a tools folder of their own keeps its scripts and skills; one named after the app goes', () => {
    const root = join(uwork, 'un468-dedicated')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const data = join(root, 'CCC Data')
    const res = join(root, 'CCC Res')
    // Only the app's names in each, generic and distinctive alike: whatever
    // is in it, a folder that is not named after the app is not the app's.
    const generic = [join(data, 'sessions', 'tabs.json'), join(data, 'logs', 'app.log'), join(res, 'CONFIG', 'settings.json'), join(res, 'scripts', 'x.js')]
    const distinct = [join(data, 'account-web', 'Cookies'), join(res, 'account-profiles', 'p', 'x.json')]
    for (const p of [...generic, ...distinct]) file(p)
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, silent: true, args: ['--delete-app-data'] })
    for (const p of generic) expect(existsSync(p), `${p} stays: another program could have made it`).toBe(true)
    for (const p of distinct) expect(existsSync(p), `${p} is removed`).toBe(false)
    expect(r.dataDetails).toContain(`${res} does not have the app's own folder name, AI Code Conductor, so only what no other program makes is removed from it.`)

    // An existing folder of the user's own chosen as the resources folder:
    // their scripts and skills stay, though those are names the app uses too.
    const tools = join(root, 'Tools')
    const mine = [join(tools, 'scripts', 'mine.ps1'), join(tools, 'skills', 'mine', 'SKILL.md'), join(tools, 'screenshots', 'mine.png')]
    for (const p of mine) file(p, 'mine')
    file(join(tools, 'account-profiles', 'p', 'x.json'))
    runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res: tools, silent: true, args: ['--delete-app-data'] })
    for (const p of mine) expect(readFileSync(p, 'utf-8'), `${p} stays`).toBe('mine')
    expect(existsSync(join(tools, 'account-profiles')), 'what no other program makes goes').toBe(false)
    expect(existsSync(tools), 'the folder stays').toBe(true)

    // A folder the user named after the app, somewhere of their choosing.
    const named = join(root, 'AI Code Conductor')
    file(join(named, 'sessions', 'tabs.json'))
    file(join(named, 'resources', 'CONFIG', 'settings.json'))
    runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data: named, silent: true, args: ['--delete-app-data'] })
    expect(existsSync(named)).toBe(false)
  }, 60_000)

  it('one folder for both, as recorded, is one pass with both lists', () => {
    const root = join(uwork, 'un468-same')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const canary = join(root, 'elsewhere')
    file(join(canary, 'keep.txt'), 'keep')
    const both = join(root, 'Both')
    for (const p of [join(both, 'sessions', 'tabs.json'), join(both, 'transcripts.db'), join(both, 'CONFIG', 'settings.json'), join(both, 'scripts', 'x.js'), join(both, 'machine-conversations', 'm1', 'c1.jsonl'), join(both, 'ask-mod', 'mod', 'register.mjs'), join(both, '.first-run-move.json'), join(both, 'canvas-plugin-no-vision', 'skills', 'x', 'SKILL.md')]) file(p)
    dir(join(both, 'account-profiles', 'p'))
    junction(join(both, 'account-profiles', 'p', 'projects'), canary)
    // Spelled two ways: forward slashes and a trailing separator.
    runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data: both, res: `${both.replace(/\\/g, '/')}/`, silent: true, args: ['--delete-app-data'] })
    // Not named after the app, so the names another program could use stay
    // (each list's own), and what no other program makes goes.
    expect(readdirSync(both).sort()).toEqual(['CONFIG', 'scripts', 'sessions', 'transcripts.db'])
    expect(readFileSync(join(canary, 'keep.txt'), 'utf-8')).toBe('keep')

    // Named after the app: one pass with both lists, and it all goes.
    const named = join(root, 'AI Code Conductor')
    for (const p of [join(named, 'sessions', 'tabs.json'), join(named, 'transcripts.db'), join(named, 'CONFIG', 'settings.json'), join(named, 'scripts', 'x.js')]) file(p)
    dir(join(named, 'account-profiles', 'p'))
    junction(join(named, 'account-profiles', 'p', 'projects'), canary)
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data: named, res: named, silent: true, args: ['--delete-app-data'] })
    expect(existsSync(named)).toBe(false)
    expect(readFileSync(join(canary, 'keep.txt'), 'utf-8')).toBe('keep')
    expect(r.dataDetails.filter((d) => d === `Removing what ${PRODUCT_NAME} made in ${named}`)).toHaveLength(1)
  }, 60_000)

  it('with nothing recorded, removes from the folders the app uses by default, as the app finds them', () => {
    const t = appTree('un468-default')
    const r = runUninstall({ localAppData: t.lad, profile: t.profile, temp: t.temp, appData: t.roaming, silent: true, args: ['--delete-app-data'] })
    for (const [k, p] of Object.entries({ ...t.dataApp, ...t.resApp })) expect(existsSync(p), `${k} is removed`).toBe(false)
    expect(existsSync(t.data)).toBe(false)
    expectLinksNeverFollowed(t)
    expect(r.dataDetails[0]).toBe(`Removing your settings, sessions and logs: data folder ${t.data}, resources folder ${t.res}`)

    // Only a folder of a name the app had before: that is the data folder.
    const root = join(uwork, 'un468-default-legacy')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    const lad = join(profile, 'AppData', 'Local')
    const legacy = join(lad, 'Claude Command Center')
    file(join(legacy, 'sessions', 'tabs.json'))
    file(join(legacy, 'resources', 'CONFIG', 'settings.json'))
    runUninstall({ localAppData: lad, profile, silent: true, args: ['--delete-app-data'] })
    expect(existsSync(legacy)).toBe(false)
  }, 60_000)

  it('never removes anything from a folder that is, holds or is inside the user\'s own folder, the Claude Code or Codex folder, or that is a link or not a whole path', () => {
    const root = join(uwork, 'un468-refused')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    const lad = join(profile, 'AppData', 'Local')
    // Each holds names the app makes, generic and distinctive alike.
    const fill = (d: string) => {
      const ps = [join(d, 'logs', 'app.log'), join(d, 'account-web', 'Cookies'), join(d, 'skills', 's', 'SKILL.md'), join(d, 'account-profiles', 'p', 'x.json'), join(d, 'CONFIG', 'settings.json')]
      for (const p of ps) file(p)
      return ps
    }
    const cases: { label: string; data: string; res: string; codexHome?: string; claudeDir?: string; files: string[] }[] = []
    // The user's own folder as the data folder, its .claude folder as the resources folder.
    const inProfile = fill(profile)
    const inClaude = fill(join(profile, '.claude'))
    cases.push({ label: 'the user folder and .claude', data: profile, res: join(profile, '.claude'), files: [...inProfile, ...inClaude] })
    // A folder inside what CODEX_HOME and CLAUDE_CONFIG_DIR name.
    const codexHome = join(root, 'codex-home')
    const claudeDir = join(root, 'claude-dir')
    const inCodex = fill(join(codexHome, 'inner'))
    const inClaudeDir = fill(claudeDir)
    cases.push({ label: 'CODEX_HOME and CLAUDE_CONFIG_DIR', data: join(codexHome, 'inner'), res: claudeDir, codexHome, claudeDir, files: [...inCodex, ...inClaudeDir] })
    // A data folder that is a junction, and a resources folder that is not a whole path.
    const target = join(root, 'target')
    const behind = fill(target)
    const linked = join(root, 'linked-data')
    junction(linked, target)
    cases.push({ label: 'a link, and a relative path', data: linked, res: 'relative\\res', files: behind })

    // A Claude Code folder set to the top folder of the drive the folders are
    // on: every folder on that drive is inside it.
    const top = join(root, 'AI Code Conductor')
    const onDrive = [...fill(top), ...fill(join(top, 'resources'))]
    cases.push({ label: 'CLAUDE_CONFIG_DIR at the top of the drive', data: top, res: join(top, 'resources'), claudeDir: parse(root).root, files: onDrive })

    for (const c of cases) {
      const r = runUninstall({ localAppData: lad, profile, data: c.data, res: c.res, codexHome: c.codexHome, claudeDir: c.claudeDir, silent: true, args: ['--delete-app-data'] })
      for (const p of c.files) expect(existsSync(p), `${c.label}: ${p} stays`).toBe(true)
      expect(r.dataDetails.filter((d) => d.startsWith('Removing what')), c.label).toEqual([])
      // A data or resources folder was left as it is, so the registry key
      // stays, and a reinstall finds the data that stayed.
      expect(r.key.data, `${c.label}: the data folder stays recorded`).toBe(c.data)
      expect(r.key.res, `${c.label}: the resources folder stays recorded`).toBe(c.res)
      expect(r.dataDetails, c.label).toContain(KEYS_KEPT)
      expect(r.dataDetails, c.label).not.toContain(KEYS_GONE)
      // A silent run shows no message: its details list says it all.
      expect(r.box, c.label).toBeNull()
    }
    const atTop = runUninstall({ localAppData: lad, profile, data: top, res: join(top, 'resources'), claudeDir: parse(root).root, silent: true, args: ['--delete-app-data'] })
    expect(atTop.dataDetails).toEqual(expect.arrayContaining([
      `Left ${top} as it is, because it is, holds or is inside your Claude Code, Codex or SSH folder.`,
      `Left ${join(top, 'resources')} as it is, because it is, holds or is inside your Claude Code, Codex or SSH folder.`,
    ]))
    const first = runUninstall({ localAppData: lad, profile, data: profile, res: join(profile, '.claude'), silent: true, args: ['--delete-app-data'] })
    expect(first.dataDetails).toEqual(expect.arrayContaining([
      `Left ${profile} as it is, because it holds your user folder.`,
      `Left ${join(profile, '.claude')} as it is, because it is, holds or is inside your Claude Code, Codex or SSH folder.`,
    ]))
    const third = runUninstall({ localAppData: lad, profile, data: linked, res: 'relative\\res', silent: true, args: ['--delete-app-data'] })
    expect(third.dataDetails).toEqual(expect.arrayContaining([
      `Left ${linked} as it is, because it is a link.`,
      'Left relative\\res as it is, because it is not a whole path.',
    ]))
    expect(existsSync(linked), 'the link itself stays').toBe(true)
  }, 120_000)

  it('keeps an entry that holds the user\'s other folder, and removes the rest', () => {
    // The data folder chosen inside the resources folder's CONFIG folder: the
    // resources folder's removal keeps CONFIG whole, the user's file in it
    // included, and the data folder's own removal takes the app's names.
    const root = join(uwork, 'un468-nested')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const res = join(root, 'AI Code Conductor', 'resources')
    const data = join(res, 'CONFIG', 'my-data')
    file(join(res, 'CONFIG', 'settings.json'))
    file(join(res, 'CONFIG', 'notes.txt'), 'mine')
    file(join(res, 'scripts', 'x.js'))
    file(join(data, 'sessions', 'tabs.json'))
    file(join(data, 'account-web', 'Cookies'))
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, silent: true, args: ['--delete-app-data'] })
    expect(existsSync(join(res, 'scripts')), 'the rest of the resources folder goes').toBe(false)
    expect(existsSync(join(res, 'CONFIG', 'settings.json')), 'the folder holding the data folder stays whole').toBe(true)
    expect(readFileSync(join(res, 'CONFIG', 'notes.txt'), 'utf-8')).toBe('mine')
    // The data folder is not named after the app: what no other program
    // makes goes from it, and a name another program could use stays.
    expect(readdirSync(data), 'the data folder keeps sessions, and stays').toEqual(['sessions'])
    expect(r.dataDetails).toContain(`Kept ${join(res, 'CONFIG')}, because it holds your data or resources folder.`)
    expect(r.dataDetails).toContain(`Kept the folder ${res}, because something is still in it.`)
  }, 60_000)

  it('in the elevated copy of an all-users uninstall, removes the caches in the copy the user started and the data in this one, and shows both', () => {
    const t = appTree('un468-elevated')
    const r = runOn(t, { admin: true, inner: true, remove: true })
    expect(r.log.match(/asuser=1/g)).toHaveLength(3)
    // It asked the first copy for its Your data answer too; that copy had
    // none, so this copy's own page (remove=1) decided.
    expect(r.log).toContain('asuser-answer=1')
    expect([r.asked, r.choice]).toEqual(['', '1'])
    expectCachesGone(t, r.cacheDetails)
    expectDataGone(t, r)
    expectLinksNeverFollowed(t)
  }, 60_000)

  it('asks once: the elevated copy of an all-users uninstall takes the Your data answer the copy the user started gave, and asks itself only when there is none', () => {
    // Remove them in the first copy, which runs as this same user (the probe's
    // own process) and named these two folders: this copy's pages are
    // skipped (asked 2) and the data goes, whatever this copy held.
    const removed = appTree('un468-ask-once-remove')
    const r = runOn(removed, { admin: true, inner: true, outerAsked: true, outerRemove: true, outerData: removed.data, outerRes: removed.res, remove: false })
    expect(r.log).toContain('asuser-answer=1')
    expect([r.asked, r.choice]).toEqual(['2', '1'])
    expectDataGone(removed, r)
    expectLinksNeverFollowed(removed)

    // Keep them in the first copy: kept, whoever that copy runs as.
    const kept = appTree('un468-ask-once-keep')
    const k = runOn(kept, { admin: true, inner: true, outerAsked: true, outerRemove: false, outerData: kept.data, outerRes: kept.res, outerPid: 4, remove: true })
    expect([k.asked, k.choice]).toEqual(['2', '0'])
    expectDataKept(kept, k)

    // The first copy never showed the page, or is gone: no answer is taken,
    // and this copy shows its own page (its ini answer stands for it).
    const none = appTree('un468-ask-once-none')
    const n = runOn(none, { admin: true, inner: true, outerRemove: true, outerData: none.data, outerRes: none.res, remove: false })
    expect([n.asked, n.choice]).toEqual(['', '0'])
    expectDataKept(none, n)
    const gone = appTree('un468-ask-once-gone')
    const g = runOn(gone, { admin: true, inner: true, outerGone: true, outerAsked: true, outerRemove: true, outerData: gone.data, outerRes: gone.res, remove: false })
    expect([g.asked, g.choice]).toEqual(['', '0'])
    expectDataKept(gone, g)

    // Not the elevated copy: no call, nothing taken.
    const user = appTree('un468-ask-once-user')
    const u = runOn(user, { outerAsked: true, outerRemove: true, outerData: user.data, outerRes: user.res, remove: false })
    expect(u.log).not.toContain('asuser-answer=1')
    expect([u.asked, u.choice]).toEqual(['', '0'])
    expectDataKept(user, u)
  }, 120_000)

  /** The details line of a Remove them the elevated copy would not act on. */
  const REMOVE_REFUSED = 'Kept your settings, sessions and logs, although you chose Remove them. The uninstall then started again as administrator, and it could not confirm that it runs as the Windows user who chose, with the folders the page named, so it removed none of them.'

  it('fails closed: the elevated copy acts on the first copy\'s Remove them only when that copy runs as the same Windows user and named the same two folders; otherwise it keeps the data and says so', () => {
    // Each: the first copy showed the page and chose Remove them; this copy
    // skips its pages (asked 3) but keeps everything, its details list says
    // why, and its one message names the two folders that page named.
    // Nothing else is removed from the data, not even by electron-builder's
    // own step for --delete-app-data, which the command line gives here, and
    // the caches still go.
    const refused = (name: string, outer: (t: AppTree) => Partial<Parameters<typeof runUninstall>[0]>) => {
      const t = appTree(name)
      const cfg = { admin: true, inner: true, outerAsked: true, outerRemove: true, outerData: t.data, outerRes: t.res, remove: false, args: ['--delete-app-data'], ...outer(t) }
      const r = runOn(t, cfg)
      expect(r.log).toContain('asuser-answer=1')
      expect([r.asked, r.choice], name).toEqual(['3', '0'])
      for (const [k, p] of Object.entries({ ...t.dataApp, ...t.resApp })) expect(existsSync(p), `${name}: ${k} stays`).toBe(true)
      expect(existsSync(join(t.electron, 'Partitions', 'acct', 'Cookies')), `${name}: Electron's folder stays`).toBe(true)
      expect(existsSync(t.others.brandRoaming), `${name}: the roaming folder of the app's name stays`).toBe(true)
      expect(r.key.data, `${name}: the data folder stays recorded`).toBe(t.data)
      expect(r.key.res, `${name}: the resources folder stays recorded`).toBe(t.res)
      expect(r.dataDetails, name).toEqual([REMOVE_REFUSED])
      // Each folder that page named, or a plain line when it named none.
      const named = [cfg.outerData, cfg.outerRes].filter((f) => f !== '')
      expect(r.box, name).toBe([KEPT_BOX, ...(named.length > 0 ? named : ['Your data and resources folders.'])].join('\n'))
      expectCachesGone(t, r.cacheDetails)
      expectLinksNeverFollowed(t)
    }
    // Another Windows user, whoever runs the tests and however elevated: this
    // copy's own user is made one no process runs as (otherSid), so the first
    // copy, which is this very process, reads as another user's.
    refused('un468-refuse-other-user', () => ({ otherSid: true }))
    // A first copy whose user cannot be told: a process id no process has,
    // so it cannot be opened, on any runner.
    refused('un468-refuse-cannot-tell', () => ({ outerPid: 2147483644 }))
    // No process id handed back: cannot tell.
    refused('un468-refuse-no-pid', () => ({ outerPid: 0 }))
    // This same user, but the page named another data folder, or another
    // resources folder, than this copy finds.
    refused('un468-refuse-other-data', (t) => ({ outerData: join(t.root, 'other-data') }))
    refused('un468-refuse-other-res', (t) => ({ outerRes: join(t.root, 'other-res') }))
    // The page named one folder: only that one is named.
    refused('un468-refuse-one-folder', (t) => ({ outerData: join(t.root, 'other-data'), outerRes: '' }))
    // The page named no folders at all: a plain line instead.
    refused('un468-refuse-no-folders', () => ({ outerData: '', outerRes: '' }))
  }, 240_000)

  it('removes a folder with more folders in it than the walk keeps waiting at once (1024), in further rounds', () => {
    // One folder per canvas (canvas/canvas-store.ts), as a heavy user has them.
    const t = appTree('un468-wide')
    const canvas = join(t.res, 'canvas')
    for (let i = 0; i < 1500; i++) file(join(canvas, `c${String(i).padStart(4, '0')}`, 'canvas.json'))
    const r = runOn(t, { silent: true, args: ['--delete-app-data'] })
    expect(existsSync(canvas), 'every canvas folder goes, the rest in a second round').toBe(false)
    expectDataGone(t, r)
    expectLinksNeverFollowed(t)
  }, 180_000)

  it('with both folders chosen elsewhere, also removes what a first start wrote in the default data folder, and that folder once empty', () => {
    const root = join(uwork, 'un468-first-run')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    const lad = join(profile, 'AppData', 'Local')
    const def = join(lad, 'AI Code Conductor')
    // What a first start wrote before its setup chose the folders
    // (data-paths.ts firstRunResourcesDirectory, config-dir-follow.ts).
    const firstRun = [join(def, 'debug', 'debug.log'), join(def, 'resources', 'CONFIG', 'settings.json')]
    for (const p of firstRun) file(p)
    const data = join(root, 'Chosen Data')
    const res = join(root, 'Chosen Res')
    file(join(data, 'sessions', 'tabs.json'))
    file(join(res, 'CONFIG', 'settings.json'))
    const r = runUninstall({ localAppData: lad, profile, data, res, silent: true, args: ['--delete-app-data'] })
    for (const p of firstRun) expect(existsSync(p), `${p} is removed`).toBe(false)
    expect(existsSync(def), 'the default data folder, named after the app and emptied, goes').toBe(false)
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `Removing what ${PRODUCT_NAME} made in ${join(def, 'resources')}`,
      `Removed the folder ${join(def, 'resources')}`,
      `Removing what ${PRODUCT_NAME} made in ${def}`,
      `Removed the folder ${def}`,
    ]))
    // The chosen folders are not named after the app, so they stay, with the
    // names another program could use too.
    expect(readdirSync(data)).toEqual(['sessions'])
    expect(readdirSync(res)).toEqual(['CONFIG'])

    // A file of the user's in the default folder stays, and so does the folder.
    file(join(def, 'debug', 'debug.log'))
    file(join(def, 'my-notes.txt'), 'mine')
    const k = runUninstall({ localAppData: lad, profile, data, res, silent: true, args: ['--delete-app-data'] })
    expect(existsSync(join(def, 'debug'))).toBe(false)
    expect(readFileSync(join(def, 'my-notes.txt'), 'utf-8')).toBe('mine')
    expect(k.dataDetails).toContain(`Kept the folder ${def}, because something is still in it.`)

    // Recorded as the data folder itself: one pass, as before.
    const same = appTree('un468-first-run-same')
    const s = runOn(same, { silent: true, args: ['--delete-app-data'] })
    expect(s.dataDetails.filter((d) => d === `Removing what ${PRODUCT_NAME} made in ${same.data}`)).toHaveLength(1)
  }, 60_000)

  it('leaves the in-app browser\'s files where the profile folder is a link or the temp folder is not the user\'s own, and says when there is nothing', () => {
    const t = appTree('un468-browser-link')
    const target = join(t.root, 'profile-target')
    file(join(target, 'Preferences'), 'keep')
    rmSync(t.caches.edge, { recursive: true, force: true })
    junction(t.caches.edge, target)
    const r = runOn(t, { silent: true })
    expect(existsSync(t.caches.edge), 'the link stays').toBe(true)
    expect(readFileSync(join(target, 'Preferences'), 'utf-8')).toBe('keep')
    expect(r.cacheDetails).toContain(`Left the in-app browser's files in ${t.caches.edge} as they are, because the folder is a link.`)
    // A silent run says so in its details only.
    expect(r.box).toBeNull()

    // A temp folder outside the user's folder is left alone.
    const u = appTree('un468-browser-shared-temp')
    const shared = join(uwork, 'un468-shared-temp')
    file(join(shared, 'chrome-debug-9222', 'Default', 'Preferences'))
    const s = runOn(u, { silent: true, temp: shared })
    expect(existsSync(join(shared, 'chrome-debug-9222', 'Default', 'Preferences'))).toBe(true)
    expect(s.cacheDetails).toContain(`Left the in-app browser's files in ${shared} as they are, because that temp folder is not inside your user folder.`)

    // Nothing of the app's there: one note says so.
    const root = join(uwork, 'un468-none')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const n = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, silent: true })
    expect(n.cacheDetails).toEqual(['Found no downloaded updates, in-app browser files or installer copy to remove.'])
  }, 60_000)

  it('on Remove them, electron-builder\'s own step for --delete-app-data removes nothing this file kept: a data folder of the user\'s inside the roaming folder of the app\'s name keeps their own files, and what a link there leads to stays', () => {
    const t = appTree('un468-builder-step')
    // The user chose a data folder inside the roaming folder of the app's
    // name, with a file of their own in it beside the app's.
    const data = join(t.roaming, 'AI Code Conductor', 'My Data')
    file(join(data, 'sessions', 'tabs.json'))
    file(join(data, 'account-web', 'Cookies'))
    file(join(data, 'notes.txt'), 'mine')
    const r = runOn(t, { silent: true, args: ['--delete-app-data'], data, res: t.res })
    expect(existsSync(join(data, 'account-web')), 'what no other program makes goes').toBe(false)
    expect(readFileSync(join(data, 'notes.txt'), 'utf-8')).toBe('mine')
    expect(existsSync(join(data, 'sessions')), 'a name another program could use stays, in a folder not named after the app').toBe(true)
    expect(existsSync(t.others.brandRoaming), 'the rest of that roaming folder stays').toBe(true)
    expect(existsSync(t.electron), 'Electron\'s folder goes, through this file\'s own step').toBe(false)
    expectLinksNeverFollowed(t)
    expect(r.key.data, 'nothing was refused, so the key goes').toBeNull()

    // The same on Remove them chosen on the page, given the flag too.
    const p = appTree('un468-builder-step-page')
    const pr = runOn(p, { remove: true, args: ['--delete-app-data'] })
    expectDataGone(p, pr)
    expectLinksNeverFollowed(p)
  }, 120_000)

  it('when Remove them leaves something of the app\'s, a run someone sees says so once, before it finishes, naming the folders it kept; the registry key stays; a silent run says so in its details only', () => {
    const shown = appTree('un468-kept-shown')
    // A resources folder recorded as a link: refused, so left as it is.
    const target = join(shown.root, 'res-target')
    file(join(target, 'CONFIG', 'settings.json'), 'keep')
    const linkedRes = join(shown.root, 'linked-res')
    junction(linkedRes, target)
    const r = runOn(shown, { remove: true, res: linkedRes })
    expect(r.box).toBe(`${KEPT_BOX}\n${linkedRes}`)
    expect(r.dataDetails).toContain(`Left ${linkedRes} as it is, because it is a link.`)
    expect(readFileSync(join(target, 'CONFIG', 'settings.json'), 'utf-8')).toBe('keep')
    expect(existsSync(linkedRes), 'the link itself stays').toBe(true)
    expect(r.key.res, 'a resources folder was refused, so the key stays').toBe(linkedRes)
    expect(r.dataDetails).toContain(KEYS_KEPT)
    // The rest still went.
    for (const [k, f] of Object.entries(shown.dataApp)) expect(existsSync(f), `${k} is removed`).toBe(false)
    expect(existsSync(shown.electron)).toBe(false)

    // Two folders kept: both named, one a line (the resources folder's step
    // comes before the data folder's).
    const two = appTree('un468-kept-two')
    const target2 = join(two.root, 'data-target')
    file(join(target2, 'sessions', 'tabs.json'), 'keep')
    const linkedData = join(two.root, 'linked-data')
    junction(linkedData, target2)
    const t2 = runOn(two, { remove: true, data: linkedData, res: linkedRes })
    expect(t2.box).toBe(`${KEPT_BOX}\n${linkedRes}\n${linkedData}`)
    expect(readFileSync(join(target2, 'sessions', 'tabs.json'), 'utf-8')).toBe('keep')

    // Silent: the same folders kept, and the details list says so, but no message.
    const quiet = appTree('un468-kept-silent')
    const q = runOn(quiet, { silent: true, args: ['--delete-app-data'], res: linkedRes })
    expect(q.box).toBeNull()
    expect(q.dataDetails).toContain(`Left ${linkedRes} as it is, because it is a link.`)
    expect(q.key.res).toBe(linkedRes)

    // Nothing kept: no message, and the key goes.
    const all = appTree('un468-kept-none')
    const a = runOn(all, { remove: true })
    expect(a.box).toBeNull()
    expect(a.key.data).toBeNull()
  }, 180_000)

  it('leaves alone a name ending in a space or a dot, which the app never makes: it stays, with what is in it, and so does the folder above it', () => {
    const t = appTree('un468-name-ends')
    const profiles = join(t.res, 'account-profiles')
    // Each beside a profile folder of the app's of the same name without the
    // space or the dot. Made through \\?\, which keeps the name as it is.
    const odd = (name: string) => `\\\\?\\${join(profiles, name)}`
    file(join(profiles, 'p1', 'x.json'))
    file(join(profiles, 'p2', 'x.json'))
    for (const name of ['p1 ', 'p2.']) {
      mkdirSync(odd(name))
      writeFileSync(`${odd(name)}\\keep.txt`, 'keep')
    }
    writeFileSync(odd('notes.'), 'keep')
    try {
      const r = runOn(t, { silent: true, args: ['--delete-app-data'] })
      for (const name of ['p1 ', 'p2.']) expect(readFileSync(`${odd(name)}\\keep.txt`, 'utf-8'), name).toBe('keep')
      expect(readFileSync(odd('notes.'), 'utf-8')).toBe('keep')
      // The app's own folders beside them go; the folder above them stays.
      expect(existsSync(join(profiles, 'p1')), 'p1 goes').toBe(false)
      expect(existsSync(join(profiles, 'p2')), 'p2 goes').toBe(false)
      expect(existsSync(join(profiles, 'profile-abc123-def456')), 'the rest of account-profiles goes').toBe(false)
      expect(r.dataDetails).toContain(`Kept ${profiles}, because something in it is still in use or could not be removed.`)
      expectLinksNeverFollowed(t)
    } finally {
      for (const name of ['p1 ', 'p2.', 'notes.']) rmSync(odd(name), { recursive: true, force: true })
    }
  }, 60_000)

  it('the staged updates go only from an updates folder that passes the data removal\'s checks, and never when it or the data folder is a link', () => {
    // Silent, without --delete-app-data: the caches go, the data stays.
    const update = (d: string) => join(d, 'updates', 'ccc-upd-a1B2c3', 'AI-Code-Conductor-2.1.3.exe')

    // The data folder recorded as a link to a folder with staged updates.
    const a = appTree('un468-updates-data-link')
    const target = join(a.root, 'data-target')
    file(update(target), 'keep')
    const linkedData = join(a.root, 'linked-data')
    junction(linkedData, target)
    const ra = runOn(a, { silent: true, data: linkedData })
    expect(readFileSync(update(target), 'utf-8')).toBe('keep')
    expect(ra.cacheDetails).toContain(`Left the downloaded updates in ${join(linkedData, 'updates')} as they are, because that folder or the data folder is a link.`)

    // A real data folder whose updates folder is a link.
    const b = appTree('un468-updates-link')
    const elsewhere = join(b.root, 'updates-target')
    file(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'keep')
    rmSync(join(b.data, 'updates'), { recursive: true, force: true })
    junction(join(b.data, 'updates'), elsewhere)
    const rb = runOn(b, { silent: true })
    expect(readFileSync(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'utf-8')).toBe('keep')
    expect(rb.cacheDetails).toContain(`Left the downloaded updates in ${join(b.data, 'updates')} as they are, because that folder or the data folder is a link.`)

    // An updates folder the data removal refuses: inside the user's own
    // .claude folder, recorded as the data folder.
    const c = appTree('un468-updates-refused')
    file(update(c.claude), 'keep')
    const rc = runOn(c, { silent: true, data: c.claude })
    expect(readFileSync(update(c.claude), 'utf-8')).toBe('keep')
    expect(rc.cacheDetails).toContain(`Left the downloaded updates in ${join(c.claude, 'updates')} as they are, because that folder did not pass the uninstaller's checks.`)
    // The check's own reason is dropped here: the clean-up adds notes only,
    // and its note says what was left.
    expect(rc.log).not.toContain('because it is, holds or is inside your Claude Code, Codex or SSH folder.')
  }, 120_000)

  it('copies the whole path, whatever characters it holds: Remove them takes a data folder under a parent with a zero-width non-joiner in its name, with its staged updates, and nothing above or beside it', () => {
    const root = join(uwork, 'un468-whole-path')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    // A parent named as a Persian name may be written. The two folders are
    // recorded in the registry, as the installer records them.
    const parent = join(root, `ab${String.fromCharCode(0x200c)}cd`)
    const data = join(parent, 'AI Code Conductor')
    const res = join(data, 'resources')
    const made = [
      join(data, 'sessions', 'tabs.json'),
      join(data, 'tokenomics.db'),
      join(data, 'updates', 'ccc-upd-a1B2c3', 'AI-Code-Conductor-2.1.3.exe'),
      join(res, 'CONFIG', 'settings.json'),
      join(res, 'account-profiles', 'profile-abc123-def456', 'x.json'),
    ]
    for (const p of made) file(p)
    file(join(parent, 'keep.txt'), 'keep')
    // Beside the parent, a folder that holds names the app makes and is not
    // a folder of the app's: everything in it stays.
    const beside = join(root, 'ab')
    const besideFiles = [join(beside, 'tokenomics.db'), join(beside, 'account-profiles', 'p', 'x.json'), join(beside, 'updates', 'ccc-upd-b', 'setup.exe')]
    for (const p of besideFiles) file(p, 'keep')
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, remove: true })
    for (const p of made) expect(existsSync(p), `${p} is removed`).toBe(false)
    expect(existsSync(res), 'the resources folder, named by the app and emptied, goes').toBe(false)
    expect(existsSync(data), 'the data folder, named by the app and emptied, goes').toBe(false)
    expect(readFileSync(join(parent, 'keep.txt'), 'utf-8'), 'the folder above it stays, with what is in it').toBe('keep')
    for (const p of besideFiles) expect(readFileSync(p, 'utf-8'), `${p} stays`).toBe('keep')
    // Everything asked for went: the key goes, and no message.
    expect(r.key.data, 'the brand key goes').toBeNull()
    expect(r.box).toBeNull()
  }, 60_000)

  /**
   * A junction (or, with `kind` 'dir', a directory symbolic link) named
   * `name` in `parent`, leading to `target`: made under another name, then
   * renamed through \\?\, which keeps the name as it is. Returns that \\?\
   * path, for unlinkAll. A symbolic link needs the right to make one, which
   * CI's runner has (it runs as administrator).
   */
  function linkNamed(parent: string, name: string, target: string, kind: 'junction' | 'dir' = 'junction'): string {
    const made = join(parent, 'ccc-probe-link')
    if (kind === 'dir') symlinkSync(target, made, 'dir')
    else junction(made, target)
    const at = `\\\\?\\${join(parent, name)}`
    renameSync(made, at)
    return at
  }
  /** Removes each link linkNamed made, as a link, never what it leads to. */
  const unlinkAll = (links: string[]) => {
    for (const l of links) {
      try { rmdirSync(l) } catch { /* already gone */ }
    }
  }

  it('checks each folder for a link in the same spelling it reads it with, whatever its name: a link in a profile folder of the app\'s, in the in-app browser\'s profile and in a staged update is never entered, and what each leads to stays', () => {
    const t = appTree('un468-read-spelling')
    const canary = (n: string) => {
      const c = join(t.root, `canary-${n}`)
      file(join(c, 'keep.txt'), 'keep')
      file(join(c, 'sub', 'keep.txt'), 'keep')
      return c
    }
    const targets = [canary('profile'), canary('browser'), canary('update')]
    // Beside each junction, a directory symbolic link named as a device too,
    // to a canary of its own: the other kind of folder link.
    const symTargets = [canary('profile-sym'), canary('browser-sym'), canary('update-sym')]
    const links = [
      linkNamed(join(t.res, 'account-profiles', 'profile-abc123-def456'), 'nul', targets[0]),
      linkNamed(t.caches.chrome, 'nul', targets[1]),
      linkNamed(t.caches.update, 'nul', targets[2]),
      linkNamed(join(t.res, 'account-profiles', 'profile-abc123-def456'), 'aux', symTargets[0], 'dir'),
      linkNamed(t.caches.chrome, 'aux', symTargets[1], 'dir'),
      linkNamed(t.caches.update, 'aux', symTargets[2], 'dir'),
    ]
    targets.push(...symTargets)
    try {
      runOn(t, { silent: true, args: ['--delete-app-data'] })
      for (const c of targets) {
        expect(readFileSync(join(c, 'keep.txt'), 'utf-8'), c).toBe('keep')
        expect(readFileSync(join(c, 'sub', 'keep.txt'), 'utf-8'), c).toBe('keep')
      }
      expectLinksNeverFollowed(t)
      // Each walk ran: what is the app's beside each link went.
      expect(existsSync(t.resApp.credentials), 'the profile folder\'s own files go').toBe(false)
      expect(existsSync(join(t.caches.chrome, 'Default')), 'the browser profile\'s own files go').toBe(false)
      expect(existsSync(join(t.caches.update, 'AI-Code-Conductor-2.1.3.exe')), 'the staged update\'s own files go').toBe(false)
    } finally {
      unlinkAll(links)
    }
  }, 60_000)

  it('leaves as it is a recorded folder that is a link, checked in the spelling it is read with, whatever its name, and one whose name ends in a space, which the app never makes; the registry key stays', () => {
    const root = join(uwork, 'un468-recorded-spelling')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    // The data folder, recorded as a link to a folder holding names of the app's.
    const target = join(root, 'data-target')
    const behind = [join(target, 'account-web', 'Cookies'), join(target, 'tokenomics.db')]
    for (const p of behind) file(p, 'keep')
    const data = join(root, 'nul')
    const links = [linkNamed(root, 'nul', target)]
    // The resources folder: a real folder whose name ends in a space, beside
    // one of the same name without it.
    const res = join(root, 'Res ')
    const odd = `\\\\?\\${res}`
    mkdirSync(odd)
    mkdirSync(`${odd}\\account-profiles`)
    mkdirSync(`${odd}\\account-profiles\\p`)
    writeFileSync(`${odd}\\account-profiles\\p\\x.json`, 'keep')
    file(join(root, 'Res', 'account-profiles', 'p', 'x.json'), 'keep')
    try {
      const r = runUninstall({ localAppData: lad, profile, data, res, silent: true, args: ['--delete-app-data'] })
      for (const p of behind) expect(readFileSync(p, 'utf-8'), p).toBe('keep')
      expect(readFileSync(`${odd}\\account-profiles\\p\\x.json`, 'utf-8')).toBe('keep')
      expect(readFileSync(join(root, 'Res', 'account-profiles', 'p', 'x.json'), 'utf-8')).toBe('keep')
      expect(r.dataDetails).toEqual(expect.arrayContaining([
        `Left ${data} as it is, because it is a link.`,
        `Left ${res} as it is, because its name ends in a space or a dot.`,
        KEYS_KEPT,
      ]))
      expect(r.dataDetails.filter((d) => d.startsWith('Removing what'))).toEqual([])
      expect(r.key.data, 'the data folder stays recorded').toBe(data)
      expect(r.key.res, 'the resources folder stays recorded').not.toBeNull()
    } finally {
      unlinkAll(links)
      rmSync(odd, { recursive: true, force: true })
    }
  }, 60_000)

  it('after Remove them, a recorded folder that cannot be read (its drive not connected, a link to nothing) is kept, named in the message, and keeps the registry key; one that is simply not there is nothing to remove', () => {
    const root = join(uwork, 'un468-unreadable')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    // A drive letter no drive has on this computer.
    const letter = [...'ZYXWVUTSRQPONMLKJIHGFE'].find((l) => !existsSync(`${l}:\\`))
    expect(letter, 'a drive letter no drive has').toBeDefined()
    const offDrive = `${letter}:\\CCC Data`
    // A link to a folder that is no longer there.
    const gone = join(root, 'gone')
    dir(gone)
    const dangling = join(root, 'Res Link')
    junction(dangling, gone)
    rmSync(gone, { recursive: true, force: true })
    const r = runUninstall({ localAppData: lad, profile, data: offDrive, res: dangling, remove: true })
    // The resources folder's step comes before the data folder's.
    expect(r.box).toBe([KEPT_BOX, dangling, offDrive].join('\n'))
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `Left ${offDrive} as it is, because it could not be read.`,
      `Left ${dangling} as it is, because it could not be read.`,
      KEYS_KEPT,
    ]))
    expect(r.key.data).toBe(offDrive)
    expect(r.key.res).toBe(dangling)
    expect(readdirSync(root), 'the link itself stays').toContain('Res Link')

    // Not there at all, in a folder that can be read: nothing to remove,
    // nothing kept, no message, and the key goes.
    const missing = join(root, 'Never Made')
    const n = runUninstall({ localAppData: lad, profile, data: missing, remove: true })
    expect(n.box).toBeNull()
    expect(n.dataDetails).toEqual(expect.arrayContaining([
      `Nothing to remove in ${join(missing, 'resources')}: it is not there.`,
      `Nothing to remove in ${missing}: it is not there.`,
      KEYS_GONE,
    ]))
    expect(n.key.data).toBeNull()
  }, 60_000)

  it('after Remove them on a run someone sees, a folder not named after the app is named in the message for the names another program could use it keeps', () => {
    const root = join(uwork, 'un468-generic-kept')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const data = join(root, 'CCC Data')
    const res = join(root, 'CCC Res')
    file(join(data, 'sessions', 'tabs.json'))
    file(join(data, 'account-web', 'Cookies'))
    file(join(res, 'CONFIG', 'settings.json'))
    file(join(res, 'account-profiles', 'p', 'x.json'))
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, remove: true })
    expect(r.box).toBe([KEPT_BOX, res, data].join('\n'))
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `Kept ${join(data, 'sessions')}, because another program could use that name and the folder does not have the app's own folder name, AI Code Conductor.`,
      `Kept ${join(res, 'CONFIG')}, because another program could use that name and the folder does not have the app's own folder name, AI Code Conductor.`,
    ]))
    expect(existsSync(join(data, 'sessions', 'tabs.json'))).toBe(true)
    expect(existsSync(join(res, 'CONFIG', 'settings.json'))).toBe(true)
    expect(existsSync(join(data, 'account-web')), 'what no other program makes goes').toBe(false)
    expect(existsSync(join(res, 'account-profiles')), 'what no other program makes goes').toBe(false)
  }, 60_000)

  it('started from one of the app\'s own terminals, whose Claude Code folder is in the data folder, the staged updates still go; on a run someone sees, a downloaded update or a browser profile still there at the end is named in the message, whatever the choice', () => {
    // CLAUDE_CONFIG_DIR as an app terminal has it: a profile's own .claude
    // folder, in the resources folder inside the data folder.
    const t = appTree('un468-terminal-updates')
    const r = runOn(t, { silent: true, claudeDir: t.home })
    expect(existsSync(t.caches.update), 'the staged update goes').toBe(false)
    expect(r.cacheDetails).toContain(`Removed the downloaded update ${t.caches.update}`)
    expectDataKept(t, r)

    // A staged update and a browser profile, each a link, so each stays.
    const leaveTwo = (u: AppTree) => {
      const updateTarget = join(u.root, 'update-target')
      file(join(updateTarget, 'setup.exe'), 'keep')
      junction(join(u.data, 'updates', 'ccc-upd-linked'), updateTarget)
      const edgeTarget = join(u.root, 'edge-target')
      file(join(edgeTarget, 'Preferences'), 'keep')
      rmSync(u.caches.edge, { recursive: true, force: true })
      junction(u.caches.edge, edgeTarget)
      return [join(updateTarget, 'setup.exe'), join(edgeTarget, 'Preferences')]
    }
    // Keep them: both named, the profile first.
    const k = appTree('un468-left-keep')
    const kept = leaveTwo(k)
    const kr = runOn(k, { remove: false })
    expect(kr.box).toBe([KEPT_BOX, k.caches.edge, join(k.data, 'updates')].join('\n'))
    expect(kr.key.data, 'the data stays, as chosen').toBe(k.data)
    expect(existsSync(k.caches.chrome), 'the other profile goes').toBe(false)
    for (const p of kept) expect(readFileSync(p, 'utf-8'), p).toBe('keep')
    // Remove them: the data removal then takes the updates folder, link
    // and all, so only the profile is still there to name.
    const m = appTree('un468-left-remove')
    const behind = leaveTwo(m)
    const mr = runOn(m, { remove: true })
    expect(existsSync(join(m.data, 'updates')), 'the updates folder goes with the data').toBe(false)
    expect(mr.box).toBe([KEPT_BOX, m.caches.edge].join('\n'))
    for (const p of behind) expect(readFileSync(p, 'utf-8'), p).toBe('keep')
    // Silent: the same left, no message.
    const s = appTree('un468-left-silent')
    leaveTwo(s)
    expect(runOn(s, { silent: true }).box).toBeNull()
  }, 180_000)

  it('leaves alone a staged update whose name ends in a space, which the app never makes, beside a real one, which goes', () => {
    const t = appTree('un468-update-name-ends')
    const real = join(t.data, 'updates', 'ccc-upd-x')
    file(join(real, 'setup.exe'), 'installer')
    const odd = `\\\\?\\${join(t.data, 'updates', 'ccc-upd-x ')}`
    mkdirSync(odd)
    writeFileSync(`${odd}\\keep.txt`, 'keep')
    try {
      runOn(t, { silent: true })
      expect(existsSync(real), 'the real staged update goes').toBe(false)
      expect(readFileSync(`${odd}\\keep.txt`, 'utf-8')).toBe('keep')
    } finally {
      rmSync(odd, { recursive: true, force: true })
    }
  }, 60_000)

  it('electron-builder\'s own step for --delete-app-data finds no flag however it is written: Keep them given it in capitals, or in another spelling, keeps Electron\'s folder and the roaming folder of the app\'s name', () => {
    const cases: [string, Partial<Parameters<typeof runUninstall>[0]>][] = [
      ['un468-flag-capitals', { args: ['--DELETE-APP-DATA'] }],
      ['un468-flag-spelling', { rawArgs: '--delete-app-\u3372ta ' }],
    ]
    for (const [name, more] of cases) {
      const t = appTree(name)
      const r = runOn(t, { remove: false, ...more })
      expectDataKept(t, r)
      expect(existsSync(join(t.roaming, 'AI Code Conductor', 'linked')), `${name}: the link there stays`).toBe(true)
      expectLinksNeverFollowed(t)
    }
  }, 120_000)

  it('each folder is asked only its own list: a data folder keeps the resources folder\'s names, and a resources folder the data folder\'s', () => {
    const root = join(uwork, 'un468-lists')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    // Shared folders, not named after the app.
    const data = join(root, 'Shared Data')
    const res = join(root, 'Shared Res')
    const resNamesInData = [join(data, 'scripts', 'mine.ps1'), join(data, 'screenshots', 's.png'), join(data, 'secret_notes', 'n.txt'), join(data, 'account-profiles', 'p', 'x.json')]
    const dataNamesInRes = [join(res, 'sessions', 'x.json'), join(res, 'tokenomics.db'), join(res, 'account-web', 'Cookies'), join(res, 'codex-hooks', 'h', 'hook.cmd')]
    for (const p of [...resNamesInData, ...dataNamesInRes]) file(p, 'mine')
    runUninstall({ localAppData: lad, profile, data, res, silent: true, args: ['--delete-app-data'] })
    for (const p of [...resNamesInData, ...dataNamesInRes]) expect(readFileSync(p, 'utf-8'), `${p} stays: not on that folder's list`).toBe('mine')

    // Folders named after the app, each still asked only its own list.
    const named = join(root, 'AI Code Conductor')
    const namedRes = join(root, 'Res', 'AI Code Conductor')
    const inData = [join(named, 'scripts', 'mine.ps1'), join(named, 'secret_notes', 'n.txt')]
    const inRes = [join(namedRes, 'sessions', 'x.json'), join(namedRes, 'tokenomics.db')]
    for (const p of [...inData, ...inRes]) file(p, 'mine')
    file(join(named, 'logs', 'app.log'))
    file(join(namedRes, 'CONFIG', 'settings.json'))
    runUninstall({ localAppData: lad, profile, data: named, res: namedRes, silent: true, args: ['--delete-app-data'] })
    for (const p of [...inData, ...inRes]) expect(readFileSync(p, 'utf-8'), `${p} stays: not on that folder's list`).toBe('mine')
    expect(existsSync(join(named, 'logs')), 'the data folder\'s own name goes').toBe(false)
    expect(existsSync(join(namedRes, 'CONFIG')), 'the resources folder\'s own name goes').toBe(false)
  }, 60_000)

  // --------------- what the #468 re-attack left

  /**
   * A folder path of exactly `length` characters inside `root`, ending in
   * `\<leaf>`, the steps between it and `root` plain names of at most 200
   * characters. Node's fs reaches a path this long through \\?\, as the app
   * does, so it is made and read with plain paths here.
   */
  function pathOfLength(root: string, length: number, leaf: string): string {
    const end = length - leaf.length - 1
    if (root.length + 2 > end) throw new Error(`${root} is too long for a path of ${length} characters`)
    let p = root
    while (p.length < end) {
      const room = end - p.length - 1
      p = join(p, 'd'.repeat(room > 200 ? Math.min(200, room - 2) : room))
    }
    const out = join(p, leaf)
    if (out.length !== length) throw new Error(`made a path of ${out.length} characters, not ${length}`)
    return out
  }

  it('after Remove them, a recorded data folder whose path is 260 characters or more, which the app can make and the uninstaller cannot read, is kept, named in the message, and keeps the registry key: it is never taken for a folder that is not there', () => {
    const root = join(uwork, 'un476-long-data')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    // 262 characters, and its resources folder inside it. By the 260 rule
    // (a folder the uninstaller lists has "<folder>\*.*" under 260
    // characters, a file it deletes a path under 260): "<data>\*.*" is 266
    // and "<res>\*.*" 276, so neither can be listed and nothing in them can
    // go; the folder above the data folder is 262 - 18 = 244, its "\*.*"
    // 248, so the climb lists it and finds the data folder there (for the
    // resources folder, the folder above it is the data folder, which cannot
    // be listed, so the climb goes one more step up, to the same one). The
    // caches' search for staged updates, "<data>\updates\ccc-upd-*", is 280,
    // so it reads through \\?\ and finds no updates folder.
    const data = pathOfLength(root, 262, 'AI Code Conductor')
    const res = join(data, 'resources')
    const made = [join(data, 'sessions', 'tabs.json'), join(data, 'tokenomics.db'), join(res, 'CONFIG', 'settings.json')]
    for (const p of made) file(p, 'keep')
    const r = runUninstall({ localAppData: lad, profile, data, remove: true })
    for (const p of made) expect(readFileSync(p, 'utf-8'), p).toBe('keep')
    expect(r.dataDetails).toEqual(expect.arrayContaining([
      `Left ${data} as it is, because its path is too long for the uninstaller to read.`,
      `Left ${res} as it is, because its path is too long for the uninstaller to read.`,
      KEYS_KEPT,
    ]))
    // Found by the climb's listing of the folder above, never taken for not
    // there. The one folder not there is the app's default data folder,
    // which this profile never had.
    expect(r.dataDetails.filter((d) => d.startsWith('Nothing to remove in'))).toEqual([`Nothing to remove in ${join(lad, 'AI Code Conductor')}: it is not there.`])
    // The resources folder's step comes before the data folder's. The data
    // folder has no updates folder, which the caches' look through \\?\
    // finds, so none is named.
    expect(r.box).toBe([KEPT_BOX, res, data].join('\n'))
    expect(r.key.data, 'the data folder stays recorded').toBe(data)

    // A data folder the uninstaller can read, with an entry of the app's
    // whose own path is 260 characters or more: that entry is kept, said, and
    // its folder named; a shorter one beside it goes. By the 260 rule: the
    // data folder is 240, its "\*.*" 244, so it is listed; the long entry,
    // "<data>\codex-user-skills.json", is 240 + 1 + 22 = 263, so it is kept
    // unread; "<data>\account-web" is 252, its "\*.*" 256, so the walk lists
    // it, and the file "<data>\account-web\c" in it is 254, so it goes. The
    // caches' search, "<data>\updates\ccc-upd-*", is 258: read as usual, and
    // no updates folder is there.
    const root2 = join(uwork, 'un476-long-entry')
    rmSync(root2, { recursive: true, force: true, maxRetries: 5 })
    const profile2 = join(root2, 'me')
    dir(profile2)
    const data2 = pathOfLength(root2, 240, 'AI Code Conductor')
    const longEntry = join(data2, 'codex-user-skills.json')
    expect(longEntry.length).toBeGreaterThanOrEqual(260)
    expect(`${data2}\\*.*`.length).toBeLessThan(260)
    file(longEntry, 'keep')
    const shortEntry = join(data2, 'account-web', 'c')
    expect(shortEntry.length).toBeLessThan(260)
    file(shortEntry)
    const r2 = runUninstall({ localAppData: join(profile2, 'AppData', 'Local'), profile: profile2, data: data2, res: join(root2, 'Res'), remove: true })
    expect(readFileSync(longEntry, 'utf-8')).toBe('keep')
    expect(existsSync(join(data2, 'account-web')), 'the shorter entry goes').toBe(false)
    expect(r2.dataDetails).toContain(`Kept ${longEntry}, because its path is too long for the uninstaller to read.`)
    expect(r2.box).toBe([KEPT_BOX, data2].join('\n'))
  }, 60_000)

  it('after Remove them, a recorded folder under one that cannot be listed, whose name Windows reads otherwise as a last name (ending in a space, or nul), is kept and named: the climb finds that entry in the spelling a folder is read with, and never takes the folder for one that is not there', () => {
    const root = join(uwork, 'un476-climb-spelling')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    // Two links to a folder that is no longer there, so neither can be listed.
    const gone = join(root, 'gone')
    dir(gone)
    const links = [linkNamed(root, 'x ', gone), linkNamed(root, 'nul', gone)]
    rmSync(gone, { recursive: true, force: true })
    const data = join(root, 'x ', 'AI Code Conductor')
    const res = join(root, 'nul', 'AI Code Conductor', 'resources')
    try {
      const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, remove: true })
      expect(r.dataDetails).toEqual(expect.arrayContaining([
        `Left ${res} as it is, because it could not be read.`,
        `Left ${data} as it is, because it could not be read.`,
        KEYS_KEPT,
      ]))
      // Only the app's default data folder, which this profile never had.
      expect(r.dataDetails.filter((d) => d.startsWith('Nothing to remove in'))).toEqual([`Nothing to remove in ${join(profile, 'AppData', 'Local', 'AI Code Conductor')}: it is not there.`])
      expect(r.box).toBe([KEPT_BOX, res, data].join('\n'))
      expect(r.key.data).toBe(data)
      expect(r.key.res).toBe(res)
    } finally {
      unlinkAll(links)
    }
  }, 60_000)

  it('after Remove them, Electron\'s folder that is there but cannot be listed (as an offline redirected roaming folder) is kept and named in the message, and the data still goes', () => {
    const t = appTree('un476-electron-unreadable')
    rmSync(t.electron, { recursive: true, force: true })
    const gone = join(t.root, 'electron-gone')
    dir(gone)
    junction(t.electron, gone)
    rmSync(gone, { recursive: true, force: true })
    const r = runOn(t, { remove: true })
    expect(r.dataDetails).toContain(`Left ${t.electron} as it is, because it could not be read.`)
    expect(r.box).toBe([KEPT_BOX, t.electron].join('\n'))
    expect(readdirSync(t.roaming), 'the link itself stays').toContain('claude-conductor')
    for (const [k, p] of Object.entries({ ...t.dataApp, ...t.resApp })) expect(existsSync(p), `${k} is removed`).toBe(false)
    // Only a data or resources folder left as it is keeps the registry key.
    expect(r.key.data).toBeNull()
    expectLinksNeverFollowed(t)
  }, 60_000)

  it('the staged updates step checks the data folder and its updates folder for a link in the spelling it reads them with: a data folder recorded as a link named nul, or ending in a space beside a real folder of that name, and an updates folder that is a directory symbolic link, each keep what they lead to', () => {
    const update = (d: string) => join(d, 'updates', 'ccc-upd-a1B2c3', 'AI-Code-Conductor-2.1.3.exe')
    // Silent, without --delete-app-data: the caches go, the data stays. Each
    // name gets a tree of its own, named by a label.
    const labels: Record<string, string> = { nul: 'nul', 'Data ': 'data-space' }
    for (const name of ['nul', 'Data ']) {
      const a = appTree(`un476-updates-data-${labels[name]}`)
      const target = join(a.root, 'data-target')
      file(update(target), 'keep')
      // Beside the one ending in a space, a real folder of the name without
      // it, which the plain spelling would check instead.
      if (name === 'Data ') dir(join(a.root, 'Data'))
      const links = [linkNamed(a.root, name, target)]
      const data = join(a.root, name)
      try {
        const ra = runOn(a, { silent: true, data })
        expect(readFileSync(update(target), 'utf-8'), name).toBe('keep')
        expect(ra.cacheDetails, name).toContain(`Left the downloaded updates in ${join(data, 'updates')} as they are, because that folder or the data folder is a link.`)
      } finally {
        unlinkAll(links)
      }
    }

    const b = appTree('un476-updates-symlink')
    const elsewhere = join(b.root, 'updates-target')
    file(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'keep')
    rmSync(join(b.data, 'updates'), { recursive: true, force: true })
    symlinkSync(elsewhere, join(b.data, 'updates'), 'dir')
    try {
      const rb = runOn(b, { silent: true })
      expect(readFileSync(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'utf-8')).toBe('keep')
      expect(rb.cacheDetails).toContain(`Left the downloaded updates in ${join(b.data, 'updates')} as they are, because that folder or the data folder is a link.`)
    } finally {
      try { rmdirSync(join(b.data, 'updates')) } catch { /* already gone */ }
    }
  }, 180_000)

  it('a Claude Code folder whose name is where another folder\'s name starts does not hold that folder: where a path ends is found by its length, so with CLAUDE_CONFIG_DIR at "ab", Remove them takes a data folder under "ab" and a zero-width non-joiner and more', () => {
    const root = join(uwork, 'un476-inside-by-length')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const claudeDir = join(root, 'ab')
    file(join(claudeDir, 'settings.json'), 'keep')
    const data = join(root, `ab${String.fromCharCode(0x200c)}cd`, 'AI Code Conductor')
    const res = join(data, 'resources')
    const made = [join(data, 'sessions', 'tabs.json'), join(data, 'tokenomics.db'), join(res, 'CONFIG', 'settings.json')]
    for (const p of made) file(p)
    const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, claudeDir, remove: true })
    for (const p of made) expect(existsSync(p), `${p} is removed`).toBe(false)
    expect(existsSync(data), 'the data folder, named after the app and emptied, goes').toBe(false)
    expect(readFileSync(join(claudeDir, 'settings.json'), 'utf-8')).toBe('keep')
    expect(r.dataDetails.filter((d) => /Claude Code, Codex or SSH folder/.test(d))).toEqual([])
    expect(r.key.data, 'nothing was refused, so the key goes').toBeNull()
    expect(r.box).toBeNull()
  }, 60_000)

  it('on a run someone sees, a staged update left because its updates folder did not pass the checks, or is a link, is named in the message, whatever the choice', () => {
    const update = (d: string) => join(d, 'updates', 'ccc-upd-a1B2c3', 'AI-Code-Conductor-2.1.3.exe')
    // An updates folder inside the user's own .claude folder, recorded as
    // the data folder: refused, so the staged update stays.
    const c = appTree('un476-left-refused')
    file(update(c.claude), 'keep')
    const rc = runOn(c, { remove: false, data: c.claude })
    expect(readFileSync(update(c.claude), 'utf-8')).toBe('keep')
    expect(rc.cacheDetails).toContain(`Left the downloaded updates in ${join(c.claude, 'updates')} as they are, because that folder did not pass the uninstaller's checks.`)
    expect(rc.box).toBe([KEPT_BOX, join(c.claude, 'updates')].join('\n'))

    // An updates folder that is itself a link, to a folder with a staged update.
    const l = appTree('un476-left-link')
    const elsewhere = join(l.root, 'updates-target')
    file(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'keep')
    rmSync(join(l.data, 'updates'), { recursive: true, force: true })
    junction(join(l.data, 'updates'), elsewhere)
    const rl = runOn(l, { remove: false })
    expect(readFileSync(join(elsewhere, 'ccc-upd-x', 'setup.exe'), 'utf-8')).toBe('keep')
    expect(rl.box).toBe([KEPT_BOX, join(l.data, 'updates')].join('\n'))
  }, 120_000)

  it('a name is the app\'s only when it is one of its names character for character, case aside: one with a zero-width non-joiner inside, or the sharp s for ss, stays, while the same name in capitals goes', () => {
    const root = join(uwork, 'un476-ordinal-names')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const data = join(root, 'AI Code Conductor')
    const res = join(data, 'resources')
    const zwnj = String.fromCharCode(0x200c)
    const sharpS = String.fromCharCode(0xdf)
    // Each compares equal to a name of the app's under lstrcmpi, which
    // LogicLib's == is, but is not that name.
    const lookAlike = [
      join(data, `ses${zwnj}sions`, 'mine.txt'),
      join(data, `se${sharpS}ions`, 'mine.txt'),
      join(data, `account-web${zwnj}`, 'mine.txt'),
      join(res, `account-profiles${zwnj}`, 'mine.txt'),
    ]
    for (const p of lookAlike) file(p, 'mine')
    // The app's own names, one in capitals: case does not count, as on Windows.
    const own = [join(data, 'SESSIONS', 'tabs.json'), join(data, 'tokenomics.db'), join(res, 'Account-Profiles', 'p', 'x.json')]
    for (const p of own) file(p)
    runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, res, silent: true, args: ['--delete-app-data'] })
    for (const p of lookAlike) expect(readFileSync(p, 'utf-8'), `${p} stays: not one of the app's names`).toBe('mine')
    for (const p of own) expect(existsSync(p), `${p} is removed`).toBe(false)
  }, 60_000)

  // --------------- what the review of the #476 fix found

  it('on a run someone sees, a staged update in an updates folder whose path is too long to read is named in the message, whatever the choice; an updates folder with none in it is not, and the details then say there was none', () => {
    const root = join(uwork, 'un476-long-updates')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    dir(profile)
    const lad = join(profile, 'AppData', 'Local')
    // 250 characters: the data folder can be listed, its updates folder
    // ("<data>\updates\*.*") cannot. Without the look through \\?\, the
    // whole step was skipped without a word and the details said there was
    // nothing to remove. By the 260 rule (a folder the uninstaller lists has
    // "<folder>\*.*" under 260 characters, a file it deletes a path under
    // 260): "<data>\*.*" is 254, so it is listed; "<data>\updates" is 258 and
    // its "\*.*" 262, so it cannot be listed and stays, its staged update
    // with it; the caches' search, "<data>\updates\ccc-upd-*", is 268 and
    // the staged update's own "\*.*" 277, both read through \\?\. Of the
    // app's entries that can be read at this length: the file
    // "<data>\logs.db" is 258, so it is deleted (its "\*.*" would be 262: a
    // file is not listed), and "<data>\logs" is 255, its "\*.*" 259, so the
    // walk lists it, and the file "<data>\logs\a" in it is 257, so it goes.
    const data = pathOfLength(root, 250, 'AI Code Conductor')
    const updates = join(data, 'updates')
    expect(`${data}\\*.*`.length).toBe(254)
    expect(`${updates}\\*.*`.length).toBe(262)
    const staged = join(updates, 'ccc-upd-a1B2c3', 'AI-Code-Conductor-2.1.3.exe')
    file(staged, 'installer')
    const readable = [join(data, 'logs.db'), join(data, 'logs', 'a')]
    expect(readable.map((p) => p.length)).toEqual([258, 257])
    expect(`${join(data, 'logs')}\\*.*`.length).toBe(259)
    for (const p of readable) file(p, 'keep')
    const NONE = 'Found no downloaded updates, in-app browser files or installer copy to remove.'
    const LONG = `Left the downloaded updates in ${updates} as they are, because its path is too long for the uninstaller to read.`

    // Keep them: the staged update stays, said in the details and named in
    // the message, and the data stays as chosen.
    const k = runUninstall({ localAppData: lad, profile, data, remove: false })
    expect(readFileSync(staged, 'utf-8')).toBe('installer')
    expect(k.cacheDetails).toContain(LONG)
    expect(k.cacheDetails).not.toContain(NONE)
    expect(k.box).toBe([KEPT_BOX, updates].join('\n'))
    expect(k.key.data).toBe(data)

    // Remove them: the data removal cannot take the updates folder either,
    // so it names the data folder, and the updates folder follows it. Its
    // details give the updates folder's true reason: its own listing is too
    // long to read.
    const m = runUninstall({ localAppData: lad, profile, data, remove: true })
    expect(readFileSync(staged, 'utf-8')).toBe('installer')
    for (const p of readable) expect(existsSync(p), `${p}: what can be read goes`).toBe(false)
    expect(existsSync(join(data, 'logs')), 'and the folder it was in').toBe(false)
    expect(m.cacheDetails).toContain(LONG)
    expect(m.dataDetails).toContain(`Kept ${updates}, because its path is too long for the uninstaller to read.`)
    expect(m.dataDetails.filter((d) => d.startsWith(`Kept ${updates},`))).toHaveLength(1)
    expect(m.box).toBe([KEPT_BOX, data, updates].join('\n'))

    // No staged update in it, only a folder of the user's: nothing named,
    // and the details say there was none.
    rmSync(join(updates, 'ccc-upd-a1B2c3'), { recursive: true, force: true })
    file(join(updates, 'mine', 'notes.txt'), 'mine')
    const n = runUninstall({ localAppData: lad, profile, data, remove: false })
    expect(n.cacheDetails).toEqual([NONE])
    expect(n.box).toBeNull()
    expect(readFileSync(join(updates, 'mine', 'notes.txt'), 'utf-8')).toBe('mine')
  }, 120_000)

  it('on a run someone sees, a staged update is named in the message whenever a path the look reads is too long, whatever the updates folder\'s own length: under a data folder of 240 characters the updates folder can be searched but the staged update in it not read, and under one of 245 not even searched', () => {
    // Decided by the path actually read. By the 260
    // rule (a folder the uninstaller lists has "<folder>\*.*" under 260
    // characters), for a data folder of D characters: "<data>\updates\*.*"
    // is D + 12, the search "<data>\updates\ccc-upd-*" D + 18, and the
    // staged update's own "\*.*" D + 27, its name 14 characters as the app
    // makes them.
    //   D = 240: 252, 258 and 267. The updates folder is listed, passes the
    //     checks, and the search as usual finds the staged update, but its
    //     own listing cannot be read as usual: read only so, the staged
    //     update was neither removed nor named, and the details said there
    //     was none.
    //   D = 245: 257, 263 and 272. The updates folder is listed, but the
    //     search itself cannot be made as usual: made only so, it found
    //     nothing at all.
    // Each path of 260 or more is read through \\?\ now, so both are named.
    // The run is Keep, which touches nothing of the data.
    const NONE = 'Found no downloaded updates, in-app browser files or installer copy to remove.'
    for (const [length, sums] of [[240, [252, 258, 267]], [245, [257, 263, 272]]] as const) {
      const root = join(uwork, `un476-updates-band-${length}`)
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
      const profile = join(root, 'me')
      dir(profile)
      const data = pathOfLength(root, length, 'AI Code Conductor')
      const updates = join(data, 'updates')
      const update = join(updates, 'ccc-upd-a1B2c3')
      expect([`${updates}\\*.*`, `${updates}\\ccc-upd-*`, `${update}\\*.*`].map((p) => p.length), `${length}`).toEqual([...sums])
      const staged = join(update, 'x.exe')
      file(staged, 'installer')
      const r = runUninstall({ localAppData: join(profile, 'AppData', 'Local'), profile, data, remove: false })
      expect(readFileSync(staged, 'utf-8'), `${length}`).toBe('installer')
      expect(r.cacheDetails, `${length}`).toEqual([`Left the downloaded updates in ${updates} as they are, because its path is too long for the uninstaller to read.`])
      expect(r.cacheDetails, `${length}`).not.toContain(NONE)
      expect(r.box, `${length}`).toBe([KEPT_BOX, updates].join('\n'))
      expect(r.key.data, `${length}: Keep leaves the data recorded`).toBe(data)
    }
  }, 120_000)

  it('after Remove them, the data folder\'s own resources folder, the default data folder and the resources folder in it are each checked whether or not they can be listed: one that is there but cannot be read is kept, named and keeps the registry key; one that is not there is nothing to remove, its path too long to read included', () => {
    // A link to a folder that is no longer there: it cannot be listed.
    const deadLink = (link: string, root: string) => {
      const gone = join(root, `gone-${basename(link)}`)
      dir(gone)
      junction(link, gone)
      rmSync(gone, { recursive: true, force: true })
    }
    // The data folder at its default, the app's own, with the resources
    // folder recorded elsewhere, in a folder of the app's name; the data
    // folder's own resources folder a link to nothing.
    const root = join(uwork, 'un476-own-res-unreadable')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const profile = join(root, 'me')
    const lad = join(profile, 'AppData', 'Local')
    const data = join(lad, 'AI Code Conductor')
    const res = join(root, 'Elsewhere', 'AI Code Conductor')
    file(join(data, 'sessions', 'tabs.json'))
    file(join(res, 'CONFIG', 'settings.json'))
    const own = join(data, 'resources')
    deadLink(own, root)
    const r = runUninstall({ localAppData: lad, profile, data, res, remove: true })
    expect(r.dataDetails).toEqual(expect.arrayContaining([`Left ${own} as it is, because it could not be read.`, KEYS_KEPT]))
    expect(r.box).toBe([KEPT_BOX, own].join('\n'))
    expect(r.key.data, 'the data folder stays recorded').toBe(data)
    expect(readdirSync(data), 'the link itself stays').toContain('resources')
    expect(existsSync(join(data, 'sessions')), 'the rest of the data goes').toBe(false)
    expect(existsSync(res), 'the resources folder, named after the app and emptied, goes').toBe(false)

    // The default data folder, when the data folder is another one: a link
    // to nothing is kept and named; then, with a default data folder that can
    // be read, a resources folder in it that is a link to nothing.
    const root2 = join(uwork, 'un476-default-unreadable')
    rmSync(root2, { recursive: true, force: true, maxRetries: 5 })
    const profile2 = join(root2, 'me')
    const lad2 = join(profile2, 'AppData', 'Local')
    const def = join(lad2, 'AI Code Conductor')
    const data2 = join(root2, 'Chosen', 'AI Code Conductor')
    const res2 = join(data2, 'resources')
    file(join(data2, 'sessions', 'tabs.json'))
    file(join(res2, 'CONFIG', 'settings.json'))
    dir(lad2)
    deadLink(def, root2)
    const d = runUninstall({ localAppData: lad2, profile: profile2, data: data2, res: res2, remove: true })
    expect(d.dataDetails).toEqual(expect.arrayContaining([`Left ${def} as it is, because it could not be read.`, KEYS_KEPT]))
    expect(d.box).toBe([KEPT_BOX, def].join('\n'))
    expect(d.key.data).toBe(data2)
    expect(existsSync(data2), 'the chosen data folder, named after the app and emptied, goes').toBe(false)
    rmdirSync(def)
    file(join(def, 'debug', 'debug.log'))
    const defRes = join(def, 'resources')
    deadLink(defRes, root2)
    file(join(data2, 'sessions', 'tabs.json'))
    const e = runUninstall({ localAppData: lad2, profile: profile2, data: data2, res: res2, remove: true })
    expect(e.dataDetails).toEqual(expect.arrayContaining([`Left ${defRes} as it is, because it could not be read.`, KEYS_KEPT]))
    expect(e.box).toBe([KEPT_BOX, defRes].join('\n'))
    expect(existsSync(join(def, 'debug')), 'the rest of the default data folder goes').toBe(false)
    expect(readdirSync(def), 'the link itself stays').toContain('resources')

    // Not there, with a path too long to read: a data folder of 250
    // characters of the app's name, its resources folder recorded elsewhere,
    // and no resources folder of its own. Only the listing of the data
    // folder finds that, so it is nothing to remove, and the key goes. By
    // the 260 rule (a folder the uninstaller lists has "<folder>\*.*" under
    // 260 characters, a file it deletes a path under 260): "<data>\*.*" is
    // 254, so the data folder is listed, by the climb too; the own resources
    // folder, "<data>\resources", is 260 and its "\*.*" 264, so only that
    // listing can say it is not there. What the app left in the data folder
    // can all be read at this length, so the data folder empties and goes:
    // the file "<data>\logs.db" is 258, and "<data>\logs" is 255, its "\*.*"
    // 259, with the file "<data>\logs\a" in it at 257. The caches' search,
    // "<data>\updates\ccc-upd-*", is 268: through \\?\, and no updates
    // folder is there.
    const root3 = join(uwork, 'un476-own-res-long')
    rmSync(root3, { recursive: true, force: true, maxRetries: 5 })
    const profile3 = join(root3, 'me')
    dir(profile3)
    const data3 = pathOfLength(root3, 250, 'AI Code Conductor')
    const own3 = join(data3, 'resources')
    expect(own3.length).toBe(260)
    expect(`${own3}\\*.*`.length).toBe(264)
    const res3 = join(root3, 'Elsewhere', 'AI Code Conductor')
    const left3 = [join(data3, 'logs.db'), join(data3, 'logs', 'a')]
    expect(left3.map((p) => p.length)).toEqual([258, 257])
    expect(`${join(data3, 'logs')}\\*.*`.length).toBe(259)
    for (const p of left3) file(p)
    file(join(res3, 'CONFIG', 'settings.json'))
    const n = runUninstall({ localAppData: join(profile3, 'AppData', 'Local'), profile: profile3, data: data3, res: res3, remove: true })
    expect(n.dataDetails).toContain(`Nothing to remove in ${own3}: it is not there.`)
    expect(n.dataDetails).toContain(KEYS_GONE)
    expect(n.box).toBeNull()
    expect(existsSync(data3), 'the data folder, named after the app and emptied, goes').toBe(false)
    expect(n.key.data).toBeNull()
  }, 180_000)

  it('a Codex pick folder that is a link is checked in the spelling it is read with: one named with a trailing space, beside a pick folder of the name without it that stays, is left as it is, and the pick file it leads to stays', () => {
    const h = bareTree('un476-pick-link-space')
    const temp = join(h.root, 'Local', 'Temp')
    dir(temp)
    // The real one holds a file the list never writes, so it stays, and the
    // plain spelling of the link's name ("$R3", which Windows reads without
    // its trailing space) would find it there and take it for the link.
    const real = join(temp, 'ccc-codex-pick-Ab12Cd')
    file(join(real, 'pick.json'), '{}')
    file(join(real, 'notes.txt'), 'mine')
    const target = join(h.root, 'pick-target')
    file(join(target, 'pick.json'), 'keep')
    const spaced = join(temp, 'ccc-codex-pick-Ab12Cd ')
    const links = [linkNamed(temp, 'ccc-codex-pick-Ab12Cd ', target)]
    try {
      const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })
      expect(readFileSync(join(target, 'pick.json'), 'utf-8'), 'the pick file behind the link stays').toBe('keep')
      expect(readFileSync(join(real, 'pick.json'), 'utf-8')).toBe('{}')
      expect(pickDetails).toEqual([
        `Kept the Codex pick folder ${real}, because it holds something the app did not put there.`,
        `Left the Codex pick folder ${spaced} as it is, because it is a link.`,
      ])
    } finally {
      unlinkAll(links)
    }
  }, 60_000)

  it('a Codex pick folder holding a file whose name is made only of a character lstrcmpi counts as nothing is kept whole: the look at what is in it reads every name, so the pick file beside it stays too', () => {
    const h = bareTree('un476-pick-nothing-name')
    const temp = join(h.root, 'Local', 'Temp')
    dir(temp)
    const pick = join(temp, 'ccc-codex-pick-Zz99Yy')
    file(join(pick, 'pick.json'), '{}')
    // Sorted after pick.json, so a look that ended on a compare with "" read
    // pick.json, stopped at this name and took the folder for the list's own.
    file(join(pick, String.fromCharCode(0x200c)), 'mine')
    const { pickDetails } = runUninstall({ localAppData: h.lad, profile: h.root, temp, data: join(h.root, 'My Data'), res: join(h.root, 'My Resources') })
    expect(readFileSync(join(pick, 'pick.json'), 'utf-8')).toBe('{}')
    expect(readFileSync(join(pick, String.fromCharCode(0x200c)), 'utf-8')).toBe('mine')
    expect(pickDetails).toEqual([`Kept the Codex pick folder ${pick}, because it holds something the app did not put there.`])
  }, 60_000)
})

// ------------------------- the helper clean-up's end of a listed pid (#400) ---

/**
 * A probe of its own, so this case compiles against any installer.nsh that
 * has CccEndListed, an older one included: run against
 * that one, it fails on what the macro does, not on a macro the uninstall
 * probe above names and that file lacks.
 */
describe.skipIf(!MAKENSIS)('installer.nsh behavioural probe: the helper clean-up ends a listed process only while it is still that process', () => {
  let lwork = ''
  const lexe = () => join(lwork, 'probe-endlisted.exe')
  const lcfg = () => join(lwork, 'probe-endlisted.ini')
  const llog = () => join(lwork, 'probe-endlisted.log')
  const started: number[] = []

  beforeAll(() => {
    lwork = mkdtempSync(join(tmpdir(), 'ccc-nsis-listprobe-'))
    const nsi = join(lwork, 'probe-endlisted.nsi')
    writeFileSync(nsi, endListedProbeScript(lexe(), lcfg(), llog()))
    try {
      execFileSync(MAKENSIS as string, ['/V2', '/WX', nsi], { encoding: 'utf-8', stdio: 'pipe' })
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string }
      throw new Error(`makensis failed for the end-listed probe:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
    }
  }, 120_000)

  afterAll(async () => {
    for (const pid of started) await endOurs(pid)
    if (lwork) rmSync(lwork, { recursive: true, force: true, maxRetries: 5 })
  }, 60_000)

  /** A running stand-in: a copy of this Node idling in a folder of its own, with an environment of its own. */
  async function startIdle(name: string): Promise<number> {
    const folder = join(lwork, name)
    dir(folder)
    const exe = join(folder, PROBE_HELPER_EXE)
    copyFileSync(process.execPath, exe)
    const proc = spawn(exe, ['-e', IDLE], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' },
    })
    proc.unref()
    expect(proc.pid, 'the stand-in started').toBeDefined()
    started.push(proc.pid!)
    own(proc.pid!, { spawned: proc })
    await pause(500)
    expect(isAlive(proc.pid!), 'the stand-in is running').toBe(true)
    return proc.pid!
  }

  /** One run of the probe over `pid`; its log as name=value. */
  function runEndListed(pid: number, start: 'read' | 'other' | 'none'): Record<string, string> {
    writeFileSync(lcfg(), ['[probe]', `pid=${pid}`, `start=${start}`, ''].join('\r\n'))
    rmSync(llog(), { force: true })
    execFileSync(lexe(), [], { encoding: 'utf-8', stdio: 'pipe', timeout: 30_000 })
    const out: Record<string, string> = {}
    for (const line of readFileSync(llog(), 'utf-8').split(/\r?\n/)) {
      const i = line.indexOf('=')
      if (i > 0) out[line.slice(0, i)] = line.slice(i + 1)
    }
    expect(out.done, JSON.stringify(out)).toBe('1')
    return out
  }

  it('another start, or none, ends nothing; the start it was listed with ends it', async () => {
    // A listed process that ends between the scan and its turn frees its pid,
    // and Windows gives a freed pid to a new process within seconds (measured
    // on the CI runner, tests/helpers/started-processes.ts). That process has
    // a later start than the one listed, so it is left running. One stand-in
    // stands for both: listed with another start, then with none, then with
    // its own.
    const pid = await startIdle('listed')

    const other = runEndListed(pid, 'other')
    expect(other.sid, 'the probe read its own user').not.toBe('0')
    expect(other.start, 'the probe read the stand-in\'s start').toMatch(/^\d+$/)
    expect(other.list).toBe(`,${pid}:${BigInt(other.start) + BigInt(1)},`)
    expect(await waitGone(pid, 2000), 'a pid whose start is not the listed one is not ended').toBe(false)

    const none = runEndListed(pid, 'none')
    expect(none.list).toBe(`,${pid}:,`)
    expect(await waitGone(pid, 2000), 'a pid listed with no start is not ended').toBe(false)

    const read = runEndListed(pid, 'read')
    expect(read.start, 'the same process as before').toBe(other.start)
    expect(read.list).toBe(`,${pid}:${read.start},`)
    expect(await waitGone(pid), 'the process listed, with its own start, is ended').toBe(true)
  }, 60_000)
})

// ------------------------------------------- the app-running check (#319) ---

/**
 * customCheckAppRunning, which electron-builder inserts in both passes, run
 * for real against running stand-ins. It must ask only this user's copies of
 * the app from this install's folder to close, end only those that do not,
 * and leave everything else running: a same-named copy in another folder, the
 * session helper, an install that only another hive records, and, in the
 * uninstaller pass, which does not know it, the install this run replaces.
 * In a run someone can see, a copy that was asked to close and stays open
 * (the app asking whether to save its sessions) is not ended. A copy still
 * running at the end stops the run: the box answers Cancel, the installer
 * pass puts back the install location customInit saved, and the run exits
 * with code 2. Another user's copy, and this user's copy started as
 * administrator, cannot be made on a CI runner; those are the VM's (the
 * release smoke).
 *
 * Two probes. The installer pass is the 'apps' mode of the probe above, with
 * everything the hook inserts there (the commit point too), compiled as that
 * probe is. The uninstaller pass is its own, compiled as electron-builder
 * compiles that pass: BUILD_UNINSTALLER defined, the real customHeader lifted
 * for the variables both passes declare, and /WX, so a variable or label the
 * uninstaller pass would warn about fails here too. Both are silent, so the
 * boxes answer Cancel and a run that stops ends without "passed". A case that
 * needs a run someone can see sets `seen`, which CccCloseAppCopies's one
 * silent-run gate reads instead (SEEN_GATE). The app's image names are
 * stand-ins in both (PROBE_APP_EXE, PROBE_LEGACY_EXES), so a real copy of the
 * app is never reached.
 */
const APP_CHECK_UN_MACROS = [
  'customHeader',
  'CanonPathPair',
  'CccProcessIsMine',
  'CccProcessStart',
  'CccInList',
  'CccNextPair',
  'CccScanAppCopies',
  'CccCloseAppCopies',
  'customCheckAppRunning',
]

function appCheckUnProbeScript(out: string, cfg: string, log: string): string {
  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccAppCheckProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"
!include "FileFunc.nsh"

; The uninstaller pass: customHeader declares only what both passes use.
!define BUILD_UNINSTALLER
!define APP_EXECUTABLE_FILENAME "${PROBE_APP_EXE}"

Var cccProbeLog
Var cccProbeInstDir
Var cccProbeSeen

!macro CccProbeDetail TEXT
  FileWrite $cccProbeLog "detail=\${TEXT}$\\r$\\n"
  DetailPrint "\${TEXT}"
!macroend

${sandboxAppCheck(liftMacros(APP_CHECK_UN_MACROS), true)}

!insertmacro customHeader

Page instfiles

Section "probe"
  ReadINIStr $cccProbeInstDir "${cfg}" "probe" "instdir"
  ReadINIStr $cccProbeSeen "${cfg}" "probe" "seen"
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
  ; uninstaller.nsh: un.checkAppRunning, $INSTDIR the uninstaller's folder.
  StrCpy $INSTDIR $cccProbeInstDir
  !insertmacro customCheckAppRunning
  FileWrite $cccProbeLog "passed=1$\\r$\\n"
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
}

/**
 * The stand-in for a running copy: one small NSIS program, copied under each
 * name a case needs. "<exe>-ready" says its window is up: its page is made, it
 * is shown, and it has taken a message, so nothing is left to do before it can
 * take a WM_CLOSE.
 * - /window: a wizard page that waits; a WM_CLOSE cancels it the way the
 *   window's close button does, which runs .onUserAbort, so "<exe>-closed"
 *   says it closed itself and was not ended.
 * - /window-once: the same page, which closes itself as soon as it is up.
 * - /window-stay: the same page, but a WM_CLOSE leaves it open, as the app's
 *   window stays open while it asks whether to save its sessions;
 *   "<exe>-asked" says one arrived.
 * - /window-respawn: on a WM_CLOSE it first starts a fresh copy of itself
 *   (/respawned, no window), which writes its pid to "<exe>-respawned", and
 *   then closes: a pid the check's first look never saw.
 * - /exit-soon: no window; it exits by itself about 3 seconds after it starts.
 * - /churn: no window of its own to close; it makes and ends a hidden
 *   top-level window over and over, as programs starting and ending do,
 *   until "<exe>-stop" or about 2 minutes (the window list's case below).
 * - anything else: no window at all; it idles for up to 5 minutes, so only
 *   TerminateProcess ends it sooner, or "<exe>-stop": the respawned copy is
 *   known to the test only by its pid, so the test ends it with that file and
 *   never by its pid (tests/helpers/started-processes.ts, askToStop).
 */
function standInScript(out: string): string {
  return `Unicode true
SetCompress off
RequestExecutionLevel user
Name "CccAppCheckStandIn"
OutFile "${out}"
InstallDir "$TEMP\\ccc-probe-stand-in-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"
!include "FileFunc.nsh"

Page directory "" pageMade windowUp
Page instfiles

Function .onInit
  \${GetParameters} $0
  \${If} $0 != "/window"
  \${AndIf} $0 != "/window-once"
  \${AndIf} $0 != "/window-stay"
  \${AndIf} $0 != "/window-respawn"
    SetSilent silent
  \${EndIf}
  \${If} $0 == "/respawned"
    System::Call 'kernel32::GetCurrentProcessId() i .r1'
    FileOpen $2 "$EXEPATH-respawned" w
    FileWrite $2 "$1"
    FileClose $2
  \${EndIf}
FunctionEnd

; The page is made; its window is not shown and takes no message yet. This one,
; the Next button's own (WM_NOTIFY_OUTER_NEXT), it takes as soon as it can.
Function pageMade
  System::Call 'user32::PostMessageW(p $HWNDPARENT, i 0x408, p 1, p 0)'
FunctionEnd

; Next, so it took that message: show the window, say so, stay on the page.
Function windowUp
  ShowWindow $HWNDPARENT 5
  FileOpen $0 "$EXEPATH-ready" w
  FileClose $0
  \${GetParameters} $0
  \${If} $0 == "/window-once"
    SendMessage $HWNDPARENT 0x10 0 0 ; WM_CLOSE
  \${EndIf}
  Abort
FunctionEnd

Function .onUserAbort
  \${GetParameters} $0
  \${If} $0 == "/window-stay"
    FileOpen $1 "$EXEPATH-asked" w
    FileClose $1
    Abort
  \${EndIf}
  \${If} $0 == "/window-respawn"
    Exec '"$EXEPATH" /respawned'
  \${EndIf}
  FileOpen $1 "$EXEPATH-closed" w
  FileClose $1
FunctionEnd

Section "stand-in"
  \${GetParameters} $0
  \${If} $0 == "/exit-soon"
    Sleep 3000
  \${ElseIf} $0 == "/churn"
    System::Call 'kernel32::GetTickCount() i .r3'
    StrCpy $1 0
    \${Do}
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0, i 0, i 0, i 0, i 0, p 0, p 0, p 0, p 0) p .r2'
      System::Call 'user32::DestroyWindow(p r2)'
      IntOp $1 $1 + 1
      \${If} $1 >= 100
        StrCpy $1 0
        \${If} \${FileExists} "$EXEPATH-stop"
          \${ExitDo}
        \${EndIf}
        System::Call 'kernel32::GetTickCount() i .r4'
        IntOp $4 $4 - $3
        \${If} $4 > 120000
          \${ExitDo}
        \${EndIf}
      \${EndIf}
    \${Loop}
  \${Else}
    StrCpy $1 0
    \${Do}
      \${If} \${FileExists} "$EXEPATH-stop"
        \${ExitDo}
      \${EndIf}
      Sleep 1000
      IntOp $1 $1 + 1
    \${LoopUntil} $1 >= 300
  \${EndIf}
SectionEnd
`
}

/**
 * The walk CccListAppWindows replaced in 2.1.3-beta.34, kept as its mutant:
 * the same list, built from window to window with FindWindowExW, which
 * answers no window once the one it was given has closed.
 */
const FIND_WINDOW_WALK = `!macro CccListAppWindows
  StrCpy $7 ","
  StrCpy $8 0
  StrCpy $R4 0
  \${Do}
    System::Call 'user32::FindWindowExW(p 0, p r8, p 0, p 0) p .r8'
    \${If} $8 == 0
      \${ExitDo}
    \${EndIf}
    StrCpy $3 0
    System::Call 'user32::GetWindowThreadProcessId(p r8, *i .r3)'
    \${If} $3 != 0
      !insertmacro CccInList "$3" $6
      \${If} $6 == 1
        StrCpy $7 "$7$8:$3,"
      \${EndIf}
    \${EndIf}
    IntOp $R4 $R4 + 1
    \${If} $R4 >= 20000
      \${ExitDo}
    \${EndIf}
  \${Loop}
!macroend`

/**
 * CccListAppWindows alone, `rounds` times in one run, for the processes the
 * ini's `pids` names (",pid,"): each round writes how many of the windows it
 * listed are an NSIS wizard's own (class #32770), how many it listed in all,
 * and their classes in the order listed (Z-order, top first), one line a
 * round: "dialogs=1 windows=2 classes=IME|#32770|". With `walk`, the macro is
 * FIND_WINDOW_WALK instead.
 */
function windowListProbeScript(out: string, cfg: string, log: string, walk: boolean): string {
  const lifted = liftMacros(['CccListAppWindows', 'CccNextPair'])
  const macros = walk ? lifted.replace(/^!macro CccListAppWindows\b[\s\S]*?^!macroend/m, () => FIND_WINDOW_WALK) : lifted
  if (walk === (macros === lifted)) throw new Error('the window list probe does not hold the macro it should')
  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccWindowListProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"

${macros}

Section "probe"
  ClearErrors
  FileOpen $9 "${log}" w
  ReadINIStr $R1 "${cfg}" "probe" "pids"
  ReadINIStr $R9 "${cfg}" "probe" "rounds"
  StrCpy $R6 0
  \${Do}
    !insertmacro CccListAppWindows
    StrCpy $R5 0
    StrCpy $R2 0
    StrCpy $R3 ""
    StrCpy $R4 1
    \${Do}
      !insertmacro CccNextPair "$7" $R4 $8 $3
      \${If} $8 == ""
        \${ExitDo}
      \${EndIf}
      StrCpy $4 ""
      System::Call 'user32::GetClassNameW(p r8, w .r4, i 256) i'
      IntOp $R2 $R2 + 1
      StrCpy $R3 "$R3$4|"
      \${If} $4 == "#32770"
        IntOp $R5 $R5 + 1
      \${EndIf}
    \${Loop}
    FileWrite $9 "dialogs=$R5 windows=$R2 classes=$R3$\\r$\\n"
    IntOp $R6 $R6 + 1
  \${LoopUntil} $R6 >= $R9
  FileWrite $9 "done=1$\\r$\\n"
  FileClose $9
SectionEnd
`
}

/** One value under the probe key, or null when it is not there. */
function regGet(sub: string, name: string): string | null {
  try {
    const out = execFileSync('reg', ['query', `${PROBE_REG_KEY}\\${sub}`, '/v', name], { encoding: 'utf-8', stdio: 'pipe' })
    const m = out.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, 'm'))
    return m ? m[1].trim() : null
  } catch {
    return null
  }
}

describe.skipIf(!MAKENSIS)('installer.nsh behavioural probe: the app check closes only this user\'s copies from this install\'s folder', () => {
  let awork = ''
  const standIn = () => join(awork, 'stand-in.exe')
  const instProbe = () => join(awork, 'probe-apps-inst.exe')
  const unProbe = () => join(awork, 'probe-apps-un.exe')
  const acfg = () => join(awork, 'probe-apps.ini')
  const alog = () => join(awork, 'probe-apps.log')
  const listProbe = (walk: boolean) => join(awork, walk ? 'probe-windows-walk.exe' : 'probe-windows.exe')
  const lcfg = () => join(awork, 'probe-windows.ini')
  const llog = () => join(awork, 'probe-windows.log')
  const started: number[] = []

  function compileTo(name: string, script: string, wx: boolean) {
    const nsi = join(awork, `${name}.nsi`)
    writeFileSync(nsi, script)
    try {
      execFileSync(MAKENSIS as string, wx ? ['/V2', '/WX', nsi] : ['/V2', nsi], { encoding: 'utf-8', stdio: 'pipe' })
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string }
      throw new Error(`makensis failed for ${name}:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
    }
  }

  beforeAll(() => {
    awork = mkdtempSync(join(tmpdir(), 'ccc-nsis-appprobe-'))
    regClear()
    compileTo('stand-in', standInScript(standIn()), false)
    compileTo('probe-apps-inst', probeScript('apps', instProbe(), acfg(), alog()), false)
    // /WX, as electron-builder compiles the uninstaller pass.
    compileTo('probe-apps-un', appCheckUnProbeScript(unProbe(), acfg(), alog()), true)
    compileTo('probe-windows', windowListProbeScript(listProbe(false), lcfg(), llog(), false), true)
    compileTo('probe-windows-walk', windowListProbeScript(listProbe(true), lcfg(), llog(), true), true)
    // The first such window on a machine has Windows read its text input and
    // folder box code from disk, over 200 reads. On a busy disk those take many
    // seconds, in which a copy neither shows its window nor closes, which is
    // most likely why the first case's copy was ended (#923). This copy has them
    // read here, before a case times one.
    const began = Date.now()
    const run = spawnSync(standIn(), ['/window-once'], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 90_000,
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows', TEMP: awork, TMP: awork },
    })
    const how = `error ${run.error?.message ?? 'none'}, exit ${run.status}, after ${Date.now() - began} ms`
    expect(existsSync(`${standIn()}-closed`), `the stand-in opened its window and closed it (${how})`).toBe(true)
  }, 120_000)

  afterAll(async () => {
    for (const pid of started) await endOurs(pid)
    regClear()
    // A stand-in's program file stays locked for a moment after it ends.
    if (awork) rmSync(awork, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
  }, 60_000)

  type Window = boolean | 'stay' | 'respawn' | 'exit-soon' | 'churn'
  const WINDOW_ARGS: Record<string, string[]> = { true: ['/window'], false: [], stay: ['/window-stay'], respawn: ['/window-respawn'], 'exit-soon': ['/exit-soon'], churn: ['/churn'] }

  /** A copy of the stand-in as `folder\name`, started as this user, with an environment of its own. */
  async function startCopy(folder: string, name: string, window: Window): Promise<{ pid: number; exe: string }> {
    dir(folder)
    const exe = join(folder, name)
    copyFileSync(standIn(), exe)
    const proc = spawn(exe, WINDOW_ARGS[String(window)], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows', TEMP: awork, TMP: awork },
    })
    proc.unref()
    expect(proc.pid, `${name} started`).toBeDefined()
    started.push(proc.pid!)
    own(proc.pid!, { spawned: proc })
    if (window === true || window === 'stay' || window === 'respawn') expect(await waitFor(() => existsSync(`${exe}-ready`), 10_000), `${name}'s window is up`).toBe(true)
    else await pause(500)
    expect(isAlive(proc.pid!), `${name} is running before the check`).toBe(true)
    return { pid: proc.pid!, exe }
  }

  /** Ends the stand-ins a case left running. */
  async function endAll(pids: number[]) {
    for (const pid of pids) await endOurs(pid)
  }

  /**
   * One app check, in the installer or the uninstaller pass. `record` is the
   * replaced install's uninstaller as its uninstall record names it in the
   * hive this run installs to (the probe key; SHELL_CONTEXT is the user's
   * here); `legacyUninstaller` is customInit's capture, which can come from
   * another hive. `seen` runs CccCloseAppCopies as in a run someone can see;
   * `savedInstallLocation` is what customInit saved for a Cancel to put back
   * (installer pass). `installMode` is the run's ("CurrentUser" unless the
   * case says "all"), and `pending` the removals Windows has waiting for its
   * next restart, as PendingFileRenameOperations holds them (the probe key's
   * stand-in for it). Returns the log, the details list, how long it took,
   * the exit code, and the install location in the probe key afterwards.
   */
  function runAppCheck(pass: 'installer' | 'uninstaller', cfg: { instdir: string; legacyUninstaller: string; record?: string; seen?: boolean; savedInstallLocation?: string; installMode?: 'all' | 'CurrentUser'; pending?: string[] }) {
    regClear()
    if (cfg.record) regSet('Uninstall', 'UninstallString', `"${cfg.record}" /currentuser`)
    if (cfg.pending) regSetPending(awork, cfg.pending)
    writeFileSync(acfg(), [
      '[probe]',
      `instdir=${cfg.instdir}`,
      `legacyUninstaller=${cfg.legacyUninstaller}`,
      `seen=${cfg.seen ? 1 : 0}`,
      `savedInstallLocation=${cfg.savedInstallLocation ?? ''}`,
      `installMode=${cfg.installMode ?? 'CurrentUser'}`,
      '',
    ].join('\r\n'))
    rmSync(alog(), { force: true })
    const t0 = Date.now()
    let status: number | null = null
    let restored: string | null = null
    try {
      const run = spawnSync(pass === 'installer' ? instProbe() : unProbe(), [], { encoding: 'utf-8', stdio: 'pipe', timeout: 60_000 })
      if (run.error) throw run.error
      status = run.status
      restored = regGet('Install', 'InstallLocation')
    } finally {
      regClear()
    }
    const ms = Date.now() - t0
    const log = readFileSync(alog(), 'utf-8')
    const details = log.split(/\r?\n/).filter((l) => l.startsWith('detail=')).map((l) => l.slice('detail='.length))
    return { log, ms, details, status, restored }
  }

  const leftFrom = (name: string, pid: number) =>
    new RegExp(`^Left ${escapeRegExp(name)} \\(process ${pid}\\) running from .+\\\\${escapeRegExp(name)}, which is not this install's folder\\.$`, 'i')
  const ASKED = new RegExp(`^Windows of ${escapeRegExp(PRODUCT_NAME)} asked to close: [1-9]\\d*\\.$`)
  const ENDS = /^(Ended process|Could not end process|Did not end process)/

  for (const pass of ['installer', 'uninstaller'] as const) {
    it(`${pass} pass: closes this user's copies from this install's folder, ends the one that will not close, and leaves the rest running`, async () => {
      const root = join(awork, `apps-${pass}`)
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
      const install = join(root, 'Programs', 'AI Code Conductor')
      const replaced = join(root, 'Programs', 'Claude Command Center')
      const elsewhere = join(root, 'Elsewhere')
      const legacy1 = PROBE_LEGACY_EXES['Claude Command Center.exe']

      // This install's: one that closes on WM_CLOSE, and one with no window
      // under an old image name, which only TerminateProcess ends.
      const windowed = await startCopy(install, PROBE_APP_EXE, true)
      const windowless = await startCopy(install, legacy1, false)
      // Not this install's: the same name from another folder, with a window
      // that a stray WM_CLOSE would close, and the session helper in this very
      // folder.
      const outside = await startCopy(elsewhere, PROBE_APP_EXE, true)
      const helper = await startCopy(install, 'aicc-helper.exe', false)
      // The install this run replaces (a pre-rename one): only the installer
      // pass knows its folder, from its uninstall record in this run's hive.
      const old = await startCopy(replaced, legacy1, false)

      const uninstaller = join(replaced, 'Uninstall Claude Command Center.exe')
      const { log, ms, details, status, restored } = runAppCheck(pass, { instdir: install, legacyUninstaller: uninstaller, record: uninstaller })
      const all = details.join('\n')

      expect(log, all).toContain('passed=1')
      expect(status, all).toBe(0)
      expect(restored, 'nothing is put back when the check passes').toBe(null)
      expect(details.filter((d) => ASKED.test(d)), all).toHaveLength(1)
      expect(details, all).toContain(`No copy of ${PRODUCT_NAME} is running from this install's folder. Proceeding.`)
      // Closed itself on WM_CLOSE, so it was not ended. Its "-closed" file is
      // written before it exits (.onUserAbort), so a copy gone without it was
      // ended: the details list, shown whole, then says by which step
      // (2.1.3-beta.34: run 48623025819 stopped at the file, with no list).
      expect(details.filter((d) => d.startsWith(`Ended process ${windowed.pid},`)), all).toEqual([])
      expect(await waitGone(windowed.pid), 'the copy with a window closed').toBe(true)
      expect(existsSync(`${windowed.exe}-closed`), `it closed through its own close, not TerminateProcess:\n${all}`).toBe(true)
      // Ended after the 5 second wait.
      expect(await waitGone(windowless.pid), 'the copy with no window was ended').toBe(true)
      expect(details, all).toContain(`Ended process ${windowless.pid}, which did not close within 5 seconds.`)
      expect(ms, 'it waited for the copies to close').toBeGreaterThanOrEqual(4500)
      expect(ms, 'and then stopped').toBeLessThan(30_000)
      expect(existsSync(`${windowless.exe}-closed`)).toBe(false)
      // Left running, and the details list says why.
      expect(isAlive(outside.pid), 'the same name in another folder keeps running').toBe(true)
      expect(existsSync(`${outside.exe}-closed`), 'no WM_CLOSE reached its window').toBe(false)
      expect(details.some((d) => leftFrom(PROBE_APP_EXE, outside.pid).test(d)), all).toBe(true)
      expect(isAlive(helper.pid), 'the session helper keeps running').toBe(true)
      expect(all).not.toMatch(/aicc-helper/i)
      expect(all).not.toContain(`process ${helper.pid})`)
      if (pass === 'installer') {
        expect(await waitGone(old.pid), 'the replaced install\'s copy was ended').toBe(true)
        expect(details, all).toContain(`Ended process ${old.pid}, which did not close within 5 seconds.`)
      } else {
        expect(isAlive(old.pid), 'the uninstaller pass leaves the replaced install\'s copy alone').toBe(true)
        expect(details.some((d) => leftFrom(legacy1, old.pid).test(d)), all).toBe(true)
      }

      await endAll([outside.pid, helper.pid, old.pid])
    }, 90_000)
  }

  // 2.1.3-beta.34 (CI run 48623025819): the installer pass ended the copy
  // with a window, which closes on WM_CLOSE. The likely cause: its wizard
  // window was not asked, because the list of windows was a walk from window
  // to window (FindWindowExW), which ends where the window it stands on has
  // closed, as hidden windows of programs starting and ending do all the time
  // on a busy machine. That run printed no details list, so a copy that was
  // asked and did not close within 5 s is not ruled out. Its "asked to close"
  // line passed, counting at least one window, so if the walk was the cause
  // it listed another window of this install's copies before it ended. Here
  // one program makes and ends such a window over and over while the list is
  // taken LIST_ROUNDS times: every list holds the copy's wizard window. The
  // walk it replaced (FIND_WINDOW_WALK), taken the same way, misses it. The
  // copy's own windows in each list are logged, top first, with how often the
  // walk still listed another of them when it missed the wizard window.
  const LIST_ROUNDS = 40
  it('the window list holds the copy\'s window every time while another program makes and ends top-level windows; the walk it replaced does not', async () => {
    const root = join(awork, 'apps-churn')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const windowed = await startCopy(join(root, 'Programs', 'AI Code Conductor'), PROBE_APP_EXE, true)
    const churn = await startCopy(join(root, 'Elsewhere'), 'ccc-probe-churn.exe', 'churn')
    // One list: its wizard windows, all the copy's windows, their classes top first.
    type Round = { dialogs: number; windows: number; classes: string }
    const take = (walk: boolean): Round[] => {
      writeFileSync(lcfg(), ['[probe]', `pids=,${windowed.pid},`, `rounds=${LIST_ROUNDS}`, ''].join('\r\n'))
      rmSync(llog(), { force: true })
      const run = spawnSync(listProbe(walk), [], { encoding: 'utf-8', stdio: 'pipe', timeout: 40_000 })
      if (run.error) throw run.error
      const log = readFileSync(llog(), 'utf-8')
      expect(log, `${walk ? 'the walk' : 'the list'} ran every round`).toContain('done=1')
      return log.split(/\r?\n/)
        .map((l) => /^dialogs=(\d+) windows=(\d+) classes=(.*)$/.exec(l))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => ({ dialogs: Number(m[1]), windows: Number(m[2]), classes: m[3] }))
    }
    const missed = (rounds: Round[]) => rounds.filter((r) => r.dialogs === 0)
    const orders = (rounds: Round[]) => [...new Set(rounds.map((r) => r.classes || '(none)'))].join(', ')
    try {
      expect(isAlive(churn.pid), 'the window maker is running').toBe(true)
      const listed = take(false)
      const walked = take(true)
      expect(isAlive(churn.pid), 'the window maker ran throughout').toBe(true)
      console.log(`[nsis-probe] window list while another program makes and ends windows: EnumWindows missed the copy's window in ${missed(listed).length} of ${listed.length} lists; the FindWindowExW walk in ${missed(walked).length} of ${walked.length}`)
      console.log(`[nsis-probe] the copy's own top-level windows, top first, in the EnumWindows lists: ${orders(listed)}; the walk's lists that missed its wizard window still held another of its windows in ${missed(walked).filter((r) => r.windows > 0).length} of ${missed(walked).length} (${orders(missed(walked))})`)
      expect(listed, 'one list a round').toHaveLength(LIST_ROUNDS)
      expect(missed(listed).length, 'lists without the copy\'s wizard window').toBe(0)
      // Verify the verifier: the same rounds miss it with the walk.
      expect(walked, 'one walk a round').toHaveLength(LIST_ROUNDS)
      expect(missed(walked).length, 'the walk it replaced misses the window in some round').toBeGreaterThan(0)
    } finally {
      await endAll([churn.pid, windowed.pid])
    }
  }, 120_000)

  for (const pass of ['installer', 'uninstaller'] as const) {
    it(`${pass} pass, in a run someone can see: a copy that stays open when asked to close is not ended, nor is any other, and the box stops the run`, async () => {
      // The app, asked to close with sessions open, asks whether to save them
      // and stays open meanwhile. Ending it 5 seconds later would cut that
      // answer off, so nothing is ended: the box asks the user to answer it
      // and Retry. Here the box answers Cancel, as a silent run's does.
      const root = join(awork, `apps-seen-${pass}`)
      rmSync(root, { recursive: true, force: true, maxRetries: 5 })
      const install = join(root, 'Programs', 'AI Code Conductor')
      const stays = await startCopy(install, PROBE_APP_EXE, 'stay')
      const windowless = await startCopy(install, PROBE_LEGACY_EXES['Claude Command Center.exe'], false)
      const saved = join(root, 'Programs', 'Saved Install Location')

      const { log, ms, details, status, restored } = runAppCheck(pass, { instdir: install, legacyUninstaller: '', seen: true, savedInstallLocation: saved })
      const all = details.join('\n')

      expect(existsSync(`${stays.exe}-asked`), 'it was asked to close').toBe(true)
      expect(isAlive(stays.pid), 'and was not ended while it asks').toBe(true)
      expect(isAlive(windowless.pid), 'nothing else is ended either').toBe(true)
      expect(details.filter((d) => ENDS.test(d)), all).toEqual([])
      expect(details.filter((d) => ASKED.test(d)), all).toHaveLength(1)
      expect(details, all).toContain(`${PRODUCT_NAME} was asked to close and is still open. It may be asking whether to save your sessions, so it was not ended.`)
      expect(ms, 'it waited 5 seconds first').toBeGreaterThanOrEqual(4500)
      // What is still running, then the stop.
      expect(details, all).toContain(`Still running from this install's folder: ${PROBE_APP_EXE} (process ${stays.pid}).`)
      expect(log, all).not.toContain('passed=1')
      expect(status, all).toBe(2)
      expect(details.some((d) => d.startsWith(`No copy of ${PRODUCT_NAME} is running`)), all).toBe(false)
      if (pass === 'installer') {
        expect(details, all).toContain(`${PRODUCT_NAME} is still running, so nothing was installed.`)
        expect(restored, 'Cancel put back the install location customInit saved').toBe(saved)
      } else {
        expect(details, all).toContain(`${PRODUCT_NAME} is still running, so nothing was removed.`)
      }

      await endAll([stays.pid, windowless.pid])
    }, 90_000)
  }

  it('installer pass, silent: a copy that stays open is ended, and a copy that starts again after the first look stops the run, so Cancel puts the saved install location back', async () => {
    const root = join(awork, 'apps-cancel')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Programs', 'AI Code Conductor')
    // Closes on WM_CLOSE, but first starts a fresh copy of itself: a pid the
    // first look never saw, so the check cannot end it.
    const respawner = await startCopy(install, PROBE_APP_EXE, 'respawn')
    // Stays open on WM_CLOSE. A silent run has nobody to answer, so it is ended.
    const stays = await startCopy(install, PROBE_LEGACY_EXES['Claude Command Center.exe'], 'stay')
    const saved = join(root, 'Programs', 'Saved Install Location')

    const { log, details, status, restored } = runAppCheck('installer', { instdir: install, legacyUninstaller: '', savedInstallLocation: saved })
    const all = details.join('\n')

    const pidFile = `${respawner.exe}-respawned`
    expect(await waitFor(() => existsSync(pidFile) && /^\d+$/.test(readFileSync(pidFile, 'utf-8').trim()), 5000), 'the fresh copy started').toBe(true)
    const again = Number(readFileSync(pidFile, 'utf-8').trim())
    expect(again, 'its pid').toBeGreaterThan(0)
    started.push(again)
    // Known only by number: it ends itself on "<exe>-stop" (the stand-in's idle loop).
    own(again, { stoppable: { pid: again, stopFile: `${respawner.exe}-stop`, image: PROBE_APP_EXE } })
    expect(await waitGone(respawner.pid), 'the first copy closed itself').toBe(true)
    expect(existsSync(`${respawner.exe}-closed`)).toBe(true)
    expect(isAlive(again), 'the fresh copy is still running').toBe(true)
    expect(existsSync(`${stays.exe}-asked`)).toBe(true)
    expect(await waitGone(stays.pid), 'the copy that stayed open was ended').toBe(true)
    expect(details, all).toContain(`Ended process ${stays.pid}, which did not close within 5 seconds.`)
    expect(details, all).toContain(`Still running from this install's folder: ${PROBE_APP_EXE} (process ${again}).`)
    expect(details, all).toContain(`${PRODUCT_NAME} is still running, so nothing was installed.`)
    expect(details.some((d) => d.startsWith(`No copy of ${PRODUCT_NAME} is running`)), all).toBe(false)
    expect(log, all).not.toContain('passed=1')
    expect(status, all).toBe(2)
    expect(restored, 'Cancel put back the install location customInit saved').toBe(saved)

    await endAll([again])
  }, 90_000)

  it('installer pass: an install recorded only in another hive is not this run\'s, so its copy keeps running', async () => {
    // customInit's capture falls back to the other hives for the sweep's
    // proof of ownership. On a per-user run it can name an all-users install
    // that this run neither uninstalls nor sweeps: no record of it in this
    // run's hive, so its copy is not this install's.
    const root = join(awork, 'apps-other-hive')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Programs', 'AI Code Conductor')
    dir(install)
    const machineWide = join(root, 'Program Files', 'AI Code Conductor')
    const other = await startCopy(machineWide, PROBE_APP_EXE, true)

    const { log, ms, details, status } = runAppCheck('installer', { instdir: install, legacyUninstaller: join(machineWide, 'Uninstall AI Code Conductor.exe') })
    const all = details.join('\n')

    expect(log, all).toContain('passed=1')
    expect(status, all).toBe(0)
    expect(ms, 'no wait').toBeLessThan(4000)
    expect(isAlive(other.pid), 'the other install\'s copy keeps running').toBe(true)
    expect(existsSync(`${other.exe}-closed`), 'and is not asked to close').toBe(false)
    expect(details.some((d) => leftFrom(PROBE_APP_EXE, other.pid).test(d)), all).toBe(true)

    await endAll([other.pid])
  }, 60_000)

  it('goes straight on when none of this install\'s copies runs, and leaves the others running', async () => {
    const root = join(awork, 'apps-none')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Programs', 'AI Code Conductor')
    dir(install)
    const outside = await startCopy(join(root, 'Elsewhere'), PROBE_APP_EXE, true)
    const helper = await startCopy(install, 'aicc-helper.exe', false)

    const { log, ms, details, status } = runAppCheck('uninstaller', { instdir: install, legacyUninstaller: '' })
    const all = details.join('\n')

    expect(log, all).toContain('passed=1')
    expect(status, all).toBe(0)
    expect(ms, 'no wait').toBeLessThan(4000)
    expect(isAlive(outside.pid)).toBe(true)
    expect(existsSync(`${outside.exe}-closed`), 'no WM_CLOSE reached a window of another folder\'s copy').toBe(false)
    expect(isAlive(helper.pid)).toBe(true)
    expect(details.some((d) => leftFrom(PROBE_APP_EXE, outside.pid).test(d)), all).toBe(true)
    expect(details.filter((d) => ENDS.test(d) || ASKED.test(d)), all).toEqual([])
    expect(details, all).toContain(`No copy of ${PRODUCT_NAME} is running from this install's folder. Proceeding.`)

    await endAll([outside.pid, helper.pid])
  }, 60_000)

  // ---- A removal waiting for the next restart ----------
  // An all-users uninstall sets what another user's running copy held to go at
  // the next restart (CccReportLeftFiles). An install into the same folder
  // before that restart would lose the new files at those paths, so an
  // all-users install stops first (CccStopOnPendingRemoval, CccPendingRemovalIn
  // over the probe key's stand-in for PendingFileRenameOperations).
  const STOPPED_FOR_RESTART = (instdir: string) =>
    `An earlier uninstall set files in ${instdir} to be removed when Windows next restarts, so nothing was installed. Restart Windows, then run Setup again.`

  it('installer pass, all users: a removal an earlier uninstall set for the next restart in this install\'s folder stops the run before anything else, and puts the saved install location back', async () => {
    const root = join(awork, 'apps-pending')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Program Files', 'AI Code Conductor')
    dir(install)
    // A copy from this folder: the stop comes before the app check, so it is not asked to close.
    const copy = await startCopy(install, PROBE_APP_EXE, true)
    const saved = join(root, 'Program Files', 'Saved Install Location')
    // As RMDir /REBOOTOK leaves it: each path, then "" (removed, not moved).
    const pending = [`\\??\\${join(root, 'Elsewhere', 'x.dll')}`, '', `\\??\\${join(install, 'resources', 'app.asar')}`, '', `\\??\\${install}`, '']

    const { log, details, status, restored } = runAppCheck('installer', { instdir: install, legacyUninstaller: '', savedInstallLocation: saved, installMode: 'all', pending })
    const all = details.join('\n')

    expect(details, all).toContain(STOPPED_FOR_RESTART(install))
    expect(log, all).not.toContain('passed=1')
    expect(status, all).toBe(2)
    expect(restored, 'the stop put back the install location customInit saved').toBe(saved)
    expect(details.filter((d) => ASKED.test(d) || ENDS.test(d)), all).toEqual([])
    expect(details.some((d) => d.startsWith(`No copy of ${PRODUCT_NAME} is running`)), all).toBe(false)
    expect(isAlive(copy.pid), 'the app check never ran').toBe(true)
    expect(existsSync(`${copy.exe}-closed`)).toBe(false)

    await endAll([copy.pid])
  }, 60_000)

  // Windows 11 (build 22621) was seen to write every entry of the list with a
  // "*1" before its "\??\" ("*1\??\C:\Program Files\..."), in both registry
  // views. Where a rename's "!" goes in that form was not seen, so a "!" is
  // tried on either side of the "*1"; a longer number after the "*" is tried too.
  it('installer pass, all users: a removal written as "*1\\??\\<path>", for a file in this install\'s folder, for the folder itself, or a rename into it, stops the run too', async () => {
    const root = join(awork, 'apps-pending-star')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Program Files', 'AI Code Conductor')
    dir(install)
    const saved = join(root, 'Program Files', 'Saved Install Location')
    const elsewhere = (name: string) => `*1\\??\\${join(root, 'Elsewhere', name)}`
    const cases: Array<[string, string[]]> = [
      ['a file inside it', [elsewhere('x.dll'), '', `*1\\??\\${join(install, 'resources', 'app.asar')}`, '']],
      ['the folder itself', [elsewhere('x.dll'), '', `*1\\??\\${install}`, '']],
      ['the folder itself, a longer number after the "*"', [`*12\\??\\${install}`, '']],
      ['a rename into it, its "!" before the "*1"', [elsewhere('old.dll'), `!*1\\??\\${join(install, 'new.dll')}`]],
      ['a rename into it, its "!" after the "*1"', [elsewhere('old.dll'), `*1!\\??\\${join(install, 'new.dll')}`]],
    ]
    for (const [what, pending] of cases) {
      const { log, details, status, restored } = runAppCheck('installer', { instdir: install, legacyUninstaller: '', savedInstallLocation: saved, installMode: 'all', pending })
      const all = `${what}: ${details.join('\n')}`
      expect(details, all).toContain(STOPPED_FOR_RESTART(install))
      expect(log, all).not.toContain('passed=1')
      expect(status, all).toBe(2)
      expect(restored, all).toBe(saved)
    }
  }, 60_000)

  it('installer pass: removals waiting elsewhere, a rename into another folder, a folder whose name only starts the same (plain or written as "*1\\??\\<path>"), or a per-user install, do not stop it', async () => {
    const root = join(awork, 'apps-pending-elsewhere')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const install = join(root, 'Program Files', 'AI Code Conductor')
    dir(install)
    const pending = [
      `\\??\\${join(root, 'Elsewhere', 'x.dll')}`, '',
      `\\??\\${join(root, 'Elsewhere', 'old.dll')}`, `!\\??\\${join(root, 'Elsewhere', 'new.dll')}`,
      `\\??\\${install} Beta\\app.asar`, '',
      // The same, as Windows 11 was seen to write them.
      `*1\\??\\${join(root, 'Elsewhere', 'y.dll')}`, '',
      `*1\\??\\${join(root, 'Elsewhere', 'old2.dll')}`, `!*1\\??\\${join(root, 'Elsewhere', 'new2.dll')}`,
      `*1\\??\\${install} Beta`, '',
    ]
    for (const installMode of ['all', 'CurrentUser'] as const) {
      const { log, details, status } = runAppCheck('installer', { instdir: install, legacyUninstaller: '', installMode, pending })
      const all = details.join('\n')
      expect(log, `${installMode}: ${all}`).toContain('passed=1')
      expect(status, all).toBe(0)
      expect(details.some((d) => d.startsWith('An earlier uninstall set files')), all).toBe(false)
      expect(details.some((d) => d.startsWith('Could not read what Windows will remove')), all).toBe(false)
    }
    // A per-user install is never checked: even a removal in its own folder does not stop it.
    const own = runAppCheck('installer', { instdir: install, legacyUninstaller: '', installMode: 'CurrentUser', pending: [`\\??\\${install}\\app.asar`, '', `*1\\??\\${install}\\app.asar`, ''] })
    expect(own.log, own.details.join('\n')).toContain('passed=1')
    // With nothing waiting at all (no value), it goes straight on too.
    const none = runAppCheck('installer', { instdir: install, legacyUninstaller: '', installMode: 'all' })
    expect(none.log, none.details.join('\n')).toContain('passed=1')
    expect(none.details.some((d) => d.startsWith('Could not read what Windows will remove')), none.details.join('\n')).toBe(false)
  }, 60_000)

  // ---- Why an end failed: CccWhyNotEnded, for real ----
  // The app check's step 3 holds a copy open, checks it, then ends it through
  // that handle; when the end fails it inserts CccWhyNotEnded with the error
  // the call left (installer-branding-guard.test.ts pins that). This probe
  // does the same open and end, then inserts the macro. Compiled here, not in
  // beforeAll, so a missing macro fails only these cases.
  //
  // The probe's two waits (the exit code, then the signal that the process is
  // gone) share ONE budget, `budgetMs` in the ini (30,000 when it is absent),
  // measured with GetTickCount: the signal wait gets what is left, never less
  // than 0. Apart, each had 30 s, together 60 s, which is what spawnSync and a
  // case allowed then, so a copy that never exited ended in a spawn timeout
  // with no log of why. Test harness only:
  // build/installer.nsh is not changed.
  const whyProbe = () => join(awork, 'probe-why.exe')
  const wcfg = () => join(awork, 'probe-why.ini')
  const wlog = () => join(awork, 'probe-why.log')
  let whyCompiled = false

  function whyProbeScript(out: string, cfg: string, log: string): string {
    const lifted = liftMacros(['CccWhyNotEnded']).replace(/^(\s*)DetailPrint\b/gm, '$1!insertmacro CccProbeDetail')
    if (/\bDetailPrint\b/.test(lifted)) throw new Error('the why probe has a detail line it cannot read')
    return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccWhyProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"

Var cccProbeLog
Var whyBudget
Var whyStart
Var whyNow
Var whyElapsed
Var whyLeft

!macro CccProbeDetail TEXT
  FileWrite $cccProbeLog "detail=\${TEXT}$\\r$\\n"
!macroend

${lifted}

Section "probe"
  ReadINIStr $3 "${cfg}" "why" "pid"
  ReadINIStr $4 "${cfg}" "why" "rights"
  ReadINIStr $5 "${cfg}" "why" "waitExit"
  ReadINIStr $whyBudget "${cfg}" "why" "budgetMs"
  \${If} $whyBudget == ""
    StrCpy $whyBudget 30000
  \${EndIf}
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
  StrCpy $8 0
  \${If} $4 != "none"
    System::Call 'kernel32::OpenProcess(i $4, i 0, i $3) p .r8'
  \${EndIf}
  FileWrite $cccProbeLog "opened=$8$\\r$\\n"
  \${If} $5 == "1"
    ; The one budget both waits share, measured from here. The time elapsed is always the difference of two tick counts, which stays right when the count wraps (about every 49 days) or reads as a negative number.
    System::Call 'kernel32::GetTickCount() i .s'
    Pop $whyStart
    ; Until it has exited by itself, through the handle held, or the budget is spent.
    \${Do}
      System::Call 'kernel32::GetExitCodeProcess(p r8, *i .r1) i .r2'
      \${If} $2 == 0
      \${OrIf} $1 != 259
        \${ExitDo}
      \${EndIf}
      System::Call 'kernel32::GetTickCount() i .s'
      Pop $whyNow
      IntOp $whyElapsed $whyNow - $whyStart
      \${If} $whyElapsed >= $whyBudget
        \${ExitDo}
      \${EndIf}
      Sleep 100
    \${Loop}
    FileWrite $cccProbeLog "exitcode=$1$\\r$\\n"
    ; Windows sets the exit code before it signals the process object, and TerminateProcess fails only once the process has terminated (ExitProcess and TerminateProcess docs), so wait for the signal too, through a second, SYNCHRONIZE-only handle ($8 keeps the pid this process's), for what is left of the budget and never less than 0 (258, WAIT_TIMEOUT, when that is not enough).
    System::Call 'kernel32::OpenProcess(i 0x00100000, i 0, i $3) p .r9'
    System::Call 'kernel32::GetTickCount() i .s'
    Pop $whyNow
    IntOp $whyElapsed $whyNow - $whyStart
    IntOp $whyLeft $whyBudget - $whyElapsed
    \${If} $whyLeft < 0
      StrCpy $whyLeft 0
    \${EndIf}
    FileWrite $cccProbeLog "left=$whyLeft$\\r$\\n"
    System::Call 'kernel32::WaitForSingleObject(p r9, i $whyLeft) i .r0'
    FileWrite $cccProbeLog "signaled=$0$\\r$\\n"
    \${If} $9 != 0
      System::Call 'kernel32::CloseHandle(p r9)'
    \${EndIf}
  \${EndIf}
  ; The end, as CccCloseAppCopies step 3 makes it.
  System::Call 'kernel32::TerminateProcess(p r8, i 1) i .r6 ?e'
  Pop $7
  FileWrite $cccProbeLog "terminated=$6$\\r$\\n"
  FileWrite $cccProbeLog "error=$7$\\r$\\n"
  \${If} $6 == 0
    !insertmacro CccWhyNotEnded "$3" $8 $7
  \${EndIf}
  \${If} $8 != 0
    System::Call 'kernel32::CloseHandle(p r8)'
  \${EndIf}
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
  }

  /** The why probe, compiled once, before a case starts its copy. */
  function compileWhy() {
    if (!whyCompiled) {
      compileTo('probe-why', whyProbeScript(whyProbe(), wcfg(), wlog()), false)
      whyCompiled = true
    }
  }

  /**
   * Open `pid` with `rights` ("none": no handle at all), wait for it to exit
   * (exit code set, then process object signaled) when `waitExit`, end it, and
   * read why that failed. `budgetMs` is the one bound the two waits share (the
   * probe takes 30,000 when it is left out). A probe that does not finish
   * fails with what it had logged, never with the spawn error alone.
   */
  function runWhy(cfg: { pid: number; rights: string; waitExit: boolean; budgetMs?: number }) {
    compileWhy()
    writeFileSync(wcfg(), ['[why]', `pid=${cfg.pid}`, `rights=${cfg.rights}`, `waitExit=${cfg.waitExit ? 1 : 0}`, ...(cfg.budgetMs === undefined ? [] : [`budgetMs=${cfg.budgetMs}`]), ''].join('\r\n'))
    rmSync(wlog(), { force: true })
    // 45 s, under a case's 60 s: a probe that does not finish has to fail
    // here, with its log, before the case's own timeout does. With both at
    // 60 s the case's timeout won wherever a case awaits after the throw (the
    // never-exits case's `finally`), and the failure was "Test timed out in
    // 60000ms" with no log (run 45777849090). The probe's own bound is its
    // budget, 30 s at most, plus the half second CccWhyNotEnded reads for.
    const run = spawnSync(whyProbe(), [], { encoding: 'utf-8', stdio: 'pipe', timeout: 45_000 })
    if (run.error) {
      const partial = existsSync(wlog()) ? readFileSync(wlog(), 'utf-8') : '(it had written no log)'
      throw new Error(`the why probe did not finish: ${run.error.message}\nits log so far:\n${partial}`)
    }
    const log = readFileSync(wlog(), 'utf-8')
    const out: Record<string, string> = {}
    for (const line of log.split(/\r?\n/)) {
      const i = line.indexOf('=')
      if (i > 0 && !line.startsWith('detail=')) out[line.slice(0, i)] = line.slice(i + 1)
    }
    const details = log.split(/\r?\n/).filter((l) => l.startsWith('detail=')).map((l) => l.slice('detail='.length))
    expect(out.done, log).toBe('1')
    return { out, details, log }
  }

  it('an end that fails because the copy had already exited says so', async () => {
    // As the app's own helper processes do once its main process is ended:
    // the copy exits by itself after it was opened and checked, and before
    // the end, which Windows then refuses.
    compileWhy()
    const copy = await startCopy(join(awork, 'why-exited'), 'why-exits.exe', 'exit-soon')
    const { out, details, log } = runWhy({ pid: copy.pid, rights: '0x1001', waitExit: true })
    expect(Number(out.opened), log).not.toBe(0)
    expect(out.exitcode, `it exited by itself before the end\n${log}`).not.toBe('259')
    // 0 is WAIT_OBJECT_0: Windows had finished ending it, not only set its exit code.
    expect(out.signaled, `it had fully exited before the end\n${log}`).toBe('0')
    expect(out.terminated, log).toBe('0')
    expect(details, log).toEqual([`Could not end process ${copy.pid}: it had already exited.`])
    expect(await waitGone(copy.pid)).toBe(true)
  }, 60_000)

  it('a copy that never exits spends one shared budget on both waits, and the log says what each read', async () => {
    // The copy has no window and idles for minutes, so nothing ends it but the
    // probe's own end. With a 2 s budget the exit-code wait ends at the
    // budget still reading STILL_ACTIVE (259), the signal wait is then given
    // what is left, which is 0 ms, and it times out (258, WAIT_TIMEOUT).
    // Apart, each wait had its own 30 s, 60 s together, which was the spawn's
    // whole timeout then and is this case's: the probe ended in a spawn
    // timeout with nothing logged. There is no wall-clock assert here beyond that
    // timeout: `left` is the budget the signal wait was given, and it is 0
    // only when the first wait had spent all of it.
    compileWhy()
    const copy = await startCopy(join(awork, 'why-never-exits'), 'why-never-exits.exe', false)
    try {
      const { out, log } = runWhy({ pid: copy.pid, rights: '0x1001', waitExit: true, budgetMs: 2000 })
      expect(out.done, log).toBe('1')
      expect(out.exitcode, `the copy never exits, so its exit code reads STILL_ACTIVE\n${log}`).toBe('259')
      expect(out.left, `the signal wait gets what is left of the budget, and nothing is left\n${log}`).toBe('0')
      expect(out.signaled, `the signal wait timed out\n${log}`).toBe('258')
    } finally {
      await endAll([copy.pid])
    }
  }, 60_000)

  it('an end that is refused while the copy still runs says access was denied, after about half a second', async () => {
    // Opened without the right to end it, so Windows refuses the end while it runs.
    compileWhy()
    const copy = await startCopy(join(awork, 'why-denied'), 'why-runs.exe', false)
    const t0 = Date.now()
    const { out, details, log } = runWhy({ pid: copy.pid, rights: '0x1000', waitExit: false })
    const ms = Date.now() - t0
    expect(out.terminated, log).toBe('0')
    expect(out.error, log).toBe('5')
    expect(details, log).toEqual([`Could not end process ${copy.pid}: access was denied.`])
    expect(ms, 'it read the exit code for about half a second first').toBeGreaterThanOrEqual(400)
    expect(isAlive(copy.pid), 'and it still runs').toBe(true)
    await endAll([copy.pid])
  }, 60_000)

  it('any other failed end gives the error number Windows gave', () => {
    // No handle at all: Windows answers ERROR_INVALID_HANDLE (6).
    const { out, details, log } = runWhy({ pid: 4242, rights: 'none', waitExit: false })
    expect(out.terminated, log).toBe('0')
    expect(out.error, log).toBe('6')
    expect(details, log).toEqual(['Could not end process 4242: Windows error 6.'])
  }, 60_000)
})

// ---------------------------------------------------------------------------
// The uninstaller's removal of the program files
// ---------------------------------------------------------------------------

/**
 * customRemoveFiles, for real, over a temporary install folder: electron-
 * builder's own removal, then CccReportLeftFiles. Sandboxed, and fails closed
 * on anything left real: Program Files is a fixture folder, the removal set
 * for the next restart is logged (and the reboot flag set, as RMDir /REBOOTOK
 * sets it) instead of made, every details line is logged, and the template's
 * two Functions, which an installer script cannot call, are stand-ins. So
 * the real RMDir /r /REBOOTOK, its error and reboot flags, and the "removed
 * when Windows next restarts" line after it, run first at the release smoke
 * (the VM's route 2), not here. The walk's bound on the folders it looks in
 * (1000) is the ini's `lookLimit`, so a case can reach it with a few.
 */
function removeProbeScript(out: string, cfg: string, log: string): string {
  let limits = 0
  const lifted = liftMacros(['customHeader', 'customRemoveFiles'])
    .replace(/Call un\.atomicRMDir/g, 'Call CccProbeAtomicRMDir')
    .replace(/Call un\.restoreFiles/g, 'Call CccProbeRestoreFiles')
    .replace(/\$PROGRAMFILES(64)?\b/g, '$cccProbeProgramFiles')
    .replace(/^([ \t]*)RMDir \/r \/REBOOTOK "\$INSTDIR"[ \t\r]*$/gm, '$1FileWrite $cccProbeLog "rebootok=$INSTDIR$\\r$\\n"\n$1SetRebootFlag true')
    .replace(/\$1 (<|>=) 1000\b/g, (_m, op: string) => { limits++; return `$1 ${op} $cccProbeLookLimit` })
    .replace(/^(\s*)DetailPrint\b/gm, '$1!insertmacro CccProbeDetail')
  if (limits === 0) throw new Error('the removal probe found no bound on the folders the walk looks in')
  for (const [what, re] of [
    // The switch itself, not the "rebootok=" line that stands in for it.
    ['a delete set for the next restart', /\/REBOOTOK/i],
    ['the real Program Files', /\$PROGRAMFILES/],
    ['a Function an installer cannot call', /Call un\./],
    ['a detail line the probe cannot read', /\bDetailPrint\b/],
  ] as const) {
    if (re.test(lifted)) throw new Error(`the removal probe would reach ${what}: ${lifted.match(re)?.[0]}`)
  }
  if (!lifted.includes('rebootok=')) throw new Error('the removal probe has no stand-in for the delete set for the next restart')
  return `Unicode true
SetCompress off
RequestExecutionLevel user
SilentInstall silent
Name "CccRemoveProbe"
OutFile "${out}"
InstallDir "$TEMP\\ccc-nsis-probe-unused"

!include "LogicLib.nsh"
!define PRODUCT_NAME "${PRODUCT_NAME}"
!include "FileFunc.nsh"

; The uninstaller pass: customHeader declares only what both passes use.
!define BUILD_UNINSTALLER

Var installMode
Var cccProbeLog
Var cccProbeUpdated
Var cccProbeProgramFiles
Var cccProbeLookLimit

; electron-builder's --updated flag, driven by the ini.
!define isUpdated \`$cccProbeUpdated == "1"\`

!macro CccProbeDetail TEXT
  FileWrite $cccProbeLog "detail=\${TEXT}$\\r$\\n"
!macroend

${lifted}

!insertmacro customHeader

; Stand-ins for uninstaller.nsh's un.atomicRMDir and un.restoreFiles: on an
; update, the move out of the folder succeeds.
Function CccProbeAtomicRMDir
  Exch $R9
  StrCpy $R9 0
  Exch $R9
FunctionEnd

Function CccProbeRestoreFiles
  Exch $R9
  StrCpy $R9 0
  Exch $R9
FunctionEnd

Page instfiles

Section "probe"
  ReadINIStr $INSTDIR "${cfg}" "remove" "instdir"
  ReadINIStr $installMode "${cfg}" "remove" "installMode"
  ReadINIStr $cccProbeUpdated "${cfg}" "remove" "updated"
  ReadINIStr $cccProbeProgramFiles "${cfg}" "remove" "programFiles"
  ReadINIStr $cccProbeLookLimit "${cfg}" "remove" "lookLimit"
  ClearErrors
  FileOpen $cccProbeLog "${log}" w
  InitPluginsDir
  !insertmacro customRemoveFiles
  ; What a step after customRemoveFiles reads as the command line, as
  ; electron-builder's own step for --delete-app-data reads it.
  \${GetParameters} $R0
  FileWrite $cccProbeLog "params=$R0$\\r$\\n"
  \${If} \${RebootFlag}
    FileWrite $cccProbeLog "rebootflag=1$\\r$\\n"
  \${EndIf}
  FileWrite $cccProbeLog "done=1$\\r$\\n"
  FileClose $cccProbeLog
SectionEnd
`
}

describe.skipIf(!MAKENSIS)('installer.nsh behavioural probe: the uninstaller names the files it could not remove', () => {
  let rwork = ''
  const standIn = () => join(rwork, 'stand-in.exe')
  const probe = () => join(rwork, 'probe-remove.exe')
  const rcfg = () => join(rwork, 'probe-remove.ini')
  const rlog = () => join(rwork, 'probe-remove.log')
  const started: number[] = []
  const HELD = 'ccc-probe-held.exe'

  function compileTo(name: string, script: string, wx: boolean) {
    const nsi = join(rwork, `${name}.nsi`)
    writeFileSync(nsi, script)
    try {
      execFileSync(MAKENSIS as string, wx ? ['/V2', '/WX', nsi] : ['/V2', nsi], { encoding: 'utf-8', stdio: 'pipe' })
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string }
      throw new Error(`makensis failed for ${name}:\n${err.stdout ?? ''}${err.stderr ?? ''}`)
    }
  }

  beforeAll(() => {
    rwork = mkdtempSync(join(tmpdir(), 'ccc-nsis-removeprobe-'))
    compileTo('stand-in', standInScript(standIn()), false)
    // /WX, as electron-builder compiles the uninstaller pass: a warning there
    // (a variable these macros name but nothing declares, say) fails here too.
    compileTo('probe-remove', removeProbeScript(probe(), rcfg(), rlog()), true)
  }, 120_000)

  afterAll(async () => {
    for (const pid of started) await endOurs(pid)
    // A stand-in's program file stays locked for a moment after it ends.
    if (rwork) rmSync(rwork, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
  }, 60_000)

  /**
   * A fixture install folder in a fixture Program Files: a file, two folders
   * with one each, and, when `held`, a program running from it, whose file
   * Windows will not let anyone remove while it runs.
   */
  async function fixture(name: string, held: boolean) {
    const root = join(rwork, name)
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const programFiles = join(root, 'Program Files')
    const instdir = join(programFiles, 'AI Code Conductor')
    file(join(instdir, 'ffmpeg.dll'))
    file(join(instdir, 'resources', 'app.asar'))
    file(join(instdir, 'locales', 'en-US.pak'))
    const exe = join(instdir, HELD)
    let pid = 0
    if (held) {
      copyFileSync(standIn(), exe)
      const proc = spawn(exe, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows', TEMP: rwork, TMP: rwork },
      })
      proc.unref()
      expect(proc.pid, 'the held program started').toBeDefined()
      pid = proc.pid!
      started.push(pid)
      own(pid, { spawned: proc })
      await pause(500)
      expect(isAlive(pid), 'the held program runs').toBe(true)
    }
    return { root, programFiles, instdir, exe, pid }
  }

  /** `args` is the uninstaller's command line (what ${GetParameters} reads); `lookLimit` the walk's bound on the folders it looks in. */
  function runRemove(cfg: { instdir: string; installMode: 'all' | 'CurrentUser'; updated?: boolean; programFiles: string; args?: string[]; lookLimit?: number }) {
    // The removal is real (RMDir /r), so it only ever runs on a folder of its own.
    if (!cfg.instdir.startsWith(rwork + '\\')) throw new Error(`the removal probe refuses ${cfg.instdir}: not under ${rwork}`)
    writeFileSync(rcfg(), [
      '[remove]',
      `instdir=${cfg.instdir}`,
      `installMode=${cfg.installMode}`,
      `updated=${cfg.updated ? 1 : 0}`,
      `programFiles=${cfg.programFiles}`,
      `lookLimit=${cfg.lookLimit ?? 1000}`,
      '',
    ].join('\r\n'))
    rmSync(rlog(), { force: true })
    const run = spawnSync(probe(), cfg.args ?? [], { encoding: 'utf-8', stdio: 'pipe', timeout: 60_000 })
    if (run.error) throw run.error
    const log = readFileSync(rlog(), 'utf-8')
    const lines = log.split(/\r?\n/)
    expect(lines, log).toContain('done=1')
    return {
      log,
      details: lines.filter((l) => l.startsWith('detail=')).map((l) => l.slice('detail='.length)),
      rebootok: lines.filter((l) => l.startsWith('rebootok=')).map((l) => l.slice('rebootok='.length)),
      rebootflag: lines.includes('rebootflag=1'),
      // The command line a step after customRemoveFiles reads.
      params: lines.find((l) => l.startsWith('params='))?.slice('params='.length),
    }
  }

  const heading = (instdir: string) => `Could not remove everything in ${instdir}. A program may still have these open:`

  /** What else of the fixture went: everything but the held program. */
  function onlyHeldLeft(f: { instdir: string; exe: string }) {
    expect(existsSync(f.exe), 'the running program\'s file stays').toBe(true)
    for (const gone of ['ffmpeg.dll', 'resources', 'locales']) expect(existsSync(join(f.instdir, gone)), `${gone} was removed`).toBe(false)
  }

  async function endHeld(pid: number) {
    await endOurs(pid)
  }

  it('per-user: names the file a running program holds, removes the rest, and sets nothing for the next restart', async () => {
    const f = await fixture('per-user', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'CurrentUser', programFiles: f.programFiles })
    expect(r.details, r.log).toEqual([
      heading(f.instdir),
      `Left: ${f.exe}`,
      'They stay until they are removed by hand, once the program that has them open has closed.',
    ])
    onlyHeldLeft(f)
    expect(r.rebootok, 'nothing is set for the next restart on a per-user uninstall').toEqual([])
    expect(r.rebootflag).toBe(false)
    await endHeld(f.pid)
  }, 60_000)

  it('all users, inside Program Files: also sets what is left to go at the next restart, says so, and asks nobody to restart', async () => {
    const f = await fixture('all-users', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', programFiles: f.programFiles })
    expect(r.details, r.log).toEqual([
      heading(f.instdir),
      `Left: ${f.exe}`,
      `They are removed when Windows next restarts. Restart before you install ${PRODUCT_NAME} in this folder again.`,
    ])
    onlyHeldLeft(f)
    expect(r.rebootok).toEqual([f.instdir])
    expect(r.rebootflag, 'the reboot flag is cleared again, so the finish page offers no restart').toBe(false)
    await endHeld(f.pid)
  }, 60_000)

  it('all users, outside Program Files: names the file and sets nothing for the next restart', async () => {
    const f = await fixture('all-users-elsewhere', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', programFiles: join(f.root, 'Other Program Files') })
    expect(r.details, r.log).toEqual([
      heading(f.instdir),
      `Left: ${f.exe}`,
      'They stay until they are removed by hand: this folder is not inside Program Files, so they are not set to be removed at the next restart.',
    ])
    onlyHeldLeft(f)
    expect(r.rebootok).toEqual([])
    expect(r.rebootflag).toBe(false)
    await endHeld(f.pid)
  }, 60_000)

  it('all users, never Program Files itself: nothing is set for the next restart', async () => {
    const f = await fixture('program-files-itself', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', programFiles: f.instdir })
    expect(r.details, r.log).toContain(`Left: ${f.exe}`)
    expect(r.rebootok).toEqual([])
    await endHeld(f.pid)
  }, 60_000)

  it('on an update: names the file and sets nothing for the next restart, as the new files go into this same folder', async () => {
    const f = await fixture('update', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', updated: true, programFiles: f.programFiles })
    expect(r.details, r.log).toEqual([heading(f.instdir), `Left: ${f.exe}`])
    onlyHeldLeft(f)
    expect(r.rebootok).toEqual([])
    expect(r.rebootflag).toBe(false)
    await endHeld(f.pid)
  }, 60_000)

  it('all users, inside Program Files, given --delete-app-data (by Setup in place of --updated, or by a person): names the file and sets nothing for the next restart', async () => {
    // installUtil.nsh uninstallOldVersion passes --delete-app-data INSTEAD of
    // --updated when Setup itself was given it, so ${isUpdated} is false here.
    // A person's full uninstall given the flag is treated the same: it keeps.
    const f = await fixture('delete-app-data', true)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', programFiles: f.programFiles, args: ['--delete-app-data'] })
    expect(r.details, r.log).toEqual([
      heading(f.instdir),
      `Left: ${f.exe}`,
      'They stay until they are removed by hand, once the program that has them open has closed.',
    ])
    onlyHeldLeft(f)
    expect(r.rebootok, 'nothing is set for the next restart').toEqual([])
    expect(r.rebootflag).toBe(false)
    // The report above read the flag, and then customRemoveFiles cleared the
    // command line, last: a step after it finds no parameters at all, so
    // electron-builder's own --delete-app-data step finds no flag.
    // Cleared before the report, the report would
    // have set the folder to go at the next restart.
    expect(r.params, r.log).toBe('')
    await endHeld(f.pid)
  }, 60_000)

  it('looks in no more folders than its bound, and counts the rest as not looked in', async () => {
    // Three folders, each with a running program in it, so all three stay; a
    // bound of 2 looks in the install folder and one of them. Before, the
    // bound was tested only when a folder was put on the stack, so all three
    // were looked in.
    const root = join(rwork, 'bound')
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
    const instdir = join(root, 'Programs', 'AI Code Conductor')
    const held: string[] = []
    for (const sub of ['a', 'b', 'c']) {
      const exe = join(instdir, sub, HELD)
      dir(dirname(exe))
      copyFileSync(standIn(), exe)
      const proc = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: true, env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows', TEMP: rwork, TMP: rwork } })
      proc.unref()
      expect(proc.pid, `the program in ${sub} started`).toBeDefined()
      started.push(proc.pid!)
      own(proc.pid!, { spawned: proc })
      held.push(exe)
    }
    await pause(500)
    const r = runRemove({ instdir, installMode: 'CurrentUser', programFiles: join(root, 'Program Files'), lookLimit: 2 })
    expect(r.details[0], r.log).toBe(heading(instdir))
    const left = r.details.filter((d) => d.startsWith('Left: '))
    expect(left, r.log).toHaveLength(1)
    expect(held.map((h) => `Left: ${h}`), r.log).toContain(left[0])
    expect(r.details.slice(2), r.log).toEqual([
      'And 2 more folders, which were not looked in.',
      'They stay until they are removed by hand, once the program that has them open has closed.',
    ])
    for (const h of held) expect(existsSync(h), `${h} is still held`).toBe(true)
    for (const pid of started.slice(-3)) await endHeld(pid)
  }, 60_000)

  it('with nothing held, the whole folder goes and nothing is said', async () => {
    const f = await fixture('nothing-held', false)
    const r = runRemove({ instdir: f.instdir, installMode: 'all', programFiles: f.programFiles })
    expect(r.details, r.log).toEqual([])
    expect(existsSync(f.instdir)).toBe(false)
    expect(r.rebootok).toEqual([])
  }, 60_000)
})
