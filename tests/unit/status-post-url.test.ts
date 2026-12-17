import { describe, it, expect, vi } from 'vitest'

// statusPostUrl: the URL the local statusline bridge POSTs to. Contract: empty
// when the MCP server is not bound or the MCP is off (the bridge falls back to
// the status file); the local server's port, the session id and its token; the
// value is charset-safe for the file it is written to.

vi.mock('../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => 43110,
  mcpSessionToken: (sid: string) => 'ab'.repeat(32) + '-' + sid.length, // deterministic, hex-ish
  issueMcpSessionToken: (sid: string) => 'ab'.repeat(32) + '-' + sid.length,
}))

import { statusPostUrl } from '../../src/main/providers/claude/statusline'

describe('statusPostUrl', () => {
  it('is empty when the MCP server is off (port 0): the bridge falls back to the status file', () => {
    expect(statusPostUrl('abc123', 0, true)).toBe('')
  })

  it('is empty when the MCP is excluded (includeConductorMcp=false)', () => {
    expect(statusPostUrl('abc123', 43110, false)).toBe('')
  })

  it('is the local MCP port, and binds the session id + token', () => {
    const url = statusPostUrl('abc123', 43110, true)
    expect(url.startsWith('http://127.0.0.1:43110/status?')).toBe(true)
    expect(url).toContain('cccSessionId=abc123')
    expect(url).toContain('token=')
  })

  it('stays inside the shell-safe charset (no quotes, spaces, or metacharacters beyond ?=&)', () => {
    const url = statusPostUrl('abc123', 43110, true)
    expect(/^[A-Za-z0-9:/?=&._%-]+$/.test(url)).toBe(true)
  })
})
