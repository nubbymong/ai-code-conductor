// What the agent's browser (the vision_* tools) opens, and the words it
// answers anything else with. The tool server, the vision manager and the
// start address all ask here.

import { isAllowedBrowserScheme } from '../shared/browser-url'
import { isThisMachinesOwnAddress } from '../shared/terminal-link'

/** A web page (http or https) or the empty page. */
export function isAgentBrowserAddress(url: unknown): url is string {
  return url === 'about:blank' || isAllowedBrowserScheme(url)
}

const WEB_ONLY = 'The agent browser opens http and https pages only.'

/** The answer for a session on this computer. */
export const WEB_ONLY_HERE = `${WEB_ONLY} For a site built in this project, use canvas_render with mode uat, or start a local server and open its http://localhost address.`

/** The answer for a session on another machine. */
export const WEB_ONLY_ANOTHER_MACHINE = `${WEB_ONLY} For a page built on this machine, send it with canvas_render as html.`

export function webOnlyWords(fromAnotherMachine: boolean): string {
  return fromAnotherMachine ? WEB_ONLY_ANOTHER_MACHINE : WEB_ONLY_HERE
}

/** Whether `url` is the browser's own port on any name of this computer: not a page to open or to read. */
export function isBrowsersOwnPort(url: unknown, port: number | null | undefined): boolean {
  if (!port || typeof url !== 'string' || !isThisMachinesOwnAddress(url)) return false
  const at = new URL(url)
  return Number(at.port || (at.protocol === 'https:' || at.protocol === 'wss:' ? 443 : 80)) === port
}

/** The same names, as patterns for a page's Network.setBlockedURLs, with or without a user name before them. */
export function browsersOwnPortPatterns(port: number): string[] {
  const names = ['localhost', '*.localhost', 'localhost.', '*.localhost.', '127.*', '0.0.0.0', '[::1]', '[::]', '[::ffff:7f*]', '[::ffff:0:0]']
  return names.flatMap((name) => [`*://${name}:${port}/*`, `*@${name}:${port}/*`])
}
