'use strict';
// The conformance suite's own tool server (2.1.3-beta.42, #853 and #851): a
// stdio MCP server with one tool, p11_touch, which has no annotations, so
// Codex asks before it runs it. A call writes the file P11_TOOL_MARK names, so
// a test can tell whether the tool ran; `.started` and `.listed` beside it say
// the server ran and was asked for its tools, so a test can wait for that.
// Nothing else is read or written.
const fs = require('fs');
const readline = require('readline');

const send = (msg) => { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`); };
const mark = (suffix) => { if (process.env.P11_TOOL_MARK) fs.writeFileSync(`${process.env.P11_TOOL_MARK}${suffix}`, 'x'); };
mark('.started');
const LISTS = { 'resources/list': { resources: [] }, 'resources/templates/list': { resourceTemplates: [] }, 'prompts/list': { prompts: [] }, ping: {} };

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (!m || m.id === undefined || typeof m.method !== 'string') return;
  if (m.method === 'initialize') {
    send({ id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'p11tool', version: '1.0.0' } } });
  } else if (m.method === 'tools/list') {
    mark('.listed');
    send({ id: m.id, result: { tools: [{ name: 'p11_touch', description: 'p11 probe: marks that it ran', inputSchema: { type: 'object', properties: {} } }] } });
  } else if (m.method === 'tools/call') {
    if (process.env.P11_TOOL_MARK) fs.writeFileSync(process.env.P11_TOOL_MARK, 'ran');
    send({ id: m.id, result: { content: [{ type: 'text', text: 'done' }] } });
  } else if (LISTS[m.method]) {
    send({ id: m.id, result: LISTS[m.method] });
  } else {
    send({ id: m.id, error: { code: -32601, message: 'p11 tool server: nothing here' } });
  }
});
