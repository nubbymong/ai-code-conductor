// One output pipeline: a session's terminal output is sent to the window in
// ONE place, src/main/session-output.ts (emitSessionOutput
// phase 3, beta.33 lane S1).
//
// Before it, 15 places in six files each sent on the per-session output
// channel with their own copy of the window check, the process check, the
// integrity count and the feeds, and the copies drifted apart (a tab through
// the session helper went uncounted or unfed where a local one was not). A
// send added anywhere else would start that drift again, so any is a failure.
//
// WHAT IS READ: every .ts file under src/main, as text.
//
// WHAT COUNTS AS NAMING THE CHANNEL, in code or a comment alike (a comment
// that names it in one of these forms is reworded):
//  - a template literal that builds it: `pty:data:${...}`;
//  - a string literal 'pty:data:' or "pty:data:" (joined to an id with +);
//  - a call of the shared helper, ptyDataChannel(...);
//  - the shared constant, IPC.PTY_DATA.
// Only src/main/session-output.ts may, and it sends the channel exactly once.
//
// WHAT THE PIPELINE LOADS: only the shared channel names, the held output's two
// figures, the integrity monitor and the session directory (none of the last
// three loads anything). The remote helper's modules send through it
// and must load neither Electron nor the PTY manager, so the Watchdog's feed
// (its module loads both, through the config manager) is registered by the
// PTY manager as it loads, once, and the pipeline loads no Watchdog.
//
// Reads source files only; nothing is started.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const MAIN = join(ROOT, 'src', 'main')
const THE_PIPELINE = 'src/main/session-output.ts'

/** The forms that name the per-session terminal output channel. */
const NAMES_THE_CHANNEL: ReadonlyArray<[string, RegExp]> = [
  ['a template literal that builds it', /pty:data:\$\{/],
  ['a string literal joined to an id', /['"]pty:data:['"]/],
  ['the shared helper', /\bptyDataChannel\s*\(/],
  ['the shared constant', /\bIPC\.PTY_DATA\b/],
]

/** Every place in `text` that names the channel, as `line: form`. */
function channelNamings(text: string): string[] {
  const found: string[] = []
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [form, re] of NAMES_THE_CHANNEL) if (re.test(line)) found.push(`${i + 1}: ${form}`)
  })
  return found
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(p))
    else if (e.isFile() && e.name.endsWith('.ts')) out.push(p)
  }
  return out
}

const repoPath = (abs: string): string => relative(ROOT, abs).split(sep).join('/')

describe('a session\'s terminal output is sent to the window in one place', () => {
  const files = sourceFiles(MAIN)

  it('reads the main process\'s source (the pipeline and the places that used to send are among it)', () => {
    const names = files.map(repoPath)
    expect(names.length).toBeGreaterThan(300)
    for (const f of [THE_PIPELINE, 'src/main/pty-manager.ts', 'src/main/remote-helper/index.ts', 'src/main/ipc/setup-handlers.ts', 'src/main/providers/claude/lifecycle.ts']) {
      expect(names, f).toContain(f)
    }
  })

  it('no file under src/main but the pipeline names the channel', () => {
    const offenders: string[] = []
    for (const f of files) {
      const name = repoPath(f)
      if (name === THE_PIPELINE) continue
      for (const at of channelNamings(readFileSync(f, 'utf8'))) offenders.push(`${name}:${at}`)
    }
    expect(offenders, `send a session's output through emitSessionOutput (${THE_PIPELINE}), never on the channel itself:\n${offenders.join('\n')}`).toEqual([])
  })

  // 2.1.3-beta.43 (held output): a terminal nobody sees has up to a quarter second of its output held in the pipeline, so
  // what the window orders against that output leaves through sendAfterOutput, which sends what is held first.
  it('no file sends a word the window orders against the output but through sendAfterOutput', () => {
    const ordered = /pty:exit:|ptyReplayAtHolderSizeChannel|PTY_HELD_TERMINAL_LOST|PTY_HELD_LINK|PTY_LINK_RETRY|ptyUsualPathNoteChannel|ptyPlanModeNoteChannel|SSH_FLOW_STATE/
    const offenders: string[] = []
    for (const f of files) {
      const name = repoPath(f)
      if (name === THE_PIPELINE) continue
      readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
        if (/webContents\.send\(|\bsender\.send\(/.test(line) && ordered.test(line)) offenders.push(`${name}:${i + 1}`)
      })
    }
    expect(offenders, `send these through sendAfterOutput (${THE_PIPELINE}):\n${offenders.join('\n')}`).toEqual([])
  })

  it('the pipeline sends the channel exactly once, through the shared helper', () => {
    const text = readFileSync(join(ROOT, THE_PIPELINE), 'utf8')
    expect(channelNamings(text)).toHaveLength(1)
    expect(text.match(/webContents\.send\(ptyDataChannel\(sessionId\), data\)/g)).toHaveLength(1)
  })

  it('the pipeline loads only modules that load nothing; the PTY manager registers the Watchdog\'s feed as it loads, once', () => {
    const pipeline = readFileSync(join(ROOT, THE_PIPELINE), 'utf8')
    const loads = [...pipeline.matchAll(/^import\s+(?!type\b)[^\n]*?from\s+'([^']+)'/gm)].map((m) => m[1])
    expect(loads).toEqual(['../shared/ipc-channels', '../shared/held-output', './services/pty-integrity-monitor', './sessions/session-directory'])
    for (const leaf of [['src', 'shared', 'held-output.ts'], ['src', 'main', 'services', 'pty-integrity-monitor.ts'], ['src', 'main', 'sessions', 'session-directory.ts']]) {
      const text = readFileSync(join(ROOT, ...leaf), 'utf8')
      expect([...text.matchAll(/^import\s+(?!type\b)/gm)], leaf.join('/')).toEqual([])
    }
    const ptyManager = readFileSync(join(MAIN, 'pty-manager.ts'), 'utf8')
    expect(ptyManager.match(/\bsetSessionOutputWatchdog\(/g), 'one registration').toHaveLength(1)
    expect(ptyManager.match(/^setSessionOutputWatchdog\(\(sessionId, data\) => \{ getWatchdogManager\(\)\?\.feedData\(sessionId, data\) \}\)\r?$/gm), 'at load, the Watchdog manager\'s feed').toHaveLength(1)
  })

  it('verify the verifier: each form of a send is found, and the other channels are not', () => {
    const forms = [
      'win.webContents.send(`pty:data:${sessionId}`, data)',
      "win.webContents.send('pty:data:' + sessionId, data)",
      'win.webContents.send("pty:data:" + id, data)',
      'const ch = ptyDataChannel(sessionId)',
      'win.webContents.send(`${IPC.PTY_DATA}:${id}`, data)',
    ]
    for (const form of forms) expect(channelNamings(form), form).not.toEqual([])
    expect(channelNamings(forms.join('\n')).map((f) => f.split(':')[0])).toEqual(['1', '2', '3', '4', '5'])
    for (const other of [
      'win.webContents.send(`pty:exit:${sessionId}`, code)',
      'win.webContents.send(ptyUsualPathNoteChannel(sessionId), note)',
      'win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, s)',
      ' *  its data sent to the window on `pty:data:<session id>` only while',
    ]) {
      expect(channelNamings(other), other).toEqual([])
    }
  })
})
