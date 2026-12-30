// The GitHub panel walk's sample repository: the storefront session's folder
// made a git repository on a branch, with a commit history and a few changes,
// and an origin that names a repository on GitHub. Its answers come from the
// stand-in (../stand-in/github-api.cjs); nothing is ever sent to it. Made once
// for both themes. Between the two it is put away (../after/github.cjs): every
// other walk shows the same session, and a folder with a repository gives it the
// "Detected repo" bar. Its .git folder is taken away when the recorder ends.
'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { hostedRunnerRefusal } = require('../../perf/lib/guard.cjs')
const { SLUG } = require('../stand-in/github-api.cjs')

const repoOf = (stage) => path.join(stage.DEV, 'web', 'storefront')
/** Where the repository is and where it is kept while other walks are taken: beside each other, so it is moved
 *  back as it was, its staged and unstaged changes with it. */
const placesOf = (repo) => ({ git: path.join(repo, '.git'), kept: path.join(repo, '.git-kept') })

const write = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), `${text}\n`)
}

/** Puts the repository away once the walk's app has stopped. A process that has just ended can hold a file of it
 *  a little longer. */
async function putAway({ stage, wait = () => new Promise((r) => setTimeout(r, 500)) }) {
  const { git, kept } = placesOf(repoOf(stage))
  if (!fs.existsSync(git)) return
  for (let i = 0; ; i++) {
    try { return fs.renameSync(git, kept) } catch (e) { if (i >= 20) throw e; await wait() }
  }
}

module.exports = function states({ stage, refusal = hostedRunnerRefusal({ platform: process.platform, env: process.env }) }) {
  if (refusal) throw new Error(`refusing: ${refusal}`)
  const repo = repoOf(stage)
  const { git: made, kept } = placesOf(repo)
  if (fs.existsSync(kept)) return fs.renameSync(kept, made)
  if (fs.existsSync(made)) return
  const git = (args, at) => execFileSync('git', ['-c', 'user.name=Alex Larkspur', '-c', 'user.email=alex@example.dev', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd: repo, stdio: 'pipe', timeout: 60000, env: at ? { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : process.env,
  })
  const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString()
  fs.mkdirSync(repo, { recursive: true })
  git(['init', '--quiet', '--initial-branch=main'])
  process.on('exit', () => { for (const dir of [made, kept]) fs.rmSync(dir, { recursive: true, force: true }) })
  git(['config', 'user.name', 'Alex Larkspur'])
  git(['config', 'user.email', 'alex@example.dev'])
  git(['add', '--all'])
  git(['commit', '--quiet', '--allow-empty', '-m', 'Checkout page and order summary'], ago(50))
  git(['checkout', '--quiet', '-b', 'promo-codes'])
  write(repo, 'src/checkout/promo.ts', "export const normalise = (code: string) => code.trim().toUpperCase()")
  git(['add', 'src/checkout/promo.ts'])
  git(['commit', '--quiet', '-m', 'Add the promo code field to checkout'], ago(5))
  write(repo, 'src/checkout/discount.ts', 'export const discount = (total: number, percent: number) => total * (percent / 100)')
  git(['add', 'src/checkout/discount.ts'])
  git(['commit', '--quiet', '-m', 'Show the discount in the order summary'], ago(1))
  git(['remote', 'add', 'origin', `https://github.com/${SLUG}.git`])
  // One change staged, one not, one new file.
  write(repo, 'src/checkout/discount.ts', 'export const discount = (total: number, percent: number) => Math.round(total * percent) / 100')
  git(['add', 'src/checkout/discount.ts'])
  write(repo, 'src/checkout/promo.ts', "export const normalise = (code: string) => code.trim().toUpperCase().replace(/\\s+/g, '')")
  write(repo, 'src/checkout/expired.ts', "export const expired = (at: Date) => at.getTime() < Date.now()")
}
module.exports.putAway = putAway
