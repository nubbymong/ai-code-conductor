// The temp folder of the Windows unit tests, as this step's output `dir`
// (ci.yml, test-windows-part and test-windows-build; release.yml, build-windows).
// For GitHub's runners only.
//
//   node scripts/ci/test-temp-folder.mjs <folder>   a new folder in <folder>
//   node scripts/ci/test-temp-folder.mjs            TEMP as the runner has it
//
// TEMP is on the runner's system disk, which can stand almost still for minutes;
// a test that waits for a file there then runs past its limit (#839, #924). The
// runner's own temp folder is on another disk, but it is not like a person's
// TEMP: every user of the computer can write in it, and its drive makes no 8.3
// short names. Tests need both (the app's scripts refuse a folder that is not
// private; several cases are about short names), so the new folder is given
// them, is named by its short name as the runner's TEMP is, and the step reads
// both back and fails where one is missing.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, statSync } from 'node:fs'
import { join, parse } from 'node:path'

const LONG = 'unit-tests-temp-folder'
const SHORT = 'UNIT-T~1'

const run = (program, args) => execFileSync(join(process.env.SystemRoot, 'System32', program), args, { encoding: 'utf8' }).trim()

function newFolder(base) {
  // Before the folder is made: a short name is given when a name is made.
  console.log(run('fsutil.exe', ['8dot3name', 'set', parse(base).root.slice(0, 2), '0']))
  const dir = join(base, LONG)
  mkdirSync(dir)
  // The runner's user, SYSTEM and the Administrators group, and nobody else.
  const user = /S-1-[\d-]+/.exec(run('whoami.exe', ['/user', '/fo', 'csv', '/nh']))?.[0]
  if (!user) throw new Error('whoami named no SID')
  console.log(run('icacls.exe', [dir, '/inheritance:r', '/grant:r', ...[user, 'S-1-5-18', 'S-1-5-32-544'].map((sid) => `*${sid}:(OI)(CI)F`)]))
  // Read back as the app reads a folder's rights (remote-helper/scripts-windows.ts):
  // P, nothing comes from the folder above, and each entry's last field, whose it is.
  const rights = run('WindowsPowerShell/v1.0/powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `([IO.DirectoryInfo]'${dir}').GetAccessControl().GetSecurityDescriptorSddlForm(2)`])
  console.log(rights)
  // LA is how it writes the computer's own administrator account, whose SID ends in 500.
  const allowed = [user, 'SY', 'BA', ...(user.endsWith('-500') ? ['LA'] : [])]
  const others = [...rights.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].split(';')[5]).filter((who) => !allowed.includes(who))
  if (!/^D:[A-Z]*P[A-Z]*\(/.test(rights) || others.length) throw new Error(`${dir} is not private: ${rights}`)
  const short = join(base, SHORT)
  const [a, b] = [dir, short].map((p) => statSync(p, { bigint: true, throwIfNoEntry: false }))
  if (!b || a.ino !== b.ino || a.dev !== b.dev) throw new Error(`${dir} has no short name ${SHORT}`)
  return short
}

if (process.env.GITHUB_ACTIONS !== 'true') throw new Error('for GitHub Actions only: it changes a setting of a whole drive')
const base = process.argv[2]
const dir = base ? newFolder(base) : process.env.TEMP
console.log(`TEMP for the unit tests: ${dir}`)
appendFileSync(process.env.GITHUB_OUTPUT, `dir=${dir}\n`)
