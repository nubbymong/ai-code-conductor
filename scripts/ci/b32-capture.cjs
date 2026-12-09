'use strict';
/*
 * The capture run of plan 2.1.3-beta.32, lane L11 step L11.1: facts F13, F14
 * and F15 recorded here; F11, the sign-in tab, by
 * tests/integration/b32-capture-sign-in.capture.ts (which uses the scrub
 * below); every fact read from the recordings by
 * tests/integration/b32-capture-facts.capture.ts (FACTS_CONFIG). Run only by ci.yml, on a
 * dispatch that sets b32_capture, one step per job:
 *
 *   node scripts/ci/b32-capture.cjs claude <out>
 *     The remote helper e2e job's linux-x64 leg. Claude Code, the program
 *     B32_CAPTURE_CLI names (the job's real install), on terminals of 80 and
 *     120 columns for F15, then on one of 120 columns that starts a
 *     background agent and then a workflow, for F13 and F14, then (lane
 *     L18b, planning #568) with a session name of 200 characters, longer
 *     than the row, at 80 and 120 columns: set with --name at the start
 *     (border-name-claude-*) and with /rename in the session
 *     (border-rename-claude-*), then with --name and names that fit the row
 *     or only just do not, of cols - 2 to cols - 11 characters
 *     (border-fit-<length>-claude-<cols>, FIT_SHORTFALLS), each read at the
 *     empty prompt and with text typed (borderReading, one log line per
 *     mark). With B32_CAPTURE_SIGN_IN=1, then the sign-in tab (F11) on the
 *     job's sshd.
 *   node scripts/ci/b32-capture.cjs second <out>
 *     The OpenAI CLI's conformance job (pinned, ubuntu-latest). That CLI,
 *     B32_CAPTURE_CLI, on terminals of 80 and 120 columns for F15. Its home,
 *     its config (the stand-in below as its model provider, on the fixed port
 *     B32_CAPTURE_PORT) and its working folder B32_CAPTURE_WORK are made by
 *     the step, which names the variables the CLI is given in
 *     B32_CAPTURE_CHILD_ENV (a JSON object) and its arguments in
 *     B32_CAPTURE_ARGS (a JSON array).
 *
 * Then the facts. Each vitest part (the sign-in tab, the facts) runs as the
 * remote host facts driver runs its own: node_modules/vitest/vitest.mjs with
 * retries off and a json report of its own in <out>, judged from that report
 * (partVerdict). The step fails when any part fails; a recording that ran and
 * stopped short is a fact reported with its reason, not a failure.
 *
 * Each CLI runs on a terminal of its own (node-pty) in a fresh environment
 * (never this process's own: PATH, LANG, the user's names and shell are kept,
 * HOME and the temporary folder are the run's own), pointed at the model
 * stand-in below on the loopback: no account, no key, no secret. Every chunk
 * the CLI writes is recorded with its time since the start, as hex (the bytes
 * and their escapes kept), and a headless xterm fed the same chunks answers
 * its terminal queries as the app's terminal does and gives the screen the
 * steps wait on.
 *
 * The model stand-in answers POST /v1/messages (Claude Code), POST
 * /v1/messages/count_tokens and POST /v1/responses (the OpenAI CLI). A turn
 * is a request that carries tools and whose last user text names one of
 * MARKERS; it gets the reply its marker and its step give (stepOf):
 *   F15         the three long commands (REPLY_F15), then "ok"
 *   F13 main    an Agent (or Task) tool call run in the background, at an
 *               effort and model other than the main session's where its
 *               schema takes them (AGENT_EFFORT, AGENT_MODEL), then text; the
 *               call again without them, should the CLI refuse it
 *   sub-agent   one tool call of its own (probeCall: a Read of the run's file,
 *               else a Bash echo), then text streamed slowly for SUB_MS
 *   F13 wf      a Workflow tool call whose script starts one agent at that
 *               effort and model (without them, should agent() refuse them),
 *               then text
 *   wf agent    the same tool call of its own, then text streamed slowly for
 *               WF_MS
 * Anything else gets the one word "ok". Each request is logged by its path,
 * its marker and step, its model, the effort it asked for, the names of the
 * tools it offered and of its body's fields (never its body), and the text
 * of a tool error it carries; the input schema of the Agent, Task and
 * Workflow tools, by property names and the values their model and effort
 * take, once.
 *
 * Everything written is scrubbed first (scrubText): the user's name and the
 * host's name as whole words (also right after an escape), the loopback
 * address, and the one-time values of a sign-in address (state,
 * code_challenge, the id) and their pieces, each character a letter or a
 * digit made `x`, so every length and every row stays as it was. The text is
 * the same masked raw or written in JSON. What was scrubbed in the stream is
 * counted in each recording.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');

const FORMAT = 'b32-capture/1';
const MARKERS = Object.freeze({ wfAgent: 'B32-WF-AGENT', sub: 'B32-SUB', workflow: 'B32-F13-WORKFLOW', main: 'B32-F13-MAIN', f15: 'B32-F15' });
/** Checked in this order: a sub-agent's prompt names only its own marker. */
const MARKER_ORDER = ['wfAgent', 'sub', 'workflow', 'main', 'f15'];
const SUB_MS = 150_000;
const WF_MS = 130_000;
const FAKE_KEY = 'sk-ant-b32-capture-not-a-key-0000000000';
const AGENT_NAME = 'b32-capture';
const END_OF_REPLY = 'b32-end-of-reply';
/** The agents' effort and model, each the first its schema lists (any value
 *  but the main session's, which runs at opus and high, when it lists none of
 *  these): an agent at the main session's own effort cannot show whether the
 *  card or the status line follows it (capture run 48059149840). */
const AGENT_EFFORT = Object.freeze({ want: ['low', 'medium'], avoid: ['high', 'xhigh', 'max'] });
const AGENT_MODEL = Object.freeze({ want: ['sonnet', 'haiku'], avoid: ['opus', 'inherit'] });
/** The agents' own tool call where Read is not offered; the F13 run's
 *  settings allow exactly this command. */
const PROBE_COMMAND = 'echo b32-capture';
const PROBE_FILE = 'b32-capture.txt';

/** F15's three commands, each long enough to wrap at 120 columns, with no
 *  character a Markdown renderer acts on, and the unbroken token whose rows
 *  give the exact wrap width. */
const F15 = Object.freeze({
  prose: 'Get-ChildItem -Path C:\\b32\\prose\\logs -Recurse -Filter b32.log | Where-Object Length -gt 1048576 | Sort-Object -Property Length -Descending | Select-Object -First 20 -Property FullName,Length,LastWriteTime | Format-Table -AutoSize',
  block: 'Get-ChildItem -Path C:\\b32\\block\\logs -Recurse -Filter b32.log | Where-Object Length -gt 1048576 | Sort-Object -Property Length -Descending | Select-Object -First 20 -Property FullName,Length,LastWriteTime | Format-Table -AutoSize',
  bang: '! git log --since=2026-12-01 --until=2026-12-08 --author=b32-capture --pretty=format:%h-%s --name-only --no-merges --max-count=40 -- src/renderer/components/TerminalView.tsx src/renderer/components/terminal b32-bang',
  token: `b32token-${'abcdefghij0123456789'.repeat(9)}-end`,
  /** The code block's second line: a block's own lines must stay lines. */
  blockTwo: 'Write-Output b32-block-line-two',
});
const REPLY_F15 = [
  `Run this in PowerShell: ${F15.prose}`,
  '',
  '```powershell',
  F15.block,
  F15.blockTwo,
  '```',
  '',
  'Or from the prompt:',
  '',
  F15.bang,
  '',
  F15.token,
  '',
  END_OF_REPLY,
].join('\n');

/** A workflow whose one agent's prompt names the wf agent marker, at the
 *  agents' effort and model; started again without them, should agent()
 *  refuse them (its log line says why). */
const WORKFLOW_SCRIPT = [
  "export const meta = { name: 'b32-capture', description: 'The capture run of beta.32', phases: [{ title: 'Capture' }] }",
  "phase('Capture')",
  'let out',
  `try { out = await agent('${MARKERS.wfAgent} reply with one word', { label: 'b32-capture-agent', effort: '${AGENT_EFFORT.want[0]}', model: '${AGENT_MODEL.want[0]}' }) }`,
  `catch (err) { log('b32 capture: the agent options were refused: ' + String(err).slice(0, 200)); out = await agent('${MARKERS.wfAgent} reply with one word', { label: 'b32-capture-agent' }) }`,
  'return out',
].join('\n');

/** Lane L18b (planning #568): a session name longer than any row, 200
 *  characters. Each word nNNN names the index of its n in the name, so any
 *  piece of it drawn says where in the name it is; the name starts B32-HEAD
 *  and ends B32-TAILEND, so a cut at either end shows. Letters, digits,
 *  hyphens and spaces only. */
const LONG_NAME = (() => {
  let s = 'B32-HEAD';
  for (let k = 0; k < 36; k++) s += ` n${String(s.length + 1).padStart(3, '0')}`;
  s += ' B32-TAILEND';
  if (s.length !== 200) throw new Error(`the long session name is ${s.length} characters, not 200`);
  return s;
})();
/** Lane L18b, its review: names that fit the row or only just do not, so the
 *  border is measured at every run of rules from none to eight. A name of
 *  `cols - k` characters for each k here, at 80 and 120 columns: k = 2 is one
 *  cell too long if Claude Code fills the row (a space, the name, a space, one
 *  rule), k = 3 the longest that fits with no rule before it, k = 4 to 10
 *  leave one to seven rules, and k = 11 leaves eight (L18's shape, the
 *  control). */
const FIT_SHORTFALLS = Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
/** A session name of exactly `n` characters: the start of LONG_NAME, then a
 *  space, "L" and `n` in three digits, so a row says which name it holds and
 *  whether its end was drawn. No space at either end (a space the cut leaves
 *  at the end of the start becomes a hyphen). */
function fitName(n) {
  const tail = ` L${String(n).padStart(3, '0')}`;
  let head = LONG_NAME.slice(0, n - tail.length);
  if (head.endsWith(' ')) head = `${head.slice(0, -1)}-`;
  const s = `${head}${tail}`;
  if (s.length !== n || s.trim() !== s) throw new Error(`the name of ${n} characters came out as ${JSON.stringify(s)}`);
  return s;
}
/** What the border recordings type at the prompt. */
const BORDER_TYPED = 'check the CI runs';
// The prompt row (the mark, then a no-break space, a space or nothing) over
// the bottom border, under ANY row that is not blank: the top border with a
// name in it may be any shape (a cut name, an ellipsis, a shorter run of
// rules, or a name over more than one row), and that shape is what the
// border recordings measure, so the wait must not assume it. Before the
// first turn no row but the prompt row starts with the mark.
const CLAUDE_READY_ANY_TOP = /(?:^|\n)[^\n]*\S[^\n]*\n {0,2}[❯>](?:[ \u00a0][^\n]*)?\n {0,2}─{8,} *(?:\n|$)/;
// The same, with a character in the row over the prompt row that is not a
// rule or a space: a name is drawn in the top border (after /rename).
const CLAUDE_READY_NAMED = /(?:^|\n)[^\n]*[^\s─][^\n]*\n {0,2}[❯>](?:[ \u00a0][^\n]*)?\n {0,2}─{8,} *(?:\n|$)/;
const PROMPT_ROW = /^ {0,2}[❯>](?:[ \u00a0]|$)/;
const BOTTOM_ROW = /^ {0,2}─{8,} *$/;
/** The window titles (OSC 0 and 2) a stream sets, in order. */
const titlesOf = (stream) => [...stream.matchAll(/\u001b\][02];([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g)].map((m) => m[1]);

/**
 * The prompt box's top border on a screen (rows joined by \n, as a mark
 * keeps it), read cell by cell for lane L18b: the row over the lowest prompt
 * row that has a bottom border within 24 rows under it, its length, its
 * indent, its leading run of rules, what is between that run and the
 * trailing run (the spaces round the name, and the name as drawn), the
 * trailing run, whether the name drawn is `name` whole, cut at its end, cut
 * at its start or neither, and whether it holds an ellipsis; and the two rows
 * over it (a name drawn over more than one row). `nameDrawn` counts the
 * name's own characters drawn, never the ellipsis (`shown` holds both).
 * Null: no prompt box.
 */
function borderReading(screen, name) {
  const rows = String(screen || '').split('\n');
  let p = -1;
  for (let i = rows.length - 1; i > 0 && p < 0; i--) {
    if (PROMPT_ROW.test(rows[i]) && rows.slice(i + 1, i + 25).some((r) => BOTTOM_ROW.test(r))) p = i;
  }
  if (p < 1) return null;
  const top = rows[p - 1];
  const indent = /^ */.exec(top)[0].length;
  const lead = /^─*/.exec(top.slice(indent))[0].length;
  const rest = top.slice(indent + lead);
  const trailSpaces = / *$/.exec(rest)[0].length;
  const trail = rest.length === 0 ? 0 : /─*$/.exec(rest.slice(0, rest.length - trailSpaces))[0].length;
  const middle = rest.slice(0, rest.length - trailSpaces - trail);
  const shown = middle.trim();
  const bare = shown.replace(/^(?:\u2026|\.\.\.)|(?:\u2026|\.\.\.)$/g, '');
  const ellipsis = /\u2026|\.\.\./.test(shown);
  const relation = shown === '' ? 'no name' : shown === name ? 'whole' : bare !== '' && name.startsWith(bare) ? 'cut at its end' : bare !== '' && name.endsWith(bare) ? 'cut at its start' : bare !== '' && name.includes(bare) ? 'a middle piece' : 'not a piece of the name';
  return {
    promptRow: p,
    top,
    length: top.length,
    codePoints: [...top].length,
    indent,
    leadingRules: lead,
    spacesBefore: middle.length - middle.trimStart().length,
    shown,
    nameDrawn: bare.length,
    relation,
    ellipsis,
    spacesAfter: middle.length - middle.trimEnd().length,
    trailingRules: trail,
    trailingSpaces: trailSpaces,
    above: [rows[p - 3] ?? null, rows[p - 2] ?? null],
    promptRowText: rows[p],
  };
}

/** One log line for a border reading (borderReading) of `name`, or why
 *  there is none. The count of the name drawn leaves the ellipsis out. */
function borderLine(rec, label, reading, name) {
  const head = `border ${rec.name} (${rec.cols} columns) ${label}:`;
  if (!reading) return `${head} no prompt box on the screen`;
  const r = reading;
  return `${head} top border row ${JSON.stringify(r.top)}; ${r.length} characters (${r.codePoints} code points), indent ${r.indent}, leading rules ${r.leadingRules}, spaces before the name ${r.spacesBefore}, name drawn ${r.nameDrawn} of ${name.length} characters (${r.relation}), ${r.ellipsis ? 'then an ellipsis (not counted)' : 'no ellipsis'}, spaces after ${r.spacesAfter}, trailing rules ${r.trailingRules}, trailing spaces ${r.trailingSpaces}; the two rows over it ${JSON.stringify(r.above)}; the prompt row ${JSON.stringify(r.promptRowText)}`;
}

// ---------------------------------------------------------------- scrub ---

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const maskOf = (s) => s.replace(/[A-Za-z0-9]/g, 'x');

/** What scrubText masks on this machine: the user's name and the host's
 *  name as whole words (none shorter than three characters), and the
 *  loopback address. */
function scrubSpec(extra = {}) {
  let user = '';
  try { user = os.userInfo().username; } catch { user = process.env.USER || ''; }
  const words = [{ label: 'user name', value: user }, { label: 'host name', value: os.hostname() }, ...(extra.words || [])]
    .filter((w) => typeof w.value === 'string' && w.value.length >= 3);
  // The sign-in values seen so far, shared by every scrub of this spec: the
  // recording's frames are scrubbed first, so the events' screen texts after
  // them are masked even where they hold only a piece of an address.
  return { words, literals: [{ label: 'loopback address', value: '127.0.0.1' }, ...(extra.literals || [])], oneTime: new Set() };
}

// A sign-in address's query, to its end in the stream (a space, a quote, a
// bracket, a backslash, BEL or ESC). Capture run 48048797842: Claude Code's
// address is /oauth/authorize? and one id of 45 characters, no names.
const SIGN_IN_QUERY = /(\/oauth\/authorize\?)([^\s"'<>\\\u0007\u001b]+)/g;
const masked = (v) => /^[x_-]+$/.test(v);

// The end of an escape, whose last character may be a letter or a digit: a
// JSON string's (\n \r \t \b \f \uXXXX; a screen written with JSON.stringify
// breaks its rows with the two characters \ and n, review of capture run
// 48072645785) and a terminal's (ESC [ ... final, or ESC, intermediates,
// final), raw or written in JSON as \u001b. What follows one starts a word.
const ESCAPE_END = String.raw`\\(?:[nrtbf]|u[0-9A-Fa-f]{4})|(?:\u001b|\\u001b)(?:\[[0-?]*[ -/]*[@-~]|[ -/]*[0-~])`;
const WORD_START = `(?:(?<![A-Za-z0-9_.-])|(?<=${ESCAPE_END}))`;
const PIECE_MIN = 6;

/** `run` with every stretch of PIECE_MIN or more of its characters that is a
 *  piece of a value seen masked, and how many stretches it masked. A stretch
 *  is found inside a longer run too: the letter that ends an escape before a
 *  row's piece (the n of a JSON \n, the m of ESC [ 9 4 m) joins the run. */
function maskPieces(run, values) {
  const hit = new Uint8Array(run.length);
  for (let i = 0; i + PIECE_MIN <= run.length; i++) {
    let end = i;
    while (end < run.length && values.some((v) => v.includes(run.slice(i, end + 1)))) end += 1;
    if (end - i >= PIECE_MIN) hit.fill(1, i, end);
  }
  let n = 0;
  let text = '';
  for (let i = 0; i < run.length;) {
    let j = i;
    while (j < run.length && hit[j] === hit[i]) j += 1;
    const part = run.slice(i, j);
    const m = hit[i] ? maskOf(part) : part;
    if (m !== part) n += 1;
    text += m;
    i = j;
  }
  return { text, n };
}

/** `text` with every word, literal and sign-in value of `spec` masked, the
 *  same length, and how many of each it masked. A word counts where it
 *  stands alone or right after an escape (ESCAPE_END). A sign-in value is a
 *  code_challenge or state value, or any part of a sign-in address's query of
 *  12 or more letters, digits, `_` and `-` (a part with a name, its value);
 *  then every stretch of 6 or more of those, in a run of them, that is a piece
 *  of a value seen (an address broken across rows). The text may be raw or
 *  written in JSON: both are masked the same. */
function scrubText(text, spec) {
  const found = {};
  let out = text;
  const count = (label, n) => { if (n > 0) found[label] = (found[label] || 0) + n; };
  for (const w of spec.words || []) {
    let n = 0;
    out = out.replace(new RegExp(`${WORD_START}${escapeRe(w.value)}(?![A-Za-z0-9_-])`, 'g'), (m) => { n += 1; return maskOf(m); });
    count(w.label, n);
  }
  for (const l of spec.literals || []) {
    let n = 0;
    out = out.replace(new RegExp(escapeRe(l.value), 'g'), (m) => { n += 1; return maskOf(m); });
    count(l.label, n);
  }
  const seen = spec.oneTime instanceof Set ? spec.oneTime : new Set();
  let n = 0;
  out = out.replace(/((?:code_challenge|state)=)([A-Za-z0-9_-]+)/g, (_m, k, v) => {
    if (masked(v)) return k + v;
    n += 1;
    if (v.length >= 12) seen.add(v);
    return k + maskOf(v);
  });
  out = out.replace(SIGN_IN_QUERY, (_m, head, query) => head + query.split('&').map((part) => {
    const eq = part.indexOf('=');
    const name = eq < 0 ? '' : part.slice(0, eq + 1);
    const v = eq < 0 ? part : part.slice(eq + 1);
    if (!/^[A-Za-z0-9_-]{12,}$/.test(v) || masked(v)) return part;
    n += 1;
    seen.add(v);
    return name + maskOf(v);
  }).join('&'));
  if (seen.size > 0) {
    const values = [...seen];
    out = out.replace(new RegExp(`[A-Za-z0-9_-]{${PIECE_MIN},}`, 'g'), (m) => {
      if (masked(m)) return m;
      const p = maskPieces(m, values);
      n += p.n;
      return p.text;
    });
  }
  count('sign-in one-time values', n);
  return { text: out, found };
}

/** Chunks scrubbed as one stream (a name may fall across two), then cut at
 *  their own lengths again: the masks keep every length. */
function scrubChunks(chunks, spec) {
  const joined = chunks.map((c) => c.d).join('');
  const { text, found } = scrubText(joined, spec);
  if (text.length !== joined.length) throw new Error('the scrub changed the stream\'s length');
  let at = 0;
  const out = chunks.map((c) => { const d = text.slice(at, at + c.d.length); at += c.d.length; return { t: c.t, hex: Buffer.from(d, 'utf8').toString('hex') }; });
  return { chunks: out, found };
}

// --------------------------------------------------------- the stand-in ---

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** The text blocks of one message, never a tool result's. */
function textsOf(content) {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content)) return [];
  return content.filter((b) => isObj(b) && (b.type === 'text' || b.type === 'input_text') && typeof b.text === 'string').map((b) => b.text);
}

/** The marker of the last user message whose text names one, and how many
 *  replies of the model's follow that message (its step). Messages API:
 *  body.messages; Responses API: body.input. Null when none names one. */
function stepOf(body) {
  const list = Array.isArray(body.messages) ? body.messages : Array.isArray(body.input) ? body.input : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (!isObj(m) || m.role !== 'user') continue;
    const text = textsOf(m.content).join('\n');
    const kind = MARKER_ORDER.find((k) => text.includes(MARKERS[k]));
    if (!kind) continue;
    const step = list.slice(i + 1).filter((x) => isObj(x) && x.role === 'assistant').length;
    return { kind, step };
  }
  return null;
}

const toolNames = (body) => (Array.isArray(body.tools) ? body.tools.map((t) => (isObj(t) ? String(t.name || t.type || '?') : '?')) : []);
const toolOf = (body, names) => (Array.isArray(body.tools) ? body.tools.find((t) => isObj(t) && names.includes(t.name)) : undefined);
const propsOf = (tool) => (tool && isObj(tool.input_schema) && isObj(tool.input_schema.properties) ? tool.input_schema.properties : {});

/** The input of a Workflow tool call: the script where its schema takes
 *  one, each other required property a plain value of its type. */
function workflowInput(tool) {
  const props = propsOf(tool);
  const required = tool && isObj(tool.input_schema) && Array.isArray(tool.input_schema.required) ? tool.input_schema.required : [];
  const input = {};
  for (const name of new Set(['script', ...required])) {
    const p = props[name];
    if (!p && name !== 'script') continue;
    if (/script|code|source/i.test(name)) input[name] = WORKFLOW_SCRIPT;
    else if (p && p.type === 'boolean') input[name] = false;
    else if (p && (p.type === 'number' || p.type === 'integer')) input[name] = 1;
    else if (p && p.type === 'array') input[name] = [];
    else if (p && p.type === 'object') input[name] = {};
    else input[name] = 'b32-capture';
  }
  if (!props.script) delete input.script;
  return input;
}

/** The values a schema property lists (its enum), or null when it lists none. */
const enumOf = (prop) => (isObj(prop) && Array.isArray(prop.enum) ? prop.enum.filter((v) => typeof v === 'string') : null);

/** A value for a property of `pick`'s kind (AGENT_EFFORT, AGENT_MODEL): the
 *  first of its wants the property lists, else the first value it lists that
 *  is not to be avoided; with no list, the first want. Null: none fits. */
function enumPick(prop, pick) {
  const values = enumOf(prop);
  if (!values) return pick.want[0];
  return pick.want.find((w) => values.includes(w)) || values.find((v) => !pick.avoid.includes(v)) || null;
}

/** The text of a tool error the request's last message carries (the CLI
 *  refused the call the stand-in made), or null. */
function toolErrorOf(body) {
  const list = Array.isArray(body.messages) ? body.messages : [];
  const last = list[list.length - 1];
  if (!isObj(last) || last.role !== 'user' || !Array.isArray(last.content)) return null;
  const err = last.content.find((b) => isObj(b) && b.type === 'tool_result' && b.is_error === true);
  if (!err) return null;
  const text = typeof err.content === 'string' ? err.content : textsOf(err.content).join(' ');
  return text.slice(0, 300) || '(no text)';
}

/** An agent's one tool call of its own, so the events of a tool run inside
 *  an agent are recorded: a Read of the run's file where the CLI offers Read
 *  and the run named the file (ctx.readFile), else a Bash echo the run's
 *  settings allow. 2.1.332 offers its agents no Glob (capture run
 *  48059149840: Agent, Bash, Edit, Read, Skill, ToolSearch, Write and a
 *  placeholder). Null: neither is offered. */
function probeCall(body, ctx) {
  const read = toolOf(body, ['Read']);
  if (read && ctx && ctx.readFile) {
    const props = propsOf(read);
    return { tool: 'Read', input: { [['file_path', 'path'].find((k) => k in props) || 'file_path']: ctx.readFile } };
  }
  return toolOf(body, ['Bash']) ? { tool: 'Bash', input: { command: PROBE_COMMAND } } : null;
}

/** The Agent call of the main turn: in the background where the schema has
 *  that switch, at the agents' effort and model where it takes them (`plain`:
 *  without them). */
function agentCall(tool, plain) {
  const props = propsOf(tool);
  const described = typeof tool.description === 'string' && tool.description.includes(AGENT_NAME);
  const input = { description: 'capture agent', prompt: `${MARKERS.sub} run one tool, then report`, subagent_type: described ? AGENT_NAME : 'general-purpose' };
  if ('run_in_background' in props) input.run_in_background = true;
  if (!plain) {
    const effort = 'effort' in props ? enumPick(props.effort, AGENT_EFFORT) : null;
    const model = 'model' in props ? enumPick(props.model, AGENT_MODEL) : null;
    if (effort) input.effort = effort;
    if (model) input.model = model;
  }
  return { tool: tool.name, input };
}

/** What the stand-in answers a turn: { text } or { tool, input }, with
 *  slowMs for text streamed slowly. Null: "ok". ctx.readFile: the file the
 *  agents read. */
function replyFor(body, s, ctx = {}) {
  if (!s) return null;
  if (s.kind === 'f15') return s.step === 0 ? { text: REPLY_F15 } : null;
  if (s.kind === 'main') {
    const tool = toolOf(body, ['Agent', 'Task']);
    // The CLI refused the call with the agents' effort and model: once more without them.
    if (s.step === 1 && tool && toolErrorOf(body)) return agentCall(tool, true);
    if (s.step > 0) return { text: 'B32 main turn done.' };
    return tool ? agentCall(tool, false) : { text: 'B32 no agent tool was offered.' };
  }
  if (s.kind === 'sub' || s.kind === 'wfAgent') {
    const probe = s.step === 0 ? probeCall(body, ctx) : null;
    if (probe) return probe;
    if (s.step > 1) return null;
    return s.kind === 'sub' ? { text: 'B32 agent done.', slowMs: SUB_MS } : { text: 'done', slowMs: WF_MS };
  }
  if (s.kind === 'workflow') {
    if (s.step > 0) return { text: 'B32 workflow turn done.' };
    const tool = toolOf(body, ['Workflow']);
    return tool ? { tool: tool.name, input: workflowInput(tool) } : { text: 'B32 no workflow tool was offered.' };
  }
  return null;
}

/** The effort a request asked the model for, where the CLI puts it. */
const effortOf = (body) => (isObj(body.output_config) && typeof body.output_config.effort === 'string' ? body.output_config.effort : typeof body.effort === 'string' ? body.effort : null);

function sse(res, event, data) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }

/** The Messages API's answer: a stream (text, slow text or a tool call), or one message. */
function anthropic(res, body, id, reply, emit, kind) {
  const model = typeof body.model === 'string' ? body.model : 'b32-capture';
  const usage = { input_tokens: 10, output_tokens: 5 };
  if (body.stream !== true) {
    const content = reply && reply.tool ? [{ type: 'tool_use', id: `toolu_b32_${id}`, name: reply.tool, input: reply.input }] : [{ type: 'text', text: reply ? reply.text : 'ok' }];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: `msg_b32_${id}`, type: 'message', role: 'assistant', model, content, stop_reason: reply && reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null, usage }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  sse(res, 'message_start', { type: 'message_start', message: { id: `msg_b32_${id}`, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  const finish = (stop) => {
    sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } });
    sse(res, 'message_stop', { type: 'message_stop' });
    res.end();
  };
  if (reply && reply.tool) {
    sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_b32_${id}`, name: reply.tool, input: {} } });
    sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(reply.input) } });
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
    finish('tool_use');
    return;
  }
  sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  const text = reply ? reply.text : 'ok';
  if (!reply || !reply.slowMs) {
    sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
    finish('end_turn');
    return;
  }
  // Slow: a ping every 5 s, a word every 15 s, the text at slowMs.
  const start = Date.now();
  let n = 0;
  emit({ event: 'slow-start', id, kind });
  const timer = setInterval(() => {
    n += 1;
    if (Date.now() - start >= reply.slowMs) {
      clearInterval(timer);
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
      finish('end_turn');
      emit({ event: 'slow-done', id, kind });
      return;
    }
    if (n % 3 === 0) sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `tick ${n / 3}. ` } });
    else sse(res, 'ping', { type: 'ping' });
  }, 5000);
  res.on('close', () => { if (Date.now() - start < reply.slowMs) { clearInterval(timer); emit({ event: 'slow-closed', id, kind }); } });
}

/** The Responses API's stream: one assistant message of text (P19's shape). */
function responses(res, body, id, reply) {
  const model = typeof body.model === 'string' ? body.model : 'b32-capture';
  const full = reply && reply.text ? reply.text : 'ok';
  const rid = `resp_b32_${id}`;
  const mid = `msg_b32_${id}`;
  const created = Math.floor(Date.now() / 1000);
  const item = (status, text) => ({ id: mid, type: 'message', status, role: 'assistant', content: text === null ? [] : [{ type: 'output_text', text, annotations: [] }] });
  const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 };
  let seq = 0;
  const ev = (type, data) => sse(res, type, { type, sequence_number: seq++, ...data });
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  ev('response.created', { response: { id: rid, object: 'response', created_at: created, status: 'in_progress', model, output: [] } });
  ev('response.in_progress', { response: { id: rid, object: 'response', created_at: created, status: 'in_progress', model, output: [] } });
  ev('response.output_item.added', { output_index: 0, item: item('in_progress', null) });
  ev('response.content_part.added', { item_id: mid, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
  for (const line of full.split(/(?<=\n)/)) ev('response.output_text.delta', { item_id: mid, output_index: 0, content_index: 0, delta: line });
  ev('response.output_text.done', { item_id: mid, output_index: 0, content_index: 0, text: full });
  ev('response.content_part.done', { item_id: mid, output_index: 0, content_index: 0, part: { type: 'output_text', text: full, annotations: [] } });
  ev('response.output_item.done', { output_index: 0, item: item('completed', full) });
  ev('response.completed', { response: { id: rid, object: 'response', created_at: created, status: 'completed', model, output: [item('completed', full)], usage } });
  res.end();
}

/** The model stand-in on the loopback. ctx is read at each request (the run
 *  sets ctx.readFile before the F13 recording: replyFor). */
function createStandIn(onEvent, ctx = {}) {
  let n = 0;
  const schemasSeen = new Set();
  const keysSeen = new Set();
  const emit = (o) => onEvent({ t: Date.now(), ...o });
  const server = http.createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= 32 * 1024 * 1024) chunks.push(c); });
    req.on('end', () => {
      const id = ++n;
      const p = (req.url || '').split('?')[0];
      let body = {};
      try { body = size > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { body = {}; }
      const tools = toolNames(body);
      const s = tools.length > 0 ? stepOf(body) : null;
      for (const name of ['Agent', 'Task', 'Workflow']) {
        const t = toolOf(body, [name]);
        if (t && !schemasSeen.has(name)) {
          schemasSeen.add(name);
          const props = propsOf(t);
          const values = Object.fromEntries(['model', 'effort'].filter((k) => k in props).map((k) => [k, enumOf(props[k]) || `no list (${isObj(props[k]) && typeof props[k].type === 'string' ? props[k].type : '?'})`]));
          emit({ event: 'tool-schema', name, properties: Object.keys(props), required: isObj(t.input_schema) && Array.isArray(t.input_schema.required) ? t.input_schema.required : [], namesAgent: typeof t.description === 'string' && t.description.includes(AGENT_NAME), values });
        }
      }
      if (req.method === 'POST' && p === '/v1/messages/count_tokens') {
        emit({ event: 'request', id, path: p });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ input_tokens: 1 }));
        return;
      }
      if (req.method === 'POST' && (p === '/v1/messages' || p === '/v1/responses')) {
        const reply = replyFor(body, s, ctx);
        const kind = s ? s.kind : null;
        const toolError = s ? toolErrorOf(body) : null;
        const asked = reply && reply.tool && (reply.input.effort || reply.input.model) ? { asked: { effort: reply.input.effort || null, model: reply.input.model || null } } : {};
        const keys = kind && !keysSeen.has(kind) ? (keysSeen.add(kind), { bodyKeys: Object.keys(body) }) : {};
        emit({ event: 'request', id, path: p, model: typeof body.model === 'string' ? body.model : null, effort: effortOf(body), stream: body.stream === true, tools: tools.length, kind, step: s ? s.step : null, reply: reply ? (reply.tool ? `tool ${reply.tool}` : reply.slowMs ? 'slow text' : 'text') : 'ok', ...(reply && reply.tool ? { input: Object.keys(reply.input) } : {}), ...asked, ...(toolError ? { toolError } : {}), ...(s && s.step === 0 ? { toolNames: tools } : {}), ...keys });
        if (p === '/v1/messages') anthropic(res, body, id, reply, emit, s ? s.kind : null);
        else responses(res, body, id, reply);
        if (!(reply && reply.slowMs)) emit({ event: 'reply-done', id, kind: s ? s.kind : null, step: s ? s.step : null, reply: reply ? (reply.tool ? 'tool' : 'text') : 'ok' });
        return;
      }
      emit({ event: 'request', id, method: req.method, path: p, reply: 'not-found' });
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'b32 capture: nothing here' } }));
    });
  });
  return {
    listen: (port) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(port || 0, '127.0.0.1', () => resolve(server.address().port)); }),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

// ------------------------------------------------------------ recording ---

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The screen as rows of text, the view's own rows (the CLI's screen). */
function screenOf(term) {
  const buf = term.buffer.active;
  const rows = [];
  for (let y = buf.viewportY; y < buf.viewportY + term.rows; y++) {
    const line = buf.getLine(y);
    rows.push(line ? line.translateToString(true) : '');
  }
  return rows.join('\n');
}

/**
 * Runs one program on a terminal of its own and records it: o = { fact,
 * name, label, file, args, env, cwd, cols, rows, steps, out, spec }. Each
 * step: until (a screen and its rules), wait (a check, with rules), keys,
 * sleep, settle (no output for quietMs), mark. A step that runs out of time
 * ends the run (reached false, why), unless it is `soft`.
 */
async function record(o) {
  const pty = require('node-pty');
  const { Terminal } = require('@xterm/headless');
  const rec = { format: FORMAT, fact: o.fact, name: o.name, program: o.label, cols: o.cols, rows: o.rows, t0: Date.now(), reached: true, why: null, chunks: [], events: [], scrubbed: {} };
  const now = () => Date.now() - rec.t0;
  const term = new Terminal({ cols: o.cols, rows: o.rows, scrollback: 10000, allowProposedApi: true });
  const flush = () => new Promise((r) => term.write('', r));
  let lastAt = Date.now();
  let exit = null;
  const p = pty.spawn(o.file, o.args, { name: 'xterm-256color', cols: o.cols, rows: o.rows, cwd: o.cwd, env: o.env });
  p.onData((d) => { rec.chunks.push({ t: now(), d }); lastAt = Date.now(); term.write(d); });
  term.onData((d) => { rec.events.push({ t: now(), ev: 'answer', hex: Buffer.from(d, 'utf8').toString('hex') }); try { p.write(d); } catch { /* ended */ } });
  p.onExit((e) => { exit = e; rec.events.push({ t: now(), ev: 'exit', code: e.exitCode, signal: e.signal || null }); });
  const type = async (keys) => {
    for (const [i, k] of [].concat(keys).entries()) {
      if (i > 0) await sleep(250);
      rec.events.push({ t: now(), ev: 'keys', keys: k });
      if (!exit) p.write(k);
    }
  };
  const fired = new Map();
  const rules = async (list, text) => {
    for (const r of list || []) {
      if (!r.screen.test(text) || Date.now() - (fired.get(r) || 0) < 1500) continue;
      fired.set(r, Date.now());
      rec.events.push({ t: now(), ev: 'rule', label: r.label });
      await type(typeof r.keys === 'function' ? r.keys(text) : r.keys);
      return true;
    }
    return false;
  };
  const fail = async (why) => { await flush(); rec.reached = false; rec.why = why; rec.events.push({ t: now(), ev: 'timeout', label: why, screen: screenOf(term) }); };
  try {
    for (const s of o.steps) {
      if (exit && s.do !== 'mark') { await fail(`the program ended before: ${s.label || s.do}`); break; }
      if (s.do === 'keys') { await type(s.keys); if (s.afterMs) await sleep(s.afterMs); continue; }
      if (s.do === 'sleep') { await sleep(s.ms); continue; }
      if (s.do === 'mark') { await flush(); rec.events.push({ t: now(), ev: 'mark', label: s.label, screen: screenOf(term) }); continue; }
      if (s.do === 'settle') {
        const until = Date.now() + s.timeoutMs;
        while (Date.now() < until && Date.now() - lastAt < s.quietMs) await sleep(100);
        continue;
      }
      // until / wait
      const until = Date.now() + s.timeoutMs;
      let ok = false;
      while (Date.now() < until && !exit) {
        await flush();
        const text = screenOf(term);
        if (await rules(s.rules, text)) { await sleep(500); continue; }
        const screenOk = !s.screen || (s.screen.test(text) && !(s.not && s.not.test(text)));
        if (screenOk && (!s.check || s.check())) { ok = true; break; }
        await sleep(250);
      }
      if (!ok) {
        if (s.soft) { rec.events.push({ t: now(), ev: 'soft-timeout', label: s.label }); continue; }
        await fail(`timed out waiting for ${s.label}`);
        break;
      }
    }
  } finally {
    if (!exit) {
      await type(['\u0003', '\u0003']);
      const until = Date.now() + 8000;
      while (!exit && Date.now() < until) await sleep(100);
      if (!exit) { rec.events.push({ t: now(), ev: 'kill' }); try { p.kill(); } catch { /* gone */ } await sleep(500); }
    }
  }
  const scrubbed = scrubChunks(rec.chunks, o.spec);
  const events = JSON.parse(scrubText(JSON.stringify(rec.events), o.spec).text);
  const out = { ...rec, chunks: scrubbed.chunks, events, scrubbed: scrubbed.found };
  fs.writeFileSync(path.join(o.out, `${o.name}.json`), `${JSON.stringify(out)}\n`);
  return out;
}

// ----------------------------------------------------------- the modes ---

// Claude Code's prompt box: a rule, the prompt mark and what follows it (its
// own mark is followed by a no-break space, capture run 48048797842), a rule.
const CLAUDE_READY = /(?:^|\n) {0,2}─{8,} *\n {0,2}[❯>](?:[ \u00a0][^\n]*)?\n {0,2}─{8,}/;
const BUSY = /esc to interrupt/;
const CLAUDE_RULES = [
  { label: 'theme picker', screen: /text style|Dark mode/, keys: '\r' },
  { label: 'API key question', screen: /use this API key/, keys: ['\u001b[A', '\r'] },
  { label: 'folder trust', screen: /trust (the files in )?this folder/, keys: '\r' },
  { label: 'press Enter', screen: /Press Enter to continue/, keys: '\r' },
  // Asked at start when the settings choose another mode (the F13 run's do;
  // capture run 48057183420): keep that mode. Enter when "No" is the row
  // marked, else the next row down; never Enter on "Yes".
  { label: 'auto mode offer', screen: /Make auto mode your default permission mode\?/, keys: (text) => (/^\s*[❯>]\s*No, keep manual mode/m.test(text) ? '\r' : '\u001b[B') },
];
const PERMISSION = { label: 'permission question', screen: /Do you want to (proceed|run|allow|make)/, keys: '\r' };
// Auto mode with no check at the gateway (capture run 48053359279: the
// stand-in is the gateway): Enter stays in auto mode and asks for each
// action, which PERMISSION then answers. The F13 run's settings choose the
// default mode, so this is only the fallback should they not be read.
const GATEWAY_CHECK = { label: 'no auto mode check at the gateway', screen: /Enter to stay in auto mode/, keys: '\r' };
const SECOND_READY = /(?:^|\n) ?›(?:[ \n]|$)/;
const SECOND_RULES = [
  // A newer model offered first (P11's finding on the test machine): Enter when
  // the existing model is the one marked, else the next option down.
  { label: 'new model offer', screen: /Use existing model/i, keys: (text) => (/^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B') },
  { label: 'folder trust', screen: /trust the contents|Do you trust|to work in this folder/, keys: '\r' },
  { label: 'press Enter', screen: /[Pp]ress [Ee]nter to continue/, keys: '\r' },
];

/** F15's steps for one CLI: its prompt, the marker, the reply drawn. */
const f15Steps = (ready, startRules) => [
  { do: 'until', label: 'the ready prompt', screen: ready, not: BUSY, timeoutMs: 90_000, rules: startRules },
  { do: 'settle', quietMs: 1500, timeoutMs: 10_000 },
  { do: 'mark', label: 'ready' },
  { do: 'keys', keys: `${MARKERS.f15} show the commands`, afterMs: 700 },
  { do: 'keys', keys: '\r' },
  { do: 'until', label: 'the reply drawn', screen: new RegExp(`${END_OF_REPLY}[\\s\\S]*${ready.source.replace(/^\(\?:\^\|\\n\)/, '')}`), not: BUSY, timeoutMs: 120_000, rules: [] },
  { do: 'settle', quietMs: 2000, timeoutMs: 15_000 },
  { do: 'mark', label: 'reply-drawn' },
];

function makeDirs(base) {
  const dirs = {};
  for (const k of ['home', 'claude', 'tmp', 'work', 'logs']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }); }
  return dirs;
}

function freshEnv(dirs, extra) {
  const env = {};
  for (const k of ['PATH', 'LANG', 'LC_ALL', 'USER', 'LOGNAME', 'SHELL']) if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, {
    HOME: dirs.home, TMPDIR: dirs.tmp, TERM: 'xterm-256color', COLORTERM: 'truecolor',
    XDG_CONFIG_HOME: path.join(dirs.home, '.config'), XDG_CACHE_HOME: path.join(dirs.home, '.cache'), XDG_DATA_HOME: path.join(dirs.home, '.local', 'share'), XDG_STATE_HOME: path.join(dirs.home, '.local', 'state'),
  });
  if (!env.LANG && !env.LC_ALL) env.LANG = 'C.UTF-8';
  return Object.assign(env, extra || {});
}

/** A hook or status line command: the time in ms, a space, then its input, one line per call. */
function stampScript(file, say) {
  fs.writeFileSync(file, ['#!/bin/sh', 'p=$(cat)', 't=$(date +%s%3N)', 'printf \'%s %s\\n\' "$t" "$p" >> "$1"', ...(say ? [`echo ${say}`] : []), 'exit 0', ''].join('\n'), { mode: 0o755 });
}

/** The F13 run's settings: the hooks, the status line, the tools the turns
 *  call allowed (the workflow, and the agents' own call: probeCall), and the
 *  default permission mode. Auto mode (the CLI's default in 2.1.332) asks the
 *  gateway to check each action; the stand-in has no such check, so the CLI
 *  stopped the main turn to ask (capture run 48053359279) and no agent
 *  started. */
function claudeSettingsOf(hooks, statusCommand) {
  return { hooks, statusLine: { type: 'command', command: statusCommand }, permissions: { allow: ['Read', `Bash(${PROBE_COMMAND})`, 'Workflow'], defaultMode: 'default' } };
}

/** Claude Code's folder: onboarding done, the made-up key approved, the
 *  working folder trusted, auto-update off; for the F13 run also every hook
 *  event the app reads and a status line, each logged with its time, the
 *  tools the turn calls allowed, one agent of the run's own, and the file the
 *  agents read (PROBE_FILE in the working folder). */
function seedClaude(dirs, version, withHooks) {
  const proj = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] };
  fs.writeFileSync(path.join(dirs.claude, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: version, theme: 'dark', numStartups: 1, autoUpdates: false,
    hasAcknowledgedCostThreshold: true, customApiKeyResponses: { approved: [FAKE_KEY.slice(-20)], rejected: [] }, projects: { [dirs.work]: proj },
  }, null, 2));
  if (!withHooks) return;
  const hook = path.join(dirs.logs, 'hook.sh');
  const status = path.join(dirs.logs, 'status.sh');
  stampScript(hook, null);
  stampScript(status, 'b32-status');
  const cmd = (script, log) => `sh ${script} ${log}`;
  const one = { type: 'command', command: cmd(hook, path.join(dirs.logs, 'hooks.log')) };
  const events = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Notification', 'Stop', 'StopFailure'];
  const hooks = Object.fromEntries(events.map((e) => [e, [/ToolUse$/.test(e) ? { matcher: '*', hooks: [one] } : { hooks: [one] }]]));
  fs.writeFileSync(path.join(dirs.claude, 'settings.json'), JSON.stringify(claudeSettingsOf(hooks, cmd(status, path.join(dirs.logs, 'status.log'))), null, 2));
  fs.mkdirSync(path.join(dirs.claude, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(dirs.claude, 'agents', `${AGENT_NAME}.md`), ['---', `name: ${AGENT_NAME}`, 'description: The capture run\'s agent', 'model: sonnet', 'effort: low', '---', 'Do the task you are given.', ''].join('\n'));
  fs.writeFileSync(path.join(dirs.work, PROBE_FILE), 'b32 capture: the file the agents read\n');
}

function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set (see the header of scripts/ci/b32-capture.cjs)`);
  return v;
}

/** Copies a stamped log into out, each line scrubbed. */
function keepLog(from, to, spec) {
  if (!fs.existsSync(from)) return 0;
  const lines = fs.readFileSync(from, 'utf8').split('\n').filter((l) => l.trim() !== '');
  fs.writeFileSync(to, lines.map((l) => scrubText(l, spec).text).join('\n') + (lines.length ? '\n' : ''));
  return lines.length;
}

async function runClaude(out) {
  const cli = need('B32_CAPTURE_CLI');
  const spec = scrubSpec();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b32-capture-'));
  const events = [];
  const ctx = { readFile: null };
  const standIn = createStandIn((e) => events.push(e), ctx);
  const port = await standIn.listen(0);
  const summary = { mode: 'claude', runs: [] };
  try {
    const version = (cp.execFileSync(cli, ['--version'], { env: freshEnv(makeDirs(path.join(base, 'v'))), encoding: 'utf8', timeout: 60_000 }).match(/\d+\.\d+\.\d+/) || [''])[0];
    summary.version = version;
    const envFor = (dirs) => freshEnv(dirs, {
      CLAUDE_CONFIG_DIR: dirs.claude, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: FAKE_KEY,
      DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    });
    // F15: one start per width.
    for (const cols of [80, 120]) {
      const dirs = makeDirs(path.join(base, `f15-${cols}`));
      seedClaude(dirs, version, false);
      const r = await record({ fact: 'F15', name: `f15-claude-${cols}`, label: 'Claude Code', file: cli, args: [], env: envFor(dirs), cwd: dirs.work, cols, rows: 40, steps: f15Steps(CLAUDE_READY, CLAUDE_RULES), out, spec });
      summary.runs.push({ name: r.name, reached: r.reached, why: r.why });
    }
    // F13 and F14: a background agent, then a workflow, the main turn idle while each runs.
    const dirs = makeDirs(path.join(base, 'f13'));
    seedClaude(dirs, version, true);
    ctx.readFile = path.join(dirs.work, PROBE_FILE);
    const seen = (pred) => () => events.some(pred);
    let mainEndedAt = 0;
    let wfEndedAt = 0;
    const steps = [
      { do: 'until', label: 'the ready prompt', screen: CLAUDE_READY, not: BUSY, timeoutMs: 90_000, rules: CLAUDE_RULES },
      { do: 'settle', quietMs: 1500, timeoutMs: 10_000 },
      { do: 'mark', label: 'ready' },
      { do: 'keys', keys: `${MARKERS.main} start one background agent`, afterMs: 700 },
      { do: 'keys', keys: '\r' },
      // The main turn ends at the stand-in's first text to it (its Agent call made again without the effort and model, should the CLI refuse them, is a step before it).
      { do: 'wait', label: 'the main turn\'s end at the model', check: seen((e) => e.event === 'reply-done' && e.kind === 'main' && e.reply === 'text'), timeoutMs: SUB_MS + 120_000, rules: [GATEWAY_CHECK, PERMISSION] },
      { do: 'until', label: 'the prompt after the main turn', screen: CLAUDE_READY, not: BUSY, timeoutMs: 60_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'mark', label: 'main-turn-ended' },
      { do: 'wait', label: 'the background agent\'s end (or no agent within 45 s)', check: () => { if (!mainEndedAt) mainEndedAt = Date.now(); return events.some((e) => e.event === 'slow-done' && e.kind === 'sub') || (!events.some((e) => e.event === 'request' && e.kind === 'sub') && Date.now() - mainEndedAt > 45_000); }, timeoutMs: SUB_MS + 90_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'mark', label: 'agent-done' },
      { do: 'sleep', ms: 15_000 },
      { do: 'mark', label: 'after-agent' },
      { do: 'until', label: 'the prompt before the workflow', screen: CLAUDE_READY, not: BUSY, timeoutMs: 60_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'keys', keys: `${MARKERS.workflow} start one workflow`, afterMs: 700 },
      { do: 'keys', keys: '\r' },
      { do: 'wait', label: 'the workflow turn\'s end at the model', check: seen((e) => e.event === 'reply-done' && e.kind === 'workflow' && (e.step >= 1 || e.reply === 'text')), timeoutMs: WF_MS + 120_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'until', label: 'the prompt after the workflow turn', screen: CLAUDE_READY, not: BUSY, timeoutMs: 60_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'mark', label: 'workflow-main-ended' },
      { do: 'wait', label: 'the workflow agent\'s end (or no agent within 45 s)', check: () => { if (!wfEndedAt) wfEndedAt = Date.now(); return events.some((e) => e.event === 'slow-done' && e.kind === 'wfAgent') || (!events.some((e) => e.event === 'request' && e.kind === 'wfAgent') && Date.now() - wfEndedAt > 45_000); }, timeoutMs: WF_MS + 90_000, rules: [GATEWAY_CHECK, PERMISSION], soft: true },
      { do: 'mark', label: 'workflow-done' },
      { do: 'sleep', ms: 10_000 },
      { do: 'mark', label: 'end' },
    ];
    const r = await record({ fact: 'F13', name: 'f13-claude-120', label: 'Claude Code', file: cli, args: ['--model', 'opus', '--effort', 'high'], env: envFor(dirs), cwd: dirs.work, cols: 120, rows: 40, steps, out, spec });
    summary.runs.push({ name: r.name, reached: r.reached, why: r.why });
    summary.hookLines = keepLog(path.join(dirs.logs, 'hooks.log'), path.join(out, 'f13-hooks.log'), spec);
    summary.statusLines = keepLog(path.join(dirs.logs, 'status.log'), path.join(out, 'f13-status.log'), spec);
    // Lane L18b (planning #568): the session's name, LONG_NAME, longer than
    // the row, at 80 and 120 columns, set as a user sets it: at the start
    // with --name (Claude Code's own option, "Set a display name for this
    // session (shown in the prompt box, /resume picker, and terminal
    // title)"), and in the session with /rename. Each: the empty prompt
    // under the named border, then text typed and not sent.
    summary.border = [];
    summary.lines = [];
    const typedAndRead = [
      { do: 'settle', quietMs: 1500, timeoutMs: 10_000 },
      { do: 'mark', label: 'ready-empty' },
      { do: 'keys', keys: BORDER_TYPED, afterMs: 700 },
      { do: 'settle', quietMs: 1500, timeoutMs: 10_000 },
      { do: 'mark', label: 'ready-typed' },
    ];
    const namedSteps = [{ do: 'until', label: 'the ready prompt under the named border', screen: CLAUDE_READY_ANY_TOP, not: BUSY, timeoutMs: 90_000, rules: CLAUDE_RULES }, ...typedAndRead];
    const ways = [
      { how: 'name', args: ['--name', LONG_NAME], steps: namedSteps },
      { how: 'rename', args: [], steps: [
        { do: 'until', label: 'the ready prompt', screen: CLAUDE_READY, not: BUSY, timeoutMs: 90_000, rules: CLAUDE_RULES },
        { do: 'settle', quietMs: 1500, timeoutMs: 10_000 },
        { do: 'mark', label: 'before-rename' },
        // Typed in pieces, as keys come, never as one paste.
        { do: 'keys', keys: `/rename ${LONG_NAME}`.match(/.{1,20}/g), afterMs: 1000 },
        { do: 'keys', keys: '\r' },
        { do: 'until', label: 'the name in the border', screen: CLAUDE_READY_NAMED, not: BUSY, timeoutMs: 30_000, rules: [], soft: true },
        ...typedAndRead,
      ] },
    ];
    const borderRuns = [];
    for (const w of ways) for (const cols of [80, 120]) borderRuns.push({ run: `border-${w.how}-claude-${cols}`, dir: `border-${w.how}-${cols}`, cols, args: w.args, steps: w.steps, name: LONG_NAME });
    // Lane L18b, its review: a name of `cols - k` characters for each k of
    // FIT_SHORTFALLS, set with --name, read as above.
    for (const cols of [80, 120]) {
      for (const k of FIT_SHORTFALLS) {
        const name = fitName(cols - k);
        borderRuns.push({ run: `border-fit-${name.length}-claude-${cols}`, dir: `border-fit-${name.length}-${cols}`, cols, args: ['--name', name], steps: namedSteps, name });
      }
    }
    for (const b of borderRuns) {
      const bdirs = makeDirs(path.join(base, b.dir));
      seedClaude(bdirs, version, false);
      const r = await record({ fact: 'L18b', name: b.run, label: 'Claude Code', file: cli, args: b.args, env: envFor(bdirs), cwd: bdirs.work, cols: b.cols, rows: 40, steps: b.steps, out, spec });
      summary.runs.push({ name: r.name, reached: r.reached, why: r.why });
      const titles = titlesOf(r.chunks.map((c) => Buffer.from(c.hex, 'hex').toString('utf8')).join(''));
      for (const e of r.events.filter((x) => x.ev === 'mark' && x.screen !== undefined)) {
        const reading = borderReading(e.screen, b.name);
        summary.border.push({ name: r.name, cols: b.cols, nameLength: b.name.length, mark: e.label, reading });
        summary.lines.push(borderLine(r, e.label, reading, b.name));
      }
      const last = titles[titles.length - 1];
      summary.lines.push(`border ${r.name}: ${titles.length} window title(s) set; the last ${last === undefined ? 'none' : `${JSON.stringify(last)} (${last.length} characters)`}`);
    }
  } finally {
    await standIn.close();
    fs.writeFileSync(path.join(out, 'stand-in-claude.jsonl'), events.map((e) => scrubText(JSON.stringify(e), spec).text).join('\n') + '\n');
    fs.writeFileSync(path.join(out, 'capture-claude.json'), `${JSON.stringify(summary, null, 2)}\n`);
    fs.rmSync(base, { recursive: true, force: true });
  }
  return summary;
}

async function runSecond(out) {
  const cli = need('B32_CAPTURE_CLI');
  const port = Number(need('B32_CAPTURE_PORT'));
  const work = need('B32_CAPTURE_WORK');
  const childEnv = JSON.parse(need('B32_CAPTURE_CHILD_ENV'));
  const args = JSON.parse(process.env.B32_CAPTURE_ARGS || '[]');
  if (!isObj(childEnv) || !Array.isArray(args)) throw new Error('B32_CAPTURE_CHILD_ENV is a JSON object and B32_CAPTURE_ARGS a JSON array');
  const spec = scrubSpec();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b32-capture-'));
  const events = [];
  const standIn = createStandIn((e) => events.push(e));
  await standIn.listen(port);
  const summary = { mode: 'second', runs: [] };
  try {
    for (const cols of [80, 120]) {
      const dirs = makeDirs(path.join(base, `f15-${cols}`));
      const r = await record({ fact: 'F15', name: `f15-openai-${cols}`, label: 'the OpenAI CLI', file: cli, args, env: freshEnv(dirs, childEnv), cwd: work, cols, rows: 40, steps: f15Steps(SECOND_READY, SECOND_RULES), out, spec });
      summary.runs.push({ name: r.name, reached: r.reached, why: r.why });
    }
  } finally {
    await standIn.close();
    fs.writeFileSync(path.join(out, 'stand-in-openai.jsonl'), events.map((e) => scrubText(JSON.stringify(e), spec).text).join('\n') + '\n');
    fs.writeFileSync(path.join(out, 'capture-openai.json'), `${JSON.stringify(summary, null, 2)}\n`);
    fs.rmSync(base, { recursive: true, force: true });
  }
  return summary;
}

/** A vitest part's verdict from its json report: at least one test passed,
 *  none failed, none was retried. A test skipped is allowed: the facts of a
 *  part this job did not record are skipped by name (runIf), never passed. */
function partVerdict(report) {
  const r = isObj(report) ? report : {};
  const passed = Number(r.numPassedTests || 0);
  const failed = Number(r.numFailedTests || 0);
  const skipped = Number(r.numPendingTests || 0) + Number(r.numTodoTests || 0);
  const files = Array.isArray(r.testResults) ? r.testResults : [];
  const retried = files.flatMap((f) => (isObj(f) && Array.isArray(f.assertionResults) ? f.assertionResults : [])).filter((a) => isObj(a) && Number(a.retryCount || 0) > 0).length;
  if (passed + failed + skipped === 0) return { ok: false, why: 'no test ran' };
  if (retried > 0) return { ok: false, why: `${retried} test(s) were retried` };
  if (failed > 0) return { ok: false, why: `${failed} test(s) failed, ${passed} passed` };
  if (passed === 0) return { ok: false, why: `no test passed (${skipped} skipped)` };
  return { ok: true, why: `${passed} passed${skipped ? `, ${skipped} skipped` : ''}` };
}

/** The arguments a vitest part runs with: retries off, a json report of its own. */
const partArgs = (args, report) => [...args, '--retry=0', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`];

/** The facts part's own config: no push or pull request run loads the file. */
const FACTS_CONFIG = 'scripts/ci/b32-capture-facts.vitest.config.ts';

/** Runs one vitest part from the repository's root and judges its report. */
function vitestPart(name, args, env, out) {
  const root = path.resolve(__dirname, '..', '..');
  const report = path.join(out, `vitest-b32-${name}.json`);
  const r = cp.spawnSync(process.execPath, [path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...partArgs(args, report)], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  let v;
  try { v = partVerdict(JSON.parse(fs.readFileSync(report, 'utf8'))); } catch (err) { v = { ok: false, why: `its report cannot be read (${err.message})` }; }
  const ok = v.ok && r.status === 0;
  process.stdout.write(`b32 capture: ${name}: ${v.why}; vitest exited ${r.status === null ? `on ${r.signal}` : r.status}${ok ? '' : ' (FAILED)'}\n`);
  return ok;
}

async function main(argv) {
  const [mode, out] = argv;
  if (!['claude', 'second'].includes(mode) || !out) {
    process.stderr.write('usage: node scripts/ci/b32-capture.cjs <claude|second> <out folder>\n');
    return 2;
  }
  fs.mkdirSync(out, { recursive: true });
  let ok = true;
  try {
    const summary = mode === 'claude' ? await runClaude(out) : await runSecond(out);
    for (const r of summary.runs) process.stdout.write(`b32 capture: ${r.name}: ${r.reached ? 'reached every step' : `stopped: ${r.why}`}\n`);
    for (const l of summary.lines || []) process.stdout.write(`b32 capture: ${l}\n`);
  } catch (err) {
    ok = false;
    process.stdout.write(`b32 capture: the recording failed (FAILED): ${err && err.stack || err}\n`);
  }
  const signIn = mode === 'claude' && process.env.B32_CAPTURE_SIGN_IN === '1';
  if (signIn) ok = vitestPart('sign-in', ['--config', 'scripts/ci/b32-capture.vitest.config.ts'], { B32_CAPTURE_OUT: out, B32_CAPTURE_CLAUDE: need('B32_CAPTURE_CLI') }, out) && ok;
  const expect = mode === 'claude' ? (signIn ? 'claude,sign-in' : 'claude') : 'openai';
  ok = vitestPart('facts', ['--config', FACTS_CONFIG], { B32_CAPTURE_DIR: out, B32_CAPTURE_EXPECT: expect }, out) && ok;
  return ok ? 0 : 1;
}

module.exports = { FORMAT, MARKERS, F15, REPLY_F15, END_OF_REPLY, WORKFLOW_SCRIPT, SUB_MS, WF_MS, AGENT_EFFORT, AGENT_MODEL, PROBE_COMMAND, PROBE_FILE, LONG_NAME, FIT_SHORTFALLS, fitName, BORDER_TYPED, scrubSpec, scrubText, scrubChunks, stepOf, replyFor, workflowInput, enumPick, toolErrorOf, probeCall, effortOf, createStandIn, partVerdict, partArgs, CLAUDE_READY, CLAUDE_READY_ANY_TOP, CLAUDE_READY_NAMED, SECOND_READY, CLAUDE_RULES, GATEWAY_CHECK, PERMISSION, claudeSettingsOf, borderReading, titlesOf };

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { process.stderr.write(`${err && err.stack || err}\n`); process.exit(1); });
}
