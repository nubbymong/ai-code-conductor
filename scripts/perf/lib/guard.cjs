// Performance harness: where it may run and what it may touch (scripts/perf, see README.md).
//
// The harness starts the installed app, clicks in its window and evaluates
// code in its main process, so it runs only on the Windows test VM or on a
// GitHub-hosted Windows runner (2.1.3-beta.40, OPT40 PR 1: the measure in CI),
// only when asked to there, and only against the app launch.js started on a
// README staging root. The decisions are pure functions (the unit suite runs them
// with stand-ins: tests/unit/scripts/perf-guard.test.ts); machineModel is the
// one that asks Windows.
'use strict'

const path = require('path')
const { execFileSync } = require('child_process')

/** The opt-in the harness needs on the VM: CCC_PERF_TEST_VM=1. */
const OPT_IN = 'CCC_PERF_TEST_VM'

/**
 * Whether this is a GitHub-hosted runner: Actions sets GITHUB_ACTIONS to true
 * on every runner, and RUNNER_ENVIRONMENT to github-hosted on the ones GitHub
 * runs (self-hosted on the others). Both must say so: a desktop that sets one
 * of them by mistake is not a hosted runner.
 */
function hostedRunner(env) {
  return !!env && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
}

/**
 * Why a step that changes this machine for good may not run here, or null when it may: only a GitHub-hosted
 * Windows runner (hostedRunner on win32). ci-measure.cjs asks it before its install (an installer run
 * silently, for this user) and its measure; the test VM does not pass, as it installs builds by hand.
 */
function hostedRunnerRefusal({ platform, env }) {
  if (platform === 'win32' && hostedRunner(env)) return null
  return 'this step installs and starts builds, so it runs only on a GitHub-hosted Windows runner (GITHUB_ACTIONS=true and RUNNER_ENVIRONMENT=github-hosted); nothing was hashed, installed or run'
}

/**
 * Why the harness may not run here, or null when it may: Windows, the opt-in
 * set to 1, and either a GitHub-hosted runner (hostedRunner) or a Hyper-V
 * guest (Win32_ComputerSystem reports the model "Virtual Machine" by
 * Microsoft). A desktop that sets the opt-in by mistake, or the opt-in and
 * GITHUB_ACTIONS without RUNNER_ENVIRONMENT, or a self-hosted runner that is
 * no Hyper-V guest, is still refused by its model.
 */
function testVmRefusal({ platform, env, model, manufacturer, drawing = false }) {
  if (platform !== 'win32') return 'the harness runs only on the Windows test VM or a GitHub-hosted Windows runner'
  if (!env || env[OPT_IN] !== '1') return `${OPT_IN}=1 is not set: the harness runs only on the Windows test VM or a GitHub-hosted Windows runner, and only when asked to there`
  if (hostedRunner(env)) return null
  // What draws the window (run-matrix.cjs --drawing) changes the running window and takes minutes of a runner: not the test VM.
  if (drawing) return 'what draws the window runs only on a GitHub-hosted Windows runner (GITHUB_ACTIONS=true and RUNNER_ENVIRONMENT=github-hosted), not on the test VM'
  if (String(model || '').trim() !== 'Virtual Machine' || !/^Microsoft\b/i.test(String(manufacturer || '').trim())) {
    return `this machine (model "${model || '?'}", made by "${manufacturer || '?'}") is not a Hyper-V virtual machine: the harness runs only on the Windows test VM`
  }
  return null
}

/**
 * What kind of machine the run was on, for the report: 'GitHub-hosted runner',
 * 'Hyper-V test VM' (the opt-in set and a Hyper-V guest by its model), or
 * 'unknown'. The model and manufacturer are kept as read (null when they were
 * not), and the processor's name when it was read (the field is left out when it was not):
 * the same build under the same load has read up to 30 % apart between dispatches, even at the same clock.
 */
function machineKind({ env, model, manufacturer, processor }) {
  const m = { model: model || null, manufacturer: manufacturer || null, ...(processor ? { processor } : {}) }
  if (hostedRunner(env)) return { kind: 'GitHub-hosted runner', ...m }
  const vm = String(model || '').trim() === 'Virtual Machine' && /^Microsoft\b/i.test(String(manufacturer || '').trim())
  return { kind: vm && env && env[OPT_IN] === '1' ? 'Hyper-V test VM' : 'unknown', ...m }
}

/** This machine's model and manufacturer (Win32_ComputerSystem); empty when they cannot be read. */
function machineModel(exec = execFileSync) {
  try {
    const out = String(exec('powershell.exe', ['-NoProfile', '-Command', '$c = Get-CimInstance Win32_ComputerSystem; $c.Model + "|" + $c.Manufacturer'], { encoding: 'utf8', windowsHide: true, timeout: 30000 })).trim()
    const i = out.lastIndexOf('|')
    return i < 0 ? {} : { model: out.slice(0, i), manufacturer: out.slice(i + 1) }
  } catch {
    return {}
  }
}

/** This machine's processor, by name (Win32_Processor), whitespace squeezed; null when it cannot be read. */
function processorName(exec = execFileSync) {
  try {
    const out = String(exec('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_Processor | Select-Object -First 1).Name'], { encoding: 'utf8', windowsHide: true, timeout: 30000 })).replace(/\s+/g, ' ').trim()
    return out || null
  } catch {
    return null
  }
}

/**
 * Before attaching: the recorded app is still the process launch.js started
 * (pid, executable, start time) and holds its debug port (the stage's own
 * checkLaunchedApp), and it also holds each of `ports` (main's inspector).
 * S is scripts/readme-shots/stage/stage-root.js; deps as its checkLaunchedApp
 * takes them. Throws S.StageRefusal; returns the record.
 */
function checkStagedApp(S, rec, ports = [], deps = {}) {
  S.checkLaunchedApp(rec, deps)
  for (const p of ports) {
    if (p === rec.port) continue
    const owner = S.portOwnerPid(p, deps.platform || process.platform, deps.exec)
    if (owner !== rec.pid) {
      const by = owner === null ? 'nothing' : owner === undefined ? 'an unknown process (the port check failed)' : `pid ${owner}`
      throw new S.StageRefusal(`port ${p} is not held by the app launch.js started (pid ${rec.pid}; held by ${by})`)
    }
  }
  return rec
}

/**
 * The results folder: `given` when there is one (absolute, inside the staging
 * root, no link on its way down from the root, as the README staging's own
 * output folder), else <root>/perf-out/<stamp>. S as above. Throws
 * S.StageRefusal.
 */
function resultsDir(S, stage, given, stamp) {
  if (!given) return path.join(stage.ROOT, 'perf-out', stamp)
  if (!path.isAbsolute(given)) throw new S.StageRefusal(`--out must be an absolute path, not ${given}`)
  const p = path.resolve(given)
  if (!S.inside(p, stage.ROOT)) throw new S.StageRefusal(`--out (${p}) is not inside the staging root ${stage.ROOT}`)
  if (!S.noLinkBelow(stage.ROOT, p)) throw new S.StageRefusal(`--out (${p}) has a link on its path`)
  return p
}

module.exports = { OPT_IN, hostedRunner, hostedRunnerRefusal, testVmRefusal, machineKind, machineModel, processorName, checkStagedApp, resultsDir }
