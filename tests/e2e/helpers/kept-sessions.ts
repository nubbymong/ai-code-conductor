/**
 * What the specs that hold a session across an app's end read of it: the session
 * helper's store (one record per holder) and the app's kept records, the app's
 * log, and the line it writes when a start takes a kept session over. Shared by
 * crash-keepers, back-after-update and update-keeps-sessions.
 */
import fs from 'node:fs'
import path from 'node:path'

export const readJson = (file: string): Record<string, unknown> | null => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }

export const jsonIn = (dir: string): Array<Record<string, unknown>> => {
  let names: string[] = []
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')) } catch { return [] }
  return names.map((n) => readJson(path.join(dir, n))).filter((r): r is Record<string, unknown> => r !== null)
}

export const appLog = (dataDir: string): string => { try { return fs.readFileSync(path.join(dataDir, 'debug', 'app.log'), 'utf8') } catch { return '' } }

export const sessionLines = (dataDir: string): string[] => appLog(dataDir).split('\n').filter((l) => l.includes('[session-helper]')).slice(-200)

/** Whether a start took `tab`'s `provider` session over from a holder, with no launch. */
export const tookOver = (dataDir: string, tab: string, provider: string): boolean => sessionLines(dataDir).some((l) => l.includes(`tab ${tab} takes over the ${provider} session`))

/** The process id of each holder the helper's store (under `helperRoot`) records. */
export const holderPids = (helperRoot: string): number[] => jsonIn(path.join(helperRoot, 'store')).map((r) => Number(r.pid)).filter((p) => p > 0)
