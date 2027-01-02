// The ports the MCP server tests listen on (#831).
//
// Each file that starts the app's MCP server on a fixed port owns one range of 1,000 ports here.
// All ranges sit below 32768, where Linux's outgoing ports start, and no two files share a range,
// because two workers can run two such files at once.
//
// A file that starts the server more than once steps to the next port of its range instead of
// drawing at random again. A random draw can repeat the port of the server it has just stopped,
// and fetch then reuses its pooled keep-alive socket to that server: the request fails with
// ECONNRESET (seen once on macOS CI). tests/unit/meta/mcp-test-ports.test.ts holds these rules.
//
// Below 32768 is outside every CI runner's outgoing ports (Linux 32768+, macOS and Windows 49152+),
// but a range can still hold a port the machine has reserved (Windows reserves blocks for Hyper-V
// and WinNAT, and refuses them with EACCES) or one another run of the same file holds (EADDRINUSE).
// startOnNextPort takes the next port of the range for those two refusals only.
export const MCP_TEST_PORT_RANGES = {
  'agent-tools-in-use': 30000,
  'ask-app-state-tool': 22000,
  'canvas-always-on': 24000,
  'codex-npm-kept': 19000,
  'conductor-mcp-canvas-reopen-wiring': 31000,
  'conductor-mcp-codex-browser': 27000,
  'conductor-mcp-ended-session': 25000,
  'conductor-mcp-own-address': 23000,
  'conductor-mcp-provider-binding': 20000,
  'conductor-mcp-review-switches': 21000,
  'conductor-mcp-sse-timeout': 29000,
  'conductor-mcp-token-epoch': 26000,
  'conductor-mcp-update-refusal-log': 28000,
  'log-scope': 18000,
} as const

export type McpTestFile = keyof typeof MCP_TEST_PORT_RANGES

/** A refusal that means "this port is not free here", as opposed to a fault of the server. */
const PORT_TAKEN = new Set(['EACCES', 'EADDRINUSE'])

/**
 * Starts the server on the next port of the file's range and returns that port. A port the
 * machine refuses as reserved or taken is passed over for the next one, at most once round the
 * range; any other failure of the start is the test's to see, and is thrown as it came.
 */
export async function startOnNextPort(next: () => number, start: (port: number) => Promise<unknown>): Promise<number> {
  for (let tried = 1; ; tried++) {
    const port = next()
    try {
      await start(port)
      return port
    } catch (err) {
      if (!PORT_TAKEN.has((err as NodeJS.ErrnoException)?.code ?? '') || tried >= 1000) throw err
    }
  }
}

/** The file's own port source: a random first port, then each next port of its range in turn. */
export function mcpTestPorts(file: McpTestFile): () => number {
  const base = MCP_TEST_PORT_RANGES[file]
  let offset = Math.floor(Math.random() * 1000)
  return () => {
    const port = base + offset
    offset = (offset + 1) % 1000
    return port
  }
}
