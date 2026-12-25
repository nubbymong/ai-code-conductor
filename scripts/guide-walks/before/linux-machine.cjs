// linux-machine.cjs: the Linux machine that the walks machines and
// remote-sessions add in the app, made on a GitHub-hosted Windows runner before
// the app's first start (their before hooks call bringUp).
//
// The machine is a WSL 1 Linux on the runner, so it shares the runner's own
// network: an ssh server on the loopback, named in the runner's hosts file by a
// name reserved for examples, with an account of its own outside /home. The key
// is made in the run and put in the ssh folder of each walk's own home, which is
// the home the app is started with. node and the two stand-ins
// are put there as claude and codex (linux-assistants.sh). What is fetched is
// listed with its SHA-256 (linux-packages.json) and every file is checked before
// anything runs. Anywhere but a hosted runner it does nothing at all.
'use strict'

const crypto = require('crypto')
const fs = require('fs')
const net = require('net')
const os = require('os')
const path = require('path')
const { execFileSync, spawn } = require('child_process')
const { hostedRunnerRefusal } = require('../../perf/lib/guard.cjs')
const PACKAGES = require('./linux-packages.json')

/** The machine's address, in the runner's hosts file only, and its account. */
const NAME = 'studio.example'
const USER = 'dev'
/** The name the machine gives for itself (`uname -n`). */
const HOSTNAME = 'studio'
const DISTRO = 'guide-studio'
/** A folder every GitHub-hosted Windows image has, and no one's own computer. */
const TOOL_CACHE = 'C:\\hostedtoolcache\\windows'
const HOSTS = 'C:\\Windows\\System32\\drivers\\etc\\hosts'
const STAGE = path.resolve(__dirname, '..', '..', 'readme-shots', 'stage')
const STAND_INS = ['fake-claude.js', 'fake-guide.js', 'fake-codex.js', 'fake-guide-codex.js', 'fake-mode.js', 'content.js']

/** Why the machine may not be made here, or null when it may. */
function refusal({ platform, env, exists }) {
  const not = hostedRunnerRefusal({ platform, env })
  if (not) return not
  if (!exists(TOOL_CACHE)) return 'this makes a Linux machine, so it runs only on a GitHub-hosted image, and this computer has no tool cache of one'
  return null
}

function sha256Of(file) {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'r')
  try {
    const chunk = Buffer.alloc(1 << 20)
    for (let n; (n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0;) hash.update(chunk.subarray(0, n))
  } finally { fs.closeSync(fd) }
  return hash.digest('hex')
}

/** Each file of the list in `dir`, fetched when it is not there as the list says it is. Throws at the first that is not. */
function fetchAll(files, dir, download) {
  fs.mkdirSync(dir, { recursive: true })
  return files.map((f) => {
    const to = path.join(dir, f.name)
    if (!(fs.existsSync(to) && sha256Of(to) === f.sha256)) {
      fs.rmSync(to, { force: true })
      download(f.url, to)
    }
    const got = sha256Of(to)
    if (got !== f.sha256) {
      fs.rmSync(to, { force: true })
      throw new Error(`${f.name} is not what the list says (its SHA-256 is ${got}): nothing of it was run`)
    }
    return to
  })
}

/** The list the Linux side checks its files against (sha256sum's form). The image is Windows' own to import. */
const sumsOf = (files) => files.filter((f) => f.use !== 'image').map((f) => `${f.sha256}  ${f.name}\n`).join('')

/** A Windows path as the Linux inside Windows sees it. */
function toLinuxPath(windows) {
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(windows)
  if (!m) throw new Error(`not a path on a drive: ${windows}`)
  return `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`
}

/** A shell script as a shell on Linux reads it, whatever line ends the checkout gave it. */
const forLinux = (text) => String(text).replace(/\r\n/g, '\n')

const curl = (url, to) => { execFileSync('curl.exe', ['-fsSL', '--retry', '3', '--max-time', '900', '-o', to, url], { stdio: 'inherit' }) }
const runOne = (program, args, options = {}) => execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], timeout: 600000, ...options })

/** Whether something answers on this computer's own port. */
const answers = (port) => new Promise((done) => {
  const socket = net.connect({ host: '127.0.0.1', port })
  const end = (yes) => { socket.destroy(); done(yes) }
  socket.setTimeout(2000, () => end(false))
  socket.on('connect', () => end(true))
  socket.on('error', () => end(false))
})

/** A step of linux-assistants.sh, as root in the machine, told the two signs of the runner it asks for. */
const inside = (d, args) => d.run('wsl.exe', ['-d', DISTRO, '-u', 'root', '--', 'bash', toLinuxPath(path.join(d.work, 'in', 'linux-assistants.sh')), ...args], {
  env: { ...d.env, WSLENV: 'GITHUB_ACTIONS/u:RUNNER_ENVIRONMENT/u', WSL_UTF8: '1' },
})

/** A hosted Windows runner has its own ssh server on the usual port: it is stopped, so the app meets the machine there as it would any other. */
async function freeSshPort(d) {
  if (!(await answers(22))) return
  try { d.run('sc.exe', ['stop', 'sshd']) } catch { /* what answers after this says so */ }
  for (let tries = 0; tries < 30 && (await answers(22)); tries++) await new Promise((r) => setTimeout(r, 500))
  if (await answers(22)) throw new Error('something answers on port 22 of this runner still: no machine is made')
}

/** Once a runner: the files laid out for the Linux side, the image imported, the server and the stand-ins put on it, the key and the name. */
async function install(d, fetched) {
  const from = path.join(d.work, 'in')
  fs.rmSync(from, { recursive: true, force: true })
  fs.mkdirSync(path.join(from, 'stand-ins'), { recursive: true })
  for (const [i, f] of PACKAGES.files.entries()) if (f.use !== 'image') fs.copyFileSync(fetched[i], path.join(from, f.name))
  fs.writeFileSync(path.join(from, 'SHA256SUMS'), sumsOf(PACKAGES.files))
  for (const file of STAND_INS) fs.copyFileSync(path.join(STAGE, file), path.join(from, 'stand-ins', file))
  fs.copyFileSync(path.join(__dirname, 'linux-statusline.js'), path.join(from, 'stand-ins', 'linux-statusline.js'))
  fs.writeFileSync(path.join(from, 'linux-assistants.sh'), forLinux(fs.readFileSync(path.join(__dirname, 'linux-assistants.sh'), 'utf8')))

  const key = path.join(d.work, 'id_ed25519')
  fs.rmSync(key, { force: true })
  d.run('ssh-keygen.exe', ['-q', '-t', 'ed25519', '-N', '', '-C', 'guide-walk', '-f', key])
  fs.copyFileSync(`${key}.pub`, path.join(from, 'key.pub'))

  await freeSshPort(d)
  const port = 22
  d.run('wsl.exe', ['--set-default-version', '1'])
  d.run('wsl.exe', ['--import', DISTRO, path.join(d.work, 'distro'), fetched[PACKAGES.files.findIndex((f) => f.use === 'image')], '--version', '1'])
  process.stdout.write(inside(d, ['install', toLinuxPath(from), String(port)]))
  if (!fs.readFileSync(HOSTS, 'utf8').includes(` ${NAME}`)) fs.appendFileSync(HOSTS, `\r\n127.0.0.1 ${NAME}\r\n`)
  return { port }
}

/** The server of the machine held in the foreground by its own wsl.exe: WSL 1 ends what runs in the background with its last session. */
async function hold(d, port) {
  if (await answers(port)) return
  const log = fs.openSync(path.join(d.work, 'sshd.log'), 'a')
  spawn('wsl.exe', ['-d', DISTRO, '-u', 'root', '--', '/usr/sbin/sshd', '-D', '-e', '-f', '/etc/ssh/sshd_config.guide'], { detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref()
  fs.closeSync(log)
  for (const until = Date.now() + 60000; !(await answers(port));) {
    if (Date.now() > until) throw new Error(`the machine's ssh server did not answer on port ${port}: ${fs.readFileSync(path.join(d.work, 'sshd.log'), 'utf8').slice(-600)}`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** The run's key as the default key of `home`, readable by this account alone: ssh takes no other. */
function giveKey(d, home) {
  const folder = path.join(home, '.ssh')
  const key = path.join(folder, 'id_ed25519')
  fs.mkdirSync(folder, { recursive: true })
  fs.copyFileSync(path.join(d.work, 'id_ed25519'), key)
  fs.copyFileSync(path.join(d.work, 'id_ed25519.pub'), `${key}.pub`)
  d.run('icacls.exe', [key, '/inheritance:r', '/grant:r', `${d.env.USERNAME}:F`, '/grant:r', '*S-1-5-18:F'])
}

/**
 * The machine, ready for one walk in one theme: made if this runner has none
 * yet, its account anew, its server answering, and the walk's home holding the
 * key and no memory of the machine, so the app's first meeting with it is the
 * first. It is then asked who it is with the ssh and the environment the app
 * will be started with.
 */
async function bringUp(given, deps = {}) {
  const d = { platform: process.platform, env: process.env, exists: fs.existsSync, download: curl, run: runOne, work: path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'guide-linux'), ...deps }
  const no = refusal(d)
  if (no) throw new Error(`refusing: ${no}`)
  const fetched = fetchAll(PACKAGES.files, path.join(d.work, 'files'), d.download)

  const state = path.join(d.work, 'machine.json')
  let made = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : null
  if (!made) {
    made = await install(d, fetched)
    fs.writeFileSync(state, JSON.stringify(made))
  }
  const theme = given.theme === 'light' ? 'light' : 'dark'
  process.stdout.write(inside(d, ['reset', toLinuxPath(path.join(d.work, 'in')), theme]))
  await hold(d, made.port)
  giveKey(d, given.stage.HOME)
  // Its own list of met machines, so the walk's home has none when the app starts.
  const met = path.join(d.work, 'check_known_hosts')
  fs.rmSync(met, { force: true })
  // No key named: ssh takes the default one of the home it is given, as the app's own ssh must. The app is
  // started with the walk's home (stage/launch.js), so the question is asked with that home.
  const asApp = { ...given.env, HOME: given.stage.HOME, USERPROFILE: given.stage.HOME }
  const ask = ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${met}`, '-o', 'ConnectTimeout=30', '-p', String(made.port), `${USER}@${NAME}`, 'uname -n; command -v claude codex; claude --version; codex --version; pwd']
  let said
  try {
    said = d.run('ssh.exe', ask, { env: asApp }).trim()
  } catch (err) {
    // What ssh looked for, for the run's log.
    try { d.run('ssh.exe', ['-v', ...ask], { env: asApp }) } catch { /* the first failure is the one told */ }
    throw err
  }
  console.log(`  the machine answers:\n${said.split('\n').map((l) => `    ${l.trim()}`).join('\n')}`)
  if (said.split('\n')[0].trim() !== HOSTNAME) throw new Error(`the machine calls itself ${said.split('\n')[0].trim()}, not ${HOSTNAME}`)
  return { name: NAME, user: USER, port: made.port }
}

module.exports = { refusal, fetchAll, sumsOf, toLinuxPath, forLinux, bringUp, NAME, USER, HOSTNAME }
