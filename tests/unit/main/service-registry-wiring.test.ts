/// <reference types="vite/client" />
/**
 * The service registry's rows and its restart routing are tested on the
 * registry itself (tests/unit/services/service-registry.test.ts). This pins
 * what main hands it: which service feeds which row, that every push and the
 * GET handler read the one registry, and that the MCP server's row is read
 * from its keeper (services/mcp-relaunch.ts, tested there: the reason a start
 * failed, the push once it settles, the row's Relaunch), which starts that
 * server and nothing else (2.1.3-beta.34, lane ND).
 */
import { describe, it, expect } from 'vitest'
import indexSource from '../../../src/main/index.ts?raw'

const flat = (s: string) => s.replace(/\s+/g, ' ')

/** The statement that starts with `start`, up to the blank line or the next
 *  statement named by `end`, on one line. Empty when it is not found. */
function statement(start: string, end: RegExp): string {
  const at = indexSource.indexOf(start)
  if (at === -1) return ''
  const rest = indexSource.slice(at)
  const to = rest.search(end)
  return to === -1 ? '' : flat(rest.slice(0, to))
}

describe('main wires the service registry', () => {
  // The registry's sources: the statement ends where the push is defined.
  const sourcesBlock = statement('const serviceRegistry = createServiceRegistry({', /\r?\n\s*const pushDiagnostics = /)
  // The MCP server's keeper, up to the registry.
  const keeperBlock = statement('const mcpKeeper = createMcpKeeper({', /\r?\n\s*const serviceRegistry = /)

  it('there is one registry, built once', () => {
    expect(sourcesBlock).not.toBe('')
    expect(indexSource.split('createServiceRegistry(').length - 1).toBe(1)
  })

  it('each row is read from its own service, on its own key', () => {
    for (const source of [
      'hooks: () => getHooksSupervisor(),',
      'logging: () => getLogSupervisor(),',
      'tokenomics: () => getTokenomicsSupervisor(),',
      'watchdog: () => getWatchdogManager(),',
    ]) expect(sourcesBlock, source).toContain(source)
    // The terminal watch is a source of one thing alone, the terminals out of step (their tabs say it); its findings
    // are lines of the app log (#849).
    expect(sourcesBlock).toContain('outOfStep: () => getPtyIntegrityMonitor()?.outOfStep() ?? [],')
    expect(sourcesBlock.split('getPtyIntegrityMonitor').length - 1).toBe(1)
  })

  it('the MCP server row is read from its keeper, and its Relaunch goes there', () => {
    expect(sourcesBlock).toContain('mcp: () => ({ ...mcpKeeper.state(), browser: visionBrowserState() }),')
    expect(sourcesBlock).toContain('mcpRelaunch: () => mcpKeeper.relaunch(),')
  })

  it('the keeper starts the Conductor MCP server itself, on this build\'s port, and reads the server\'s own state', () => {
    expect(keeperBlock).not.toBe('')
    for (const dep of [
      'port: () => resolveConductorMcpPort(isPackagedApp()),',
      'start: (port) => startConductorMcpServer(port, getWindow),',
      'running: () => isMcpServerRunning(),',
      'listeningPort: () => getMcpPort(),',
      'resetPort: () => resetConductorMcpPort(),',
      'changed: () => pushDiagnostics(),',
    ]) expect(keeperBlock, dep).toContain(dep)
    // Its Relaunch restarts that server, never the app.
    expect(keeperBlock).not.toMatch(/app\.(relaunch|exit|quit)|restartApp/)
    expect(indexSource.split('createMcpKeeper(').length - 1).toBe(1)
  })

  it('every push and the GET handler read the same registry', () => {
    // Moved (2.1.3-beta.43): every push goes through one publisher, which reads this registry, logs each change of
    // state and sends only what flipped (tests/unit/main/service-publisher.test.ts).
    expect(flat(indexSource)).toContain('picture: () => serviceRegistry.snapshot(),')
    expect(flat(indexSource)).toContain('send: (snap) => emitToWindow(IPC.SERVICE_HEALTH_UPDATE, snap),')
    expect(flat(indexSource)).toContain('const pushDiagnostics = () => servicesPublisher.changed()')
    expect(indexSource.split('emitToWindow(IPC.SERVICE_HEALTH_UPDATE').length - 1).toBe(1)
    expect(flat(indexSource)).toContain('registerServiceHealthHandlers(serviceRegistry)')
    // A supervisor's own push of its one row is sent as the whole snapshot.
    expect(flat(indexSource)).toContain('channel === IPC.SERVICE_HEALTH_UPDATE ? pushDiagnostics() : emitToWindow(channel, payload)')
    for (const owner of [
      'new ServiceSupervisor({ forkChild: forkHooksChild, defaultPort: hooksPort, emit: emitWithMerge,',
      'initLogging({ emit: emitWithMerge,',
      'initTokenomics({ emit: emitWithMerge',
      'new PtyIntegrityMonitor({ say: logAt, resend: resizePty, changed: () => pushDiagnostics() })',
      'onHealthChange: () => pushDiagnostics(),',
    ]) expect(flat(indexSource), owner).toContain(owner)
  })

  it('the start at launch goes through the keeper, once, and nowhere else', () => {
    expect(flat(indexSource)).toContain('void mcpKeeper.start()')
    expect(indexSource.split('mcpKeeper.start()').length - 1).toBe(1)
    expect(indexSource.split('startConductorMcpServer(').length - 1).toBe(1)
  })
})
