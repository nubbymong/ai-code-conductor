/**
 * A line written at a level that is a value: a service's own event, or an entry
 * its worker sent. The log's own three writers do the rest.
 */
import { logError, logInfo, logWarn } from './debug-logger'

export type LogLevelWord = 'info' | 'warn' | 'error'

export function logAt(level: LogLevelWord, message: string): void {
  if (level === 'error') logError(message)
  else if (level === 'warn') logWarn(message)
  else logInfo(message)
}
