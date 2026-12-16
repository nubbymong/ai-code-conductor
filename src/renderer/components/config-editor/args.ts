// The extra arguments as chips (2.1.3-beta.39; the approved mockup draws
// "--add-dir ../shared" and "--mcp-config .mcp.json" as two chips): a chip is
// one flag with the words after it, up to the next flag. The stored value is
// still one string, its chips joined by single spaces; the chips, Remove and
// the Startup line's count all read this one split.

/** The chips of a stored argument string, in order. A word that follows a flag and does not start with a dash belongs to that flag's chip. */
export function argChips(value: string): string[] {
  const chips: string[] = []
  for (const word of value.split(/\s+/).filter(Boolean)) {
    if (word.startsWith('-') || chips.length === 0) chips.push(word)
    else chips[chips.length - 1] += ` ${word}`
  }
  return chips
}

/** The stored string for these chips. */
export const joinChips = (chips: readonly string[]): string => chips.join(' ')
