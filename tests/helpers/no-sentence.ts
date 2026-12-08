/**
 * The UI-text rule for new surfaces (planning #565, the owner's 2026-12-08
 * "Fluff UX is creeping into the new functionality"): a surface says its
 * state and offers one-to-three-word actions; it never explains itself in a
 * sentence. 2.1.3-beta.32 plan section 5 asks every lane that draws a surface
 * to hold its text to that; lane L16 (planning #567) holds the session card,
 * the tab headers and Quick Start to it with this helper.
 *
 * What it reads is the text a user sees: every text node under `root`, except
 * the ones inside an element `data` matches, which carry the user's own data
 * (a session's name, an account, a machine, a model) and are as long as the
 * user made them. Tooltips (`title`) and screen-reader labels are not read:
 * they may say more, and say it for whoever asks.
 */
export interface NoSentenceOptions {
  /** Elements whose text is the user's own data, not the app's words. */
  data?: string
  /** The most words one piece of the app's text may have. Default 4: a
   *  state and its action ("Watchdog gave up", "Claude Code off"). */
  maxWords?: number
}

/** Each piece of the app's own text under `root` that reads as a sentence:
 *  more than `maxWords` words, or two words or more ending in a full stop,
 *  a question mark or an exclamation mark. Empty when the surface holds to
 *  the rule. */
export function sentenceProblems(root: Element, opts: NoSentenceOptions = {}): string[] {
  const maxWords = opts.maxWords ?? 4
  const problems: string[] = []
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (opts.data && parent?.closest(opts.data)) continue
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const words = text.split(' ').filter((w) => /[A-Za-z]/.test(w))
    if (words.length > maxWords) problems.push(`"${text}": ${words.length} words`)
    else if (words.length >= 2 && /[.?!]$/.test(text) && !/\.\.\.$|…$/.test(text)) problems.push(`"${text}": a sentence`)
  }
  return problems
}
