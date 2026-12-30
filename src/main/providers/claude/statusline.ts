/**
 * Claude statusline deployment (lifted from statusline-watcher.ts in P0.7)
 *
 * - Stages the Node.js statusline bridge script at
 *   <resourcesDir>/scripts/claude-multi-statusline.js.
 * - Delivery is PER-SESSION only (U2): the statusLine stanza is injected into
 *   the per-session settings clone (per-session-settings.ts), never the global
 *   ~/.claude/settings.json. healGlobalStatusline below strips the legacy
 *   global stanza + planted ~/.claude script that pre-U2 installs wrote.
 * - Bundled script POSTs its payload to the conductor MCP server's /status
 *   endpoint (same channel as the SSH remote shims; per-session status file
 *   is the fallback) and fetches rate limits via the SHARED gather snippet
 *   (statusline-gather.ts) at runtime.
 *
 * All behaviour here is Claude-specific: settings.json layout, OAuth token path,
 * statusLine command stanza. Codex has no equivalent statusline shim.
 */
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

import { SHIM_GATHER_JS, SHIM_STATUS_URL_JS } from './statusline-gather'
import { buildStatuslineSetting } from './statusline-command'
import { deployScriptFile, deployScriptBytes } from '../../script-deploy'
import { checkDeployedScript, scriptFolderPassed } from '../../script-folders'
import { logWarn } from '../../debug-logger'
import { issueMcpSessionToken } from '../../conductor-mcp-server'

/** The status line script's name in `<resourcesDir>/scripts/`. */
const STATUSLINE_SCRIPT = 'claude-multi-statusline.js'

/**
 * The URL the local statusline bridge POSTs its payload to: the conductor MCP
 * server's /status endpoint on this computer, with the session's own token.
 * Empty when the server is not bound (`mcpPort` not above 0) or the MCP is off
 * (`includeConductorMcp` false): the bridge then falls back to the per-session
 * status file. Charset-asserted because the value is written into a file the
 * bridge reads; every component is already charset-safe (hex sid via
 * encodeURIComponent, hex HMAC token, numeric port), so the guard is a
 * fail-closed backstop, not an expected path.
 */
export function statusPostUrl(sessionId: string, mcpPort: number, includeConductorMcp: boolean): string {
  if (!(mcpPort > 0) || !includeConductorMcp) return ''
  const url = `http://127.0.0.1:${mcpPort}/status?cccSessionId=${encodeURIComponent(sessionId)}&token=${issueMcpSessionToken(sessionId, 'claude')}`
  if (!/^[A-Za-z0-9:/?=&._%-]+$/.test(url)) {
    throw new Error('statusPostUrl: generated URL fails the charset guard')
  }
  return url
}

/**
 * Deploy the statusline script that Claude Code will invoke.
 * The script reads JSON from stdin and writes to a per-session status file.
 *
 * @param resourcesDir Resources directory used for the SSH-mounted copy and
 *   the per-session status files. The bundled script derives its own status
 *   dir from `path.dirname(process.argv[1])/../status` so it works on any
 *   mount path (local resources dir, SSH remote mount, etc.).
 */
export async function deployClaudeStatuslineScript(resourcesDir: string): Promise<void> {
  const statusDir = path.join(resourcesDir, 'status')
  // Ensure directories exist
  if (!fs.existsSync(statusDir)) {
    fs.mkdirSync(statusDir, { recursive: true })
  }

  const claudeDir = path.join(os.homedir(), '.claude')
  if (!fs.existsSync(claudeDir)) {
    fs.mkdirSync(claudeDir, { recursive: true })
  }

  // Write the Node.js statusline script.
  //
  // Harmonised with the remote status line (deleted in 2.1.3-beta.40) in the local-unification
  // slice: the status object is built the same way (stdin rate_limits first),
  // the account/usage gather is the SHARED snippet (statusline-gather.ts), and
  // delivery is POST-FIRST to the conductor MCP server's /status endpoint
  // (argv[2] = session id, argv[3] = URL — the same argv convention as both
  // remote shims; env fallbacks CLAUDE_MULTI_SESSION_ID / CCC_STATUS_URL).
  // The per-session status FILE is now the fallback, kept for sessions whose
  // settings predate the URL bake-in and for an MCP server that failed to bind.
  const scriptContent = `#!/usr/bin/env node
// Statusline bridge script
// Reads JSON from stdin (sent by Claude Code), enriches it with account +
// usage (shared gather), then POSTs it to the Conductor's /status endpoint;
// falls back to writing the per-session status file the app's watcher tails.
const fs = require('fs');
const path = require('path');
const os = require('os');

// Derive status dir from script location: scripts/xxx.js → ../status/
// Works on any mount path (local resources dir, SSH remote mount, etc.)
const statusDir = path.join(path.dirname(process.argv[1]), '..', 'status');

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input);
    const sid = process.argv[2] || process.env.CLAUDE_MULTI_SESSION_ID || (data && data.session_id) || 'unknown';
    const cw = data.context_window || {};
    const u = cw.current_usage || {};
    const it = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    const cost = data.cost || {};
    const m = data.model || {};
    const rl = data.rate_limits || {};
    const s = {
      sessionId: sid,
      model: m.display_name || m.id,
      modelId: m.id,
      effortLevel: data.effort && data.effort.level,
      fastMode: data.fast_mode,
      contextUsedPercent: cw.used_percentage,
      contextRemainingPercent: cw.remaining_percentage,
      contextWindowSize: cw.context_window_size,
      inputTokens: it || undefined,
      outputTokens: u.output_tokens,
      costUsd: cost.total_cost_usd,
      totalDurationMs: cost.total_duration_ms,
      linesAdded: cost.total_lines_added,
      linesRemoved: cost.total_lines_removed,
      // Logs v2 (Task 8): forward Claude Code's transcript_path so the watcher
      // fan-out can bind it (continuous, exact discovery source).
      transcriptPath: typeof data.transcript_path === 'string' ? data.transcript_path : undefined,
      // 2.1.3-beta.34 (lane NS): the session's name (--name or /rename), so a
      // /rename in the session renames the tab (sessionNamePickup.ts); its
      // first 128 characters (at most 256 UTF-16 units), inside the
      // watcher's bound on a status string, which drops a longer one whole.
      sessionName: typeof data.session_name === 'string' && data.session_name ? Array.from(data.session_name).slice(0, 128).join('') : undefined,
      timestamp: Date.now()
    };
    // stdin rate_limits win; the gather's applyUsage below only fills gaps
    // (extra_usage + per-model weekly buckets never ride stdin).
    const iso = (t) => typeof t === 'number' ? new Date(t * 1000).toISOString() : (t || '');
    if (rl.five_hour) { s.rateLimitCurrent = Math.round(Number(rl.five_hour.used_percentage) || 0); s.rateLimitCurrentResets = iso(rl.five_hour.resets_at); }
    if (rl.seven_day) { s.rateLimitWeekly = Math.round(Number(rl.seven_day.used_percentage) || 0); s.rateLimitWeeklyResets = iso(rl.seven_day.resets_at); }
    ${SHIM_GATHER_JS}
    // Fallback delivery: write the per-session status file for the app's
    // directory watcher. Suppress statusline display in the terminal either
    // way — the Conductor's own ContextBar shows all this data; a single
    // space keeps Claude's statusline area minimal.
    const deliverLegacy = function () {
      try {
        if (!fs.existsSync(statusDir)) {
          fs.mkdirSync(statusDir, { recursive: true });
        }
        fs.writeFileSync(path.join(statusDir, sid + '.json'), JSON.stringify(s));
      } catch (e1) {}
      process.stdout.write(' ');
    };
    ${SHIM_STATUS_URL_JS}
    const deliver = function () {
      if (statusUrl) {
        let done = false;
        const fin = function (good) { if (done) return; done = true; if (good) { process.stdout.write(' '); } else { deliverLegacy(); } };
        try {
          const body = JSON.stringify(s);
          const u2 = new URL(statusUrl);
          const rq = require('http').request({ hostname: u2.hostname, port: u2.port, path: u2.pathname + u2.search, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 3000 }, function (res) { res.resume(); fin(!!res.statusCode && res.statusCode < 300); });
          rq.on('timeout', function () { try { rq.destroy(); } catch (e2) {} fin(false); });
          rq.on('error', function () { fin(false); });
          rq.end(body);
        } catch (e3) { fin(false); }
      } else {
        deliverLegacy();
      }
    };
    fetchUsage(function (lim) { applyUsage(lim); deliver(); });
  } catch (e) {
    // Silently fail - don't break Claude's output
    process.stdout.write(' ');
  }
});
`

  // The statusline is delivered PER-SESSION (writeLocalSessionSettings) pointing
  // at the resources-dir copy below -- we no longer plant a script in ~/.claude
  // or write the global settings stanza. Boot-heal removes any legacy ones.

  // Deploy to resources/scripts/ for the per-session command, by the rules
  // every deployed script follows (deployScriptBytes: what is there read
  // without following a link first, written only when its bytes changed, a
  // failure logged by the file's name). A launch gives the command only while
  // the copy passes the launch check (launchStatuslineSetting).
  // Written only into a scripts folder that passed the check in this run
  // (script-folders.ts, which also makes it where it is missing).
  const resourcesScriptsDir = path.join(resourcesDir, 'scripts')
  if (!scriptFolderPassed(resourcesScriptsDir)) {
    logWarn(`[statusline] the scripts folder in the resources folder did not pass the check in this run, so ${STATUSLINE_SCRIPT} is not deployed`)
    return
  }
  try {
    deployScriptBytes(Buffer.from(scriptContent, 'utf8'), path.join(resourcesScriptsDir, STATUSLINE_SCRIPT))
  } catch { /* said by deployScriptBytes; a launch then checks what is there */ }

  // Resume-picker deploy is factored out into deployClaudeResumePickerScript
  // and called from index.ts boot chain alongside deployStatuslineScript.

  // Clean up legacy vision scripts (replaced by MCP server)
  for (const legacy of ['vision-cli.js', 'vision-prompt.txt']) {
    const legacyPath = path.join(resourcesScriptsDir, legacy)
    try { if (fs.existsSync(legacyPath)) fs.unlinkSync(legacyPath) } catch { /* ignore */ }
  }
}

/**
 * The `statusLine` value a local session's settings get (the provider's
 * statuslineSetting): buildStatuslineSetting's command, given only while the
 * deployed script is one a launch may run (script-folders.ts
 * checkDeployedScript: a plain file with one name, in a scripts folder made
 * this user's alone in this run). Otherwise undefined, said in one warning:
 * the session starts without the app's status line, and a status line of the
 * user's own, if set, stays. null exactly as buildStatuslineSetting's (a path
 * the shell would read as more than a path; the caller says that).
 */
export function launchStatuslineSetting(resourcesDir: string, sessionId?: string, statusUrlFile?: string): { type: 'command'; command: string } | null | undefined {
  const setting = buildStatuslineSetting(resourcesDir, sessionId, statusUrlFile)
  if (!setting) return setting
  const check = checkDeployedScript(path.join(resourcesDir, 'scripts', STATUSLINE_SCRIPT))
  if (check.ok) return setting
  const why = check.absent ? `${STATUSLINE_SCRIPT} is not deployed in the resources folder` : check.why
  logWarn(`[statusline] session ${sessionId ?? 'unknown'}: ${why}; this session starts without the app's status line`)
  return undefined
}

/**
 * Boot-heal: remove a GLOBAL statusLine stanza a prior CCC version wrote into
 * ~/.claude/settings.json (so plain `claude` outside CCC shows its native line
 * again) and delete the legacy planted ~/.claude/claude-multi-statusline.js.
 * Only OUR stanza is stripped -- a user's own statusLine is left untouched.
 */
export function healGlobalStatusline(claudeDir: string = path.join(os.homedir(), '.claude')): void {
  try {
    const settingsPath = path.join(claudeDir, 'settings.json')
    if (fs.existsSync(settingsPath)) {
      const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) as Record<string, unknown>
      const sl = settings.statusLine as { command?: unknown } | undefined
      if (sl && typeof sl.command === 'string' && sl.command.includes('claude-multi-statusline.js')) {
        delete settings.statusLine
        fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2))
      }
    }
  } catch { /* best-effort -- never block boot on cleanup */ }
  try {
    const legacyScript = path.join(claudeDir, 'claude-multi-statusline.js')
    if (fs.existsSync(legacyScript)) fs.unlinkSync(legacyScript)
  } catch { /* best-effort */ }
}

/**
 * Put `scripts/resume-picker.js` in `<resourcesDir>/scripts/` (deployScriptFile:
 * written only when its bytes changed).
 *
 * electron-vite bundles all src/main/**\/*.ts into a single out/main/index.js,
 * so `__dirname` at runtime is always out/main/ regardless of original source
 * location. The default `path.join(__dirname, '../../scripts/...')` hops two
 * directories up from out/main/ to the build root (sibling of out/), then into
 * scripts/ -- where electron-builder copies the script via package.json
 * `build.files`. In dev (vitest) __dirname resolves to the source file's
 * directory, so the same join lands at <repo>/src/main/scripts/ -- which is
 * empty in the source tree (the picker actually lives at <repo>/scripts/),
 * so an unredirected dev call silently no-ops via the existsSync guard.
 * Tests inject `sourceRoot` to point at a per-test temp dir instead.
 *
 * @param resourcesDir Destination resources directory.
 * @param sourceRoot   Optional override for the source-script lookup root. The
 *   default uses the __dirname-relative path described above. Tests inject a
 *   per-test temp dir to avoid races on the shared <repo>/src/main/scripts/
 *   path under vitest's parallel file runner.
 */
export async function deployClaudeResumePickerScript(resourcesDir: string, sourceRoot?: string): Promise<void> {
  const resourcesScriptsDir = path.join(resourcesDir, 'scripts')
  if (!scriptFolderPassed(resourcesScriptsDir)) {
    logWarn('[statusline] the scripts folder in the resources folder did not pass the check in this run, so resume-picker.js is not deployed')
    return
  }
  const resumePickerSrc = sourceRoot
    ? path.join(sourceRoot, 'scripts/resume-picker.js')
    : path.join(__dirname, '../../scripts/resume-picker.js')
  // F14: read and compared, written only when changed; never copyFileSync,
  // which leaves a temporary file behind for a source inside app.asar.
  deployScriptFile(resumePickerSrc, path.join(resourcesScriptsDir, 'resume-picker.js'))
}
