import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// ── Mock https.get ──────────────────────────────────────────────────────
// Supports:
//   1. JSON responses (used by fetchReleasesPublic) — set httpsState.nextResponse
//   2. Multiple sequential responses for redirect chains — set httpsState.responses
//   3. Streaming download (pipes body bytes into a write stream) — set .bodyBuffer
type MockResponse = {
  statusCode: number
  body?: unknown              // JSON body (stringified + emitted as data event)
  bodyBuffer?: Buffer         // Raw buffer for streaming downloads
  bodyChunks?: Buffer[]       // Multi-chunk body — exercises mid-stream aborts
  headers?: Record<string, string>
}
const httpsState = vi.hoisted(() => ({
  nextResponse: { statusCode: 200, body: [] } as MockResponse,
  responses: [] as MockResponse[],   // When non-empty, used per-call in order
  callUrls: [] as string[],          // Track URLs that were requested
  destroyed: 0,                      // res.destroy() calls — abandoned hops
}))

vi.mock('https', () => {
  const { EventEmitter: EE } = require('events')
  const get = (url: string, opts: any, cb?: any) => {
    const callback = typeof opts === 'function' ? opts : cb
    httpsState.callUrls.push(url)
    const resp = httpsState.responses.length > 0
      ? httpsState.responses.shift()!
      : httpsState.nextResponse
    const res = new EE()
    res.statusCode = resp.statusCode
    res.headers = resp.headers || {}
    res.resume = () => {}
    res.__aborted = false
    // A real IncomingMessage is a stream and has destroy(). #174 destroys a
    // redirect response instead of resume()-ing it, so the mock needs this or
    // every redirect test hangs on a TypeError inside the callback.
    res.destroy = () => { res.__aborted = true; httpsState.destroyed += 1 }
    res.pipe = (stream: any) => {
      // Emit 'data' per chunk as the real stream does, THEN write it on. The
      // old mock wrote bodyBuffer straight into the stream without emitting,
      // which meant a `res.on('data')` byte counter in production code could
      // never be exercised (#174's wire-level size cap is exactly that).
      // Stopping on __aborted models `req.destroy()`: once the consumer aborts,
      // no further chunks arrive and 'finish' never fires.
      setImmediate(() => {
        const chunks: Buffer[] = resp.bodyChunks ?? (resp.bodyBuffer ? [resp.bodyBuffer] : [])
        for (const chunk of chunks) {
          if (res.__aborted) return
          res.emit('data', chunk)
          if (res.__aborted) return
          stream.write?.(chunk)
        }
        if (res.__aborted) return
        stream.emit?.('finish')
      })
      return stream
    }
    setImmediate(() => {
      callback(res)
      if (resp.body !== undefined && resp.body !== null && !resp.bodyBuffer && !resp.bodyChunks) {
        res.emit('data', Buffer.from(JSON.stringify(resp.body)))
      }
      res.emit('end')
    })
    const req = new EE() as any
    req.destroy = () => { res.__aborted = true }
    return req
  }
  return { default: { get }, get }
})

// -- No program starts (2.1.3-beta.40) --
// The updater no longer has a gh fallback, so nothing here starts a program.
// Any start is recorded, and the cases that used to answer as gh did assert
// that none was made (update-check-public-only.test.ts holds the same rule over
// the whole check, with timing).
const { mockExecFile } = vi.hoisted(() => ({ mockExecFile: vi.fn() }))
vi.mock('child_process', () => ({
  execFile: (cmd: string, args: string[], opts: any, cb: any) => mockExecFile(cmd, args, opts, cb),
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}))

// ── Mock fs ─────────────────────────────────────────────────────────────
// Download tests need a working createWriteStream that emits 'finish' after
// piped data, plus a rename that actually makes existsSync return true for destPath.
const mockExistsSync = vi.fn(() => true)
const mockRenameSync = vi.fn()
const mockUnlinkSync = vi.fn()
const mockCreateWriteStream = vi.fn()
const mockChmodSync = vi.fn()
const mockCopyFileSync = vi.fn()
const mockRealpathSync = vi.fn((p: string) => p)                 // identity: no symlink
/** A stat that satisfies both the AppImage file guard and assertPrivateDir. */
const statLike = (over: Record<string, unknown> = {}) => ({
  isFile: () => true,
  isDirectory: () => true,
  mode: 0o700,
  uid: typeof process.getuid === 'function' ? process.getuid() : 0,
  ...over,
})
const mockLstatSync = vi.fn(() => statLike())
const mockSymlinkSync = vi.fn()
// #174 stages downloads in a private mkdtemp directory instead of ~/Downloads,
// so the transport half now touches mkdtemp/readdir/rm. Deterministic suffix:
// several tests assert on the returned path.
const mockMkdtempSync = vi.fn((prefix: string) => `${prefix}TEST`)
const mockReaddirSync = vi.fn((): string[] => [])
const mockRmSync = vi.fn()
const mockStatSync = vi.fn(() => ({ size: 256 }))
const mockReadFileSync = vi.fn()
// Bytes actually written into the .part file across all streams this test made.
// #174's cap has to hold ON THE WIRE, so "how much landed" is the observable
// that distinguishes an abort from a post-hoc size check.
const writtenBytes = { total: 0 }
const mockWriteStreamBytes = (): number => writtenBytes.total
// What actually landed at each path, so createReadStream can serve it back and
// the SUCCESS path of downloadGitHubRelease (digest match included) is reachable.
const fileBodies = new Map<string, Buffer>()
vi.mock('fs', () => {
  const { EventEmitter: EE } = require('events')
  return {
    chmodSync: (...a: any[]) => mockChmodSync(...a),
    copyFileSync: (...a: any[]) => mockCopyFileSync(...a),
    realpathSync: (...a: any[]) => mockRealpathSync(...a),
    lstatSync: (...a: any[]) => mockLstatSync(...a),
    symlinkSync: (...a: any[]) => mockSymlinkSync(...a),
    existsSync: (...a: any[]) => mockExistsSync(...a),
    readFileSync: (...a: any[]) => mockReadFileSync(...a),
    writeFileSync: vi.fn(),
    mkdirSync: vi.fn(),
    createWriteStream: (path: string) => {
      mockCreateWriteStream(path)
      fileBodies.set(path, Buffer.alloc(0))
      const stream = new EE() as any
      stream.closed = false
      stream.write = vi.fn((chunk: Buffer | string) => {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
        writtenBytes.total += buf.length
        fileBodies.set(path, Buffer.concat([fileBodies.get(path) ?? Buffer.alloc(0), buf]))
        return true
      })
      stream.close = (cb?: () => void) => {
        stream.closed = true
        if (cb) cb()
      }
      return stream
    },
    createReadStream: (path: string) => {
      const stream = new EE() as any
      const body = fileBodies.get(path)
      setImmediate(() => {
        if (body === undefined) { stream.emit('error', new Error('ENOENT')); return }
        stream.emit('data', body)
        stream.emit('end')
      })
      return stream
    },
    unlinkSync: (...a: any[]) => { fileBodies.delete(String(a[0])); return mockUnlinkSync(...a) },
    renameSync: (...a: any[]) => {
      const body = fileBodies.get(String(a[0]))
      if (body !== undefined) { fileBodies.set(String(a[1]), body); fileBodies.delete(String(a[0])) }
      return mockRenameSync(...a)
    },
    mkdtempSync: (...a: any[]) => mockMkdtempSync(...(a as [string])),
    readdirSync: (...a: any[]) => mockReaddirSync(...a),
    rmSync: (...a: any[]) => mockRmSync(...a),
    statSync: (...a: any[]) => mockStatSync(...a),
    truncateSync: vi.fn(),
  }
})

// ── Mock registry ──────────────────────────────────────────────────────
const { mockReadRegistry } = vi.hoisted(() => ({ mockReadRegistry: vi.fn(() => null as string | null) }))
vi.mock('../../src/main/registry', () => ({
  readRegistry: () => mockReadRegistry(),
  writeRegistry: vi.fn(() => true),
}))

// ── Mock electron + config-manager ─────────────────────────────────────
let currentChannel: string = 'stable'
/** The whole settings file, when a case sets it (null: no file); otherwise
 *  the file holds `{ updateChannel: currentChannel }`. */
let settingsOnDisk: Record<string, unknown> | null | undefined = undefined
vi.mock('electron', async () => {
  const actual = await vi.importActual<any>('electron')
  return {
    ...actual,
    app: {
      ...actual.app,
      getVersion: vi.fn(() => '1.2.120'),
      getPath: vi.fn(() => '/mock/userData'),
    },
  }
})
// #174 stages installers under the app's own data dir (not Electron's userData:
// that is %APPDATA%, which roams).
vi.mock('../../src/main/data-paths', () => ({
  getDataDirectory: () => '/mock/dataDir',
}))

vi.mock('../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => (settingsOnDisk !== undefined ? settingsOnDisk : { updateChannel: currentChannel })),
}))
vi.mock('../../src/main/debug-logger', () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
}))

import { logInfo } from '../../src/main/debug-logger'
import { checkGitHubRelease, downloadGitHubRelease, downloadInstallerFile, InstallerIntegrityError, installerExtForPlatform, prepareLinuxAppImageUpdate, isPathOnNoexecMount, getUpdateChannel } from '../../src/main/github-update'

// Helper to build release fixtures with installers for ALL platforms.
// checkGitHubRelease returns null if no matching asset exists for the current
// platform, and these tests run on whatever host executes the suite (Windows
// or macOS CI legs, Linux dev boxes) — so every fixture needs all three.
function releaseWithBothAssets(tagName: string, version: string, isPrerelease = false) {
  return {
    tag_name: tagName,
    draft: false,
    prerelease: isPrerelease,
    assets: [
      { name: `ClaudeCommandCenter-Beta-${version}.exe`, browser_download_url: `https://x/${version}.exe` },
      { name: `ClaudeCommandCenter-Beta-${version}-mac.dmg`, browser_download_url: `https://x/${version}.dmg` },
      { name: `ClaudeCommandCenter-Beta-${version}-linux-x86_64.AppImage`, browser_download_url: `https://x/${version}.AppImage` },
    ],
  }
}

describe('github-update', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    httpsState.nextResponse = { statusCode: 200, body: [] }
    httpsState.responses = []
    httpsState.callUrls = []
    httpsState.destroyed = 0
    currentChannel = 'stable'
    settingsOnDisk = undefined
    mockReadRegistry.mockReturnValue(null)
    mockExistsSync.mockReturnValue(true)
    mockMkdtempSync.mockImplementation((prefix: string) => `${prefix}TEST`)
    mockReaddirSync.mockReturnValue([])
    mockStatSync.mockReturnValue({ size: 256 })
    mockReadFileSync.mockReturnValue('')
    writtenBytes.total = 0
    fileBodies.clear()
  })

  // ── #174: where a download is staged, and how big it is allowed to get ──
  describe('installer staging directory (#174)', () => {
    const ASSET = 'ClaudeCommandCenter-Beta-1.2.125.exe'

    it('does NOT stage the installer in ~/Downloads', async () => {
      // The whole point of #174. The file is about to be spawned with
      // allowElevation, and ~/Downloads is a predictable path in a directory
      // every browser writes into, so any local process can drop a payload
      // there and win the verify->spawn race for admin.
      httpsState.nextResponse = { statusCode: 200, bodyBuffer: Buffer.from('installer bytes') }
      const result = await downloadInstallerFile('v1.2.125', ASSET, 'https://x/y.exe')
      expect(result).not.toBeNull()
      expect(result!.replace(/\\/g, '/').toLowerCase()).not.toContain('/downloads/')
    })

    it('stages it in an owner-only mkdtemp directory under the app data dir', async () => {
      httpsState.nextResponse = { statusCode: 200, bodyBuffer: Buffer.from('installer bytes') }
      const result = await downloadInstallerFile('v1.2.125', ASSET, 'https://x/y.exe')
      expect(mockMkdtempSync).toHaveBeenCalled()
      // mkdtemp, not a fixed name: the asset name is public, so a predictable
      // directory would hand the race straight back.
      expect(mockMkdtempSync.mock.calls[0][0].replace(/\\/g, '/')).toContain('/updates/ccc-upd-')
      expect(mockChmodSync).toHaveBeenCalledWith(expect.stringContaining('ccc-upd-'), 0o700)
      expect(result!.replace(/\\/g, '/')).toContain('/ccc-upd-')
      expect(result).toContain(ASSET)
    })

    it('with no download address nothing is fetched and no program is started: null, and the staging directory it made is removed', async () => {
      // This used to hand the staging directory to `gh release download`.
      mockExistsSync.mockReturnValue(false)
      const result = await downloadInstallerFile('v1.2.125', ASSET, null)
      expect(result).toBeNull()
      expect(httpsState.callUrls).toEqual([])
      expect(mockExecFile).not.toHaveBeenCalled()
      const removed = mockRmSync.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'))
      expect(removed.some((p) => p.endsWith('ccc-upd-TEST'))).toBe(true)
    })

    it('refuses an asset name that would escape the staging directory', async () => {
      // assetName comes from the release feed and is interpolated into a path.
      // A separator in it would write outside the private directory and undo
      // the containment.
      for (const bad of ['../evil.exe', 'sub/dir/evil.exe', '..\\evil.exe', '', '.', '..']) {
        const result = await downloadInstallerFile('v1.2.125', bad, 'https://x/y.exe')
        expect(result, `accepted ${JSON.stringify(bad)}`).toBeNull()
      }
    })

    it('prunes staging directories left by earlier updates, keeping the current one', async () => {
      // The success path cannot clean up after itself — CCC spawns the installer
      // and exits — so pruning on the way in is what bounds the accumulation.
      mockReaddirSync.mockReturnValue(['ccc-upd-OLD1', 'ccc-upd-OLD2', 'ccc-upd-TEST', 'something-else'])
      httpsState.nextResponse = { statusCode: 200, bodyBuffer: Buffer.from('installer bytes') }
      await downloadInstallerFile('v1.2.125', ASSET, 'https://x/y.exe')
      const removed = mockRmSync.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'))
      expect(removed.some((p) => p.endsWith('ccc-upd-OLD1'))).toBe(true)
      expect(removed.some((p) => p.endsWith('ccc-upd-OLD2'))).toBe(true)
      // Never the directory this download is using, and never an unrelated one.
      expect(removed.some((p) => p.endsWith('ccc-upd-TEST'))).toBe(false)
      expect(removed.some((p) => p.endsWith('something-else'))).toBe(false)
    })

    it('removes its own staging directory when nothing could be downloaded', async () => {
      httpsState.nextResponse = { statusCode: 500 }
      mockExistsSync.mockReturnValue(false)
      const result = await downloadInstallerFile('v1.2.125', ASSET, 'https://x/y.exe')
      expect(result).toBeNull()
      const removed = mockRmSync.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'))
      expect(removed.some((p) => p.endsWith('ccc-upd-TEST'))).toBe(true)
    })
  })

  describe('manifest download size cap (#174)', () => {
    const ASSET = 'ClaudeCommandCenter-Beta-1.2.125.exe'
    const MiB = 1024 * 1024

    // The manifest fetch is the capped one: readManifest enforced
    // MAX_MANIFEST_BYTES by stat-ing the FINISHED file, so a hostile endpoint
    // could fill the disk before the check ever ran. Driven through
    // downloadGitHubRelease rather than a helper, because the cap has to hold at
    // the call site that actually fetches.

    it('aborts a manifest that exceeds the cap mid-stream, before it lands', async () => {
      const chunk = Buffer.alloc(512 * 1024, 0x61)
      httpsState.nextResponse = { statusCode: 200, bodyChunks: [chunk, chunk, chunk, chunk] } // 2 MiB
      await expect(
        downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      ).rejects.toThrow(InstallerIntegrityError)
      // Enforced ON THE WIRE: the stream is destroyed partway, so not every
      // chunk reaches the file. Landing 2 MiB and then rejecting it would pass a
      // stat-based check just as well and is exactly what this replaced.
      const written = mockWriteStreamBytes()
      expect(written).toBeGreaterThan(0)
      expect(written).toBeLessThan(4 * 512 * 1024)
      expect(written).toBeLessThanOrEqual(MiB + chunk.length)
    })

    it('rejects an oversized Content-Length without reading any body', async () => {
      httpsState.nextResponse = {
        statusCode: 200,
        headers: { 'content-length': String(50 * MiB) },
        bodyChunks: [Buffer.alloc(1024, 0x61)],
      }
      await expect(
        downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      ).rejects.toThrow(InstallerIntegrityError)
      expect(mockWriteStreamBytes()).toBe(0)
    })

    it('reports a local staging failure as a STORAGE problem, not a tamper event', async () => {
      // A disk-full mkdtemp or an unwritable data dir used to surface as
      // "Update blocked - integrity check failed ... has no verified SHA-256",
      // i.e. a release TAMPER claim. False tamper signals are how real ones get
      // ignored, so this must not be an InstallerIntegrityError.
      mockMkdtempSync.mockImplementation(() => {
        const err = new Error('ENOSPC: no space left on device') as Error & { code?: string }
        err.code = 'ENOSPC'
        throw err
      })
      const p = downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      await expect(p).rejects.toThrow(/disk space|writable|private folder/i)
      await expect(p).rejects.not.toBeInstanceOf(InstallerIntegrityError)
    })

    it('verifies and returns the installer, staged beside the manifest in ONE directory', async () => {
      // The "one staging directory" invariant, driven all the way to SUCCESS.
      // Two independent directories meant the installer's prune could delete the
      // one the manifest fetch was using; over-cleaning the shared one (rmSync of
      // the directory instead of unlinking just the manifest) removes the
      // directory the installer's own .part file is about to land in, and breaks
      // the direct-HTTPS leg of every real update.
      const body = Buffer.from('the real installer bytes')
      const digest = require('crypto').createHash('sha256').update(body).digest('hex')
      const manifest = `${digest}  ${ASSET}\n`
      mockReadFileSync.mockReturnValue(manifest)
      mockStatSync.mockReturnValue({ size: manifest.length })
      // existsSync must be false for the pre-rename unlink and true after, so
      // just report "absent" — httpsDownload tolerates it and renames anyway.
      mockExistsSync.mockImplementation((p: string) => !String(p).endsWith('.part'))
      httpsState.responses = [
        { statusCode: 200, bodyBuffer: Buffer.from(manifest) },
        { statusCode: 200, bodyBuffer: body },
      ]

      const verified = await downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      expect(verified).not.toBeNull()
      expect(verified!.sha256).toBe(digest)

      const written = mockCreateWriteStream.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'))
      const manifestDir = written.find((p) => p.includes('CHECKSUMS.txt'))!.replace(/\/[^/]*$/, '')
      const installerDir = written.find((p) => p.includes(ASSET))!.replace(/\/[^/]*$/, '')
      expect(installerDir).toBe(manifestDir)
      expect(mockMkdtempSync).toHaveBeenCalledTimes(1)
      // And the staging directory SURVIVES: the installer has to outlive this
      // process, and the manifest cleanup must not take the directory with it.
      const rmTargets = mockRmSync.mock.calls.map((c) => String(c[0]).replace(/\\/g, '/'))
      expect(rmTargets).not.toContain(installerDir)
    })

    it('stages CHECKSUMS.txt in a private directory, not the shared temp dir', async () => {
      // The manifest decides WHICH DIGEST counts as verified, so it was the last
      // file that should have been left at a Date.now()-guessable name in a
      // shared /tmp: the sticky bit stops another user unlinking our entry, not
      // pre-planting a symlink that createWriteStream (no O_NOFOLLOW) follows —
      // after which renameSync moves the LINK to the destination and the
      // attacker still owns the bytes readManifest reads.
      httpsState.nextResponse = { statusCode: 200, bodyBuffer: Buffer.from('nope') }
      await expect(
        downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      ).rejects.toThrow(InstallerIntegrityError)
      const manifestWrites = mockCreateWriteStream.mock.calls
        .map((c) => String(c[0]).replace(/\\/g, '/'))
        .filter((p) => p.includes('CHECKSUMS.txt'))
      expect(manifestWrites.length).toBeGreaterThan(0)
      for (const p of manifestWrites) expect(p).toContain('/ccc-upd-')
    })

    it('does NOT apply the manifest cap to the installer download', async () => {
      // The cap's SCOPE, pinned. Real installers are 170-215 MB; applying
      // MAX_MANIFEST_BYTES (1 MiB) to them is a one-token change that breaks
      // 100% of updates — and every other download test here uses a 15-byte
      // body, so nothing else in the suite could tell the difference.
      const chunk = Buffer.alloc(512 * 1024, 0x62)
      httpsState.nextResponse = { statusCode: 200, bodyChunks: [chunk, chunk, chunk, chunk, chunk, chunk] } // 3 MiB
      const result = await downloadInstallerFile('v1.2.125', ASSET, 'https://x/y.exe')
      expect(result).not.toBeNull()
      expect(mockWriteStreamBytes()).toBe(6 * 512 * 1024)
    })

    it('still accepts a normal manifest', async () => {
      // Guards the cap against being so eager it blocks every real release.
      const digest = 'a'.repeat(64)
      const manifest = `${digest}  ${ASSET}\n`
      mockReadFileSync.mockReturnValue(manifest)
      mockStatSync.mockReturnValue({ size: manifest.length })
      httpsState.responses = [
        { statusCode: 200, bodyBuffer: Buffer.from(manifest) },   // CHECKSUMS.txt
        { statusCode: 200, bodyBuffer: Buffer.from('installer') }, // the installer
      ]
      // sha256 of the body will not match `digest`, so this must fail on the
      // DIGEST, not on the size — proving the manifest was fetched and parsed.
      await expect(
        downloadGitHubRelease('v1.2.125', ASSET, 'https://h/r/download/v1.2.125/' + ASSET)
      ).rejects.toThrow(/failed its SHA-256 check/)
    })
  })

  describe('channel matching', () => {
    it('stable channel only sees vX.Y.Z tags', async () => {
      currentChannel = 'stable'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v1.2.130-beta', '1.2.130', true),
          releaseWithBothAssets('v1.2.125', '1.2.125'),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.version).toBe('1.2.125')  // skipped the beta
      expect(result!.channel).toBe('stable')
    })

    it('beta channel sees both stable and beta tags', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v1.2.130-beta', '1.2.130', true),
          releaseWithBothAssets('v1.2.125', '1.2.125'),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.version).toBe('1.2.130')  // beta is newer
      expect(result!.channel).toBe('beta')
    })

    it('beta channel ignores unknown tags', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v1.2.140-dev', '1.2.140', true),
          releaseWithBothAssets('v1.2.130-beta', '1.2.130', true),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.version).toBe('1.2.130')  // skipped the unrecognized dev tag
      expect(result!.channel).toBe('beta')
    })

    it('skips drafts entirely', async () => {
      currentChannel = 'stable'
      httpsState.nextResponse ={
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.999', draft: true, prerelease: false, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.999.exe', browser_download_url: 'https://x/y.exe' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).toBeNull()
    })
  })

  describe('release candidates (-rc.N)', () => {
    it('beta channel sees rc tags, and rc outranks beta of the same base version', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v2.0.0-beta.9', '2.0.0', true),
          releaseWithBothAssets('v2.0.0-rc.1', '2.0.0', true),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v2.0.0-rc.1')
      expect(result!.channel).toBe('beta')
    })

    it('final release outranks an rc of the same base version', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v2.0.0-rc.1', '2.0.0', true),
          releaseWithBothAssets('v2.0.0', '2.0.0'),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v2.0.0')
      expect(result!.channel).toBe('stable')
    })

    it('rc.2 outranks rc.1', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v2.0.0-rc.1', '2.0.0', true),
          releaseWithBothAssets('v2.0.0-rc.2', '2.0.0', true),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v2.0.0-rc.2')
    })

    it('stable channel does NOT see rc tags', async () => {
      currentChannel = 'stable'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          releaseWithBothAssets('v2.0.0-rc.1', '2.0.0', true),
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).toBeNull()
    })
  })

  // A beta build asked the stable channel until the
  // first-run Review page saved beta, and kept asking it on an install that
  // never shows that page (a beta installed over a finished stable install).
  // The channel is now the saved choice, or else the running build's own
  // (effectiveUpdateChannel). The running version is the build-time define,
  // set here as the build sets it. Each release carries the Mac download named
  // with its macOS 13 floor (see the block below), so the macOS CI leg
  // answers as the others do.
  describe('the channel a build starts on', () => {
    const proc = process as unknown as { getSystemVersion?: () => string }
    const realGetSystemVersion = proc.getSystemVersion
    beforeEach(() => {
      settingsOnDisk = null
      vi.stubGlobal('__APP_VERSION__', '2.1.3-beta.22')
      proc.getSystemVersion = () => '15.0'
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
      else delete proc.getSystemVersion
    })

    function built(tag: string) {
      const version = tag.slice(1)
      const rel = releaseWithBothAssets(tag, version, tag.includes('-'))
      rel.assets.push({ name: `AICodeConductor-${version}-macos13.dmg`, browser_download_url: `https://x/${version}-macos13.dmg` })
      return rel
    }
    async function checkAgainst(tags: string[]) {
      httpsState.nextResponse = { statusCode: 200, body: tags.map(built) }
      return checkGitHubRelease()
    }
    const logLines = () => vi.mocked(logInfo).mock.calls.map((c) => String(c[0]))

    it('a beta build with no saved settings checks the beta channel and is offered the newer beta', async () => {
      const result = await checkAgainst(['v2.1.3-beta.23', 'v2.1.2'])
      expect(result?.tagName).toBe('v2.1.3-beta.23')
      expect(logLines()).toContain('[github-update] Checking for updates (current: v2.1.3-beta.22, channel: beta)')
      expect(logLines().some((l) => l.includes('Up to date'))).toBe(false)
    })

    it('a beta installed over a finished stable install (stable saved, never chosen) checks the beta channel', async () => {
      settingsOnDisk = { updateChannel: 'stable', theme: 'dark' }
      const result = await checkAgainst(['v2.1.3-beta.23', 'v2.1.2'])
      expect(result?.tagName).toBe('v2.1.3-beta.23')
      expect(logLines()).toContain('[github-update] Checking for updates (current: v2.1.3-beta.22, channel: beta)')
    })

    it('an rc build with no saved settings checks the beta channel too', async () => {
      vi.stubGlobal('__APP_VERSION__', '2.1.3-rc.1')
      const result = await checkAgainst(['v2.1.3-rc.2', 'v2.1.2'])
      expect(result?.tagName).toBe('v2.1.3-rc.2')
      expect(logLines()).toContain('[github-update] Checking for updates (current: v2.1.3-rc.1, channel: beta)')
    })

    it('a stable choice on a beta build is kept: nothing is offered', async () => {
      settingsOnDisk = { updateChannel: 'stable', updateChannelChosen: true }
      expect(await checkAgainst(['v2.1.3-beta.23', 'v2.1.2'])).toBeNull()
      expect(logLines()).toContain('[github-update] Checking for updates (current: v2.1.3-beta.22, channel: stable)')
      expect(logLines()).toContain('[github-update] Up to date (channel: stable)')
    })

    it('a stable build with no saved settings stays on stable: a newer beta is not offered', async () => {
      vi.stubGlobal('__APP_VERSION__', '2.1.3')
      expect(await checkAgainst(['v2.1.3-beta.23', 'v2.1.4-beta.1'])).toBeNull()
      expect(logLines()).toContain('[github-update] Checking for updates (current: v2.1.3, channel: stable)')
    })

    it('a stable build keeps a saved beta, with or without the flag', async () => {
      vi.stubGlobal('__APP_VERSION__', '2.1.3')
      for (const saved of [{ updateChannel: 'beta' }, { updateChannel: 'beta', updateChannelChosen: true }]) {
        settingsOnDisk = saved
        expect((await checkAgainst(['v2.1.4-beta.1']))?.tagName, JSON.stringify(saved)).toBe('v2.1.4-beta.1')
      }
    })

    // Never a downgrade, on either channel: isOfferableTag needs a tag strictly
    // newer than the running build, prerelease part included.
    it('never offers 2.1.3-beta.22 an older release or itself, whatever the channel', async () => {
      for (const saved of [null, { updateChannel: 'stable' }, { updateChannel: 'beta' }, { updateChannel: 'stable', updateChannelChosen: true }, { updateChannel: 'beta', updateChannelChosen: true }]) {
        settingsOnDisk = saved
        expect(await checkAgainst(['v2.1.2', 'v2.1.3-beta.21', 'v2.1.3-beta.22', 'v2.1.3-beta.3', 'v2.0.9-rc.1']), JSON.stringify(saved)).toBeNull()
      }
    })

    it('the final release of the same line is offered to its beta on both channels', async () => {
      for (const saved of [null, { updateChannel: 'stable', updateChannelChosen: true }]) {
        settingsOnDisk = saved
        expect((await checkAgainst(['v2.1.3', 'v2.1.2']))?.tagName, JSON.stringify(saved)).toBe('v2.1.3')
      }
    })

    it('the channel in effect is the saved choice, or else the build\'s own', () => {
      expect(getUpdateChannel()).toBe('beta')
      settingsOnDisk = { updateChannel: 'stable' }
      expect(getUpdateChannel()).toBe('beta')
      settingsOnDisk = { updateChannel: 'stable', updateChannelChosen: true }
      expect(getUpdateChannel()).toBe('stable')
      vi.stubGlobal('__APP_VERSION__', '2.1.3')
      settingsOnDisk = null
      expect(getUpdateChannel()).toBe('stable')
    })
  })

  // The release that was to be 2.1.3 ships as 2.2.0 (owner, 26 December 2026): the betas published as 2.1.3 stay as
  // they are and the next one is 2.2.0-beta.1. The updater orders by these numbers, so the order is held here through
  // the check it runs, from every one of them to every one of them, on each channel.
  describe('the order from the 2.1 releases to 2.2.0', () => {
    const proc = process as unknown as { getSystemVersion?: () => string }
    const realGetSystemVersion = proc.getSystemVersion
    const ORDER = ['2.1.2', '2.1.3-beta.44', '2.2.0-beta.1', '2.2.0-rc.1', '2.2.0']
    beforeEach(() => { proc.getSystemVersion = () => '15.0' })
    afterEach(() => {
      vi.unstubAllGlobals()
      if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
      else delete proc.getSystemVersion
    })

    async function offered(running: string, channel: 'stable' | 'beta', releases: string[]): Promise<string | null> {
      vi.stubGlobal('__APP_VERSION__', running)
      settingsOnDisk = { updateChannel: channel, updateChannelChosen: true }
      httpsState.nextResponse = {
        statusCode: 200,
        body: releases.map((version) => {
          const release = releaseWithBothAssets(`v${version}`, version, version.includes('-'))
          release.assets.push({ name: `AICodeConductor-${version}-macos13.dmg`, browser_download_url: `https://x/${version}-macos13.dmg` })
          return release
        }),
      }
      return (await checkGitHubRelease())?.tagName ?? null
    }

    it.each(ORDER)('on the stable channel %s is offered a newer final release, never a beta or an rc', async (running) => {
      for (const [at, version] of ORDER.entries()) {
        const want = at > ORDER.indexOf(running) && !version.includes('-') ? `v${version}` : null
        expect(await offered(running, 'stable', [version]), `${version} from ${running}`).toBe(want)
      }
    })

    it.each(ORDER)('on the beta channel %s is offered every newer one and no older one', async (running) => {
      for (const [at, version] of ORDER.entries()) {
        const want = at > ORDER.indexOf(running) ? `v${version}` : null
        expect(await offered(running, 'beta', [version]), `${version} from ${running}`).toBe(want)
      }
    })

    it('with several newer releases the newest is offered, whichever order the list has them in', async () => {
      for (let newest = 1; newest < ORDER.length; newest++) {
        const some = ORDER.slice(0, newest + 1)
        for (const list of [some, [...some].reverse()]) {
          expect(await offered('2.1.2', 'beta', list), list.join(' ')).toBe(`v${ORDER[newest]}`)
        }
      }
    })
  })

  // The screen showed a beta offer as "v2.1.3" (the base
  // version), which reads as the stable release. displayVersion keeps the
  // prerelease part; version is unchanged. The logs named version then; now
  // they name the full label (the offer-line cases at the end
  // of this block, and the skip-line case under 'asset matching').
  //
  // A 2.1.3 release needs macOS 13 (resources/macos-release-floors.json, from
  // v2.1.1-beta.2 on), so a Mac is offered one only when its Mac download is
  // named with that floor and the Mac's own macOS meets it
  // (update-macos-floor.test.ts holds that rule). Each release here carries
  // that download, the Mac reports macOS 15 (Node has no
  // process.getSystemVersion; Electron adds it, and it is read only on a Mac),
  // and each case asks twice: on this host, and as a Mac. Without the floored
  // download the macOS CI leg was offered nothing at all.
  describe('the version the user is shown', () => {
    const proc = process as unknown as { getSystemVersion?: () => string }
    const realPlatform = process.platform
    const realGetSystemVersion = proc.getSystemVersion
    beforeEach(() => { proc.getSystemVersion = () => '15.0' })
    afterEach(() => {
      Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
      if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
      else delete proc.getSystemVersion
    })

    /** A release as it is built now: every platform's installer, and the Mac download named with its macOS 13 floor. */
    function offer(tagName: string, version: string, isPrerelease = false) {
      const rel = releaseWithBothAssets(tagName, version, isPrerelease)
      rel.assets.push({ name: `AICodeConductor-${version}-macos13.dmg`, browser_download_url: `https://x/${version}-macos13.dmg` })
      return rel
    }

    /** What the update check answers for `rel`: on this host, then as a Mac. */
    async function answers(rel: ReturnType<typeof offer>) {
      currentChannel = 'beta'
      httpsState.nextResponse = { statusCode: 200, body: [rel] }
      const here = await checkGitHubRelease()
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
      const mac = await checkGitHubRelease()
      expect(mac?.installerName).toBe(`AICodeConductor-${rel.tag_name.slice(1)}-macos13.dmg`)
      return [['here', here], ['mac', mac]] as const
    }

    it('a beta offer keeps its prerelease part', async () => {
      for (const [where, result] of await answers(offer('v2.1.3-beta.11', '2.1.3-beta.11', true))) {
        expect(result, where).not.toBeNull()
        expect(result!.displayVersion, where).toBe('2.1.3-beta.11')
        expect(result!.version, where).toBe('2.1.3')
        expect(result!.tagName, where).toBe('v2.1.3-beta.11')
      }
    })

    it('an rc offer keeps its prerelease part', async () => {
      for (const [where, result] of await answers(offer('v2.1.3-rc.1', '2.1.3-rc.1', true))) {
        expect(result, where).not.toBeNull()
        expect(result!.displayVersion, where).toBe('2.1.3-rc.1')
        expect(result!.version, where).toBe('2.1.3')
      }
    })

    it('a stable offer is its version', async () => {
      for (const [where, result] of await answers(offer('v2.1.3', '2.1.3'))) {
        expect(result, where).not.toBeNull()
        expect(result!.displayVersion, where).toBe('2.1.3')
        expect(result!.version, where).toBe('2.1.3')
      }
    })

    // The log said "Update available: v2.1.3" for a beta, so
    // a reader of the log could not tell which beta was offered. The line names
    // the full label; version, which orders nothing, is still the base version.
    it.each([
      ['a beta', 'v2.1.3-beta.12', 'v2.1.3-beta.12'],
      ['an rc', 'v2.1.3-rc.1', 'v2.1.3-rc.1'],
      ['a stable release', 'v2.1.3', 'v2.1.3'],
    ])('the log line for %s names the offer in full', async (_what, tag, label) => {
      const isPrerelease = tag.includes('-')
      for (const [where, result] of await answers(offer(tag, tag.slice(1), isPrerelease))) {
        expect(result, where).not.toBeNull()
        expect(result!.version, where).toBe('2.1.3')
      }
      const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.includes('Update available'))
      // One line for the check on this host, one for the check as a Mac.
      expect(lines).toHaveLength(2)
      for (const line of lines) {
        expect(line).toContain(`[github-update] Update available: ${label} (tag: ${tag}, channel: `)
      }
    })
  })

  describe('public API path', () => {
    it('uses the public API and starts no program when it returns data', async () => {
      currentChannel = 'stable'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [releaseWithBothAssets('v1.2.125', '1.2.125')],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(mockExecFile).not.toHaveBeenCalled()
    })

    it('returns null when up to date via public API', async () => {
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.120', draft: false, prerelease: false, assets: [] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).toBeNull()
    })

    // 2.1.3-beta.36: a check that could not ask fails with a reason; it is
    // never null (Up to date). 2.1.3-beta.40: a 404 is the answer, with nothing
    // behind it to fall back to, so it is not-found, from one request.
    it('a 404 fails the check as not-found, never Up to date: one request, no program', async () => {
      httpsState.nextResponse = { statusCode: 404, body: null as any }
      await expect(checkGitHubRelease()).rejects.toMatchObject({ name: 'UpdateCheckFailedError', reason: 'not-found' })
      expect(httpsState.callUrls).toHaveLength(1)
      expect(mockExecFile).not.toHaveBeenCalled()
    })
  })

  describe('asset matching', () => {
    it('selects ClaudeCommandCenter installer asset for current platform', async () => {
      const expectedByPlatform: Record<string, { name: string; url: string }> = {
        darwin: { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', url: 'https://x/mac.dmg' },
        linux: { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', url: 'https://x/linux.AppImage' },
        win32: { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', url: 'https://x/win.exe' },
      }
      const expected = expectedByPlatform[process.platform] ?? expectedByPlatform.win32
      // Release contains all platform installers; the checker should pick the right one
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'CHECKSUMS.txt', browser_download_url: 'https://x/c.txt' },
            { name: 'SomeOtherApp.exe', browser_download_url: 'https://x/other.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/win.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/mac.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/linux.AppImage' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result!.installerName).toBe(expected.name)
      expect(result!.installerUrl).toBe(expected.url)
    })

    it('never confuses the Store (.appx) package with a direct-download installer', async () => {
      // The Store artifact is AI-Code-Conductor-<v>-store.appx — it starts with an
      // ACCEPTED prefix (AI-Code-Conductor-), so only the extension keeps the
      // updater from serving it. Prove the real matcher rejects it on every
      // platform, and still picks the genuine installer when both are present.
      const platformInstaller: Record<string, { name: string; url: string }> = {
        darwin: { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', url: 'https://x/mac.dmg' },
        linux: { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', url: 'https://x/linux.AppImage' },
        win32: { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', url: 'https://x/win.exe' },
      }
      const good = platformInstaller[process.platform] ?? platformInstaller.win32

      // appx alone → not installable on any platform → null (never offered)
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'CHECKSUMS.txt', browser_download_url: 'https://x/c.txt' },
            { name: 'AI-Code-Conductor-1.2.125-store.appx', browser_download_url: 'https://x/store.appx' },
          ] },
        ],
      }
      expect(await checkGitHubRelease()).toBeNull()

      // appx alongside the real installer → the real installer wins, never the appx
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'CHECKSUMS.txt', browser_download_url: 'https://x/c.txt' },
            { name: 'AI-Code-Conductor-1.2.125-store.appx', browser_download_url: 'https://x/store.appx' },
            { name: good.name, browser_download_url: good.url },
          ] },
        ],
      }
      const both = await checkGitHubRelease()
      expect(both!.installerName).toBe(good.name)
    })

    it('returns null entirely when no installer asset exists for this platform', async () => {
      // No matching asset — we must not offer an update the user cannot install
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'CHECKSUMS.txt', browser_download_url: 'https://x/c.txt' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).toBeNull()
    })

    // The skip line names the full label too, so a log that
    // says why a beta was not offered says which beta it was.
    it('names the skipped release in full in the log', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125-beta.3', draft: false, prerelease: true, assets: [
            { name: 'CHECKSUMS.txt', browser_download_url: 'https://x/c.txt' },
          ] },
        ],
      }
      expect(await checkGitHubRelease()).toBeNull()
      const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.includes('Skipping'))
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain('[github-update] Skipping v1.2.125-beta.3 (tag: v1.2.125-beta.3)')
    })
  })

  describe('prerelease ordering', () => {
    it('1.2.3-beta.2 is newer than 1.2.3-beta.1', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125-beta.2', draft: false, prerelease: true, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/b2.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/b2.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/b2.AppImage' },
          ] },
          { tag_name: 'v1.2.125-beta.1', draft: false, prerelease: true, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/b1.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/b1.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/b1.AppImage' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v1.2.125-beta.2')
    })

    it('final 1.2.3 outranks 1.2.3-beta', async () => {
      currentChannel = 'beta'
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/f.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/f.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/f.AppImage' },
          ] },
          { tag_name: 'v1.2.125-beta.3', draft: false, prerelease: true, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/b.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/b.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/b.AppImage' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v1.2.125')
      expect(result!.channel).toBe('stable')
    })

    it('ignores unparseable tags', async () => {
      httpsState.nextResponse = {
        statusCode: 200,
        body: [
          { tag_name: 'garbage-tag', draft: false, prerelease: false, assets: [] },
          { tag_name: 'v1.2.125', draft: false, prerelease: false, assets: [
            { name: 'ClaudeCommandCenter-Beta-1.2.125.exe', browser_download_url: 'https://x/y.exe' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-mac.dmg', browser_download_url: 'https://x/y.dmg' },
            { name: 'ClaudeCommandCenter-Beta-1.2.125-linux-x86_64.AppImage', browser_download_url: 'https://x/y.AppImage' },
          ] },
        ],
      }
      const result = await checkGitHubRelease()
      expect(result).not.toBeNull()
      expect(result!.tagName).toBe('v1.2.125')
    })
  })

  describe('rate limit handling', () => {
    it('gives up when API rate-limited (403 with x-ratelimit-remaining: 0)', async () => {
      httpsState.nextResponse = {
        statusCode: 403,
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
        },
      }
      // 2.1.3-beta.36: the limit is a check that could not ask, not Up to date.
      await expect(checkGitHubRelease()).rejects.toMatchObject({ name: 'UpdateCheckFailedError', reason: 'rate-limited' })
      // No program is started: nothing but waiting helps with a public API rate limit.
      expect(httpsState.callUrls).toHaveLength(1)
      expect(mockExecFile).not.toHaveBeenCalled()
    })

    it('a 403 without the rate-limit header is an answer too: unreachable, one request, no program', async () => {
      httpsState.nextResponse = { statusCode: 403, body: null as any }
      await expect(checkGitHubRelease()).rejects.toMatchObject({ name: 'UpdateCheckFailedError', reason: 'unreachable' })
      expect(httpsState.callUrls).toHaveLength(1)
      expect(mockExecFile).not.toHaveBeenCalled()
    })
  })

  // 2.1.3-beta.36 (lane RNU): the updater takes the next installer names too,
  // and the newest name when a release holds two. Which file it picks changes
  // nothing about verification: CHECKSUMS.txt from the same release must name
  // the picked file, or nothing is downloaded.
  describe('a release holding two installer names: the newest is picked, and CHECKSUMS.txt still decides', () => {
    const proc = process as unknown as { getSystemVersion?: () => string }
    const realGetSystemVersion = proc.getSystemVersion
    beforeEach(() => { proc.getSystemVersion = () => '15.0' })
    afterEach(() => {
      if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
      else delete proc.getSystemVersion
    })
    const NAMES = [
      'AI-Code-Conductor-1.2.125.exe', 'AI-Dev-Conductor-1.2.125.exe',
      'AI-Code-Conductor-1.2.125-linux-x86_64.AppImage', 'AI-Dev-Conductor-1.2.125-linux-x86_64.AppImage',
      'AICodeConductor-1.2.125-macos13.dmg', 'AIDevConductor-1.2.125-macos13.dmg',
    ]
    /** The file of the next name this host's updater must pick. */
    const wanted = (): string => (process.platform === 'darwin'
      ? 'AIDevConductor-1.2.125-macos13.dmg'
      : NAMES.find((n) => n.startsWith('AI-Dev-Conductor-') && n.endsWith(installerExtForPlatform(process.platform)))!)
    const older = (name: string): string => name.replace('AI-Dev-Conductor-', 'AI-Code-Conductor-').replace('AIDevConductor-', 'AICodeConductor-')
    async function picked(): Promise<{ name: string; url: string }> {
      httpsState.nextResponse = {
        statusCode: 200,
        body: [{ tag_name: 'v1.2.125', draft: false, prerelease: false, assets: NAMES.map((name) => ({ name, browser_download_url: `https://h/r/download/v1.2.125/${name}` })) }],
      }
      const r = await checkGitHubRelease()
      return { name: r!.installerName!, url: r!.installerUrl! }
    }

    it('the check offers the installer of the newest name', async () => {
      expect((await picked()).name).toBe(wanted())
    })

    it('a CHECKSUMS.txt that names only the older file refuses the picked one, and nothing is downloaded', async () => {
      const { name, url } = await picked()
      const manifest = `${'a'.repeat(64)}  ${older(name)}\n`
      mockReadFileSync.mockReturnValue(manifest)
      mockStatSync.mockReturnValue({ size: manifest.length })
      httpsState.callUrls = []
      httpsState.responses = [{ statusCode: 200, bodyBuffer: Buffer.from(manifest) }]
      await expect(downloadGitHubRelease('v1.2.125', name, url)).rejects.toThrow(InstallerIntegrityError)
      expect(httpsState.callUrls.every((u: string) => u.endsWith('/CHECKSUMS.txt'))).toBe(true)
    })

    it('a CHECKSUMS.txt that names the picked file verifies it', async () => {
      const { name, url } = await picked()
      const body = Buffer.from('the next-name installer bytes')
      const digest = require('crypto').createHash('sha256').update(body).digest('hex')
      const manifest = `${'b'.repeat(64)}  ${older(name)}\n${digest}  ${name}\n`
      mockReadFileSync.mockReturnValue(manifest)
      mockStatSync.mockReturnValue({ size: manifest.length })
      mockExistsSync.mockImplementation((p: string) => !String(p).endsWith('.part'))
      httpsState.responses = [
        { statusCode: 200, bodyBuffer: Buffer.from(manifest) },
        { statusCode: 200, bodyBuffer: body },
      ]
      const verified = await downloadGitHubRelease('v1.2.125', name, url)
      expect(verified?.sha256).toBe(digest)
    })
  })

  describe('downloadGitHubRelease (verified path) -- #111', () => {
    // The transport half above is deliberately unverified. THIS is the function
    // the app calls, and its contract is that it never returns a path it has
    // not checked. Every one of these asserts the fail-closed direction: if a
    // digest cannot be established, nothing is downloaded and nothing is
    // returned -- an exception is raised instead, so the caller cannot mistake
    // it for "no update available".
    it('throws rather than downloading when CHECKSUMS.txt cannot be fetched', async () => {
      // Manifest fetch fails (404), and there is no other source for it.
      httpsState.nextResponse = { statusCode: 404, body: null as any }
      await expect(
        downloadGitHubRelease('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      ).rejects.toThrow(InstallerIntegrityError)
    })

    it('names the asset and the release in the failure, not the network', async () => {
      httpsState.nextResponse = { statusCode: 404, body: null as any }
      // Regression guard for the real complaint in review: an integrity failure
      // used to surface as "check your internet connection".
      await expect(
        downloadGitHubRelease('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      ).rejects.toThrow(/ClaudeCommandCenter-Beta-1\.2\.125\.exe.*v1\.2\.125/)
    })

    it('does not attempt the installer download at all when unverifiable', async () => {
      httpsState.nextResponse = { statusCode: 404, body: null as any }
      httpsState.callUrls = []
      await expect(
        downloadGitHubRelease('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      ).rejects.toThrow(InstallerIntegrityError)
      // Only the CHECKSUMS.txt URL should ever have been requested -- the point
      // of resolving the digest first is to not pull 150 MB we cannot check.
      expect(httpsState.callUrls.every((u: string) => u.endsWith('/CHECKSUMS.txt'))).toBe(true)
    })
  })

  describe('downloadInstallerFile (transport half)', () => {
    // #111 split verification out of downloadGitHubRelease. These five cases
    // always tested the TRANSPORT -- redirects, stale-path
    // handling -- so they target the transport function directly. Verification
    // has its own coverage in github-update-integrity.test.ts.
    it('downloads via direct HTTPS when directUrl is provided', async () => {
      httpsState.nextResponse = {
        statusCode: 200,
        bodyBuffer: Buffer.from('fake installer bytes'),
      }
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      expect(result).not.toBeNull()
      expect(result).toContain('ClaudeCommandCenter-Beta-1.2.125.exe')
      // No program is started.
      expect(mockExecFile).not.toHaveBeenCalled()
    })

    it('follows HTTPS redirects during download', async () => {
      // First response: 302 redirect
      // Second response: 200 with the body
      httpsState.responses = [
        { statusCode: 302, headers: { location: 'https://cdn.example.com/real-file.exe' } },
        { statusCode: 200, bodyBuffer: Buffer.from('final bytes') },
      ]
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/redirect.exe')
      expect(result).not.toBeNull()
      // Both URLs should have been called in order
      expect(httpsState.callUrls).toHaveLength(2)
      expect(httpsState.callUrls[0]).toBe('https://x/redirect.exe')
      expect(httpsState.callUrls[1]).toBe('https://cdn.example.com/real-file.exe')
    })

    it('refuses non-HTTPS redirect (security)', async () => {
      httpsState.responses = [
        { statusCode: 302, headers: { location: 'http://malicious.example.com/file.exe' } },
      ]
      // Direct download fails due to the unsafe redirect, and nothing else is tried.
      mockExistsSync.mockReturnValue(false)
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/redirect.exe')
      expect(result).toBeNull()
    })

    it('DESTROYS an abandoned redirect response instead of draining it', async () => {
      // resume() drains a 3xx body and discards it — uncounted against maxBytes,
      // and unreachable by fail() because activeReq is nulled before recursing.
      // A 3xx with an endless body would then have the main process read and
      // throw away data forever, on up to `hopsLeft` leaked sockets, past the
      // point the promise settled. (#174 adversarial review.)
      httpsState.responses = [
        { statusCode: 302, headers: { location: 'https://cdn.example.com/real.exe' }, bodyChunks: [Buffer.alloc(4096, 0x63)] },
        { statusCode: 200, bodyBuffer: Buffer.from('final bytes') },
      ]
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/redirect.exe')
      expect(result).not.toBeNull()
      expect(httpsState.destroyed).toBeGreaterThanOrEqual(1)
    })

    it('resolves relative redirect against the source URL', async () => {
      httpsState.responses = [
        { statusCode: 302, headers: { location: '/assets/real-file.exe' } },
        { statusCode: 200, bodyBuffer: Buffer.from('final bytes') },
      ]
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://origin.example.com/redirect.exe')
      expect(result).not.toBeNull()
      expect(httpsState.callUrls[1]).toBe('https://origin.example.com/assets/real-file.exe')
    })

    it('removes stale destPath before rename (Windows retry safety)', async () => {
      httpsState.nextResponse = {
        statusCode: 200,
        bodyBuffer: Buffer.from('fresh bytes'),
      }
      // Simulate that the destination file already exists from a previous attempt
      mockExistsSync.mockReturnValue(true)
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      expect(result).not.toBeNull()
      // unlink should have been called to remove the stale file before rename
      expect(mockUnlinkSync).toHaveBeenCalled()
      expect(mockRenameSync).toHaveBeenCalled()
    })

    it('returns null when the direct download fails, with no other source tried', async () => {
      httpsState.nextResponse = { statusCode: 500, body: null as any }
      mockExistsSync.mockReturnValue(false)
      const result = await downloadInstallerFile('v1.2.125', 'ClaudeCommandCenter-Beta-1.2.125.exe', 'https://x/y.exe')
      expect(result).toBeNull()
      expect(mockExecFile).not.toHaveBeenCalled()
    })
  })

  describe('installerExtForPlatform', () => {
    it('maps each platform to its installer asset extension', () => {
      expect(installerExtForPlatform('win32')).toBe('.exe')
      expect(installerExtForPlatform('darwin')).toBe('.dmg')
      // The Linux regression: before this mapping, linux fell into the '.exe'
      // default, matched no asset on any release, and silently skipped every
      // update — Linux installs were frozen at their first-installed version.
      expect(installerExtForPlatform('linux')).toBe('.AppImage')
    })

    it('unknown platforms fall back to .exe (the historical default)', () => {
      expect(installerExtForPlatform('freebsd' as NodeJS.Platform)).toBe('.exe')
    })

    it('release.yml artifact names satisfy the asset-selection predicate', () => {
      // The checker requires startsWith('ClaudeCommandCenter-') && endsWith(ext).
      // Pin the contract against the electron-builder artifactName patterns so a
      // rename in package.json can't silently strand a platform again.
      const artifacts: Array<[string, string]> = [
        ['ClaudeCommandCenter-2.1.0-beta.1.exe', '.exe'],
        ['ClaudeCommandCenter-2.1.0-beta.1-mac.dmg', '.dmg'],
        ['ClaudeCommandCenter-2.1.0-beta.1-linux-x86_64.AppImage', '.AppImage'],
      ]
      for (const [name, ext] of artifacts) {
        expect(name.startsWith('ClaudeCommandCenter-')).toBe(true)
        expect(name.endsWith(ext)).toBe(true)
      }
    })
  })

  describe('prepareLinuxAppImageUpdate', () => {
    // A post-#174 download path: inside a private ccc-upd- staging directory,
    // which is prune-eligible. The `ccc-upd-` component is load-bearing — it is
    // what tells prepareLinuxAppImageUpdate the file must be parked elsewhere
    // before the next update's prune deletes it.
    const downloaded = '/mock/dataDir/updates/ccc-upd-AbC123/ClaudeCommandCenter-2.1.0-beta.2-linux-x86_64.AppImage'
    const running = '/home/u/Apps/ClaudeCommandCenter-2.1.0-beta.1-linux-x86_64.AppImage'

    beforeEach(() => {
      // vi.clearAllMocks() clears CALLS but keeps implementations — a throwing
      // mockImplementation from one test would otherwise leak into the next.
      mockChmodSync.mockReset()
      mockCopyFileSync.mockReset()
      mockUnlinkSync.mockReset()
      mockSymlinkSync.mockReset()
      mockRealpathSync.mockReset().mockImplementation((p: string) => p)
      mockLstatSync.mockReset().mockReturnValue(statLike())
    })

    it('always chmods the download executable (downloads arrive without +x)', async () => {
      await prepareLinuxAppImageUpdate(downloaded, undefined)
      expect(mockChmodSync).toHaveBeenCalledWith(downloaded, 0o755)
    })

    it('without $APPIMAGE (extracted/dev run), parks the AppImage OUTSIDE the staging root', async () => {
      // #174 made this matter: the download now lands in a prune-eligible
      // ccc-upd- directory, so returning it unchanged would have the NEXT
      // update delete the running application. Parked under the data dir
      // instead, at a stable name so a .desktop entry or dock pin survives.
      const result = await prepareLinuxAppImageUpdate(downloaded, undefined)
      expect(result?.replace(/\\/g, '/')).toBe(`/mock/dataDir/bin/${downloaded.split('/').pop()}`)
      expect(result?.replace(/\\/g, '/')).not.toContain('/ccc-upd-')
      expect(mockCopyFileSync).toHaveBeenCalledWith(downloaded, result)
      // The running AppImage is never touched on this path — there isn't one.
      expect(mockUnlinkSync).not.toHaveBeenCalled()
    })

    it('falls back to the download location when parking itself fails', async () => {
      // Never block an update on tidy-up: launching from the staging dir works
      // today, it is only the next prune that would remove it.
      mockCopyFileSync.mockImplementation(() => { throw new Error('EACCES') })
      expect(await prepareLinuxAppImageUpdate(downloaded, undefined)).toBe(downloaded)
    })

    it('versioned running name: writes the new versioned file and removes the old', async () => {
      const result = await prepareLinuxAppImageUpdate(downloaded, running)
      const expectedTarget = '/home/u/Apps/ClaudeCommandCenter-2.1.0-beta.2-linux-x86_64.AppImage'
      expect(result?.replace(/\\/g, '/')).toBe(expectedTarget)
      // VERIFY BEFORE COMMIT: the bytes go to a sibling `.new` and are renamed
      // into place, so a failed check never leaves them at the launcher path.
      expect(mockCopyFileSync).toHaveBeenCalledTimes(1)
      // A RANDOMISED sibling name: a fixed `.new` both clobbers whatever the user
      // had there and gives an attacker a predictable path to plant a symlink at.
      const stagedName = String(mockCopyFileSync.mock.calls[0][1]).replace(/\\/g, '/')
      expect(stagedName).toMatch(/\.new-[0-9a-f]{12}$/)
      expect(stagedName.startsWith(expectedTarget)).toBe(true)
      expect(String(mockRenameSync.mock.calls[0][0]).replace(/\\/g, '/')).toBe(stagedName)
      expect(String(mockRenameSync.mock.calls[0][1]).replace(/\\/g, '/')).toBe(expectedTarget)
      expect(mockChmodSync).toHaveBeenCalledTimes(3) // download + .new + target
      // Old version file removed (safe on Linux: mounted inode outlives the unlink)
      expect(mockUnlinkSync).toHaveBeenCalledWith(running)
    })

    it('finding #1 — custom UNVERSIONED name is preserved: overwrites the SAME path', async () => {
      // The user renamed their AppImage to a stable name a .desktop/dock/alias
      // points at. Writing a new versioned name would orphan that launcher, so
      // we overwrite in place and keep their filename.
      const custom = '/home/u/Apps/ClaudeCommandCenter.AppImage'
      const result = await prepareLinuxAppImageUpdate(downloaded, custom)
      expect(result?.replace(/\\/g, '/')).toBe(custom)
      // Staged next to the target, then renamed onto it.
      const stagedName = String(mockCopyFileSync.mock.calls[0][1])
      expect(stagedName).toMatch(/\.new-[0-9a-f]{12}$/)
      expect(mockCopyFileSync).toHaveBeenCalledWith(downloaded, stagedName)
      expect(mockRenameSync).toHaveBeenCalledWith(stagedName, custom)
      // unlink-before-rename on the same path (avoids truncating the mounted image),
      // exactly once — never a second unlink of the TARGET, since target === running.
      expect(mockUnlinkSync).toHaveBeenCalledWith(custom)
      expect(mockUnlinkSync.mock.calls.filter(([p]) => p === custom)).toHaveLength(1)
    })

    it('finding #1 — symlink launcher: resolves realpath and re-points the link', async () => {
      const link = '/home/u/bin/ccc'          // what the user launches
      mockRealpathSync.mockReturnValue(running) // resolves to the real versioned file
      const result = await prepareLinuxAppImageUpdate(downloaded, link)
      const expectedTarget = '/home/u/Apps/ClaudeCommandCenter-2.1.0-beta.2-linux-x86_64.AppImage'
      expect(result?.replace(/\\/g, '/')).toBe(expectedTarget)
      expect(mockUnlinkSync).toHaveBeenCalledWith(running)  // real old file removed
      // symlink re-pointed at the new file so the stable launcher keeps working
      // (normalize separators — path.join yields backslashes on a win32 test host)
      const [symTarget, symLink] = mockSymlinkSync.mock.calls[0]
      expect(String(symTarget).replace(/\\/g, '/')).toBe(expectedTarget)
      expect(symLink).toBe(link)
    })

    it('finding #4 — refuses a $APPIMAGE that is not an AppImage file (never writes to it)', async () => {
      const stranger = '/home/u/important.txt'
      // Identity realpath is enough — $APPIMAGE IS the stranger. A blanket
      // mockReturnValue would also redirect the parking directory's own
      // validation and mask the assertion below.
      const result = await prepareLinuxAppImageUpdate(downloaded, stranger)
      // Parked, not left in the staging root (#174) — but the stranger file is
      // still never unlinked and never written to, which is the guarantee.
      expect(result?.replace(/\\/g, '/')).toContain('/mock/dataDir/bin/')
      expect(mockUnlinkSync).not.toHaveBeenCalled()
      expect(mockCopyFileSync.mock.calls.some(([, dest]) => dest === stranger)).toBe(false)
    })

    it('finding #4 — refuses a $APPIMAGE that is a directory', async () => {
      mockLstatSync.mockReturnValue(statLike({ isFile: () => false }))
      const result = await prepareLinuxAppImageUpdate(downloaded, '/home/u/Apps')
      expect(result?.replace(/\\/g, '/')).toContain('/mock/dataDir/bin/')
      expect(mockUnlinkSync).not.toHaveBeenCalled()
      expect(mockCopyFileSync.mock.calls.some(([, dest]) => String(dest).includes('/home/u/Apps'))).toBe(false)
    })

    it('when $APPIMAGE no longer resolves (realpath throws), parks the download', async () => {
      // Throw only for $APPIMAGE. A blanket throw would also break the parking
      // directory's validation, so the test would pass for the wrong reason.
      mockRealpathSync.mockImplementation((p: string) => {
        if (p === running) throw new Error('ENOENT')
        return p
      })
      const result = await prepareLinuxAppImageUpdate(downloaded, running)
      expect(result?.replace(/\\/g, '/')).toContain('/mock/dataDir/bin/')
      expect(mockCopyFileSync.mock.calls.some(([, dest]) => dest === running)).toBe(false)
    })

    it('degrades to the download location when the copy fails (unwritable dir)', async () => {
      mockCopyFileSync.mockImplementation(() => { throw new Error('EACCES: permission denied') })
      const result = await prepareLinuxAppImageUpdate(downloaded, running)
      expect(result).toBe(downloaded)
    })

    it('failure to remove the old version is non-fatal (still returns the new path)', async () => {
      mockUnlinkSync.mockImplementation(() => { throw new Error('EBUSY') })
      const result = await prepareLinuxAppImageUpdate(downloaded, running)
      expect(result?.replace(/\\/g, '/')).toBe('/home/u/Apps/ClaudeCommandCenter-2.1.0-beta.2-linux-x86_64.AppImage')
    })

    it('re-download of the exact same file is a no-op replace', async () => {
      const samePath = '/home/u/Apps/ClaudeCommandCenter-2.1.0-beta.2-linux-x86_64.AppImage'
      const result = await prepareLinuxAppImageUpdate(samePath, samePath)
      expect(result).toBe(samePath)
      expect(mockCopyFileSync).not.toHaveBeenCalled()
      expect(mockUnlinkSync).not.toHaveBeenCalled()
    })
  })

  describe('isPathOnNoexecMount (Copilot review — access(X_OK) misses noexec)', () => {
    // Realistic /proc/mounts: home is noexec (hardened box), root is normal.
    const mounts = [
      'proc /proc proc rw,nosuid,nodev,noexec,relatime 0 0',
      '/dev/sda1 / ext4 rw,relatime 0 0',
      '/dev/sda2 /home ext4 rw,nosuid,nodev,noexec,relatime 0 0',
      'tmpfs /tmp tmpfs rw,nosuid,nodev,relatime 0 0',
    ].join('\n')

    it('flags a file under a noexec mount', () => {
      expect(isPathOnNoexecMount('/home/u/Downloads/x.AppImage', mounts)).toBe(true)
    })

    it('does NOT flag a file under an exec mount', () => {
      expect(isPathOnNoexecMount('/opt/apps/x.AppImage', mounts)).toBe(false) // falls to / (exec)
      expect(isPathOnNoexecMount('/tmp/x.AppImage', mounts)).toBe(false)
    })

    it('longest-prefix wins: an exec submount under a noexec parent is exec', () => {
      const nested = mounts + '\n/dev/sdb1 /home/u/exec ext4 rw,relatime 0 0'
      expect(isPathOnNoexecMount('/home/u/exec/x.AppImage', nested)).toBe(false)
      expect(isPathOnNoexecMount('/home/u/other/x.AppImage', nested)).toBe(true)
    })

    it('does not prefix-match a sibling whose name shares a prefix', () => {
      // /home must not match /home2 — the trailing-slash boundary guards this
      const m = '/dev/sda1 / ext4 rw 0 0\n/dev/sda2 /home ext4 rw,noexec 0 0'
      expect(isPathOnNoexecMount('/home2/x.AppImage', m)).toBe(false)
    })

    it('degrades to false when /proc/mounts is unreadable (never blocks updates)', () => {
      // No procMounts arg → reads /proc/mounts, which the fs mock returns undefined
      // for; the try/catch returns false rather than throwing.
      expect(isPathOnNoexecMount('/home/u/x.AppImage')).toBe(false)
    })
  })
})

// ── The download says how far it is (2.1.3-beta.42, WAIT42 PR 5, #823) ───────────
//
// The cover of an update reads "Downloading, 76 of 152 MB": httpsDownload counts the bytes it reads already, and gains an optional progress
// call, at most four a second, with the length the server gave or none, and no call after the download has ended. The manifest is no
// download the user waits for: nothing is said for it. The clock is the test's own: each read of Date.now moves it by 100 ms.
describe('the installer download tells how far it is (WAIT42 PR 5)', () => {
  const ASSET = 'ClaudeCommandCenter-Beta-1.2.125.exe'
  const URL = 'https://h/r/download/v1.2.125/' + ASSET
  let clock = 0
  const seen: Array<{ at: number; done: number; total: number | null }> = []
  const record = (done: number, total: number | null): void => { seen.push({ at: clock, done, total }) }

  beforeEach(() => {
    vi.clearAllMocks()
    httpsState.nextResponse = { statusCode: 200, body: [] }
    httpsState.responses = []
    httpsState.callUrls = []
    httpsState.destroyed = 0
    mockExistsSync.mockReturnValue(true)
    mockMkdtempSync.mockImplementation((prefix: string) => `${prefix}TEST`)
    mockReaddirSync.mockReturnValue([])
    mockStatSync.mockReturnValue({ size: 256 })
    mockReadFileSync.mockReturnValue('')
    writtenBytes.total = 0
    fileBodies.clear()
    clock = 1_000_000
    seen.length = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 100))
  })
  afterEach(() => { vi.restoreAllMocks() })

  const chunks = (n: number, size = 1000): Buffer[] => Array.from({ length: n }, () => Buffer.alloc(size, 0x61))

  it('says nothing is read and the length the server gave, once the answer starts, then the bytes read so far', async () => {
    httpsState.nextResponse = { statusCode: 200, headers: { 'content-length': '10000' }, bodyChunks: chunks(10) }
    const path = await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, record)
    expect(path).not.toBeNull()
    expect(seen[0]).toMatchObject({ done: 0, total: 10000 })
    expect(seen.length).toBeGreaterThan(2)
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i].done).toBeGreaterThan(seen[i - 1].done)
      expect(seen[i].done).toBeLessThanOrEqual(10000)
      expect(seen[i].total).toBe(10000)
    }
  })

  it('at most four a second: no two calls are less than 250 ms apart', async () => {
    httpsState.nextResponse = { statusCode: 200, headers: { 'content-length': '40000' }, bodyChunks: chunks(40) }
    await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, record)
    expect(seen.length).toBeGreaterThan(3)
    for (let i = 1; i < seen.length; i++) expect(seen[i].at - seen[i - 1].at, `call ${i}`).toBeGreaterThanOrEqual(250)
    // 40 reads, 100 ms apart, make 4 s: at 4 a second that is 16 calls at the most (and the first one at the start)
    expect(seen.length).toBeLessThanOrEqual(17)
  })

  it('no total where the server gave no length, or one that cannot be a length', async () => {
    for (const header of [undefined, '0', '-5', 'abc', '', '1.5']) {
      seen.length = 0
      httpsState.nextResponse = { statusCode: 200, headers: header === undefined ? {} : { 'content-length': header }, bodyChunks: chunks(6) }
      await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, record)
      expect(seen.length, String(header)).toBeGreaterThan(0)
      for (const x of seen) expect(x.total, String(header)).toBeNull()
    }
  })

  it('nothing is said for an answer that is not a download (a status that is not 200, a length over the limit), and none after the end', async () => {
    httpsState.nextResponse = { statusCode: 500 }
    expect(await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, record)).toBeNull()
    expect(seen).toEqual([])
    httpsState.nextResponse = { statusCode: 200, headers: { 'content-length': '99999999999999999999' }, bodyChunks: chunks(3) }
    expect(await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, record)).toBeNull()
    expect(seen).toEqual([])
    clock += 10_000
    await new Promise((r) => setImmediate(r))
    expect(seen).toEqual([])
  })

  it('a call that throws never fails the download', async () => {
    httpsState.nextResponse = { statusCode: 200, headers: { 'content-length': '5000' }, bodyChunks: chunks(5) }
    const path = await downloadInstallerFile('v1.2.125', ASSET, URL, undefined, () => { throw new Error('the window is gone') })
    expect(path).not.toBeNull()
  })

  it('with no call given nothing changes: the download is what it was', async () => {
    httpsState.nextResponse = { statusCode: 200, headers: { 'content-length': '5000' }, bodyChunks: chunks(5) }
    expect(await downloadInstallerFile('v1.2.125', ASSET, URL)).not.toBeNull()
  })

  it('downloadGitHubRelease: the progress is the installer\'s alone (not the manifest\'s), and the check of the digest is said after the last of it, before the file is returned', async () => {
    const body = Buffer.concat(chunks(6))
    const digest = require('crypto').createHash('sha256').update(body).digest('hex')
    const manifest = `${digest}  ${ASSET}\n`
    mockReadFileSync.mockReturnValue(manifest)
    mockStatSync.mockReturnValue({ size: manifest.length })
    mockExistsSync.mockImplementation((p: string) => !String(p).endsWith('.part'))
    httpsState.responses = [
      { statusCode: 200, headers: { 'content-length': String(manifest.length) }, bodyBuffer: Buffer.from(manifest) },
      { statusCode: 200, headers: { 'content-length': String(body.length) }, bodyChunks: chunks(6) },
    ]
    const order: string[] = []
    const verified = await downloadGitHubRelease('v1.2.125', ASSET, URL, {
      onProgress: (done, total) => { order.push(`progress ${done}/${total}`) },
      onDigest: () => { order.push('digest') },
    })
    expect(verified?.sha256).toBe(digest)
    expect(order[0]).toBe(`progress 0/${body.length}`)
    expect(order.at(-1)).toBe('digest')
    expect(order.filter((x) => x === 'digest')).toHaveLength(1)
    expect(order.filter((x) => x.startsWith('progress')).every((x) => x.endsWith(`/${body.length}`))).toBe(true)
  })
})
