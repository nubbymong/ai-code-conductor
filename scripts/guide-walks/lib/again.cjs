// Close the app as a person does and start it again on the same data (a walk's
// `restart` act), and end what a walk's starts left running. The app's session
// helper outlives it on purpose: it goes on between the two starts, and is
// ended when the walk is over, by the ids of the processes whose program stands
// inside that walk's own folder and that began after the walk did. No other
// process is touched.
'use strict'

const { execFileSync } = require('child_process')

/** The app's own way out: its window's Close button. */
const CLOSE = { file: 'src/renderer/components/WindowControls.tsx', testid: 'window-close-button' }

/** Press Close (unless the question `act.target` answers is already open),
 *  answer its question, wait for the app to end, do what the walk does while
 *  it is closed, then start it again. */
async function closeAndStart({ act, visible, press, ended, closed, start }) {
  if (!act.target || !(await visible(act.target))) await press(CLOSE)
  if (act.target) await press(act.target)
  await ended()
  if (closed) await closed()
  await start()
}

/** The processes of `rows` ({ pid, path, started }) that a walk's starts made. */
function ownProcesses(rows, root, since) {
  const folder = String(root).replace(/[\\/]+$/, '')
  if (!/^[A-Za-z]:\\[^\\]/.test(folder)) throw new Error(`a walk's processes are found in a folder of its own, not in "${root}"`)
  const inside = `${folder.toLowerCase()}\\`
  return rows.filter((r) => r && r.path && r.path.toLowerCase().startsWith(inside) && Date.parse(r.started) >= since)
}

/** Every process of this computer that says its program's path and its start. */
function processRows() {
  const ask = "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; Get-Process | Where-Object { $_.Path } | ForEach-Object { try { [pscustomobject]@{ pid = $_.Id; path = $_.Path; started = $_.StartTime.ToUniversalTime().ToString('o') } } catch { } } | ConvertTo-Json -Compress"
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ask], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 })
  return [].concat(JSON.parse(out || '[]'))
}

/** One that ended on its own between the listing and this is no failure. */
function endProcess(pid) {
  try { execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, timeout: 60000 }) } catch { /* already gone */ }
}

/** End what this walk's starts left running; how many. */
function endOwn(root, since, deps = {}) {
  const own = ownProcesses((deps.rows || processRows)(), root, since)
  for (const r of own) (deps.end || endProcess)(r.pid)
  return own.length
}

module.exports = { CLOSE, closeAndStart, ownProcesses, processRows, endOwn }
