// No private text in the Feature Guide's pictures: they are public. The text
// on the screen is read at every picture and after every step, with the
// staging's own scan (scripts/readme-shots/stage/scan-text.js): a user folder,
// a home folder, an address, a private host, an e-mail outside the invented
// ones, and the runner's own user and computer name. It is judged as it
// stands, with every run of white space as one space, and, for a terminal,
// with the rows it wrapped joined again, by the width the page gives it; a
// string given beside the text is judged with its line ends taken out too. A
// hit fails the walk, and says only the rule: the log of a public repository
// is public.
//
// The list of real names is not in the repository. The caller names a file of
// it, outside the tree (CCC_SHOTS_DENYLIST), and checks a run's text files:
//   node scripts/guide-walks/lib/private-text.cjs <run folder>
// It ends with 0 when they hold nothing private, 1 when they do, and 2 when
// nothing was checked: no list named, or no text file there.
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { scanText, loadDenyList } = require('../../readme-shots/stage/scan-text.js')
const surfaces = require('./surfaces.cjs')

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

/** White space of any kind, a no-break space and a line end too, as one space. */
const oneSpaced = (text) => String(text).replace(/\s+/g, ' ')

/** The homes of one match of the home-path rule: a PATH or a list of folders
 *  is one match of it, and each home in it is judged on its own. */
const homesOf = (match) => match.split(/(?=\/home\/)/).map((one) => one.replace(/[:;,]+$/, ''))

/** Every private thing in `text`: the rule and what it matched. The text is
 *  looked through as it stands and with its white space as one space. */
function findPrivate(text, terms = []) {
  const found = new Map()
  const look = (searched, names) => {
    for (const key of Object.keys(scanText(searched, names))) {
      const i = key.indexOf(': ')
      const rule = i < 0 ? key : key.slice(0, i)
      const whole = i < 0 ? terms[Number(key.slice(key.indexOf('#') + 1)) - 1] : key.slice(i + 2)
      for (const match of rule === 'home path' ? homesOf(whole) : [whole]) {
        if (!INVENTED.some((re) => re.test(match))) found.set(`${rule}\n${match}`, { rule, match })
      }
    }
  }
  look(String(text), terms)
  look(oneSpaced(text), terms.map(oneSpaced))
  return [...found.values()]
}

/** `text` with every match replaced by its rule, whatever white space stands
 *  where the match has a space. */
function redact(text, hits) {
  let out = String(text)
  for (const h of [...hits].sort((a, b) => b.match.length - a.match.length)) {
    const words = h.match.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    out = out.replace(new RegExp(words.join('\\s+'), 'gi'), `[${h.rule}]`)
  }
  return out
}

/** Every private thing in one string beside the text: as it stands, and with
 *  its line ends taken out, so what a line end broke is whole again. The text
 *  itself is not read that way: the lines of a screen are separate things, and
 *  run together they read as one (an account's e-mail and the next control's
 *  word), which most steps of a recording would fail by. */
function findInString(one, terms) {
  const whole = String(one).replace(/[\r\n]+/g, '')
  return [...findPrivate(one, terms), ...(whole === String(one) ? [] : findPrivate(whole, terms))]
}

/** The text to keep in the run's files and the rules it breaks. `more` is
 *  what else holds the same screen (a terminal's rows joined, the strings of a
 *  file): where only that shows a private thing, its words cannot be taken out
 *  of the text by name, and nothing of the text is kept. */
function judge(where, text, terms, more = []) {
  const inText = findPrivate(text, terms)
  const beyond = more.flatMap((other) => findInString(other, terms))
  const rules = [...new Set([...inText, ...beyond].map((h) => h.rule))]
  const out = redact(text, inText)
  const apart = beyond.some((h) => !inText.some((t) => t.rule === h.rule && t.match === h.match))
  return { text: apart || findPrivate(out, terms).length ? `[text not kept: ${rules.join(', ')}]` : out, rules }
}

/** Every string in a value read from a file, keys included. */
function stringsOf(value) {
  if (typeof value === 'string') return [value]
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, one]) => [key, ...stringsOf(one)])
}

/** A terminal's rows as one line, white space as one space. A row that takes
 *  the terminal's whole width (`cols` cells; `ends`: the cells each row takes,
 *  its count of characters where not given) goes on in the next with nothing
 *  between, so a path or a name the terminal wrapped is whole again. Every
 *  other row is followed by a space, and with no width given every row is. */
function joinRows(rows, cols, ends = []) {
  const full = (r, i) => cols > 0 && (ends[i] ?? r.length) >= cols
  return oneSpaced(rows.map((r, i) => (full(r, i) ? r : `${r} `)).join('')).trim()
}

/** Everything a frame draws as text, and what it draws that cannot be read.
 *  It runs in the page, so it stands on its own. */
function readFrame() {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 48 && r.height > 48 && el.checkVisibility() }
  const fields = [...document.querySelectorAll('input, textarea, select')].filter((el) => el.type !== 'password' && el.getClientRects().length)
  // The rows of each terminal in view, as it shows them.
  const shown = [...document.querySelectorAll('.xterm-rows')].filter(seen)
  const terminals = shown.map((el) => [...el.children].map((row) => row.textContent))
  // Each terminal's width in cells and the cells each row's drawing takes (a
  // wide character takes two). A cell's width is that of the longest piece of
  // plain characters, shared among them.
  const sizes = shown.map((el) => {
    const rows = [...el.children]
    let plain = null
    for (const row of rows) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (/^[ -~]+$/.test(node.data) && (!plain || node.data.length > plain.data.length)) plain = node
      }
    }
    if (!plain) return { cols: 0, ends: [] }
    const range = document.createRange()
    range.selectNodeContents(plain)
    const cell = range.getBoundingClientRect().width / plain.data.length
    const ends = rows.map((row) => {
      range.selectNodeContents(row)
      const drawn = range.getBoundingClientRect()
      return drawn.width ? Math.round((drawn.right - row.getBoundingClientRect().left) / cell) : 0
    })
    return { cols: Math.round(el.getBoundingClientRect().width / cell), ends }
  })
  return {
    title: document.title,
    text: document.body ? document.body.innerText : '',
    terminals,
    sizes,
    values: fields.map((el) => el.value || el.getAttribute('placeholder') || ''),
    drawn: [...document.querySelectorAll('canvas, img, video, webview, object, embed')].filter(seen).map((el) => el.tagName.toLowerCase()),
  }
}

/** Gathers the screen's text over several pictures, each line once. `page`
 *  gives the window as it is now (it changes when the app is started again). */
function reader(page) {
  const lines = new Set()
  const joined = new Set()
  const unread = new Set()
  const read = async () => {
    const now = page()
    // A web page in a session and Snap's page are pages of their own: their
    // text is read like the window's (lib/surfaces.cjs).
    const beside = []
    for (const p of surfaces.others(now)) {
      let shows = false
      try { shows = await p.evaluate(() => document.visibilityState === 'visible') } catch { unread.add('a page over the window could not be asked whether it shows') }
      if (shows) beside.push(...p.frames())
    }
    for (const frame of [...now.frames(), ...beside]) {
      let got
      try { got = await frame.evaluate(readFrame) } catch { unread.add('a frame could not be read'); continue }
      for (const part of [got.title, got.text, ...got.values]) for (const line of String(part || '').split('\n')) if (line.trim()) lines.add(line)
      for (const [i, rows] of (got.terminals || []).entries()) {
        const size = (got.sizes || [])[i] || {}
        // Joined by the width, and judged with a space at every row's end as
        // well: a program that breaks a line between two words can end a row at
        // the very edge. A line seen before is kept once.
        for (const line of [joinRows(rows, size.cols, size.ends), joinRows(rows)]) if (line) joined.add(line)
      }
      for (const tag of got.drawn) unread.add(`a ${tag} in ${frame === now.mainFrame() ? 'the window' : beside.includes(frame) ? 'a page over the window' : 'a frame'}`)
    }
  }
  return {
    read,
    text: () => [...lines].join('\n'),
    /** Each screen a terminal showed, its wrapped rows joined. */
    joined: () => [...joined],
    unread: () => [...unread].sort(),
    reset: () => { lines.clear(); joined.clear(); unread.clear() },
  }
}

/** The text files of a run. */
function textFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
    const file = path.join(dir, e.name)
    if (e.isDirectory()) return textFiles(file)
    return /\.(txt|json)$/i.test(e.name) ? [file] : []
  })
}

/** The walk file's SHA-256 a steps.json holds is a number, not words of the run:
 *  a short name of a list could stand in it by chance. */
const WALK_HASH = /("walkSha256"\s*:\s*")[0-9a-f]{64}(")/g

/** Every file of a run that holds something private, with the rules. */
function checkRun(dir, terms) {
  const out = []
  for (const file of textFiles(dir)) {
    const text = fs.readFileSync(file, 'utf8').replace(WALK_HASH, '$1$2')
    // A JSON file writes a line end inside a string as two characters.
    let inside = []
    if (/\.json$/i.test(file)) try { inside = stringsOf(JSON.parse(text)) } catch { /* judged as it stands */ }
    const { rules } = judge(path.basename(file), text, terms, inside)
    if (rules.length) out.push({ file: path.relative(dir, file), rules })
  }
  return out
}

/** The check as a command: a run's text files against the caller's own list.
 *  Without a list, or without a file, nothing was checked, and it says so. */
function command(args, env = process.env, print = console.log) {
  if (!args[0]) { print('usage: node private-text.cjs <run folder>'); return 64 }
  const terms = listTerms(env)
  if (!terms.length) { print('CCC_SHOTS_DENYLIST names no list: nothing was checked'); return 2 }
  const dir = path.resolve(args[0])
  const files = textFiles(dir)
  if (!files.length) { print('no text file in the folder: nothing was checked'); return 2 }
  const found = checkRun(dir, terms)
  for (const f of found) print(`${f.file}: ${f.rules.join(', ')}`)
  print(`${found.length} of ${files.length} text file(s) with private text; ${terms.length} name(s) from the list`)
  return found.length ? 1 : 0
}

module.exports = { INVENTED, runnerNames, listTerms, findPrivate, redact, judge, stringsOf, readFrame, reader, checkRun, command }

if (require.main === module) process.exit(command(process.argv.slice(2)))
