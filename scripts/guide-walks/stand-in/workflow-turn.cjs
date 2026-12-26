// What the sample CLI answers when the dynamic workflows walk asks for one. Every
// line of it is made up: an assistant's own words about an invented change. The
// workflow is told to the app the way Claude Code tells it (the hooks of its
// launch and the list of what is still running), in the shapes recorded in
// tests/fixtures/b32-capture; nothing here imitates how the program prints a
// tool call, or what /workflows shows.
//
// The sample CLI is the recorder's (scripts/readme-shots/stage). The stage keeps
// its own copy in a folder it made, and this writes one more turn into that copy,
// never into the file in the repository. A copy that no longer reads as this
// expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')
const { swap } = require('../lib/swap.cjs')

// The walk's later steps rest on the running count, so the answer waits past the
// pictures of them (and the recorder's wait for it is 30 s).
const RESULT_MS = 25000

const NAME = 'promo-code-check'
const SUMMARY = 'Checks the promo code change'

const SCRIPT = [
  `export const meta = { name: '${NAME}', description: '${SUMMARY}', phases: [{ title: 'Read' }, { title: 'Check' }, { title: 'Report' }] }`,
  `phase('Check')`,
  `const out = await agent('Check the promo code change')`,
].join('\n')

const LAUNCHED = { status: 'async_launched', taskId: 'wguide001', taskType: 'local_workflow', workflowName: NAME, runId: 'wf_guide-001', summary: SUMMARY }
const RUNNING = { id: LAUNCHED.taskId, type: 'workflow', status: 'running', description: SUMMARY, name: NAME }

const CLAUDE = {
  file: 'fake-guide.js',
  asks: /\bworkflow\b/i,
  first: 'I am writing a workflow for this.',
  then: `I started a workflow called ${NAME}. It reads the change, checks it and reports back.`,
  done: 'The check is done: the code is applied once, and an expired code is refused.',
}

/** The turn, as code for the copy: it starts the workflow, ends while the workflow runs, and answers later. */
function turn() {
  const script = JSON.stringify(SCRIPT)
  const launch = `{ tool_name: 'Workflow', tool_input: { script: ${script} }, tool_use_id: 'toolu_guide_workflow' }`
  return [
    `if (${CLAUDE.asks}.test(text)) {`,
    `      hook('UserPromptSubmit', { prompt: text })`,
    `      state = 'working'; workStarted = Date.now(); drawBlock()`,
    `      setTimeout(() => { push({ type: 'text', text: ${JSON.stringify(CLAUDE.first)} }); hook('PreToolUse', ${launch}) }, 700)`,
    `      setTimeout(() => {`,
    `        hook('PostToolUse', { ...${launch}, tool_response: ${JSON.stringify(LAUNCHED)} })`,
    `        push({ type: 'text', text: ${JSON.stringify(CLAUDE.then)} }); state = 'idle'; drawBlock()`,
    `        hook('Stop', { stop_hook_active: false, background_tasks: ${JSON.stringify([RUNNING])} })`,
    `      }, 1600)`,
    `      setTimeout(() => {`,
    `        hook('UserPromptSubmit', { prompt: 'The workflow ${NAME} has finished.' })`,
    `        state = 'working'; workStarted = Date.now(); drawBlock()`,
    `        setTimeout(() => { push({ type: 'text', text: ${JSON.stringify(CLAUDE.done)} }); state = 'idle'; drawBlock(); hook('Stop', { stop_hook_active: false, background_tasks: [] }) }, 900)`,
    `      }, ${RESULT_MS})`,
    `      return`,
    `    }`,
  ].join('\n')
}

function claudeCopy(text) {
  return swap(text, "} else if (!text.startsWith('/')) {", `} else if (!text.startsWith('/')) {\n      ${turn()}`, 'the turn after a prompt')
}

/** Write the workflow turn into the stage's copy of the sample CLI. */
function add(bin) {
  const file = path.join(bin, CLAUDE.file)
  fs.writeFileSync(file, claudeCopy(fs.readFileSync(file, 'utf8')))
}

module.exports = { add, claudeCopy, CLAUDE, RUNNING, LAUNCHED }
