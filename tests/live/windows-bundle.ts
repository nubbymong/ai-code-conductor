/**
 * The bundle a Windows row carries (plan 2.1.3-beta.30, C6 and step L3.1),
 * made for the Windows legs' live files: the helper and node-pty's two
 * console files for the leg's architecture, beside it as the package lays
 * them out, and their manifest from the packaging's own writer; read by the
 * app's own reader. Used by tests/live/remote-windows-host.live.ts and
 * tests/live/remote-restart.live.ts (lane L7 part 2b's fix round), in a CI
 * job only.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readBundledHostHelper, type BundledHostHelper, type HostHelperRow } from '../../src/main/remote-helper/manifest'

export interface WindowsBundle {
  readonly helper: BundledHostHelper
  /** node-pty's console files' version folder. */
  readonly consoleVersion: string
  /** Removes the bundle's folder. */
  drop(): void
}

/** The bundle for leg `legId` (`windows-x64` or `windows-arm64`) with the
 *  helper build `helperBin`, in a new folder under the runner's temp folder.
 *  Throws, saying why, and leaves no folder, when it is not made. */
export async function makeWindowsBundle(legId: string, row: HostHelperRow, helperBin: string): Promise<WindowsBundle> {
  const consoleRoot = path.join(__dirname, '../../node_modules/node-pty/third_party/conpty')
  const consoleVersion = fs.readdirSync(consoleRoot).sort().pop()
  if (!consoleVersion) throw new Error(`no console files under ${consoleRoot}`)
  const consoleDir = path.join(consoleRoot, consoleVersion, legId === 'windows-arm64' ? 'win10-arm64' : 'win10-x64')
  const bundle = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'aicc-windows-bundle-'))
  const drop = (): void => fs.rmSync(bundle, { recursive: true, force: true })
  try {
    fs.mkdirSync(path.join(bundle, 'conpty'))
    fs.copyFileSync(helperBin, path.join(bundle, 'aicc-helper.exe'))
    for (const f of ['conpty.dll', 'OpenConsole.exe']) fs.copyFileSync(path.join(consoleDir, f), path.join(bundle, 'conpty', f))
    const { hostHelperManifest } = await import('../../scripts/write-helper-manifest.mjs')
    const { HOST_HELPERS } = await import('../../scripts/verify-bundled-helper.mjs')
    const packaged = (HOST_HELPERS as ReadonlyArray<{ id: string; source: string; extraFiles?: ReadonlyArray<{ path: string; source: string }> }>).find((h) => h.id === legId)
    if (!packaged) throw new Error(`the packaging script lists no host helper for the ${legId} leg`)
    const files: Record<string, Buffer> = { [packaged.source]: fs.readFileSync(path.join(bundle, 'aicc-helper.exe')) }
    for (const x of packaged.extraFiles ?? []) files[x.source] = fs.readFileSync(path.join(bundle, ...x.path.split('/').slice(1)))
    const made = hostHelperManifest(files, fs.readFileSync(path.join(__dirname, '../../helper/Cargo.toml'), 'utf8'), { onlyPresent: true }) as { problems: string[]; text?: string }
    if (made.problems.length > 0 || !made.text) throw new Error(`the bundle's manifest was not written: ${made.problems.join('; ')}`)
    fs.writeFileSync(path.join(bundle, 'manifest.json'), made.text)
    const read = await readBundledHostHelper({ manifest: path.join(bundle, 'manifest.json'), file: path.join(bundle, 'aicc-helper.exe') }, row)
    if (!read.ok) throw new Error(`the bundle does not read: ${read.why}`)
    return { helper: read.helper, consoleVersion, drop }
  } catch (e) {
    drop()
    throw e
  }
}
