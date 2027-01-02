// A stand-in for GitHub's answers, for the Feature Guide's recordings of the
// GitHub panel and of the Copilot credits. The app's address for GitHub is a
// constant and stays one: on the runner alone the name leads to this small
// server, with a certificate made in the run and trusted by the app's process
// only (NODE_EXTRA_CA_CERTS). Nothing leaves the runner. The key is made in
// the temporary folder, never kept, and the hosts file is put back when the
// recorder ends.
//
// It changes a machine, so it refuses every machine but a GitHub-hosted
// Windows runner, by four signs and not by one variable
// (tests/unit/scripts/guide-walks-github-answers.test.ts).
//
// Everything it answers is made up: the person, the repository, the pull
// request, its checks and reviews, and the models and figures of the usage.
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const https = require('https')
const { execFileSync } = require('child_process')
const { hostedRunnerRefusal } = require('../../perf/lib/guard.cjs')

const HOST = 'api.github.com'
const HOSTS_FILE = 'C:\\Windows\\System32\\drivers\\etc\\hosts'
const RUNNER_IMAGE = 'C:\\hostedtoolcache\\windows'
const GIT_OPENSSL = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'

const LOGIN = 'alex-larkspur'
const SLUG = 'larkspur-shop/storefront'
const PR = 128

/** Why this machine may not be changed, or null on a GitHub-hosted Windows runner. */
function refusal({ platform, env, user, exists }) {
  const runner = hostedRunnerRefusal({ platform, env })
  if (runner) return runner
  if (user !== 'runneradmin') return 'this is not the account a GitHub-hosted Windows runner runs as'
  if (!exists(RUNNER_IMAGE)) return 'this machine has no GitHub-hosted runner image'
  return null
}

// ── what GitHub would say ────────────────────────────────────────────────────
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
const MINUTE = 60000

const usage = (now) => ({
  timePeriod: { year: new Date(now).getUTCFullYear(), month: new Date(now).getUTCMonth() + 1 },
  user: LOGIN,
  usageItems: [
    ['Claude Sonnet 4.6', 412],
    ['GPT-5.2', 238],
    ['Claude Opus 4.6', 61],
  ].map(([model, credits]) => ({
    product: 'Copilot', sku: 'Copilot AI Credits', model, unitType: 'credits', pricePerUnit: 0.01,
    grossQuantity: credits, grossAmount: credits / 100, discountQuantity: credits, discountAmount: credits / 100, netQuantity: 0, netAmount: 0,
  })),
})

// GitHub's list of pull requests carries no `mergeable` field, so this one has none.
const pulls = (now) => [{
  number: PR,
  title: 'Promo codes: apply them at checkout',
  state: 'open',
  draft: false,
  user: { login: LOGIN },
  created_at: iso(now - 26 * 60 * MINUTE),
  updated_at: iso(now - 40 * MINUTE),
  html_url: `https://github.com/${SLUG}/pull/${PR}`,
  body: 'Adds a promo code field to checkout and checks the code against the saved campaigns.',
}]

const runs = () => ({
  total_count: 3,
  workflow_runs: [['CI', 'success'], ['Lint', 'success'], ['End to end', 'failure']].map(([name, conclusion], i) => ({
    id: 9001 + i, name, workflow_id: 1 + i, status: 'completed', conclusion, html_url: `https://github.com/${SLUG}/actions/runs/${9001 + i}`,
  })),
})

const reviews = () => [['sam-larkspur', 'APPROVED'], ['jordan-larkspur', 'CHANGES_REQUESTED']].map(([login, state], i) => ({ id: 501 + i, user: { login }, state }))

const ROUTES = [
  [/^\/user$/, () => ({ login: LOGIN, id: 1000001 })],
  [new RegExp(`^/users/${LOGIN}/settings/billing/ai_credit/usage$`), usage],
  [new RegExp(`^/repos/${SLUG}$`), () => ({ full_name: SLUG, private: true, allow_merge_commit: false, allow_squash_merge: true, allow_rebase_merge: false })],
  [new RegExp(`^/repos/${SLUG}/pulls$`), pulls],
  [new RegExp(`^/repos/${SLUG}/actions/runs$`), runs],
  [new RegExp(`^/repos/${SLUG}/pulls/${PR}/reviews$`), reviews],
  [/^\/notifications$/, () => []],
]

/** The answer to one request: its status, headers and body. */
function answer(url, now = Date.now()) {
  const where = String(url).split('?')[0]
  const route = ROUTES.find(([re]) => re.test(where))
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'x-oauth-scopes': 'repo, read:org, user',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-remaining': '4900',
    'x-ratelimit-reset': String(Math.floor(now / 1000) + 3600),
  }
  if (!route) return { status: 404, headers, body: { message: 'Not Found' } }
  return { status: 200, headers, body: route[1](now) }
}

// ── the runner ───────────────────────────────────────────────────────────────
const real = () => ({
  facts: () => ({ platform: process.platform, env: process.env, user: os.userInfo().username, exists: fs.existsSync }),
  exec: (args, cwd) => execFileSync(fs.existsSync(GIT_OPENSSL) ? GIT_OPENSSL : 'openssl', args, { cwd, stdio: ['ignore', 'ignore', 'pipe'], timeout: 120000 }),
  readFile: (file) => fs.readFileSync(file),
  writeFile: (file, text) => fs.writeFileSync(file, text),
  makeFolder: () => fs.mkdtempSync(path.join(os.tmpdir(), 'guide-github-')),
  remove: (folder) => fs.rmSync(folder, { recursive: true, force: true }),
  listen: (tls, host, handle) => new Promise((resolve, reject) => {
    const server = https.createServer(tls, handle)
    server.once('error', reject)
    server.listen(443, host, () => { server.unref(); resolve(server) })
  }),
})

/** A certificate authority of this run, and the certificate it signs for GitHub's name. */
function makeCertificates(deps, dir) {
  deps.writeFile(path.join(dir, 'leaf.cnf'), [`subjectAltName=DNS:${HOST}`, 'basicConstraints=CA:FALSE', 'keyUsage=digitalSignature,keyEncipherment', 'extendedKeyUsage=serverAuth', ''].join('\n'))
  deps.exec(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '2', '-subj', '/CN=Guide recording of this run', '-keyout', 'ca.key', '-out', 'ca.pem'], dir)
  deps.exec(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', `/CN=${HOST}`, '-keyout', 'leaf.key', '-out', 'leaf.csr'], dir)
  deps.exec(['x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-sha256', '-days', '2', '-extfile', 'leaf.cnf', '-out', 'leaf.pem'], dir)
  return { ca: path.join(dir, 'ca.pem'), tls: { key: deps.readFile(path.join(dir, 'leaf.key')), cert: deps.readFile(path.join(dir, 'leaf.pem')) } }
}

/** Undo what was changed: the hosts file as it read before (`hosts`, null where
 *  it was never written), and the folder with the run's key gone, even where
 *  the file cannot be written. */
function putBack(deps, hosts, folder) {
  if (hosts !== null) {
    try { deps.writeFile(HOSTS_FILE, hosts) } catch (e) { console.error(`the hosts file was not put back: ${e.message}`) }
  }
  deps.remove(folder)
}

let running = null

async function setUp(env, deps) {
  if (!running) {
    const dir = deps.makeFolder()
    // Registered before anything is put in the folder, so that a set-up that
    // stops half way is undone too.
    let hosts = null
    process.on('exit', () => putBack(deps, hosts, dir))
    const { ca, tls } = makeCertificates(deps, dir)
    const handle = (req, res) => {
      const a = req.method === 'GET' ? answer(req.url) : { status: 404, headers: {}, body: { message: 'Not Found' } }
      console.log(`  github stand-in: ${req.method} ${String(req.url).split('?')[0]} -> ${a.status}`)
      res.writeHead(a.status, a.headers)
      res.end(JSON.stringify(a.body))
    }
    const names = [['127.0.0.1', `127.0.0.1 ${HOST}`]]
    await deps.listen(tls, '127.0.0.1', handle)
    try {
      await deps.listen(tls, '::1', handle)
      names.push(['::1', `::1 ${HOST}`])
    } catch (e) { console.log(`  github stand-in: no server on ::1 (${e.code || e.message})`) }
    const before = deps.readFile(HOSTS_FILE).toString('utf8')
    hosts = before
    deps.writeFile(HOSTS_FILE, `${before}\r\n${names.map(([, line]) => line).join('\r\n')}\r\n`)
    running = { ca }
  }
  env.NODE_EXTRA_CA_CERTS = running.ca
}

/** Make GitHub's name lead to the stand-in, and have the app of `env` trust it.
 *  Refuses, at once and having touched nothing, anywhere but a hosted runner. */
function install(env, deps = real()) {
  const why = refusal(deps.facts())
  if (why) throw new Error(`refusing: ${why}`)
  return setUp(env, deps)
}

module.exports = { refusal, install, answer, putBack, LOGIN, SLUG }
