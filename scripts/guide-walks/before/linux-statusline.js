// linux-statusline.js: loaded before the claude stand-in on the Linux machine
// (node -r, linux-assistants.sh). Claude Code runs the status line command its
// settings file names, with the session as JSON on its input; the stand-in does
// not, so a session there would show no context and no limits where one on this
// computer does. Only the app's own session helper, inside the account's folder,
// is run: never another program a settings file names.
'use strict'

const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')

const at = process.argv.indexOf('--settings')
if (at > 0 && process.argv[at + 1]) start(process.argv[at + 1])

function start(settingsFile) {
  const M = require(path.join(__dirname, 'fake-mode.js'))
  const C = require(path.join(__dirname, 'content.js'))
  const home = process.env.HOME || ''
  const after = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : '' }
  const models = { fable: ['claude-fable-5-2', 'Fable 5.2'], opus: ['claude-opus-5-6', 'Opus 5.6'], sonnet: ['claude-sonnet-5-6', 'Sonnet 5.6'], haiku: ['claude-haiku-5-5', 'Haiku 5.5'] }
  const [modelId, modelName] = models[String(after('--model')).replace(/\[1m\]$/i, '')] || models.fable
  const effort = after('--effort') || 'high'
  const account = C.ACCOUNTS[0]
  const began = Date.now()

  function command() {
    let text = ''
    try { text = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).statusLine.command } catch { return null }
    const words = M.shellWords(String(text))
    if (!words || words[1] !== 'status' || path.basename(words[0]) !== 'aicc-helper') return null
    return M.insideRoot(words[0], home, 'linux') && M.insideRoot(words[3], home, 'linux') ? words : null
  }

  function send() {
    const words = command()
    if (!words) return
    const soon = (seconds) => Math.floor(Date.now() / 1000 + seconds)
    const status = {
      model: { id: modelId, display_name: modelName },
      version: '2.1.290',
      cwd: process.cwd(),
      workspace: { current_dir: process.cwd(), project_dir: process.cwd() },
      context_window: { used_percentage: 2, remaining_percentage: 98, context_window_size: 1000000, current_usage: { input_tokens: 18240, output_tokens: 160, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
      cost: { total_cost_usd: 0.04, total_duration_ms: 4000 + (Date.now() - began), total_lines_added: 0, total_lines_removed: 0 },
      rate_limits: {
        five_hour: { used_percentage: account.buckets.session, resets_at: soon(account.sessionResetsInMin * 60) },
        seven_day: { used_percentage: account.buckets.weekly, resets_at: soon(account.weeklyResetsInDays * 86400) },
      },
      effort: { level: effort },
      fast_mode: false,
    }
    const child = spawn(words[0], words.slice(1), { stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify(status))
  }

  setTimeout(send, 1500).unref()
  setInterval(send, 5000).unref()
}
