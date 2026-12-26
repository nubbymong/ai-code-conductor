// Model definitions as data (2.1.3-beta.1): the one read of the model file,
// made once at start-up, in the background.
//
// The file lives on its own branch of the app's repository, so a new model
// needs an edit there and no release. The read is the narrow one of
// public-text-read.ts: the one host and, on it, the app's own repository, at
// most 256 KB, an answer within 5 s. What comes back is only text: it is used
// only after model-registry-data.ts has checked it.
import { REQUEST_NAME } from '../shared/app-name'
import { MODEL_DATA_FORMAT } from './model-registry-data'
import { readPublicText, type PublicTextFetch, type PublicTextRead } from './public-text-read'

/** The app's own repository on the host. The host serves every repository's
 *  files, so a redirect must stay under this path, not only on the host. */
export const MODEL_DATA_REPO_PATH = '/nubbymong/ai-code-conductor/'

/** Where the model file is read from: the `model-data` branch, which holds
 *  only model files. To add a model, edit model-registry.v1.json on that
 *  branch. The format is in the name: a later format is published as its own
 *  file beside this one, so a version that reads this format is never locked
 *  out of new models by a change it cannot read. */
export const MODEL_DATA_URL = `https://raw.githubusercontent.com${MODEL_DATA_REPO_PATH}model-data/model-registry.v${MODEL_DATA_FORMAT}.json`
export const MODEL_DATA_TIMEOUT_MS = 5000
export const MODEL_DATA_MAX_BYTES = 256 * 1024

export type ModelDataFetch = PublicTextFetch
export type ModelDataRead = PublicTextRead

/**
 * The model file's text, or why it could not be read. Never throws.
 * `fetchImpl` defaults to the main process's own fetch.
 */
export async function fetchModelDataText(
  fetchImpl: ModelDataFetch = (url, init) => fetch(url, init),
  opts: { url?: string; timeoutMs?: number } = {},
): Promise<ModelDataRead> {
  return readPublicText(fetchImpl, opts.url ?? MODEL_DATA_URL, {
    withinPath: MODEL_DATA_REPO_PATH,
    outsideReason: 'redirected out of the app\'s repository',
    maxBytes: MODEL_DATA_MAX_BYTES,
    timeoutMs: opts.timeoutMs ?? MODEL_DATA_TIMEOUT_MS,
    headers: { accept: 'application/json', 'user-agent': REQUEST_NAME },
  })
}
