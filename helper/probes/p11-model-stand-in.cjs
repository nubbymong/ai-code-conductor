'use strict';
// Probe P11 (ADR-030): a stand-in model endpoint for Claude Code (the
// Anthropic Messages API) and Codex (the OpenAI Responses API), loaded by
// p11-probe.cjs and served from its own process on a loopback port, so each
// CLI runs a turn with no sign-in and no network. It records, for every
// request, whether the request carries an image, and which picture it is.
//
//   POST /v1/messages               Claude Code
//   POST /v1/messages/count_tokens  Claude Code: one token
//   POST /v1/responses              Codex
//
// A turn held open (2.1.3-beta.42, #851 and #853; the conformance suite types
// into the real Codex while it works). A Codex turn whose run is named
// `hold-<name>` gets `response.created` and then nothing until the caller of
// createModelStandIn calls release(run), or release(run, a scripted call);
// `stream-<name>` gets the start of a reply first, then nothing. The socket
// stays open. Only the run's first request is held, so the request Codex makes
// after a tool call, or with a message typed meanwhile, is answered at once.
// A `hold-goal-<n>` run is the exception (#880): each of its requests is held,
// so a goal Codex works towards stays at one turn and does not run on.
// The scripted calls, each by the name the held request lists (nothing is
// released when it lists none): `command`, a shell command that writes
// RAN_FILE and asks to run outside the sandbox (under approval policy
// "on-request" Codex asks the user first); `tool`, the
// tool of the test's own tool server, p11_touch, which has no annotations
// (helper/probes/p11-tool-server.cjs); `question`, request_user_input with two
// choices (Codex offers it in Plan mode); `plan`, update_plan, which needs no
// approval; `goal`, create_goal (a goal of the conversation's). A request of a code-mode model lists no
// create_goal: its goal tools are nested in an `exec` whose description names them, and the call is then a line of
// JavaScript for that exec that calls `goals__create_goal`. Codex 0.180.0 names a tool that came after the first
// request in a developer message instead, and the call is the same. A held response the CLI closes itself is told
// as `held-closed`.
// With keepUserTexts, a request's event also carries every user item's text,
// whole (`userTexts`), so a test can count what was sent, the reasoning effort
// it asked for (`effort`), the tools it lists (`toolNames`) and the calls
// whose output it carries (`callOutputs`: an answered or refused question). A
// `hold-goal-<n>` run's request event carries the tools it was sent, whole
// (`toolsSent`), and the developer messages that add to them (`toolUpdates`),
// so a test can keep what that Codex offered.
//
// A turn is a request that carries tools (for Claude Code, a streamed one)
// and whose user text names a run with the probe's marker, "p11 probe
// <run>". A turn gets the short text "p11 ok"; any other request a CLI makes
// on its own (a check, a title) gets "ok", streamed when it asked for a
// stream. Anything else is a 404. No thinking, and only text, but for the one
// scripted review turn below, whose call is a tool_use.
//
// The images. Every user message of a request (Claude Code: `messages` whose
// role is user; Codex: `input` items whose role is user) is read for image
// parts: Claude Code's `{ type: 'image', source: { type: 'base64', data } }`
// and Codex's `{ type: 'input_image', image_url: 'data:...;base64,...' }`. An
// inline picture is decoded and named by its SHA-256, its kind (JPEG, PNG,
// GIF, WebP) and its width and height read from its header; an image given
// another way (a URL, a file id) is named by that way only. The picture's
// bytes are never kept or written anywhere. Since 2.1.3-beta.21 (ADR-032,
// plan phase 2, 2.1.7) a PNG is named by the hash of its decoded pixels too
// (rgbaSha256, and rgbSha256 as a reading; ./png-rgba.cjs): a CLI re-encodes
// what it reads from the clipboard, so its bytes differ from the app's while
// its pixels do not.
//
// Events go to the `onEvent` callback with the time: the request's path,
// kind, the run it names, its tool count, its images, and the first 400
// characters of the text part that names the run, never the message's other
// parts (the probe writes personal paths in it as placeholders). A request's
// body is never kept.
//
// One scripted turn (2.1.3-beta.21, plan 6.3's CI line; the review check,
// tests/live/remote-review.live.ts): a Claude Code turn whose run is
// `review-tool-<n>` and whose latest user turn (every user message after the
// last assistant message) names it is the call. It is answered, once per run,
// with a tool_use of the app's review tool as Claude Code names a `conductor`
// tool (REVIEW_TOOL, input REVIEW_INPUT: mode working), when the request lists
// that tool; when it does not, with text that says so. The next request,
// whose latest user turn carries that tool_use's result, is the answer: it
// gets the fixed text REVIEW_DONE_TEXT, and its event keeps the result's text
// (16 KiB at most) and its error flag, which is what the check reads the
// review's footer from. Each of these events carries `script`: the step, and
// the tool_use sent or the result read; a step it does not script (`again`,
// `other`), the request's shape (each message's role and part types, never
// its text). It never sees a Codex review turn there: the check's stand-in
// Codex writes its own fixed review text, part of the one recorded change from
// that CI line (helper/probes/README.md, "Probes PV1 and PV2").
const http = require('http');
const crypto = require('crypto');
const { pngPixelHashes } = require('./png-rgba.cjs');

const MARKER_RE = /p11 probe ([a-z]+-[a-z]+(?:-[a-z]+)?-\d{1,2})\b/;
const MAX_BODY = 32 * 1024 * 1024;

/** A Codex run whose first request is held open (release). */
const HOLD_RUN_RE = /^(?:hold|stream)-/;
/** A goal's run: every request of it is held, not only the first. */
const HOLD_EACH_RE = /^hold-goal-/;
/** The file the scripted command writes, in the CLI's folder: it is there only if the command ran. */
const RAN_FILE = 'p11-ran.txt';
const RUN_COMMAND = `node -e "require('fs').writeFileSync('${RAN_FILE}','x')"`;
/** What makes Codex ask before it runs the command. */
const OUTSIDE_SANDBOX = Object.freeze({ sandbox_permissions: 'require_escalated', justification: 'p11 probe' });
/** The test's own tool server's one tool. */
const TOOL_NAME = 'p11_touch';
const TOOL_NAMESPACE = 'mcp__p11tool';
const SHELL_TOOLS = ['exec_command', 'shell_command', 'shell'];
const QUESTION = Object.freeze({ questions: [{ id: 'p11_q', header: 'p11', question: 'p11 pick one', options: [{ label: 'First', description: 'the first' }, { label: 'Second', description: 'the second' }] }] });

/** The scripted review turn: its runs, the tool it calls and with what, the
 *  text that ends it, and its tool_use ids' prefix. */
const REVIEW_RUN_RE = /^review-tool-\d{1,2}$/;
const REVIEW_TOOL = 'mcp__conductor__codex_review';
const REVIEW_INPUT = Object.freeze({ mode: 'working', effort: 'low', timeoutSeconds: 300 });
const REVIEW_DONE_TEXT = 'p11 review received';
const REVIEW_NOT_OFFERED_TEXT = 'p11 review: the review tool was not offered';
const TOOL_USE_PREFIX = 'toolu_p11_';
const RESULT_TEXT_MAX = 16 * 1024;

/** A picture's kind, width and height from its first bytes (JPEG, PNG, GIF;
 *  WebP's kind only), its length and its SHA-256. */
function pictureInfo(buf) {
  const info = { bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), kind: 'unknown', width: null, height: null };
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) {
    const px = pngPixelHashes(buf);
    return { ...info, kind: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), ...(px.unread ? { pixelsUnread: px.unread } : { rgbaSha256: px.rgbaSha256, rgbSha256: px.rgbSha256 }) };
  }
  if (buf.length >= 10 && buf.toString('latin1', 0, 4) === 'GIF8') {
    return { ...info, kind: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { ...info, kind: 'webp' };
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    // The frame header (SOF0 to SOF15 but DHT, JPG and DAC) holds the size.
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) break;
      const m = buf[i + 1];
      if (m === 0xff) { i += 1; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { ...info, kind: 'jpeg', height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return { ...info, kind: 'jpeg' };
  }
  return info;
}

/** An inline picture given as base64: its info, or why it could not be read. */
function inlinePicture(b64, mediaType) {
  if (typeof b64 !== 'string' || !b64) return { way: 'base64', mediaType: mediaType || null, unreadable: 'no data' };
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length) return { way: 'base64', mediaType: mediaType || null, unreadable: 'no bytes' };
  return { way: 'base64', mediaType: mediaType || null, ...pictureInfo(buf) };
}

/** A data URL's picture, or the way an image was given when it is not one. */
function urlPicture(url) {
  if (typeof url !== 'string') return { way: 'unknown' };
  const m = /^data:([^;,]*)((?:;[^;,]*)*),/.exec(url);
  if (!m) return { way: /^https?:/i.test(url) ? 'url' : 'other' };
  if (!/;base64/i.test(m[2])) return { way: 'data url (not base64)', mediaType: m[1] || null };
  return { ...inlinePicture(url.slice(m[0].length), m[1] || null), way: 'data url' };
}

const partsOf = (content) => (typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []);
/** The text part that names a run, and the run: only that part, since a CLI
 *  may put text of its own in other parts of the same message (Claude Code
 *  2.1.330 puts a reminder block first). */
function namedPart(parts) {
  for (const p of parts) {
    const m = p && typeof p.text === 'string' ? MARKER_RE.exec(p.text) : null;
    if (m) return { run: m[1], text: p.text };
  }
  return null;
}

/** The images in an Anthropic Messages request's user messages (a
 *  tool_result's content included), and the user text that names a run. */
function readAnthropic(body) {
  const msgs = Array.isArray(body && body.messages) ? body.messages : [];
  const images = [];
  let named = null;
  for (const msg of msgs) {
    if (!msg || msg.role !== 'user') continue;
    const parts = partsOf(msg.content);
    const nested = parts.flatMap((p) => (p && p.type === 'tool_result' ? partsOf(p.content) : []));
    for (const p of [...parts, ...nested]) {
      if (!p || p.type !== 'image') continue;
      const s = p.source || {};
      images.push(s.type === 'base64' ? inlinePicture(s.data, s.media_type) : { way: typeof s.type === 'string' ? s.type : 'unknown' });
    }
    named = namedPart(parts) || named;
  }
  return { images, run: named ? named.run : null, text: named ? named.text : null };
}

/** The images in a Responses API request's user items, and the user text
 *  that names a run. */
function readResponses(body) {
  const input = Array.isArray(body && body.input) ? body.input : typeof (body && body.input) === 'string' ? [{ role: 'user', content: body.input }] : [];
  const images = [];
  let named = null;
  for (const it of input) {
    if (!it || it.role !== 'user') continue;
    const parts = partsOf(it.content);
    for (const p of parts) {
      if (!p || p.type !== 'input_image') continue;
      images.push(typeof p.image_url === 'string' ? urlPicture(p.image_url) : { way: p.file_id ? 'file id' : 'unknown' });
    }
    named = namedPart(parts) || named;
  }
  return { images, run: named ? named.run : null, text: named ? named.text : null };
}

/** A request's tools: at the top, and those a Responses request carries in an `additional_tools` input item (gpt-6 models). */
function toolsOf(body) {
  const input = Array.isArray(body && body.input) ? body.input : [];
  return [...(Array.isArray(body && body.tools) ? body.tools : []), ...input.flatMap((it) => (it && it.type === 'additional_tools' && Array.isArray(it.tools) ? it.tools : []))];
}

/** The tools a request lists, by name (a namespace's with it), and one with no name by its type (keepUserTexts). */
function toolNamesOf(body) {
  return toolsOf(body).flatMap((t) => {
    if (!t) return [];
    if (t.type === 'namespace' && Array.isArray(t.tools)) return t.tools.filter((u) => u && typeof u.name === 'string').map((u) => `${t.name}:${u.name}`);
    return [typeof t.name === 'string' ? t.name : String(t.type)];
  });
}

/** The calls whose output a request carries (keepUserTexts). */
function callOutputsOf(body) {
  const input = Array.isArray(body && body.input) ? body.input : [];
  return input.filter((it) => it && (it.type === 'function_call_output' || it.type === 'custom_tool_call_output') && typeof it.call_id === 'string').map((it) => it.call_id);
}

/** What each call's output said, shortened: a goal run keeps it, to say why a goal was not set. */
function callOutputTextsOf(body) {
  const input = Array.isArray(body && body.input) ? body.input : [];
  return input.filter((it) => it && (it.type === 'function_call_output' || it.type === 'custom_tool_call_output')).map((it) => JSON.stringify(it.output === undefined ? null : it.output).slice(0, 600));
}

/** Each user item's text, whole (keepUserTexts). */
function userTextsOf(body) {
  const input = Array.isArray(body && body.input) ? body.input : [];
  return input.filter((it) => it && it.role === 'user').map((it) => partsOf(it.content).map((p) => (p && typeof p.text === 'string' ? p.text : '')).join(''));
}

/** The tools a Responses request lists: a function by its name, one inside a namespace with that namespace's name. */
function listedTools(body) {
  return toolsOf(body).flatMap((t) => {
    if (!t) return [];
    if (t.type === 'namespace' && Array.isArray(t.tools)) return t.tools.filter((u) => u && typeof u.name === 'string').map((u) => ({ name: u.name, namespace: t.name }));
    return typeof t.name === 'string' ? [{ name: t.name }] : [];
  });
}

/** What exec runs for a goal: the goals tools' create_goal, by its name in code mode. */
const GOAL_ARGS = { objective: 'p11 keep the notes short' };
const GOAL_CODE = `const made = await tools.goals__create_goal(${JSON.stringify(GOAL_ARGS)});\ntext(made);`;

/** What Codex 0.180.0 added to the conversation about code mode's tools: it keeps exec's declaration as it was and
 *  writes a tool that comes later into a developer message, under "## Namespace: functions". */
function toolUpdatesOf(body) {
  const input = Array.isArray(body && body.input) ? body.input : [];
  return input.filter((it) => it && it.role === 'developer').flatMap((it) => partsOf(it.content).map((p) => (p && typeof p.text === 'string' ? p.text : ''))).filter((text) => text.includes('## Namespace: functions'));
}
/** The heading of the goal tool's own entry in such a message (not a mention of it). */
const GOAL_ADDED_RE = /^### `goals__create_goal`/m;

/** Code mode's exec, the free-form tool, that can set a goal: the one whose declaration names the goal tool (a
 *  request can list more than one exec), or, where the goal tool was added to the conversation, the exec listed.
 *  Its name and namespace, or null. A new conversation of Codex 0.179.0, with a Persistent model listed, names none. */
function goalExec(body) {
  const execs = toolsOf(body).flatMap((t) => (t && t.type === 'namespace' && Array.isArray(t.tools) ? t.tools.map((u) => ({ u, namespace: t.name })) : [{ u: t }]))
    .filter((e) => e.u && e.u.type === 'custom' && e.u.name === 'exec');
  const found = execs.find((e) => String(e.u.description).includes('goals__create_goal'))
    || (toolUpdatesOf(body).some((text) => GOAL_ADDED_RE.test(text)) ? execs[0] : undefined);
  return found ? { name: 'exec', ...(found.namespace ? { namespace: found.namespace } : {}) } : null;
}

/** The call a held request is released with, or null when it lists no tool for it. */
function scriptedCall(body, kind) {
  const tools = listedTools(body);
  const byName = (name) => tools.find((t) => t.name === name) || null;
  let tool = null;
  let args = {};
  if (kind === 'command') {
    tool = SHELL_TOOLS.map(byName).find(Boolean) || null;
    if (tool && tool.name === 'exec_command') args = { cmd: RUN_COMMAND };
    else if (tool && tool.name === 'shell_command') args = { command: RUN_COMMAND };
    else args = { command: process.platform === 'win32' ? ['powershell.exe', '-NoProfile', '-Command', RUN_COMMAND] : ['bash', '-lc', RUN_COMMAND] };
    args = { ...args, ...OUTSIDE_SANDBOX };
  } else if (kind === 'tool') {
    tool = tools.find((t) => t.name === TOOL_NAME || t.name.endsWith(`__${TOOL_NAME}`)) || null;
    // Codex keeps a tool server's tools behind its tool search and lists none
    // of them: the call then names the server's namespace, as a search would.
    const searches = toolsOf(body).some((t) => t && t.type === 'tool_search');
    if (!tool && searches) tool = { name: TOOL_NAME, namespace: TOOL_NAMESPACE };
  } else if (kind === 'goal') {
    // Codex's own goal tool: what a model calls when the user asks for a goal.
    tool = byName('create_goal');
    args = GOAL_ARGS;
    const exec = tool ? null : goalExec(body);
    if (exec) return { ...exec, input: GOAL_CODE };
  } else if (kind === 'question') {
    tool = byName('request_user_input');
    args = QUESTION;
    // 0.179.0 keeps the question tool behind its tool search; the call names its namespace, as a search would.
    if (!tool && toolsOf(body).some((t) => t && t.type === 'tool_search')) tool = { name: 'request_user_input', namespace: 'message_user' };
  } else if (kind === 'plan') {
    tool = byName('update_plan');
    args = { plan: [{ step: 'p11', status: 'in_progress' }] };
    // Not every Codex offers update_plan (0.179.0 did not): then a command
    // that asks for nothing is the call the turn goes on with.
    if (!tool) {
      tool = SHELL_TOOLS.map(byName).find(Boolean) || null;
      args = tool && tool.name === 'exec_command' ? { cmd: 'echo p11' } : tool && tool.name === 'shell_command' ? { command: 'echo p11' } : { command: ['node', '-e', '0'] };
    }
  }
  return tool ? { ...tool, arguments: JSON.stringify(args) } : null;
}

const toolCount = (body) => toolsOf(body).length;

/** The parts of an Anthropic request's latest user turn: every user message
 *  after its last assistant message (Claude Code 2.1.332 sends its own
 *  attachments as user messages of their own, after the prompt and after a
 *  tool result). */
function latestUserParts(body) {
  const msgs = Array.isArray(body && body.messages) ? body.messages : [];
  let at = msgs.length;
  while (at > 0 && !(msgs[at - 1] && msgs[at - 1].role === 'assistant')) at--;
  return msgs.slice(at).filter((m) => m && m.role === 'user').flatMap((m) => partsOf(m.content));
}

/** A request's shape for a reading: each message's role and part types (the last 12), never its text. */
function messagesShape(body) {
  const msgs = Array.isArray(body && body.messages) ? body.messages : [];
  return msgs.slice(-12).map((m) => `${m && typeof m.role === 'string' ? m.role : '?'}:${partsOf(m && m.content).map((p) => (p && typeof p.type === 'string' ? p.type : '?')).join('+')}`);
}

/** A tool_result's text: a string as it is, its text blocks joined by a line end. */
function resultText(content) {
  return partsOf(content).filter((p) => p && typeof p.text === 'string').map((p) => p.text).join('\n');
}

/**
 * What the scripted review turn makes of one Claude Code turn whose run is
 * `run` (`called`: the runs already answered with a tool_use): null when the
 * run is not a review run; `answer` when the latest user turn carries the
 * result of a tool_use this stand-in sent; `call` when it names the run
 * (`offered`: the request lists REVIEW_TOOL; when not, the tools it lists);
 * `again` for a call of a run already called; `other` for anything else.
 */
function reviewStep(body, run, called) {
  if (typeof run !== 'string' || !REVIEW_RUN_RE.test(run)) return null;
  const last = latestUserParts(body);
  const result = last.find((p) => p && p.type === 'tool_result' && typeof p.tool_use_id === 'string' && p.tool_use_id.startsWith(TOOL_USE_PREFIX));
  if (result) {
    return { step: 'answer', run, toolResult: { toolUseId: result.tool_use_id, isError: result.is_error === true, text: resultText(result.content).slice(0, RESULT_TEXT_MAX) } };
  }
  const named = namedPart(last);
  if (!named || named.run !== run) return { step: 'other', run };
  if (called.has(run)) return { step: 'again', run };
  const tools = (Array.isArray(body.tools) ? body.tools : []).map((t) => (t && typeof t.name === 'string' ? t.name : null)).filter((n) => n !== null);
  return tools.includes(REVIEW_TOOL) ? { step: 'call', run, offered: true } : { step: 'call', run, offered: false, tools };
}

/** What one request is: a turn (tools, a named run; for Claude Code a
 *  stream), or a request the CLI made on its own. */
function classify(path, body) {
  if (path === '/v1/messages') {
    const r = readAnthropic(body);
    return { api: 'anthropic', kind: body && body.stream === true && toolCount(body) > 0 && r.run ? 'turn' : 'ok', ...r };
  }
  if (path === '/v1/responses') {
    const r = readResponses(body);
    return { api: 'responses', kind: toolCount(body) > 0 && r.run ? 'turn' : 'ok', ...r };
  }
  return null;
}

function sse(res, event, data) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }

function anthropicReply(res, body, id, text) {
  const model = typeof body.model === 'string' ? body.model : 'p11-probe';
  if (body.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json', 'request-id': `req_p11_${id}` });
    res.end(JSON.stringify({ id: `msg_p11_${id}`, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_p11_${id}` });
  sse(res, 'message_start', { type: 'message_start', message: { id: `msg_p11_${id}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
  sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
  sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
  sse(res, 'message_stop', { type: 'message_stop' });
  res.end();
}

/** The review call: one tool_use block, its input as one JSON delta, stopped
 *  for the tool. Always streamed: a scripted turn is a Claude Code turn, which
 *  classify makes a turn only when it asked for a stream. */
function anthropicToolUseReply(res, body, id, toolUse) {
  const model = typeof body.model === 'string' ? body.model : 'p11-probe';
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'request-id': `req_p11_${id}` });
  sse(res, 'message_start', { type: 'message_start', message: { id: `msg_p11_${id}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: toolUse.id, name: toolUse.name, input: {} } });
  sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(toolUse.input) } });
  sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
  sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 1 } });
  sse(res, 'message_stop', { type: 'message_stop' });
  res.end();
}

// Codex fails a stream that closes without response.completed. The stream is
// opened with response.created; `begin` adds the start of a reply, `text`
// completes it with one, `call` completes it with a function call instead.
function responsesStream(res, body, id) {
  const model = typeof body.model === 'string' ? body.model : 'p11-probe';
  const rid = `resp_p11_${id}`;
  const mid = `msg_p11_${id}`;
  const created = Math.floor(Date.now() / 1000);
  const item = (status, t) => ({ id: mid, type: 'message', status, role: 'assistant', content: t === null ? [] : [{ type: 'output_text', text: t, annotations: [] }] });
  const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 11 };
  let seq = 0;
  let said = null;
  const ev = (type, data) => sse(res, type, { type, sequence_number: seq++, ...data });
  const end = (output) => {
    ev('response.completed', { response: { id: rid, object: 'response', created_at: created, status: 'completed', model, output, usage } });
    res.end();
  };
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  ev('response.created', { response: { id: rid, object: 'response', created_at: created, status: 'in_progress', model, output: [] } });
  const begin = (t) => {
    if (said === null) {
      said = '';
      ev('response.output_item.added', { output_index: 0, item: item('in_progress', null) });
      ev('response.content_part.added', { item_id: mid, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
    }
    said += t;
    ev('response.output_text.delta', { item_id: mid, output_index: 0, content_index: 0, delta: t });
  };
  return {
    begin,
    text(t) {
      begin(t);
      ev('response.output_text.done', { item_id: mid, output_index: 0, content_index: 0, text: said });
      ev('response.content_part.done', { item_id: mid, output_index: 0, content_index: 0, part: { type: 'output_text', text: said, annotations: [] } });
      ev('response.output_item.done', { output_index: 0, item: item('completed', said) });
      end([item('completed', said)]);
    },
    call(fc) {
      // A free-form tool (code mode's exec) is called with its input as text.
      const free = fc.input !== undefined;
      const made = { id: `fc_p11_${id}`, type: free ? 'custom_tool_call' : 'function_call', status: 'completed', call_id: `call_p11_${id}`, name: fc.name, ...(fc.namespace ? { namespace: fc.namespace } : {}), ...(free ? { input: fc.input } : { arguments: fc.arguments }) };
      ev('response.output_item.added', { output_index: 0, item: { ...made, status: 'in_progress' } });
      ev('response.output_item.done', { output_index: 0, item: made });
      end([made]);
    },
  };
}

/** The stand-in: `listen()` gives its port, `close()` ends it. */
function createModelStandIn({ onEvent, keepUserTexts = false }) {
  let n = 0;
  /** The review runs already answered with a tool_use. */
  const called = new Set();
  /** The runs held now, and every run that was ever held (only a run's first request is). */
  const held = new Map();
  const heldOnce = new Set();
  const replyDone = (id, run, kind) => onEvent({ ev: 'reply-done', t: Date.now(), id, run, kind });
  const srv = http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
    req.on('end', () => {
      const id = ++n;
      const path = (req.url || '').split('?')[0];
      let body = {};
      try { body = size > 0 && size <= MAX_BODY ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { body = {}; }
      const base = { ev: 'request', t: Date.now(), id, method: req.method, path, bytes: size, tooBig: size > MAX_BODY, model: typeof body.model === 'string' ? body.model : null, stream: body.stream === true, tools: toolCount(body) };
      const c = req.method === 'POST' ? classify(path, body) : null;
      if (c) {
        // The scripted review turn, for a Claude Code turn only.
        const step = c.api === 'anthropic' && c.kind === 'turn' ? reviewStep(body, c.run, called) : null;
        const toolUse = step && step.step === 'call' && step.offered ? { id: `${TOOL_USE_PREFIX}${id}`, name: REVIEW_TOOL, input: REVIEW_INPUT } : null;
        if (toolUse) called.add(step.run);
        const unscripted = step && (step.step === 'again' || step.step === 'other');
        const script = step ? { ...step, ...(toolUse ? { toolUse } : {}), ...(unscripted ? { shape: messagesShape(body) } : {}) } : null;
        onEvent({ ...base, api: c.api, kind: c.kind, run: c.run, images: c.images, text: c.text ? c.text.slice(0, 400) : null, ...(script ? { script } : {}), ...(keepUserTexts && c.api === 'responses' ? { userTexts: userTextsOf(body), effort: (body.reasoning && body.reasoning.effort) || null, toolNames: toolNamesOf(body), callOutputs: callOutputsOf(body), ...(HOLD_EACH_RE.test(c.run || '') ? { toolsSent: toolsOf(body), toolUpdates: toolUpdatesOf(body), callOutputTexts: callOutputTextsOf(body) } : {}) } : {}) });
        const text = !step || unscripted ? (c.kind === 'turn' ? 'p11 ok' : 'ok') : step.step === 'answer' ? REVIEW_DONE_TEXT : REVIEW_NOT_OFFERED_TEXT;
        // Codex 0.179.0 makes a request beside its turn that lists only apply_patch, and it can come first: not the turn.
        const beside = toolNamesOf(body).join() === 'apply_patch';
        if (c.api === 'responses' && c.kind === 'turn' && !beside && HOLD_RUN_RE.test(c.run) && (!heldOnce.has(c.run) || HOLD_EACH_RE.test(c.run))) {
          heldOnce.add(c.run);
          const run = c.run;
          const stream = responsesStream(res, body, id);
          if (run.startsWith('stream-')) stream.begin('p11 streaming ');
          held.set(run, { stream, body, id });
          res.on('close', () => {
            if (held.get(run) && held.get(run).id === id) {
              held.delete(run);
              onEvent({ ev: 'held-closed', t: Date.now(), id, run, kind: c.kind });
            }
          });
          return;
        }
        if (toolUse) anthropicToolUseReply(res, body, id, toolUse);
        else if (c.api === 'anthropic') anthropicReply(res, body, id, text); else responsesStream(res, body, id).text(text);
        replyDone(id, c.run, c.kind);
      } else if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
        onEvent({ ...base, kind: 'count', run: null, images: [] });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ input_tokens: 1 }));
      } else {
        onEvent({ ...base, kind: 'not-found', run: null, images: [] });
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'p11 probe: nothing here' } }));
      }
    });
  });
  /** Answer a held run: with the reply's text, or with a scripted call of a
   *  tool its request lists. False when it is not held, or lists no such tool
   *  (it stays held). */
  const release = (run, call) => {
    const h = held.get(run);
    if (!h) return false;
    const fc = call ? scriptedCall(h.body, call) : null;
    if (call && !fc) return false;
    held.delete(run);
    if (fc) h.stream.call(fc);
    else h.stream.text('p11 ok');
    replyDone(h.id, run, 'turn');
    return true;
  };
  return {
    release,
    held: (run) => held.has(run),
    listen: () => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', () => resolve(srv.address().port)); }),
    close: () => new Promise((resolve) => { srv.close(() => resolve()); if (srv.closeAllConnections) srv.closeAllConnections(); }),
  };
}

module.exports = { createModelStandIn, classify, readAnthropic, readResponses, pictureInfo, urlPicture, reviewStep, scriptedCall, MARKER_RE, RAN_FILE, TOOL_NAME, REVIEW_TOOL, REVIEW_INPUT, REVIEW_DONE_TEXT };
