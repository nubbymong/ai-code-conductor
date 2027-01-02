/**
 * The plan's C1 wrapper and what reads its answers, for the scripts the
 * Windows host jobs of ci.yml send over ssh (plan 2.1.3-beta.30, section
 * 4.3 C1 to C3, steps L7.1 and L7.2): tests/live/remote-host-facts.mjs and
 * tests/live/windows-host-accounts.mjs. Test tooling only; the app's own
 * wrapper is built in its remote-helper code (step L5.1).
 *
 * A script is plain PowerShell: the fixed first statement, the closing step
 * and its one trap, progress off, a Hex function, the values, the body, and
 * the closing step, which writes `AICC-EXIT <nonce> <status>` to standard
 * error with a .NET call. It is sent as
 *   powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand <base64 of UTF-16LE>
 * and values a host reports come back as the hex of their UTF-8 bytes.
 */
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const psq = (s) => `'${String(s).split("'").join("''")}'`
export const newNonce = () => randomBytes(16).toString('hex')
export const unhex = (h) => (h === '-' || h === undefined ? null : Buffer.from(h, 'hex').toString('utf8'))

/** The plan's C1 wrapper around a PowerShell text. */
export const encode = (script) => Buffer.from(script, 'utf16le').toString('base64')
export const wrapper = (b64) => `powershell.exe -NoProfile -NonInteractive -InputFormat None -EncodedCommand ${b64}`

/** Hex of a value's UTF-8 bytes, `-` for none (C2: results are ASCII whatever the code page). */
export const PS_HEX = "function Hex([string] $s) { if ([string]::IsNullOrEmpty($s)) { return '-' }; return [BitConverter]::ToString([Text.Encoding]::UTF8.GetBytes($s)).Replace('-', '') }"

/** A script: the fixed first statement, the closing step and its one trap, then the values and the body, ending through the closing step. */
export function script(body, { nonce = newNonce(), values = [] } = {}) {
  const text = [
    "$ErrorActionPreference = 'Stop'",
    `function Close-Aicc([long] $s) { try { $w = [Console]::OpenStandardError(); $b = [Text.Encoding]::ASCII.GetBytes('AICC-EXIT ${nonce} ' + $s + [char]10); $w.Write($b, 0, $b.Length); $w.Flush() } catch { }; if ($s -lt 0 -or $s -gt 254) { $s = 1 }; exit $s }`,
    "trap { try { $m = [Text.Encoding]::UTF8.GetBytes('AICC-TRAP ' + $_.Exception.Message + [char]10); $w = [Console]::OpenStandardError(); $w.Write($m, 0, $m.Length); $w.Flush() } catch { }; Close-Aicc 1 }",
    "$ProgressPreference = 'SilentlyContinue'",
    PS_HEX,
    ...values,
    ...(Array.isArray(body) ? body : [body]),
    'Close-Aicc 0',
  ].join('\n')
  return { text, nonce }
}

/** The closing step's line for `nonce`, found anywhere in a line of standard error, with what is in front of it. */
export function exitLine(stderr, nonce) {
  const text = stderr.toString('utf8')
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(`AICC-EXIT ${nonce} `)
    if (at < 0) continue
    const m = /^AICC-EXIT [0-9a-f]{32} (-?\d+)/.exec(line.slice(at))
    if (m) return { status: Number(m[1]), before: line.slice(0, at) }
  }
  return null
}

export const linesOf = (buf) => buf.toString('utf8').split(/\r?\n/)
export const field = (buf, tag) => linesOf(buf).filter((l) => l.startsWith(`${tag} `)).map((l) => l.slice(tag.length + 1).trim())
export const shown = (buf, n = 400) => JSON.stringify(buf.toString('utf8').slice(0, n))

const ASKPASS = [
  "'use strict'",
  "// ssh's askpass for the facts: notes the prompt it was given, answers the password from its file.",
  "const fs = require('fs')",
  "const prompt = process.argv.slice(2).join(' ')",
  "fs.appendFileSync(process.env.AICC_FACTS_PROMPTS, JSON.stringify({ prompt, hex: Buffer.from(prompt, 'utf8').toString('hex') }) + '\\n')",
  "process.stdout.write(fs.readFileSync(process.env.AICC_FACTS_PW_FILE, 'utf8').trim() + '\\n')",
  '',
].join('\n')

/** Writes the askpass stand-in into `dir`, run by `node`; returns its .cmd. */
export function writeAskpass(dir, node) {
  writeFileSync(join(dir, 'askpass.cjs'), ASKPASS)
  const cmd = join(dir, 'askpass.cmd')
  writeFileSync(cmd, `@"${node}" "${join(dir, 'askpass.cjs')}" %*\r\n`)
  return cmd
}

/** The environment for an ssh that signs in with the password in `passwordFile`, noting each prompt it is given in `promptsFile`. */
export const askpassEnv = (cmd, passwordFile, promptsFile) => ({ SSH_ASKPASS: cmd, SSH_ASKPASS_REQUIRE: 'force', AICC_FACTS_PW_FILE: passwordFile, AICC_FACTS_PROMPTS: promptsFile })
