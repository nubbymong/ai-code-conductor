/**
 * Cloud agents is retired in 2.1.3 and replaced in 2.2 with new features.
 * These are the words the Cloud Agents page shows, and the answer main gives
 * every request to start, retry, remove or clear an agent
 * (ipc/cloud-agent-handlers.ts). Nothing starts, and the saved agents
 * (cloud-agents.json) are kept as they are, for 2.2 to take over.
 */
export const CLOUD_AGENTS_RETIRED = 'Cloud agents is being replaced in 2.2 with new features.'
