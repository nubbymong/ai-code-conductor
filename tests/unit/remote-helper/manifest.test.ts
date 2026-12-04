/**
 * The installer's Linux helpers and their manifest, read by the app (plan
 * 2.1.3-beta.17, section A2, against A1's contract; aicc_planning#411; from
 * 2.1.3-beta.19, section 1.3, aicc_planning#438, one per machine
 * architecture): the app finds them where A1's scripts put them, in a package
 * (resources/helper/manifest.json, resources/helper/linux-x64/aicc-helper and
 * resources/helper/linux-arm64/aicc-helper) and in a dev run
 * (helper/target/helper-manifest/manifest.json,
 * helper/target/helper-linux-musl/aicc-helper and
 * helper/target/helper-linux-musl-arm64/aicc-helper), and reads what A1's
 * manifest writer writes. A file changed after its manifest was written, or
 * not built for its row's machine, is refused; a dev run lists what it has.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { createHash } from 'crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { helperManifest, hostHelperManifest } from '../../../scripts/write-helper-manifest.mjs'
import {
  LINUX_ARM64_HELPER, LINUX_ARM64_HELPER_SOURCE, LINUX_HELPER, LINUX_HELPER_SOURCE, LINUX_HELPERS, MANIFEST, MANIFEST_SOURCE, makeManifest, manifestText,
} from '../../../scripts/verify-bundled-helper.mjs'
import { buildElf } from '../scripts/elf-image'
import {
  CHANGED_LINUX_HELPER, DEV_LINUX_ARM64_HELPER, DEV_LINUX_HELPER, DEV_MANIFEST, LINUX_ARM64_HELPER_PATH, LINUX_HELPER_PATH, LINUX_HELPER_ROWS, MANIFEST_NAME,
  NO_LINUX_HELPER, bundledHelperPaths, manifestSha256For, readBundledLinuxHelper, readBundledLinuxHelpers,
} from '../../../src/main/remote-helper/manifest'
import {
  HOST_HELPER_ROWS, hostHelperRow, hostHelperRowById, manifestSha256ForHost, type HostPair,
  CHANGED_HOST_HELPER, NO_HOST_HELPER, bundledHostHelperPaths, hostHelperFileFits, readBundledHostHelper, readBundledHostHelpers, type HostHelperRow, type HostRowId,
} from '../../../src/main/remote-helper/manifest'
import { HOST_HELPERS, hostFileProblems } from '../../../scripts/verify-bundled-helper.mjs'
import { buildFatMacho, buildMacho, LC_CODE_SIGNATURE, LC_MAIN, MACHO_CPU_X86_64 } from '../scripts/macho-image'
import { buildElf32Arm, ELF32_ARM_CONTROLS, SOFT_FLOAT_FLAGS } from '../scripts/elf-image'

const CARGO = readFileSync(resolve(__dirname, '../../../helper/Cargo.toml'), 'utf8')
const VERSION = /^version = "([^"]+)"/m.exec(CARGO)![1]
const [X64_ROW, ARM_ROW] = LINUX_HELPER_ROWS

const made: string[] = []
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true })
})
function tempRoot(): string {
  const d = mkdtempSync(join(tmpdir(), 'aicc-remote-manifest-'))
  made.push(d)
  return d
}
function put(file: string, bytes: Buffer | string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
/** A static x86-64 Linux helper and the manifest A1's writer makes for it alone (a dev run's). */
function written(body: number[] = [1, 2, 3]): { bytes: Buffer; text: string; sha256: string } {
  const bytes = buildElf({ body })
  const { problems, text } = helperManifest({ [LINUX_HELPER_SOURCE]: bytes }, CARGO, { onlyPresent: true }) as { problems: string[]; text?: string }
  expect(problems).toEqual([])
  return { bytes, text: text!, sha256: sha(bytes) }
}
/** Both static Linux helpers and the manifest A1's writer makes for a package. */
function writtenBoth(x64Body: number[] = [1, 2, 3], armBody: number[] = [4, 5, 6]) {
  const x64 = buildElf({ body: x64Body })
  const arm = buildElf({ machine: 183, body: armBody })
  const { problems, text } = helperManifest({ [LINUX_HELPER_SOURCE]: x64, [LINUX_ARM64_HELPER_SOURCE]: arm }, CARGO) as { problems: string[]; text?: string }
  expect(problems).toEqual([])
  return { x64, arm, text: text! }
}

describe('the installer\'s Linux helpers: where the app looks', () => {
  it('in a package: resources/helper, with the names A1\'s packaging uses, one file per architecture', () => {
    expect(LINUX_HELPER_PATH).toBe(LINUX_HELPER)
    expect(LINUX_ARM64_HELPER_PATH).toBe(LINUX_ARM64_HELPER)
    expect(MANIFEST_NAME).toBe(MANIFEST)
    const where = { isPackaged: true, resourcesPath: join('C:', 'App', 'resources'), appPath: join('C:', 'App', 'resources', 'app.asar') }
    expect(bundledHelperPaths(where)).toEqual({ manifest: join('C:', 'App', 'resources', 'helper', 'manifest.json'), file: join('C:', 'App', 'resources', 'helper', 'linux-x64', 'aicc-helper') })
    expect(bundledHelperPaths(where, ARM_ROW)).toEqual({ manifest: join('C:', 'App', 'resources', 'helper', 'manifest.json'), file: join('C:', 'App', 'resources', 'helper', 'linux-arm64', 'aicc-helper') })
  })

  it('in a dev run: where A1\'s scripts put each helper and write the manifest before packaging', () => {
    const where = { isPackaged: false, resourcesPath: join('R'), appPath: join('C:', 'src') }
    expect(bundledHelperPaths(where)).toEqual({ manifest: join('C:', 'src', ...MANIFEST_SOURCE.split('/')), file: join('C:', 'src', ...LINUX_HELPER_SOURCE.split('/')) })
    expect(bundledHelperPaths(where, ARM_ROW)).toEqual({ manifest: join('C:', 'src', ...MANIFEST_SOURCE.split('/')), file: join('C:', 'src', ...LINUX_ARM64_HELPER_SOURCE.split('/')) })
    expect([DEV_LINUX_HELPER, DEV_LINUX_ARM64_HELPER, DEV_MANIFEST]).toEqual([LINUX_HELPER_SOURCE, LINUX_ARM64_HELPER_SOURCE, MANIFEST_SOURCE])
  })

  it('the app\'s table and the packaging scripts\' table are the same rows, in the same order, each for its own ELF machine', () => {
    expect(LINUX_HELPER_ROWS.map((r) => ({ path: r.path, source: r.dev, machine: r.machine }))).toEqual(LINUX_HELPERS.map((h: { path: string; source: string; machine: number }) => ({ path: h.path, source: h.source, machine: h.machine })))
    expect([X64_ROW.arch, ARM_ROW.arch]).toEqual(['x86_64', 'aarch64'])
  })
})

describe('the installer\'s Linux helpers: what the app reads', () => {
  for (const isPackaged of [false, true]) {
    it(`reads the manifest A1's writer makes, and the x86-64 helper by its hash (${isPackaged ? 'a package' : 'a dev run'})`, async () => {
      const root = tempRoot()
      const p = bundledHelperPaths({ isPackaged, resourcesPath: root, appPath: root })
      const w = written()
      put(p.file, w.bytes)
      put(p.manifest, w.text)
      const r = await readBundledLinuxHelper(p)
      expect(r).toEqual({ ok: true, helper: { arch: 'x86_64', path: LINUX_HELPER, file: p.file, version: VERSION, sha256: w.sha256, size: w.bytes.length, folder: `${VERSION}-${w.sha256.slice(0, 12)}` } })
    })

    it(`reads both helpers of a package's manifest, each by its own hash, in the table's order (${isPackaged ? 'a package' : 'a dev run'})`, async () => {
      const root = tempRoot()
      const where = { isPackaged, resourcesPath: root, appPath: root }
      const w = writtenBoth()
      put(bundledHelperPaths(where).file, w.x64)
      put(bundledHelperPaths(where, ARM_ROW).file, w.arm)
      put(bundledHelperPaths(where).manifest, w.text)
      const r = await readBundledLinuxHelpers(where)
      expect(r).toEqual({
        ok: true,
        helpers: [
          { arch: 'x86_64', path: LINUX_HELPER, file: bundledHelperPaths(where).file, version: VERSION, sha256: sha(w.x64), size: w.x64.length, folder: `${VERSION}-${sha(w.x64).slice(0, 12)}` },
          { arch: 'aarch64', path: LINUX_ARM64_HELPER, file: bundledHelperPaths(where, ARM_ROW).file, version: VERSION, sha256: sha(w.arm), size: w.arm.length, folder: `${VERSION}-${sha(w.arm).slice(0, 12)}` },
        ],
      })
    })
  }

  it('a dev run with the x86-64 helper only (the writer\'s --only-present) lists what it has', async () => {
    const root = tempRoot()
    const where = { isPackaged: false, resourcesPath: root, appPath: root }
    const w = written()
    put(bundledHelperPaths(where).file, w.bytes)
    put(bundledHelperPaths(where).manifest, w.text)
    const r = await readBundledLinuxHelpers(where)
    expect(r.ok && r.helpers.map((h) => h.arch)).toEqual(['x86_64'])
  })

  it('a helper changed after its manifest was written is refused, and nothing is offered for upload', async () => {
    const root = tempRoot()
    const p = bundledHelperPaths({ isPackaged: true, resourcesPath: root, appPath: root })
    put(p.manifest, written([1]).text)
    put(p.file, written([2]).bytes)
    const r = await readBundledLinuxHelper(p)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.why).toMatch(/not the one its manifest names/)
    // Of two, one changed: neither is offered.
    const where = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
    const w = writtenBoth()
    put(bundledHelperPaths(where).file, w.x64)
    put(bundledHelperPaths(where, ARM_ROW).file, buildElf({ machine: 183, body: [9, 9] }))
    put(bundledHelperPaths(where).manifest, w.text)
    expect(await readBundledLinuxHelpers(where)).toEqual({ ok: false, why: CHANGED_LINUX_HELPER })
  })

  it('a file not built for its row\'s machine is refused even when the manifest names its hash: the x86-64 file in the arm64 place is never offered', async () => {
    const where = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
    const x64 = buildElf({ body: [1] })
    put(bundledHelperPaths(where).file, x64)
    put(bundledHelperPaths(where, ARM_ROW).file, x64)
    put(bundledHelperPaths(where).manifest, manifestText(makeManifest({ version: VERSION, sha256: { [LINUX_HELPER]: sha(x64), [LINUX_ARM64_HELPER]: sha(x64) } })))
    expect(await readBundledLinuxHelpers(where)).toEqual({ ok: false, why: CHANGED_LINUX_HELPER })
    expect(await readBundledLinuxHelper(bundledHelperPaths(where, ARM_ROW), ARM_ROW)).toEqual({ ok: false, why: CHANGED_LINUX_HELPER })
  })

  it('no manifest, no helper, or a manifest that names only the Windows helper: this build carries none', async () => {
    const root = tempRoot()
    const where = { isPackaged: true, resourcesPath: root, appPath: root }
    const p = bundledHelperPaths(where)
    const w = written()
    put(p.file, w.bytes)
    expect(await readBundledLinuxHelper(p)).toEqual({ ok: false, why: NO_LINUX_HELPER })
    expect(await readBundledLinuxHelpers(where)).toEqual({ ok: false, why: NO_LINUX_HELPER })
    put(p.manifest, manifestText({ v: 1, files: [{ path: 'aicc-helper.exe', version: VERSION, sha256: w.sha256 }] }))
    expect(await readBundledLinuxHelper(p)).toEqual({ ok: false, why: NO_LINUX_HELPER })
    expect(await readBundledLinuxHelpers(where)).toEqual({ ok: false, why: NO_LINUX_HELPER })
    put(p.manifest, manifestText(makeManifest({ version: VERSION, sha256: { [LINUX_HELPER]: w.sha256 } })))
    rmSync(p.file)
    expect(await readBundledLinuxHelper(p)).toEqual({ ok: false, why: NO_LINUX_HELPER })
    expect(await readBundledLinuxHelpers(where)).toEqual({ ok: false, why: NO_LINUX_HELPER })
  })
})

describe('the manifest entry a machine is compared with: its own architecture\'s', () => {
  const json = { v: 1, files: [{ path: LINUX_HELPER, version: '0.1.0', sha256: 'a'.repeat(64) }, { path: LINUX_ARM64_HELPER, version: '0.1.0', sha256: 'b'.repeat(64) }] }

  it('aarch64 reads the arm64 entry and x86_64 the x86-64 one; anything else reads none', () => {
    expect(manifestSha256For(json, 'aarch64')).toBe('b'.repeat(64))
    expect(manifestSha256For(json, 'x86_64')).toBe('a'.repeat(64))
    for (const arch of ['armv7l', 'armhf', 'arm64', 'linux-arm64/aicc-helper', '../linux-x64', '', null]) expect(manifestSha256For(json, arch), String(arch)).toBeNull()
    // A manifest with the x86-64 entry only (a dev run) has none for aarch64.
    expect(manifestSha256For({ v: 1, files: [json.files[0]] }, 'aarch64')).toBeNull()
    expect(manifestSha256For(null, 'x86_64')).toBeNull()
  })
})

// The host helper table (2.1.3-beta.29, plan section 5.1; aicc_planning#490):
// four rows, each found by BOTH of the host's answers (`uname -s`, `uname -m`)
// by equality, and by its id. The Linux-only names above keep working. The
// 32-bit ARM Linux row is on HOLD (plan step L5.11), so armv7l and armv8l find
// none.
describe('the host helper table: four rows, each found by its own system and architecture', () => {
  /** Every system and architecture answer a pair is made from: each row's own, the ones a
   *  careless lookup would mix up, and ones no row takes. */
  const SYSTEMS = ['Linux', 'Darwin', 'FreeBSD', 'OpenBSD', 'NetBSD', 'SunOS', 'Windows_NT', 'linux', 'darwin', 'LINUX', ' Linux', 'Linux ', '']
  const ARCHES = [...new Set([...HOST_HELPER_ROWS.flatMap((r) => r.arches), 'arm64', 'aarch64', 'x86_64', 'amd64', 'i686', 'i386', 'armv6l', 'armv7l', 'armv8l', 'armv7', 'armhf', 'arm', 'riscv64', 'ppc64le', 's390x', 'X86_64', 'ARM64', ' x86_64', 'x86_64 ', ''])]

  it('the rows, in their fixed order: id, system, architecture answers, name, path, dev place, file check, vendor CLI', () => {
    expect(HOST_HELPER_ROWS.map((r) => ({ ...r, arches: [...r.arches], check: { ...r.check } }))).toEqual([
      { id: 'linux-x64', os: 'Linux', arches: ['x86_64'], name: 'Linux x86-64', path: 'linux-x64/aicc-helper', dev: 'helper/target/helper-linux-musl/aicc-helper', check: { kind: 'elf64', machine: 62 }, vendorCli: true },
      { id: 'linux-arm64', os: 'Linux', arches: ['aarch64'], name: 'Linux arm64', path: 'linux-arm64/aicc-helper', dev: 'helper/target/helper-linux-musl-arm64/aicc-helper', check: { kind: 'elf64', machine: 183 }, vendorCli: true },
      { id: 'darwin-arm64', os: 'Darwin', arches: ['arm64'], name: 'Mac, Apple silicon', path: 'darwin-arm64/aicc-helper', dev: 'helper/target/helper-darwin-arm64/aicc-helper', check: { kind: 'mach-o', cpu: 0x0100000c }, vendorCli: true },
      { id: 'darwin-x64', os: 'Darwin', arches: ['x86_64'], name: 'Mac, Intel', path: 'darwin-x64/aicc-helper', dev: 'helper/target/helper-darwin-x64/aicc-helper', check: { kind: 'mach-o', cpu: 0x01000007 }, vendorCli: true },
    ])
    // The id is the folder under resources/helper; nothing in the table can be changed at run time.
    for (const row of HOST_HELPER_ROWS) {
      expect(row.path, row.id).toBe(`${row.id}/aicc-helper`)
      expect(Object.isFrozen(row) && Object.isFrozen(row.arches) && Object.isFrozen(row.check), row.id).toBe(true)
    }
    expect(Object.isFrozen(HOST_HELPER_ROWS)).toBe(true)
  })

  it('every row is found by its own system and each of its architecture answers, and by no other pair', () => {
    for (const row of HOST_HELPER_ROWS) {
      const found: string[] = []
      for (const os of SYSTEMS) for (const arch of ARCHES) if (hostHelperRow(os, arch) === row) found.push(`${os}/${arch}`)
      expect(found.sort(), row.id).toEqual(row.arches.map((a) => `${row.os}/${a}`).sort())
    }
    // And every pair finds at most one row, the one whose system and answers it names.
    for (const os of SYSTEMS) for (const arch of ARCHES) {
      const rows = HOST_HELPER_ROWS.filter((r) => r.os === os && r.arches.includes(arch))
      expect(hostHelperRow(os, arch), `${os}/${arch}`).toBe(rows.length === 1 ? rows[0] : null)
    }
  })

  it('x86_64 is two rows, told apart only by the system; Linux never takes arm64 and Darwin never takes aarch64', () => {
    expect(hostHelperRow('Linux', 'x86_64')?.id).toBe('linux-x64')
    expect(hostHelperRow('Darwin', 'x86_64')?.id).toBe('darwin-x64')
    expect(hostHelperRow('Linux', 'aarch64')?.id).toBe('linux-arm64')
    expect(hostHelperRow('Darwin', 'arm64')?.id).toBe('darwin-arm64')
    expect(hostHelperRow('Linux', 'arm64')).toBeNull()
    expect(hostHelperRow('Darwin', 'aarch64')).toBeNull()
  })

  it('armv6l, armv7l, armv8l, a BSD, an empty answer, and anything that is not the exact text find none', () => {
    for (const [os, arch] of [
      // The 32-bit ARM Linux row is on HOLD (plan step L5.11): no row takes armv7l, or armv8l (a 32-bit userland on a 64-bit processor).
      ['Linux', 'armv6l'], ['Linux', 'armv7l'], ['Linux', 'armv8l'], ['Darwin', 'armv7l'], ['FreeBSD', 'amd64'], ['FreeBSD', 'x86_64'], ['OpenBSD', 'arm64'], ['NetBSD', 'aarch64'],
      ['', ''], ['Linux', ''], ['', 'x86_64'], ['', 'arm64'],
      ['linux', 'x86_64'], ['Linux', 'X86_64'], ['Linux ', 'x86_64'], ['Linux', 'x86_64\n'],
      ['Linux', 'linux-x64'], ['Linux', 'linux-x64/aicc-helper'], ['Linux', '../linux-x64'],
      [null, null], [undefined, 'x86_64'], ['Linux', undefined], ['Linux', ['x86_64']], [{ toString: () => 'Linux' }, 'x86_64'],
    ] as Array<[unknown, unknown]>) {
      expect(hostHelperRow(os, arch), `${String(os)}/${String(arch)}`).toBeNull()
    }
  })

  it('each row is found by its id, and only by its id', () => {
    for (const row of HOST_HELPER_ROWS) expect(hostHelperRowById(row.id)).toBe(row)
    for (const id of ['linux-armv6', 'darwin', 'linux', 'LINUX-X64', 'linux-x64 ', 'linux-x64/aicc-helper', 'x86_64', 'arm64', '', null, undefined, 0, {}]) {
      expect(hostHelperRowById(id), String(id)).toBeNull()
    }
  })

  // The one row with no vendor CLI build was the 32-bit ARM Linux row, on HOLD (plan step L5.11). The no-CLI rule
  // (machines.ts) stays, reached by no row of the table, and its tests (machines.test.ts) use a row of their own.
  it('no row of the table lacks a vendor CLI build while the 32-bit ARM Linux row is on HOLD', () => {
    expect(HOST_HELPER_ROWS.filter((r) => !r.vendorCli).map((r) => r.id)).toEqual([])
  })

  it('the first two rows are the Linux rows the old names give (same paths, same dev places), and the old names still work unchanged', () => {
    expect(LINUX_HELPER_ROWS).toHaveLength(2)
    LINUX_HELPER_ROWS.forEach((old, i) => {
      const row = HOST_HELPER_ROWS[i]
      expect({ path: row.path, dev: row.dev, os: row.os, arches: [...row.arches] }, row.id).toEqual({ path: old.path, dev: old.dev, os: 'Linux', arches: [old.arch] })
      expect(row.check, row.id).toEqual({ kind: 'elf64', machine: old.machine })
    })
    expect(HOST_HELPER_ROWS[0].path).toBe(LINUX_HELPER_PATH)
    expect(HOST_HELPER_ROWS[1].path).toBe(LINUX_ARM64_HELPER_PATH)
    expect([HOST_HELPER_ROWS[0].dev, HOST_HELPER_ROWS[1].dev]).toEqual([DEV_LINUX_HELPER, DEV_LINUX_ARM64_HELPER])
  })

  it('the manifest entry a host is compared with is its own row\'s, found by both answers', () => {
    const files = HOST_HELPER_ROWS.map((r, i) => ({ path: r.path, version: '0.1.0', sha256: 'abcd'[i].repeat(64) }))
    const json = { v: 1, files }
    const host = (os: string, arch: string): HostPair => ({ os, arch })
    expect(manifestSha256ForHost(json, host('Linux', 'x86_64'))).toBe('a'.repeat(64))
    expect(manifestSha256ForHost(json, host('Linux', 'aarch64'))).toBe('b'.repeat(64))
    expect(manifestSha256ForHost(json, host('Darwin', 'arm64'))).toBe('c'.repeat(64))
    // A Mac on x86_64 is compared with the macOS x86-64 entry, never the Linux one.
    expect(manifestSha256ForHost(json, host('Darwin', 'x86_64'))).toBe('d'.repeat(64))
    for (const [os, arch] of [['Linux', 'arm64'], ['Darwin', 'aarch64'], ['Linux', 'armv6l'], ['Linux', 'armv7l'], ['Linux', 'armv8l'], ['FreeBSD', 'x86_64'], ['', '']]) {
      expect(manifestSha256ForHost(json, host(os, arch)), `${os}/${arch}`).toBeNull()
    }
    // A record satisfies the pair: it keeps the host's own answers beside its other fields.
    const record = { did: 'd'.repeat(32), host: 'mac.lan', os: 'Darwin', arch: 'x86_64', home: '/Users/dev' }
    expect(manifestSha256ForHost(json, record)).toBe('d'.repeat(64))
    // A manifest without the row's entry (a dev run with the x86-64 helper only) has none for it.
    expect(manifestSha256ForHost({ v: 1, files: [files[0]] }, host('Darwin', 'x86_64'))).toBeNull()
    expect(manifestSha256ForHost(null, host('Linux', 'x86_64'))).toBeNull()
  })
})

// What the app reads for each host row (2.1.3-beta.29, plan section 5.1): the
// manifest's entry for the row's path, and a file of the row's own kind, read
// from fixed offsets. The packaging check (scripts/verify-bundled-helper.mjs)
// holds the same table and adds the static rule.
describe('the host helpers: what the app reads, each row by its own kind of file', () => {
  /** One file per row, each a different program, as the build jobs make them. */
  const FILES: Partial<Record<HostRowId, Buffer>> = {
    'linux-x64': buildElf({ body: [1, 1] }),
    'linux-arm64': buildElf({ machine: 183, body: [2, 2] }),
    'darwin-arm64': buildMacho({ body: [4, 4] }),
    'darwin-x64': buildMacho({ cpu: MACHO_CPU_X86_64, body: [5, 5] }),
  }
  /** The 32-bit ARM Linux row as it was before its HOLD (2.1.3-beta.29, plan step L5.11: no CI leg could run its file). It
   *  is not in the table, but its file check stays in the app (hostHelperFileFits) and in the packaging check
   *  (hostFileProblems), so the row's return is one row; the check is tested here on this row of its own. */
  const ARMV7_CHECK = { kind: 'elf32-arm-hard-float', machine: 40 } as const
  const ARMV7: HostHelperRow = { id: 'linux-armv7' as string as HostRowId, os: 'Linux', arches: ['armv7l', 'armv8l'], name: 'Linux 32-bit ARM', path: 'linux-armv7/aicc-helper', dev: 'helper/target/helper-linux-musl-armv7/aicc-helper', check: ARMV7_CHECK, vendorCli: false }
  const ARMV7_FILE = buildElf32Arm({ body: [3, 3] })
  const row = (id: HostRowId): HostHelperRow => hostHelperRowById(id)!
  /** The manifest for `files` (by row id), in the table's order, as the writer lays it out. */
  const manifestOf = (files: Partial<Record<HostRowId, Buffer>>) => manifestText({ v: 1, files: HOST_HELPER_ROWS.filter((r) => files[r.id]).map((r) => ({ path: r.path, version: VERSION, sha256: sha(files[r.id]!) })) })
  /** Each file in its row's place under `where`, and the manifest for them. */
  function lay(where: { isPackaged: boolean; resourcesPath: string; appPath: string }, files: Partial<Record<HostRowId, Buffer>>, manifest = manifestOf(files)): void {
    for (const r of HOST_HELPER_ROWS) if (files[r.id]) put(bundledHostHelperPaths(where, r).file, files[r.id]!)
    put(bundledHostHelperPaths(where, HOST_HELPER_ROWS[0]).manifest, manifest)
  }

  it('the app\'s table and the packaging script\'s table are the same four rows, in the same order', () => {
    expect(HOST_HELPER_ROWS.map((r) => ({ id: r.id, os: r.os, path: r.path, source: r.dev, check: { ...r.check } }))).toEqual(HOST_HELPERS.map((h: { id: string; os: string; path: string; source: string; check: object }) => ({ id: h.id, os: h.os, path: h.path, source: h.source, check: h.check })))
  })

  it('each row\'s file is accepted by its own row and refused by every other row', () => {
    for (const [id, bytes] of Object.entries(FILES) as Array<[HostRowId, Buffer]>) {
      for (const r of HOST_HELPER_ROWS) expect(hostHelperFileFits(bytes, r), `${id} file on the ${r.id} row`).toBe(r.id === id)
    }
    // A plain Uint8Array reads the same as a Buffer.
    expect(hostHelperFileFits(new Uint8Array(FILES['darwin-arm64']!), row('darwin-arm64'))).toBe(true)
    // The held 32-bit ARM row (its own, above): it takes its file and no table row's file, and no table row takes its file.
    expect(hostHelperFileFits(ARMV7_FILE, ARMV7)).toBe(true)
    for (const r of HOST_HELPER_ROWS) expect(hostHelperFileFits(ARMV7_FILE, r), `the 32-bit ARM file on the ${r.id} row`).toBe(false)
    for (const [id, bytes] of Object.entries(FILES)) expect(hostHelperFileFits(bytes!, ARMV7), `${id} file on the 32-bit ARM row`).toBe(false)
  })

  it('a universal Mach-O, an unsigned one, one whose command sizes run past the stated total, and an ELF64 file on the 32-bit ARM row are refused', () => {
    const fat = buildFatMacho([FILES['darwin-arm64']!, FILES['darwin-x64']!])
    for (const id of ['darwin-arm64', 'darwin-x64'] as const) {
      expect(hostHelperFileFits(fat, row(id)), `fat on ${id}`).toBe(false)
      const cpu = id === 'darwin-x64' ? MACHO_CPU_X86_64 : undefined
      expect(hostHelperFileFits(buildMacho({ cpu, signed: false }), row(id)), `unsigned on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu, total: 80 }), row(id)), `past its total on ${id}`).toBe(false)
      // The last command's size alone runs past the stated total, the signature before it: no later command's head catches it.
      expect(hostHelperFileFits(buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 24]], total: 24 }), row(id)), `the last command past its total on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 4]], total: 24 }), row(id)), `a 4-byte command on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu, total: 100_000 }), row(id)), `a total past the file on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu, count: 0xffffffff }), row(id)), `a count the total cannot hold on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu, fileType: 6 }), row(id)), `a dylib on ${id}`).toBe(false)
      expect(hostHelperFileFits(buildMacho({ cpu }).subarray(0, 31), row(id)), `a cut header on ${id}`).toBe(false)
    }
    for (const elf64 of [buildElf(), buildElf({ machine: 183 }), buildElf({ machine: 40 })]) expect(hostHelperFileFits(elf64, ARMV7)).toBe(false)
  })

  it('the 32-bit ARM row takes only an ARM ELF32 file whose flags say EABI version 5 and hard-float', () => {
    expect(hostHelperFileFits(buildElf32Arm(), ARMV7)).toBe(true)
    expect(hostHelperFileFits(buildElf32Arm({ flags: 0x05000600 }), ARMV7)).toBe(true)
    for (const [why, bytes] of [
      ['soft-float', buildElf32Arm({ flags: SOFT_FLOAT_FLAGS })],
      ['the job\'s soft-float control', ELF32_ARM_CONTROLS['soft-float']()],
      ['EABI version 4', buildElf32Arm({ flags: 0x04000400 })],
      ['no flags', buildElf32Arm({ flags: 0 })],
      ['another machine', buildElf32Arm({ machine: 3 })],
      ['a header cut short', buildElf32Arm().subarray(0, 51)],
    ] as Array<[string, Buffer]>) {
      expect(hostHelperFileFits(bytes, ARMV7), why).toBe(false)
    }
    const big = buildElf32Arm()
    big[5] = 2
    expect(hostHelperFileFits(big, ARMV7), 'big-endian').toBe(false)
    // An ELF32 file on any row of the table.
    for (const r of HOST_HELPER_ROWS) expect(hostHelperFileFits(buildElf32Arm(), r), r.id).toBe(false)
  })

  it('a dynamic 32-bit ARM file: the app reads the header (as for the 64-bit rows), and the packaging check refuses it before anything is packaged', () => {
    const dynamic = ELF32_ARM_CONTROLS.dynamic()
    expect(hostHelperFileFits(dynamic, ARMV7)).toBe(true)
    expect(hostFileProblems(dynamic, ARMV7_CHECK)).toEqual(['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static'])
    // The same split as the 64-bit rows have had since 2.1.3-beta.17.
    expect(hostHelperFileFits(buildElf({ needed: true }), row('linux-x64'))).toBe(true)
    expect(hostFileProblems(buildElf({ needed: true }), HOST_HELPERS[0].check)).toEqual(['names a shared library (a NEEDED entry), so it is not static'])
  })

  // The app's file check (above) and the packaging check (scripts/verify-bundled-helper.mjs)
  // are two copies of one rule, written twice because the app cannot import the script. This
  // one test runs a single set of files through both, on every row, so that a later edit to
  // one side alone (a bound, an offset, a magic number) shows up here as drift and not only
  // in that side's own tests.
  it('the app and the packaging check give the same answer on every row, over one shared set of files', () => {
    // What the packaging check adds to what the app reads: the static rule, and that the program headers and dynamic section can be read. Every file here has readable headers, so taking the two static lines out leaves the app's rule.
    const STATIC_RULE = ['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static']
    const withByte = (b: Buffer, at: number, value: number): Buffer => {
      const c = Buffer.from(b)
      c[at] = value
      return c
    }
    const shared: Array<[string, Buffer]> = [
      ...(Object.entries(FILES) as Array<[HostRowId, Buffer]>).map(([id, b]): [string, Buffer] => [`the good ${id} file`, b]),
      [`the good ${ARMV7.id} file`, ARMV7_FILE],
      ['an x86-64 ELF with an INTERP header and a NEEDED entry', buildElf({ interp: true, needed: true })],
      ['an AArch64 ELF with a NEEDED entry', buildElf({ machine: 183, needed: true })],
      ['a 32-bit ARM ELF with an INTERP header and a NEEDED entry', ELF32_ARM_CONTROLS.dynamic()],
      ['a 32-bit ARM ELF with the double-float bit set as well', buildElf32Arm({ flags: 0x05000600 })],
      ['a soft-float 32-bit ARM ELF', buildElf32Arm({ flags: SOFT_FLOAT_FLAGS })],
      ['the job\'s soft-float control', ELF32_ARM_CONTROLS['soft-float']()],
      ['a 32-bit ARM ELF of EABI version 4', buildElf32Arm({ flags: 0x04000400 })],
      ['a 32-bit ARM ELF of EABI version 6', buildElf32Arm({ flags: 0x06000400 })],
      ['a 32-bit ARM ELF with no flags', buildElf32Arm({ flags: 0 })],
      ['a 32-bit ELF for another machine', buildElf32Arm({ machine: 3 })],
      ['a big-endian 32-bit ARM ELF', withByte(buildElf32Arm(), 5, 2)],
      ['a 32-bit ARM ELF cut inside its header', buildElf32Arm().subarray(0, 51)],
      ['a 64-bit ELF for ARM', buildElf({ machine: 40 })],
      ['a 64-bit ELF for another machine', buildElf({ machine: 3 })],
      ['a 64-bit ELF that says it is 32-bit', buildElf({ cls: 1 })],
      ['a big-endian 64-bit ELF', withByte(buildElf(), 5, 2)],
      ['a 64-bit ELF cut inside its header', buildElf().subarray(0, 63)],
      ['a universal Mach-O', buildFatMacho([FILES['darwin-arm64']!, FILES['darwin-x64']!])],
      ['a Windows program', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)])],
      ['an empty file', Buffer.alloc(0)],
    ]
    for (const [label, cpu] of [['arm64', undefined], ['x86-64', MACHO_CPU_X86_64]] as const) {
      shared.push(
        [`an ${label} Mach-O whose signature comes first`, buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 24]] })],
        // The smallest command the walk takes, and the last one: it ends exactly at the stated total.
        [`an ${label} Mach-O whose one command is an 8-byte signature`, buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 8]] })],
        [`an unsigned ${label} Mach-O`, buildMacho({ cpu, signed: false })],
        [`an ${label} Mach-O past its stated total`, buildMacho({ cpu, total: 80 })],
        [`an ${label} Mach-O whose last command runs past the stated total`, buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 24]], total: 24 })],
        [`an ${label} Mach-O with a 4-byte command`, buildMacho({ cpu, commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 4]], total: 24 })],
        [`an ${label} Mach-O with a total past the file`, buildMacho({ cpu, total: 100_000 })],
        // The default commands total 112 bytes and the file ends right after them: 113 runs one byte past the end.
        [`an ${label} Mach-O with a total one byte past the end of the file`, buildMacho({ cpu, total: 113 })],
        // The same 112 bytes of commands with a total of 111: the signature, the last command, ends one byte past it.
        [`an ${label} Mach-O whose total is one byte short of its commands`, buildMacho({ cpu, total: 111 })],
        [`an ${label} Mach-O with a count the total cannot hold`, buildMacho({ cpu, count: 0xffffffff })],
        [`an ${label} Mach-O with a count of 4`, buildMacho({ cpu, count: 4 })],
        [`an ${label} Mach-O with a count of 0`, buildMacho({ cpu, count: 0 })],
        [`an ${label} Mach-O that is a library`, buildMacho({ cpu, fileType: 6 })],
        [`an ${label} Mach-O cut inside its header`, buildMacho({ cpu }).subarray(0, 31)],
      )
    }
    // What both sides take, by row: the good file, and the files the app does not read the static rule of.
    const TAKEN: Record<string, string[]> = {
      'linux-x64': ['the good linux-x64 file', 'an x86-64 ELF with an INTERP header and a NEEDED entry'],
      'linux-arm64': ['the good linux-arm64 file', 'an AArch64 ELF with a NEEDED entry'],
      'linux-armv7': ['the good linux-armv7 file', 'a 32-bit ARM ELF with an INTERP header and a NEEDED entry', 'a 32-bit ARM ELF with the double-float bit set as well'],
      'darwin-arm64': ['the good darwin-arm64 file', 'an arm64 Mach-O whose signature comes first', 'an arm64 Mach-O whose one command is an 8-byte signature'],
      'darwin-x64': ['the good darwin-x64 file', 'an x86-64 Mach-O whose signature comes first', 'an x86-64 Mach-O whose one command is an 8-byte signature'],
    }
    expect(HOST_HELPER_ROWS.map((r) => r.id)).toEqual(HOST_HELPERS.map((h: { id: string }) => h.id))
    // Each row of the table with the packaging check's check for it, and the held 32-bit ARM row's check on both sides.
    const checks: Array<[HostHelperRow, object]> = [...HOST_HELPER_ROWS.map((r): [HostHelperRow, object] => [r, HOST_HELPERS.find((h: { id: string }) => h.id === r.id)!.check]), [ARMV7, ARMV7_CHECK]]
    expect(checks.map(([r]) => r.id).sort()).toEqual(Object.keys(TAKEN).sort())
    for (const [r, check] of checks) {
      const taken: string[] = []
      for (const [label, bytes] of shared) {
        const app = hostHelperFileFits(bytes, r)
        const script = hostFileProblems(bytes, check).filter((p: string) => !STATIC_RULE.includes(p)).length === 0
        expect(app, `${label} on the ${r.id} row: the app says ${app}, the packaging check says ${script}`).toBe(script)
        if (app) taken.push(label)
      }
      // Each side could agree by refusing everything: pin what is taken, so a file that fits stays one that fits.
      expect(taken, `what the ${r.id} row takes`).toEqual(TAKEN[r.id])
    }
  })

  for (const isPackaged of [false, true]) {
    it(`reads each host helper its manifest names, each by its own hash, in the table's order (${isPackaged ? 'a package' : 'a dev run'})`, async () => {
      const root = tempRoot()
      const where = { isPackaged, resourcesPath: root, appPath: root }
      lay(where, FILES)
      const want = HOST_HELPER_ROWS.filter((r) => FILES[r.id]).map((r) => {
        const b = FILES[r.id]!
        return { id: r.id, path: r.path, file: bundledHostHelperPaths(where, r).file, version: VERSION, sha256: sha(b), size: b.length, folder: `${VERSION}-${sha(b).slice(0, 12)}` }
      })
      expect(await readBundledHostHelpers(where)).toEqual({ ok: true, helpers: want })
      for (const h of want) expect(await readBundledHostHelper(bundledHostHelperPaths(where, row(h.id)), row(h.id))).toEqual({ ok: true, helper: h })
      // Its own place: a package's is resources/helper/<id>/aicc-helper, a dev run's the row's dev place.
      for (const r of HOST_HELPER_ROWS) {
        expect(bundledHostHelperPaths(where, r).file).toBe(isPackaged ? join(root, 'helper', r.id, 'aicc-helper') : join(root, ...r.dev.split('/')))
      }
    })
  }

  for (const isPackaged of [false, true]) {
    it(`reads the manifest the writer makes for all four, each file by its own hash (${isPackaged ? 'a package' : 'a dev run'})`, async () => {
      const where = { isPackaged, resourcesPath: tempRoot(), appPath: '' }
      if (!isPackaged) where.appPath = where.resourcesPath
      const bySource = Object.fromEntries(HOST_HELPER_ROWS.map((r) => [r.dev, FILES[r.id]!]))
      const made = hostHelperManifest(bySource, CARGO) as { problems: string[]; text?: string }
      expect(made.problems).toEqual([])
      lay(where, FILES, made.text!)
      const r = await readBundledHostHelpers(where)
      expect(r.ok && r.helpers.map((h) => [h.id, h.sha256, h.version])).toEqual(HOST_HELPER_ROWS.map((row) => [row.id, sha(FILES[row.id]!), VERSION]))
    })
  }

  it('a dev run lists what it has: the macOS arm64 helper alone is offered alone', async () => {
    const where = { isPackaged: false, resourcesPath: '', appPath: tempRoot() }
    lay(where, { 'darwin-arm64': FILES['darwin-arm64'] })
    const r = await readBundledHostHelpers(where)
    expect(r.ok && r.helpers.map((h) => h.id)).toEqual(['darwin-arm64'])
  })

  it('a file of another row\'s kind in a row\'s place is refused even when the manifest names its hash, and then nothing is offered', async () => {
    // The Linux x86-64 file in the Intel Mac's place, and the arm64 Mac file in the Intel Mac's place.
    for (const wrong of [FILES['linux-x64']!, FILES['darwin-arm64']!]) {
      const where = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
      const files = { ...FILES, 'darwin-x64': wrong }
      lay(where, files)
      expect(await readBundledHostHelpers(where)).toEqual({ ok: false, why: CHANGED_HOST_HELPER })
      expect(await readBundledHostHelper(bundledHostHelperPaths(where, row('darwin-x64')), row('darwin-x64'))).toEqual({ ok: false, why: CHANGED_HOST_HELPER })
      // The rows whose files are right still read alone.
      expect((await readBundledHostHelper(bundledHostHelperPaths(where, row('linux-x64')), row('linux-x64'))).ok).toBe(true)
    }
    // An unsigned macOS file whose hash the manifest names.
    const where = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
    lay(where, { 'darwin-arm64': buildMacho({ signed: false }) })
    expect(await readBundledHostHelpers(where)).toEqual({ ok: false, why: CHANGED_HOST_HELPER })
  })

  it('a file changed after its manifest was written is refused; no manifest, or no entry for the row: none, with the plain sentence', async () => {
    const where = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
    lay(where, FILES, manifestOf({ ...FILES, 'darwin-arm64': buildMacho({ body: [9, 9] }) }))
    expect(await readBundledHostHelpers(where)).toEqual({ ok: false, why: CHANGED_HOST_HELPER })
    const none = { isPackaged: true, resourcesPath: tempRoot(), appPath: '' }
    put(bundledHostHelperPaths(none, row('darwin-arm64')).file, FILES['darwin-arm64']!)
    expect(await readBundledHostHelpers(none)).toEqual({ ok: false, why: NO_HOST_HELPER })
    expect(await readBundledHostHelper(bundledHostHelperPaths(none, row('darwin-arm64')), row('darwin-arm64'))).toEqual({ ok: false, why: NO_HOST_HELPER })
    // A manifest that names only the x86-64 Linux file: the Mac row has no entry, and its file is not offered.
    put(bundledHostHelperPaths(none, row('darwin-arm64')).manifest, manifestOf({ 'linux-x64': FILES['linux-x64'] }))
    expect(await readBundledHostHelper(bundledHostHelperPaths(none, row('darwin-arm64')), row('darwin-arm64'))).toEqual({ ok: false, why: NO_HOST_HELPER })
    expect(await readBundledHostHelpers(none)).toEqual({ ok: false, why: NO_HOST_HELPER })
    expect([NO_HOST_HELPER, CHANGED_HOST_HELPER].some((s) => /Linux/.test(s))).toBe(false)
  })
})
