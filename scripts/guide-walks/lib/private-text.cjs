// No private text in the Feature Guide's pictures: they are public. The text
// on the screen is read at every picture and after every step, with the
// staging's own scan (scripts/readme-shots/stage/scan-text.js): a user folder,
// a home folder, an address, a private host, an e-mail outside the invented
// ones, and the runner's own user and computer name. A hit fails the walk, and
// says only the rule: the log of a public repository is public.
//
// The list of real names is not in the repository. The caller names a file of
// it, outside the tree (CCC_SHOTS_DENYLIST), and checks a run's text files:
//   node scripts/guide-walks/lib/private-text.cjs <run folder>
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { scanText, loadDenyList } = require('../../readme-shots/stage/scan-text.js')

const REPO = path.resolve(__dirname, '..', '..', '..')

/** The sample data's own made-up text that the rules would otherwise take:
 *  the home folders of its invented machines, this computer's own loopback,
 *  two file names that end like a private host, and an address at the name
 *  reserved for examples (RFC 2606), where no mailbox can exist. */
const INVENTED = [
  /^\/home\/(?:dev|deploy)(?:\/|$)/,
  /^127\.0\.0\.1$/,
  /^(?:settings|env)\.local$/i,
  /@[a-z0-9-]+\.example$/i,
]

/** The runner's own names, to be found in no picture. One of fewer than four
 *  characters would match words everywhere, and is left out. */
function runnerNames(who = { user: os.userInfo().username, computer: os.hostname() }) {
  return [who.user, who.computer].filter((n) => typeof n === 'string' && n.length >= 4)
}

/** The names of the caller's own list, or none where no list is named. */
function listTerms(env = process.env) {
  return env.CCC_SHOTS_DENYLIST ? loadDenyList(env, REPO).terms : []
}

/** Every private thing in `text`: the rule and what it matched. */
function findPrivate(text, terms = []) {
  return Object.keys(scanText(text, terms)).map((key) => {
    const i = key.indexOf(': ')
    if (i < 0) return { rule: key, match: terms[Number(key.slice(key.indexOf('#') + 1)) - 1] }
    return { rule: key.slice(0, i), match: key.slice(i + 2) }
  }).filter((h) => !INVENTED.some((re) => re.test(h.match)))
}

/** `text` with every match replaced by its rule. */
function redact(text, hits) {
  let out = String(text)
  for (const h of [...hits].sort((a, b) => b.match.length - a.match.length)) {
    const at = new RegExp(h.match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    out = out.replace(at, `[${h.rule}]`)
  }
  return out
}

/** The text to keep in the run's files and the rules it breaks. */
function judge(where, text, terms) {
  const hits = findPrivate(text, terms)
  return { text: redact(text, hits), rules: [...new Set(hits.map((h) => h.rule))] }
}

/** Everything a frame draws as text, and what it draws that cannot be read. */
function readFrame() {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 48 && r.height > 48 && el.checkVisibility() }
  const fields = [...document.querySelectorAll('input, textarea, select')].filter((el) => el.type !== 'password' && el.getClientRects().length)
  return {
    title: document.title,
    text: document.body ? document.body.innerText : '',
    values: fields.map((el) => el.value || el.getAttribute('placeholder') || ''),
    drawn: [...document.querySelectorAll('canvas, img, video, webview, object, embed')].filter(seen).map((el) => el.tagName.toLowerCase()),
  }
}

/** Gathers the screen's text over several pictures, each line once. `page`
 *  gives the window as it is now (it changes when the app is started again). */
function reader(page) {
  const lines = new Set()
  const unread = new Set()
  const read = async () => {
    const now = page()
    for (const frame of now.frames()) {
      let got
      try { got = await frame.evaluate(readFrame) } catch { unread.add('a frame could not be read'); continue }
      for (const part of [got.title, got.text, ...got.values]) for (const line of String(part || '').split('\n')) if (line.trim()) lines.add(line)
      for (const tag of got.drawn) unread.add(`a ${tag} in ${frame === now.mainFrame() ? 'the window' : 'a frame'}`)
    }
  }
  return {
    read,
    text: () => [...lines].join('\n'),
    unread: () => [...unread].sort(),
    reset: () => { lines.clear(); unread.clear() },
  }
}

/** Every file of a run that holds something private, with the rules. */
function checkRun(dir, terms) {
  const out = []
  const walk = (folder) => {
    for (const e of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(folder, e.name)
      if (e.isDirectory()) walk(file)
      else if (/\.(txt|json)$/i.test(e.name)) {
        const { rules } = judge(e.name, fs.readFileSync(file, 'utf8'), terms)
        if (rules.length) out.push({ file: path.relative(dir, file), rules })
      }
    }
  }
  walk(dir)
  return out
}

module.exports = { INVENTED, runnerNames, listTerms, findPrivate, redact, judge, reader, checkRun }

if (require.main === module) {
  const dir = process.argv[2]
  if (!dir) { console.error('usage: node private-text.cjs <run folder>'); process.exit(64) }
  const terms = listTerms()
  const found = checkRun(path.resolve(dir), terms)
  for (const f of found) console.log(`${f.file}: ${f.rules.join(', ')}`)
  console.log(`${found.length} file(s) with private text; ${terms.length} name(s) from the list`)
  process.exit(found.length ? 1 : 0)
}
