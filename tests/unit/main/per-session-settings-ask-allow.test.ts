// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the read-only
// app_state tool is pre-allowed in the settings file of an Ask Conductor
// launch alone (marked by pty:spawn, ask-conductor/ask-sessions.ts), beside
// the canvas tools and under the same switch; every other session's file is
// exactly what it was. The owner-only folder hardening is the app's own
// (account-profiles.ts) and is stood in for: this file changes no permission
// on disk (per-session-settings-canvas-allow.test.ts holds the real writer).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await import('node:fs')
  return {
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (file: string, data: string) => { nodeFs.writeFileSync(file, data) },
  }
})

const { writeLocalSessionSettings } = await import('../../../src/main/hooks/per-session-settings')
const { _resetAskLaunchesForTest, markAskLaunch } = await import('../../../src/main/ask-conductor/ask-sessions')

const CANVAS_TOOLS = ['mcp__conductor__canvas_snapshot', 'mcp__conductor__canvas_review', 'mcp__conductor__canvas_inbox']
const APP_STATE = 'mcp__conductor__app_state'

describe('writeLocalSessionSettings: app_state pre-allowed for Ask Conductor alone', () => {
  let fakeHome = ''
  beforeEach(() => {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'per-session-ask-'))
    fs.mkdirSync(path.join(fakeHome, '.claude'), { recursive: true })
    vi.spyOn(os, 'homedir').mockReturnValue(fakeHome)
    _resetAskLaunchesForTest()
  })
  afterEach(() => {
    fs.rmSync(fakeHome, { recursive: true, force: true })
    vi.restoreAllMocks()
    _resetAskLaunchesForTest()
  })

  const read = (p: string) => JSON.parse(fs.readFileSync(p, 'utf-8'))

  it('an Ask Conductor launch: the canvas tools and app_state', () => {
    markAskLaunch('ask-allow-1', '/res/ask-mod')
    expect(read(writeLocalSessionSettings('ask-allow-1', { allowCanvasTools: true })).permissions.allow).toEqual([...CANVAS_TOOLS, APP_STATE])
  })

  it('an Ask launch without the mod reads it too (the model may ask the app\'s state)', () => {
    markAskLaunch('ask-allow-2', null)
    expect(read(writeLocalSessionSettings('ask-allow-2', { allowCanvasTools: true })).permissions.allow).toContain(APP_STATE)
  })

  it('any other session: the canvas tools only, as before', () => {
    markAskLaunch('ask-allow-3', '/res/ask-mod')
    expect(read(writeLocalSessionSettings('work-allow-3', { allowCanvasTools: true })).permissions.allow).toEqual(CANVAS_TOOLS)
  })

  it('with the built-in tools off: nothing pre-allowed, Ask Conductor included', () => {
    markAskLaunch('ask-allow-4', '/res/ask-mod')
    expect(read(writeLocalSessionSettings('ask-allow-4', {})).permissions).toBeUndefined()
  })

  it('the user\'s own list is kept and their deny untouched', () => {
    fs.writeFileSync(path.join(fakeHome, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'], deny: [APP_STATE] } }))
    markAskLaunch('ask-allow-5', '/res/ask-mod')
    const cfg = read(writeLocalSessionSettings('ask-allow-5', { allowCanvasTools: true }))
    expect(cfg.permissions.allow).toEqual(['Bash(ls)', ...CANVAS_TOOLS, APP_STATE])
    expect(cfg.permissions.deny).toEqual([APP_STATE])
  })
})
