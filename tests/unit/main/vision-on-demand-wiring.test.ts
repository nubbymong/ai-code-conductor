/// <reference types="vite/client" />
// 2.1.3-beta.42 (lane MACU42, PR 2, #787): the on-demand start of Vision's
// browser (src/main/vision-switch.ts, tested in vision-on-demand.test.ts) is only
// half of it: the other half is the places that call it, and they run only in the
// booted app or behind the MCP server's tool handlers, so they are pinned by
// their text, as the other start-up hooks are (vision-switch-wiring.test.ts).
// Without them the module's own tests stay green while a tool answers "not
// connected" because nothing started the browser, or the browser is never ended,
// or Stop browser is undone by the next call.
import { describe, it, expect } from 'vitest'
import indexSource from '../../../src/main/index.ts?raw'
import handlersSource from '../../../src/main/ipc/vision-handlers.ts?raw'
import mcpSource from '../../../src/main/conductor-mcp-server.ts?raw'
import switchSource from '../../../src/main/vision-switch.ts?raw'
import preloadSource from '../../../src/preload/index.ts?raw'
import appSource from '../../../src/renderer/App.tsx?raw'
import rowSource from '../../../src/renderer/components/sidebar/SessionRow.tsx?raw'
import { IPC } from '../../../src/shared/ipc-channels'

const lf = (s: string) => s.replace(/\r\n/g, '\n')

describe('every vision tool is a vision call: it starts the browser when it is not there', () => {
  const src = lf(mcpSource)
  const group = src.slice(src.indexOf("if (toolOn('vision')) {"), src.indexOf("} // end if (toolOn('vision'))"))

  it('the group is there', () => {
    expect(group.length).toBeGreaterThan(1000)
  })

  it('no vision tool reaches the manager but through the call (status and screenshot included)', () => {
    expect(group).not.toMatch(/getVisionManager\(\)/)
    // The two that run their own command (status, screenshot) do it inside the call; the rest go through withVision.
    expect((group.match(/executeCommand\(/g) ?? []).length).toBe(2)
    expect((group.match(/inCall\(/g) ?? []).length).toBe(2)
    const tools = group.match(/server\.tool\('vision_/g) ?? []
    expect(tools.length).toBe(18)
    // Each tool body runs in the call: withVision for the plain ones, inCall for status and screenshot.
    expect((group.match(/withVision\(/g) ?? []).length + (group.match(/inCall\(/g) ?? []).length).toBeGreaterThanOrEqual(18)
  })

  it('the call is begun when the handler starts and ended however it ends', () => {
    expect(src).toMatch(/const inCall = async/)
    const body = src.slice(src.indexOf('const inCall = async'), src.indexOf('const createServer = ('))
    expect(body).toMatch(/visionDemand\?\.begin\(|visionDemand\.begin\(/)
    expect(body).toMatch(/finally \{\s*call\??\.end\(\)/)
    expect(body).toMatch(/await call\.ready\(/)
  })

  it('the one real call is handed to the server by startConductorMcpServer, and nowhere else', () => {
    expect(src).toMatch(/import \{[^}]*beginVisionCall[^}]*\} from '\.\/vision-switch'/)
    const body = src.slice(src.indexOf('export async function startConductorMcpServer'), src.indexOf('export function getConductorMcpPort'))
    expect(body).toMatch(/startMcpServer\(port, \(\) => getGlobalManager\(\), getWindow, \{ begin: beginVisionCall \}\)/)
  })

  it('vision_status tells the agent when the browser starts and when it ends', () => {
    const status = group.slice(group.indexOf("server.tool('vision_status'"), group.indexOf("server.tool('vision_screenshot'"))
    expect(status).toMatch(/first vision call/)
    expect(status).toMatch(/VISION_IDLE_MINUTES/)
  })

  it('vision_status says the end counts from the last vision call and waits while a session using the browser works, not the bare rule', () => {
    const status = group.slice(group.indexOf("server.tool('vision_status'"), group.indexOf("server.tool('vision_screenshot'"))
    const described = status.slice(0, status.indexOf('{}, async'))
    expect(described).toContain('closes ${VISION_IDLE_MINUTES} minutes after the last vision call, later while a session using it works')
    expect(described).not.toContain('minutes without one')
    expect(described).toContain('open it again with vision_navigate')
  })
})

describe('the buttons and the PC\'s sleep reach the browser\'s clock', () => {
  const handlers = lf(handlersSource)
  const index = lf(indexSource)

  it('Stop browser says it was the user\'s before it stops, so the next call does not undo it', () => {
    const body = handlers.slice(handlers.indexOf("ipcMain.handle('vision:stop'"), handlers.indexOf("ipcMain.handle('vision:status'"))
    expect(body.indexOf('noteVisionStoppedByUser()')).toBeGreaterThan(-1)
    expect(body.indexOf('noteVisionStoppedByUser()')).toBeLessThan(body.indexOf('await stopGlobalVision()'))
  })

  it('Start browser clears that, and counts as a call, once it has launched', () => {
    const body = handlers.slice(handlers.indexOf("ipcMain.handle('vision:launch'"), handlers.indexOf('/**\n   * `generation`'))
    expect(body).toMatch(/noteVisionStartedByUser\(\)/)
    expect(body.indexOf('noteVisionStartedByUser()')).toBeGreaterThan(body.indexOf('await launchBrowser('))
    expect(body.indexOf('noteVisionStartedByUser()')).toBeLessThan(body.indexOf('return { ok: true, ...result }'))
  })

  it('the PC\'s wake starts the 15 minutes again, in a guard of its own that never stops the resume', () => {
    expect(index).toMatch(/import \{[^}]*noteVisionResume[^}]*\} from '\.\/vision-switch'/)
    expect(index).toMatch(/powerMonitor\.on\('resume', \(\) => \{ try \{ noteVisionResume\(\) \} catch \{/)
  })

  it('a change of the browser\'s state pushes Services, and the MCP server row reads it', () => {
    expect(index).toMatch(/onVisionBrowserChange\(\(\) => \{ try \{ pushDiagnostics\(\) \} catch/)
    expect(index).toMatch(/mcp: \(\) => \(\{ \.\.\.mcpKeeper\.state\(\), browser: visionBrowserState\(\) \}\)/)
  })

  it('the boot still starts no browser by itself: the boot read is the only call it makes', () => {
    expect(index).not.toMatch(/startBrowserAtBoot|startVisionBrowser/)
    expect(index).not.toMatch(/launchBrowser\(/)
  })
})

describe('a page held by a session at work: the window tells main which sessions it draws working', () => {
  const handlers = lf(handlersSource)
  const preload = lf(preloadSource)
  const app = lf(appSource)
  const sw = lf(switchSource)

  it('the channel is one of the app\'s IPC keys', () => {
    expect(IPC.VISION_SESSIONS_AT_WORK).toBe('vision:sessionsAtWork')
  })

  it('the preload sends the list, one way, and nothing else on that channel', () => {
    expect(preload).toMatch(/sessionsAtWork: \(ids: string\[\]\) => ipcRenderer\.send\(IPC\.VISION_SESSIONS_AT_WORK, ids\)/)
    expect((preload.match(/IPC\.VISION_SESSIONS_AT_WORK/g) ?? []).length).toBe(1)
  })

  it('main takes it in the vision handlers, checks its shape, and hands it to the switch', () => {
    const body = handlers.slice(handlers.indexOf('ipcMain.on(IPC.VISION_SESSIONS_AT_WORK'))
    expect(body.length).toBeGreaterThan(0)
    expect(body.slice(0, 400)).toMatch(/noteVisionSessionsAtWork\(sessionIdList\(ids\)\)/)
  })

  it('the window starts the push with the app, beside the card\'s own working mark', () => {
    expect(app).toMatch(/import \{ setupSessionsAtWorkPush \} from '\.\/lib\/sessionsAtWork'/)
    expect(app).toMatch(/setupActiveListeners\(\)\n\s*setupSessionsAtWorkPush\(\)/)
  })

  it('the card draws working by the same rule the window tells main', () => {
    expect(lf(rowSource)).toMatch(/const working = cardWorking\(\{/)
  })

  it('the switch listens for a session\'s teardown, so the end of the last page holder arms the idle end', () => {
    expect(sw).toMatch(/onVisionSessionTeardown\(\(sessionId, heldPage\) => \{ noteVisionSessionEnded\(sessionId, heldPage\) \}\)/)
    // From the boot's read, or the first call when it comes before it.
    for (const fn of ['export function startVisionAtBoot', 'export function beginVisionCall']) {
      expect(sw.slice(sw.indexOf(fn), sw.indexOf(fn) + 200), fn).toMatch(/hearTeardowns\(\)/)
    }
  })
})

describe('the names say what the code does (the review\'s readability notes)', () => {
  const src = lf(mcpSource)
  const sw = lf(switchSource)

  it('the start the first vision call makes is startVisionBrowser: the old name is gone from the source', () => {
    expect(src).toMatch(/export async function startVisionBrowser\(/)
    expect(sw).toMatch(/import \{ startVisionBrowser \} from '\.\/conductor-mcp-server'/)
    expect(src).not.toMatch(/startBrowserAtBoot/)
    expect(sw).not.toMatch(/startBrowserAtBoot/)
  })

  it('a start step says whether this call started the browser, as a field, not from its wait', () => {
    const type = sw.slice(sw.indexOf('type StartStep ='), sw.indexOf('/** The start of the browser, on the chain'))
    expect(type).toMatch(/started: boolean/)
    expect(sw).not.toMatch(/waitMs >= VISION_START_WAIT_MS/)
  })

  it('inCall hands a browser that could not be made ready to its caller, so vision_status reads the reason directly', () => {
    const body = src.slice(src.indexOf('const inCall = async'), src.indexOf('const createServer = ('))
    expect(body).toMatch(/notReady: \(error: string\) => /)
    const group = src.slice(src.indexOf("if (toolOn('vision')) {"), src.indexOf("} // end if (toolOn('vision'))"))
    const status = group.slice(group.indexOf("server.tool('vision_status'"), group.indexOf("server.tool('vision_screenshot'"))
    expect(status).not.toMatch(/JSON\.parse/)
    expect(status).toMatch(/reason/)
  })
})
