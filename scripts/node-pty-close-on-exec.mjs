#!/usr/bin/env node
// Linux: a terminal closes with the app (2.1.3-beta.38, #791; ADR-051).
//
// node-pty opens each terminal with forkpty(3). Its child marks every
// descriptor from 3 close-on-exec before it starts the program, but node-pty's
// own copy of the terminal's master, in the app, is only made non-blocking.
// On Linux libuv closes nothing a child was not given, so every child the app
// starts while a terminal is open (the vision browser at boot, among others)
// holds that master for as long as it runs. When the app crashes or is
// killed, the terminal then gets no hang-up, and its CLI runs on, unseen,
// beside the session the user resumes.
//
// This script puts one line into node-pty's source before it is built: in the
// parent's case of PtyFork's non-Apple path (src/unix/pty.cc), right after
// the non-blocking check, node-pty's own SetCloseOnExec on the master, failing
// as that check fails. It sits inside #if defined(__linux__), so it is
// compiled on Linux only: macOS drops it (libuv starts every child there
// with nothing inherited), and Windows never compiles this file. Nothing
// JavaScript can reach sets a flag on an open descriptor, so the change has
// to be made to the source.
//
// Every place that builds node-pty from source runs it first, with the same
// command (node scripts/node-pty-close-on-exec.mjs): the postinstall off
// Windows; each rebuild block of ci.yml and release.yml, whose installs skip
// scripts; package:mac and package:linux. The guard in
// tests/unit/scripts/node-pty-close-on-exec.test.ts holds each to it.
//
// A tree that was built before keeps its note that it was: @electron/rebuild
// (run by the postinstall and by electron-builder, neither with --force) leaves
// a module alone when build/<Release|Debug>/.forge-meta matches the
// architecture and ABI, and node-pty itself has not changed, so the changed
// source alone would be skipped and the binary would never carry the line.
// When it writes the change the script first clears that note (both build
// types), so the next rebuild compiles it. Fresh CI and release installs have
// no build folder, so there is nothing to clear there.
//
// It knows one node-pty version. Another version, a source where the parent's
// non-blocking check is not found exactly once, or one where node-pty's own
// code already marks the parent's master (a step with nothing left to do fails,
// it does not pass) stops it with one line and a non-zero exit, and nothing is
// written. In that last case delete this script, its lines and its guard
// together (ADR-051). Run twice it changes nothing. It reads no
// argument; it writes one file and clears two notes (build/Release and
// build/Debug, .forge-meta), all under this checkout's node_modules/node-pty.

import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isThisScript } from './postinstall-native.mjs'

const SCRIPT = fileURLToPath(import.meta.url)
const ROOT = path.resolve(path.dirname(SCRIPT), '..')
const NAME = 'node-pty-close-on-exec'

/** The node-pty this change is written for (package.json pins it exactly). */
export const NODE_PTY_VERSION = '1.2.0-beta.19'

/** The parent's case of PtyFork's non-Apple path: the line goes right after it. */
const PARENT = [
  '    default:',
  '      if (pty_nonblock(master) == -1) {',
  '        throw Napi::Error::New(napiEnv, "Could not set master fd to nonblocking.");',
  '      }',
].join('\n')

/** Where @electron/rebuild notes that node-pty was built, relative to node-pty's folder: one per build type. */
export const BUILT_NOTES = ['Release', 'Debug'].map((type) => path.join('build', type, '.forge-meta'))

/** What is put in after PARENT (on a line of its own). */
export const CLOSE_ON_EXEC = [
  '#if defined(__linux__)',
  '      // AI Code Conductor, scripts/node-pty-close-on-exec.mjs: no child the app starts holds the master.',
  '      if (SetCloseOnExec(master) == -1) {',
  '        throw Napi::Error::New(napiEnv, "Could not set master fd to close-on-exec.");',
  '      }',
  '#endif',
].join('\n')

const count = (text, part) => text.split(part).length - 1

/**
 * node-pty's src/unix/pty.cc with the line in. `version` is the installed
 * node-pty's. Answers `source` itself when the line is already there; throws
 * an Error with a one-line message naming node-pty for another version, or a
 * source whose parent's non-blocking check is missing or there twice, that
 * holds the line anywhere else, or whose own code marks the master itself.
 *
 * @param {string} source
 * @param {string} version
 * @returns {string}
 */
export function withCloseOnExec(source, version) {
  if (version !== NODE_PTY_VERSION) {
    throw new Error(`node-pty is ${version}, and this change is written for node-pty ${NODE_PTY_VERSION} only: if node-pty's own src/unix/pty.cc now marks the parent's master close-on-exec, delete this script, its lines and its guard (ADR-051); otherwise carry the change over`)
  }
  const anchors = count(source, PARENT)
  if (anchors !== 1) {
    throw new Error(`node-pty ${version}'s src/unix/pty.cc has the parent's non-blocking check ${anchors} times, not once: nothing was changed`)
  }
  if (source.split(CLOSE_ON_EXEC).join('').includes('SetCloseOnExec(master)')) {
    throw new Error(`node-pty ${version}'s own src/unix/pty.cc marks the terminal's master close-on-exec: delete this script, its lines and its guard (ADR-051); nothing was changed`)
  }
  const changed = `${PARENT}\n${CLOSE_ON_EXEC}`
  if (source.includes(changed)) return source
  if (source.includes(CLOSE_ON_EXEC)) {
    throw new Error(`node-pty ${version}'s src/unix/pty.cc holds the close-on-exec line away from the parent's non-blocking check: nothing was changed`)
  }
  const at = source.indexOf(PARENT) + PARENT.length
  return `${source.slice(0, at)}\n${CLOSE_ON_EXEC}${source.slice(at)}`
}

/**
 * Put the line into node-pty's source under `root` (this checkout). When it
 * changes the source it first clears node-pty's "already built" notes
 * (BUILT_NOTES; one that is not there is nothing to clear), so that the next
 * rebuild compiles the change; a note that cannot be cleared stops it before
 * anything is written, and the next run tries again. Returns the exit status:
 * 0 when the source has the line (written now, or already there), 1 when the
 * script refuses or a file does not read, clear or write; each case says one
 * line. `read`, `write`, `remove`, `log` and `error` stand in for the file
 * system and the console in a test.
 *
 * @param {{ root?: string, read?: (file: string) => string, write?: (file: string, text: string) => void, remove?: (file: string) => void, log?: (line: string) => void, error?: (line: string) => void }} [options]
 * @returns {number}
 */
export function main({ root = ROOT, read = (f) => readFileSync(f, 'utf8'), write = (f, t) => writeFileSync(f, t), remove = (f) => rmSync(f, { force: true }), log = console.log, error = console.error } = {}) {
  const dir = path.join(root, 'node_modules', 'node-pty')
  const file = path.join(dir, 'src', 'unix', 'pty.cc')
  try {
    let version
    try {
      version = JSON.parse(read(path.join(dir, 'package.json'))).version
    } catch (e) {
      throw new Error(`node-pty's package.json did not read: ${String(e?.message ?? e)}`)
    }
    let source
    try {
      source = read(file)
    } catch (e) {
      throw new Error(`node-pty's src/unix/pty.cc did not read: ${String(e?.message ?? e)}`)
    }
    const changed = withCloseOnExec(source, version)
    if (changed === source) {
      log(`${NAME}: node-pty ${version}: src/unix/pty.cc already marks the terminal's master close-on-exec on Linux`)
      return 0
    }
    // Before the write: a note that stays leaves the source unchanged, so the next run clears it again.
    for (const note of BUILT_NOTES) {
      try {
        remove(path.join(dir, note))
      } catch (e) {
        throw new Error(`node-pty's ${note.split(path.sep).join('/')} did not clear: ${String(e?.message ?? e)}`)
      }
    }
    try {
      write(file, changed)
    } catch (e) {
      throw new Error(`node-pty's src/unix/pty.cc did not write: ${String(e?.message ?? e)}`)
    }
    log(`${NAME}: node-pty ${version}: src/unix/pty.cc now marks the terminal's master close-on-exec on Linux; the next rebuild compiles it`)
    return 0
  } catch (e) {
    error(`${NAME}: ${String(e?.message ?? e).split('\n')[0]}`)
    return 1
  }
}

if (isThisScript(process.argv[1], SCRIPT)) process.exitCode = main()
