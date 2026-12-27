// The first config's walk: two invented Linux machines in the New config window's
// Machine list, as the app keeps them, each naming the helper this install
// carries, so their cards read as checked. A recording's build carries the
// Windows and the static Linux helper only, so both are Linux. No host here exists.
'use strict'

const fs = require('fs')
const path = require('path')

const DAY = 24 * 60 * 60 * 1000
const MACHINES = [
  { name: 'studio', os: 'Linux', arch: 'x86_64', file: 'linux-x64/aicc-helper', home: '/home/dev', shell: '/bin/bash' },
  { name: 'buildbox', os: 'Linux', arch: 'x86_64', file: 'linux-x64/aicc-helper', home: '/home/dev', shell: '/bin/bash' },
]

module.exports = function states({ stage, exe, now = Date.now() }) {
  let manifest = null
  try { manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(exe), 'resources', 'helper', 'manifest.json'), 'utf8')) } catch { manifest = null }
  const files = Array.isArray(manifest) ? manifest : manifest && manifest.files
  if (!Array.isArray(files)) throw new Error('the first-config walk needs the build\'s resources/helper/manifest.json')
  const machines = MACHINES.map((r, i) => {
    const entry = files.find((f) => String(f.path).replace(/\\/g, '/') === r.file)
    if (!entry) throw new Error(`the helper manifest has no ${r.file}`)
    return {
      did: String(i + 1).repeat(32), host: `${r.name}.example`, port: 22, user: 'dev', label: r.name, hostName: r.name, customName: true,
      addedAt: now - 9 * DAY, os: r.os, arch: r.arch, home: r.home, shell: r.shell, shellIsSh: true,
      claudePath: '/usr/local/bin/claude', path: '/usr/local/bin:/usr/bin:/bin', lang: 'en_GB.UTF-8',
      helper: { path: r.file, version: entry.version, sha256: entry.sha256, folder: `${entry.version}-${entry.sha256.slice(0, 12)}` },
      check: { at: now - 4 * 60 * 1000, ok: true },
    }
  })
  fs.writeFileSync(path.join(stage.DATA, 'remote-machines.json'), JSON.stringify({ v: 1, installId: 'a'.repeat(32), machines }, null, 2))
}
