## 2026-12-21 -- The MCP server tests' ports (#831)

On 21 Dec, one case of `conductor-mcp-update-refusal-log.test.ts` failed on macOS CI with `fetch failed: read ECONNRESET`.
The change under test had not touched the MCP server or that test.
It was the only such failure among the last 60 runs.

**What was wrong.** Eleven test files start the app's MCP server on a port they choose. Each uses a fixed range of 1,000 and starts at a random port in it.

- Two pairs used the same range:
  - `agent-tools-in-use` and `conductor-mcp-provider-binding` both used 30000.
  - `conductor-mcp-canvas-reopen-wiring` and `conductor-mcp-review-switches` both used 31000.
  Two workers can run such a pair at once.
- `ask-app-state-tool` used 33000, which is above 32768, where Linux's outgoing ports start.
- Two files start the server again for each case: the token epoch file and the update refusal log file. They drew a fresh random port each time, and a draw can repeat the port of the server the previous case stopped (1 in 1,000 per case).
  `fetch` keeps a pooled keep-alive socket per origin, so it can reuse the socket to the stopped server. That reads as `ECONNRESET`, which is the likely cause.

**What changed.** `tests/unit/main/mcp-test-port.ts` holds one range per file, all below 32768, with no two the same.

- `mcpTestPorts(file)` starts at a random port of the file's range and then steps to the next port on each start.
- `startOnNextPort` starts the server through it and passes over a port the machine refuses as reserved or taken (`EACCES`, `EADDRINUSE`), at most once round the range. Any other failure is thrown as it came.
  - Windows reserves port blocks for Hyper-V and WinNAT. On the development PC, two reserved ports sit inside the update refusal log's own range: about 0.8% of local runs would fail to start without this.
  - Two worktrees running the same file at once also collide.

`tests/unit/meta/mcp-test-ports.test.ts` holds the rules:
- the ranges are distinct, start on a thousand and end below 32768;
- stepping never repeats the port just used;
- a refused port is passed over and other failures are not;
- every file that starts the server on a port it chooses holds one `const nextPort = mcpTestPorts('<its own name>')` and starts the server only through `startOnNextPort(nextPort, ...)`, and draws no random number itself;
- every range has its file.

The check reads the code with comments, strings and regex literals blanked. It finds a start through either of the server's two start names (`startMcpServer`, `startConductorMcpServer`), whether destructured, aliased, optional or called through `.call`. It also refuses a second binding or another use of `nextPort`. A start reached through a computed name such as `server['startMcpServer']` still escapes, and only a deliberate evasion writes one. There is no change to the server.

**Considered and dropped.** #831 also suggested closing the server and waiting before the next start. Stepping already puts every restart on a new origin, so a pooled socket to the stopped server is never chosen. Waiting is also impossible from the tests alone: `stopMcpServer()` is synchronous, returns nothing, and keeps its HTTP server private, and the issue ruled out server changes.

**What is not covered.** Files that start the server on port 0 (the system's choice) are left as they are. So is `conductor-mcp-codex-heal.test.ts`, which starts it on a port a probe listening on 0 chose a moment earlier; the meta test lists it by name and checks the probe is there. In the unit and integration tests, every test server other than the MCP server listens on port 0. `tests/live` has listeners on fixed ports, but it is not part of the suite.
