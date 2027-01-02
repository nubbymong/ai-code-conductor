/**
 * The records of a file that is being written, one JSON object a line, as the
 * real-CLI suite's hook recorder writes them. Only a line that ends in a line
 * feed is read: a look can come part way through the last one, which is then
 * read at the next look.
 */
export function wholeJsonLines(text: string): Array<Record<string, unknown>> {
  return text.split('\n').slice(0, -1).filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
}
