/// <reference types="vite/client" />
/**
 * aicc_planning#480: the renderer asks for Sentinel's state at every start
 * (sentinelStore.hydrate), whether Sentinel is on or off. While it was off, no
 * handler answered that channel, and every start logged "Error occurred in
 * handler for 'sentinel:getState': Error: No handler registered for
 * 'sentinel:getState'".
 *
 * The fake ipcMain below behaves as Electron's does, with Electron's own
 * messages: a second handler for a channel throws, and an invoke of a channel
 * with no handler logs that line through console.error and rejects. The REAL
 * Sentinel start and the REAL service run; only the start-up check and the
 * update housekeeping are stubbed, since the check would run the CLI.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import indexSource from '../../../src/main/index.ts?raw'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...a: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: (...a: unknown[]) => unknown) => {
      if (ipc.handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`)
      ipc.handlers.set(channel, fn)
    },
  },
  BrowserWindow: { getAllWindows: () => [] },
}))
const svc = vi.hoisted(() => ({ init: 0, reconcile: 0, check: 0 }))
vi.mock('../../../src/main/sentinel/index', async (orig) => {
  const real = await orig<typeof import('../../../src/main/sentinel/index')>()
  return {
    ...real,
    initSentinel: (dir: string) => { svc.init++; return real.initSentinel(dir) },
    reconcileOnUpdate: () => { svc.reconcile++ },
    sentinelStartupCheck: async () => { svc.check++ },
  }
})

/** What the preload's ipcRenderer.invoke reaches, dispatched as Electron does. */
async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const fn = ipc.handlers.get(channel)
  if (!fn) {
    const err = new Error(`No handler registered for '${channel}'`)
    console.error(`Error occurred in handler for '${channel}':`, err)
    throw err
  }
  return fn({}, ...args)
}

const ACTING = ['sentinel:apply', 'sentinel:revert', 'sentinel:setStatus', 'sentinel:rerun']

let dir: string
let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-sentinel-off-'))
  ipc.handlers.clear()
  svc.init = 0; svc.reconcile = 0; svc.check = 0
  vi.resetModules()
  errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  errors.mockRestore()
  fs.rmSync(dir, { recursive: true, force: true })
})

async function sentinelStart() {
  const { _initRegistryForTest } = await import('../../../src/main/model-registry-service')
  _initRegistryForTest(dir)
  return import('../../../src/main/ipc/sentinel-handlers')
}

function loggedText(): string {
  return errors.mock.calls.flat().map((v: unknown) => String(v)).join('\n')
}

describe('Sentinel state at start (aicc_planning#480)', () => {
  it('a start with Sentinel off answers the state read with null and logs no "No handler registered" line', async () => {
    const { startSentinel } = await sentinelStart()
    startSentinel(false, dir)
    const answer = await invoke('sentinel:getState').catch((err: unknown) => err)
    expect(loggedText()).not.toContain('No handler registered')
    expect(answer).toBeNull()
    // Off is still off: no service, no check.
    expect(svc).toEqual({ init: 0, reconcile: 0, check: 0 })
  })

  it('while Sentinel is off, the channels that act stay unregistered', async () => {
    const { startSentinel } = await sentinelStart()
    startSentinel(false, dir)
    expect([...ipc.handlers.keys()]).toEqual(['sentinel:getState'])
    for (const channel of ACTING) {
      await expect(invoke(channel, 'some-finding')).rejects.toThrow(`No handler registered for '${channel}'`)
    }
  })

  it('a start with Sentinel on registers each of the five channels once and answers the live state', async () => {
    const { startSentinel } = await sentinelStart()
    // The fake throws on a second handler for a channel, as Electron does, so
    // a start that registered any channel twice would throw here.
    expect(() => startSentinel(true, dir)).not.toThrow()
    expect([...ipc.handlers.keys()].sort()).toEqual(['sentinel:getState', ...ACTING].sort())
    const snap = await invoke('sentinel:getState') as { findings?: unknown[] } | null
    expect(snap).not.toBeNull()
    expect(Array.isArray(snap?.findings)).toBe(true)
    expect(svc).toEqual({ init: 1, reconcile: 1, check: 1 })
    expect(loggedText()).not.toContain('No handler registered')
  })

  it('the fake refuses a second handler for a channel, as Electron does', async () => {
    const { startSentinel, registerSentinelHandlers } = await sentinelStart()
    startSentinel(false, dir)
    expect(() => registerSentinelHandlers(false)).toThrow("Attempted to register a second handler for 'sentinel:getState'")
  })

  it('main starts Sentinel once, on every start, with the saved switch, and registers no Sentinel channel itself', () => {
    expect(indexSource.match(/\bstartSentinel\(/g) ?? []).toHaveLength(1)
    const lines = indexSource.split('\n')
    const at = lines.findIndex((l) => l.includes('startSentinel('))
    expect(lines[at]).toMatch(/^\s*startSentinel\(isSentinelEnabled\(readConfig<\{ sentinelEnabled\?: boolean \}>\('settings'\)\?\.sentinelEnabled\), getResourcesDirectory\(\)\)\s*$/)
    // Not inside a branch: the nearest code line above it opens no block and
    // is no if or else of its own.
    const above = lines.slice(0, at).reverse().find((l) => l.trim() !== '' && !l.trim().startsWith('//')) ?? ''
    expect(above.trimEnd()).not.toMatch(/\{$/)
    expect(above).not.toMatch(/^\s*(\}\s*)?(if|else)\b/)
    // No second way in: main itself starts no service and registers no Sentinel channel.
    expect(indexSource).not.toMatch(/\bregisterSentinelHandlers\(|\binitSentinel\(|\bsentinelStartupCheck\(|\breconcileOnUpdate\(/)
  })
})
