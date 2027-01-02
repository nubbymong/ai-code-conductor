/**
 * What pty:spawn reads from the registry about a session's own assistant, for
 * a test that drives the handler and mocks too much to load the app's
 * packages: Claude Code's own facts about a start, on a stand-in session
 * provider, and a stand-in Codex package that lists the launches Codex's
 * prepares and has Codex's own options part (what a start does with its
 * options). Call it after the file's mocks; an assistant already registered is
 * left as it is.
 */
export async function registerAppPackages(): Promise<void> {
  const core = await import('../../src/main/providers/core')
  const { CAPABILITY_KEYS } = await import('../../src/shared/providers')
  const { CLAUDE_START_NEEDS } = await import('../../src/main/providers/claude/start')
  const { CODEX_OPTIONS_PART } = await import('../../src/main/providers/codex/options')
  if (!core.tryGetProvider('claude')) {
    core.registerProvider({ ...CLAUDE_START_NEEDS, id: 'claude', recordedByTranscriptBinder: true } as never)
  }
  if (!core.tryGetProviderPackage('codex')) {
    core.registerProviderPackage({
      id: 'codex',
      // Its part of a start takes every field as sent: these tests hold the handler, not Codex's field rules.
      session: { id: 'codex', spawnPart: { windowKeys: [], requires: [], parse: () => ({ ok: true, part: {} }), options: CODEX_OPTIONS_PART } },
      capabilities: Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, { state: 'unknown' }])),
      ambientAuthVariables: [],
      ownedLaunchVariables: [],
      launch: { kinds: ['session', 'review', 'background'] },
    } as never)
  }
}
