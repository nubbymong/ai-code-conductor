/**
 * Cloud agents is retired in 2.1.3 and replaced in a later version with new features.
 * These are the words main gives in answer to every request to start, retry,
 * remove or clear an agent (ipc/cloud-agent-handlers.ts); the page that used to
 * show them is now the Orchestration preview. Nothing starts, and the saved agents
 * (cloud-agents.json) are kept as they are, for that version to take over.
 */
export const CLOUD_AGENTS_RETIRED = 'Cloud agents is being replaced in a later version with new features.'
