// 2.1.3-beta.42 (#852): the pure half of the real-CLI rights cases
// (codex-rights-conformance.ts): what a turn_context line of Codex's record
// says it may do, the rows of a menu on its screen, and what a model request
// asks of the stand-in. It reads no file and starts nothing.

export interface Rights { sandbox: string; approval: string; reviewer: string | null }

type Profile = { type?: string; file_system?: { type?: string; entries?: Array<{ access?: string }> } }
type TurnContext = { approval_policy?: unknown; approvals_reviewer?: unknown; sandbox_policy?: { type?: string }; permission_profile?: Profile }

/** The sandbox of a permission profile, in the words the older `sandbox_policy`
 *  used: the newer record holds the profile alone. */
function sandboxOfProfile(p: Profile | undefined): string {
  if (p?.type === 'disabled') return 'danger-full-access'
  if (p?.type === 'external') return 'external-sandbox'
  if (p?.type !== 'managed') return 'unknown'
  if (p.file_system?.type === 'unrestricted') return 'danger-full-access'
  return p.file_system?.entries?.some((e) => e.access === 'write') ? 'workspace-write' : 'read-only'
}

export function rightsOf(payload: object): Rights {
  const t = payload as TurnContext
  const approval = t.approval_policy
  return {
    sandbox: t.sandbox_policy?.type ?? sandboxOfProfile(t.permission_profile),
    approval: typeof approval === 'string' ? approval : JSON.stringify(approval),
    reviewer: typeof t.approvals_reviewer === 'string' ? t.approvals_reviewer : null,
  }
}

/** The turn_context lines of one record file, each with its line number. */
export function turnContextsIn(text: string): Array<{ at: number; payload: object }> {
  return text.split('\n').flatMap((line, at) => {
    try {
      const o = JSON.parse(line) as { type?: string; payload?: object }
      return o.type === 'turn_context' && o.payload ? [{ at, payload: o.payload }] : []
    } catch { return [] }
  })
}

/** A record file is named by its conversation's id (`rollout-<time>-<id>.jsonl`). */
export function conversationIdOf(file: string): string | null {
  return /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i.exec(file)?.[1] ?? null
}

/** The numbered rows of a selection menu on the screen, and the highlighted one. */
export function menuRows(lines: readonly string[]): { rows: string[]; at: number } {
  const rows: string[] = []
  let at = -1
  for (const line of lines) {
    const m = /^\s*([›>❯])?\s*\d+[.)]\s+(.*\S)\s*$/.exec(line)
    if (!m) continue
    if (m[1]) at = rows.length
    rows.push(m[2])
  }
  return { rows, at }
}

export type RightsRequest =
  | { kind: 'turn'; run: string }
  | { kind: 'search'; run: string }
  | { kind: 'tool'; run: string; call: { name: string; namespace?: string } | null }
  | { kind: 'write'; run: string; call: { name: string } | null }
  | { kind: 'result'; run: string; output: string }
  | { kind: 'other' }

type Item = { type?: string; role?: string; call_id?: string; output?: unknown; content?: unknown; tools?: Tool[] }
type Tool = { type?: string; name?: string; tools?: Array<{ name?: string }>; function?: { name?: string } }

const PROMPT = /rights (turn|tool|write) ([A-Za-z0-9-]{1,64})/
const textOf = (it: Item): string => (Array.isArray(it.content) ? it.content.map((c) => String((c as { text?: unknown }).text ?? '')).join('\n') : String(it.content ?? ''))

/** The stand-in tool server's tool (helper/probes/p20-tool-server.cjs), as this
 *  request names it: under its server's namespace, or in one flat name. */
function toolIn(tools: Tool[]): { name: string; namespace?: string } | null {
  for (const t of tools) {
    if (t.type === 'namespace' && t.name) {
      const inner = t.tools?.find((x) => x.name?.endsWith('p20_first'))
      if (inner?.name) return { name: inner.name, namespace: t.name }
    }
    const name = t.name ?? t.function?.name
    if (name?.endsWith('p20_first')) return { name }
  }
  return null
}

export function classifyRequest(body: object): RightsRequest {
  const b = body as { input?: unknown; tools?: unknown }
  const input: Item[] = Array.isArray(b.input) ? (b.input as Item[]) : []
  const at = input.map((it) => it.role === 'user' && PROMPT.test(textOf(it))).lastIndexOf(true)
  if (at < 0) return { kind: 'other' }
  const [, kind, run] = PROMPT.exec(textOf(input[at]))!
  const last = input[input.length - 1]
  if (last.type === 'function_call_output' && String(last.call_id).startsWith('call_rights_')) {
    return { kind: 'result', run, output: typeof last.output === 'string' ? last.output : JSON.stringify(last.output ?? '') }
  }
  if (last.type === 'tool_search_output' && String(last.call_id).startsWith('call_rights_')) return { kind: 'tool', run, call: toolIn(last.tools ?? []) }
  // A turn the model has answered asks nothing again.
  if (input.slice(at + 1).some((it) => it.role === 'assistant' || it.type === 'function_call')) return { kind: 'other' }
  if (kind === 'turn') return { kind: 'turn', run }
  const offered = Array.isArray(b.tools) ? (b.tools as Tool[]) : []
  // A request that offers no tool is one of Codex's own beside the turn.
  if (!offered.length) return { kind: 'other' }
  // A write is Codex's own command tool, offered by name.
  if (kind === 'write') return { kind: 'write', run, call: offered.some((t) => (t.name ?? t.function?.name) === 'exec_command') ? { name: 'exec_command' } : null }
  const call = toolIn(offered)
  // Codex defers a server's tools behind `tool_search`: search for it first.
  return !call && offered.some((t) => t.type === 'tool_search') ? { kind: 'search', run } : { kind: 'tool', run, call }
}
