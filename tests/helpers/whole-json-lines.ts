/**
 * The records of a file that is being written, one JSON object a line, as the
 * real-CLI suite's hook recorder writes them.
 */
export function wholeJsonLines(text: string): Array<Record<string, unknown>> {
  return text.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
}
