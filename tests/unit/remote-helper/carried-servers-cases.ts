// The one table of settings files that are and are not JSON, for the three writings of the MCP server carry: the
// TypeScript one (providers/claude/carried-servers.test.ts), and on the CI runners the sh script's awk and the Windows
// script's PowerShell (carried-servers-real-shell.test.ts). A file that is not JSON is left as it is, as the account's
// file that is read and as the one written, and nothing of it is named.

export interface SettingsCase { readonly what: string; readonly bytes: Buffer }

const text = (what: string, body: string): SettingsCase => ({ what, bytes: Buffer.from(body, 'utf8') })

export const NOT_JSON: readonly SettingsCase[] = [
  text('a comment', '{"mcpServers":{"odd":{"command":"x"}} /* note */}'),
  text('a comment to the end of a line', '{"mcpServers":{"odd":{"command":"x"}} // note\n}'),
  text('a missing comma', '{"mcpServers":{"odd":{"command":"x"} "odd2":{"command":"y"}}}'),
  text('a missing colon', '{"mcpServers" {"odd":{"command":"x"}}}'),
  text('a trailing comma', '{"mcpServers":{"odd":{"command":"x"},}}'),
  text('a trailing comma in a list', '{"mcpServers":{"odd":{"args":["x",]}}}'),
  text('two strings in a row', '{"mcpServers":{"odd":{"args":["x" "y"]}}}'),
  text('a bare word', '{"mcpServers":{"odd":{"command":x}}}'),
  text('a number with a leading zero', '{"mcpServers":{"odd":{"timeout":012}}}'),
  text('a line end inside a string', '{"mcpServers":{"odd":{"command":"x\ny"}}}'),
  text('a tab inside a string', '{"mcpServers":{"odd":{"command":"x\ty"}}}'),
  text('a zero byte inside a string', '{"mcpServers":{"odd":{"command":"x\u0000y"}}}'),
  text('an escape JSON does not have', '{"mcpServers":{"odd":{"command":"C:\\q"}}}'),
  text('something after the last bracket', '{"mcpServers":{"odd":{"command":"x"}}} x'),
  text('a second value after the first', '{"mcpServers":{"odd":{"command":"x"}}}{}'),
  text('a list, not an object', '["mcpServers"]'),
  text('an empty file', ''),
  { what: 'bytes that are not UTF-8', bytes: Buffer.concat([Buffer.from('{"mcpServers":{"odd":{"command":"'), Buffer.from([0xff, 0xfe]), Buffer.from('"}}}')]) },
]

/** Files that are JSON, each keeping one server named `odd`: carried. */
/** A settings file of exactly `bytes` bytes, in the shape the program writes: one server, and projects with a history. */
export function settingsOfSize(bytes: number, server: string): string {
  const project = () => ({ history: Array.from({ length: 20 }, (_, k) => ({ display: `a prompt of some length with "quotes" and a\nline end, number ${k} of this project`, pastedContents: {} })), allowedTools: [], mcpServers: {}, lastCost: 0.25, lastDuration: 1234, hasTrustDialogAccepted: true })
  const out: { numStartups: number; mcpServers: Record<string, unknown>; pad: string; projects: Record<string, unknown> } = { numStartups: 3, mcpServers: { [server]: { command: 'm', args: ['a', 'b'], env: { T: 'v' } } }, pad: '', projects: {} }
  // What one project adds where it sits, under the longest name one gets.
  const size = (projects: Record<string, unknown>) => JSON.stringify({ ...out, projects }, null, 2).length
  const each = size({ '/home/dev/project-000000': project() }) - size({}) + 2
  for (let i = 0; i < Math.floor((bytes - size({}) - 1024) / each); i++) out.projects[`/home/dev/project-${i}`] = project()
  out.pad = 'x'.repeat(bytes - JSON.stringify(out, null, 2).length)
  return JSON.stringify(out, null, 2)
}

export const IS_JSON: readonly SettingsCase[] = [
  text('every escape, number and word', '{\r\n\t"mcpServers": {"odd": {"command": "x", "args": ["\\" \\\\ \\/ \\b \\f \\n \\r \\t \\u00e9 \\ud83d\\ude00"], "n": [0, -1, 1.5, -0.5e+10, 2E-3, 10, true, false, null], "empty": {}, "none": []}}}\r\n'),
  text('a byte order mark', '\uFEFF{"mcpServers":{"odd":{"command":"x"}}}'),
]
