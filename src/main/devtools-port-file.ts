// The file a Chromium browser started with --remote-debugging-port=0 writes in
// its profile folder once it listens: the port the system gave it (line 1) and
// the path of its own connection, /devtools/browser/<id> (line 2). The vision
// browser and the sign-in browser are both read here.

import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { DEVTOOLS_PORT_FILE } from './account-web/browser-launch'

export interface DevtoolsEndpoint {
  port: number
  /** The browser's own connection path; null while that line is not written. */
  path: string | null
}

/** What the folder's file says now; null while there is none, or no port in it. */
export async function readDevtoolsEndpoint(profileDir: string): Promise<DevtoolsEndpoint | null> {
  try {
    const lines = String(await readFile(join(profileDir, DEVTOOLS_PORT_FILE), 'utf-8')).split('\n')
    const port = Number(lines[0]?.trim())
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null
    const path = lines[1]?.trim() ?? ''
    return { port, path: path.startsWith('/devtools/browser/') ? path : null }
  } catch {
    return null
  }
}

/** Waits for the file, looking every `pollMs`, until `deadline` (ms) or `stopped`. */
export async function waitForDevtoolsEndpoint(
  profileDir: string,
  deadline: number,
  stopped: () => boolean = () => false,
  pollMs = 200,
): Promise<DevtoolsEndpoint | null> {
  while (Date.now() < deadline && !stopped()) {
    const found = await readDevtoolsEndpoint(profileDir)
    if (found) return found
    await new Promise((r) => setTimeout(r, pollMs))
  }
  return null
}

/** Removes a file left by an earlier browser, so what is read next is the new one's. */
export async function removeDevtoolsPortFile(profileDir: string): Promise<void> {
  await rm(join(profileDir, DEVTOOLS_PORT_FILE), { force: true })
}
