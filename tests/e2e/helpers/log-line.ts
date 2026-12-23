/**
 * The app's log ends a line with what it is about: ` | key=value ...`
 * (src/main/debug-logger.ts). A spec that reads a line to its end takes that
 * part off first; a line's own text never holds " | ".
 */
const FIELDS = / \| [a-z]+=(?:"[^"]*"|[^\s"]+)(?: [a-z]+=(?:"[^"]*"|[^\s"]+))*(?=\r?\n|$)/g

export const withoutFields = (line: string): string => line.replace(FIELDS, '')

/** What a route line says of its machine as the log writes it (src/main/log-clean.ts, log-facts.ts): the user at the
 *  host and its port read "this machine", and the machine's short id stands after it. A pattern, for a RegExp. */
export const onMachine = (did: string): string => `through the session helper on this machine \\(${did.slice(0, 8)}\\)`
