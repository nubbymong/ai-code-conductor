/**
 * What each assistant is called on screen, for a page that names one before,
 * or without, the main process's provider view (whose `displayName` a page
 * prefers once it has read it). The registered package says both names;
 * tests/wp1/provider-conformance.test.ts holds the full one to main's
 * package's `displayName`, the name that view gives. An id with no package
 * registered is named by the id itself, cleaned and cut.
 */
import { unknownAssistantName, type ProviderId } from '../shared/providers'
import { tryGetRendererProvider } from './providers/core'

/** The full name: "Claude Code", "Codex". */
export function assistantName(id: string): string {
  const own = tryGetRendererProvider(id as ProviderId)
  return own ? own.pageName ?? own.displayName : unknownAssistantName(id)
}

/** The one-word name a card, a row or a terminal pane has room for: "Claude", "Codex". */
export function assistantShortName(id: string): string {
  return tryGetRendererProvider(id as ProviderId)?.shortName ?? unknownAssistantName(id)
}
