/**
 * Owner-only JSON API for the Prompt Injector settings page. It is mounted on
 * the existing DSH Web server so the browser uses the same authenticated
 * origin; no token is ever exposed to plugin code.
 */
import { MAX_FOLDERS, MAX_TEXT_LENGTH, PromptError } from './core.js'

/**
 * Upper bound for one request body. A full export can carry 100 folder prompts
 * of 20,000 characters each (up to ~12 MiB in UTF-8 plus JSON escaping), and
 * the import envelope adds a little overhead beyond the 16 MiB client file cap.
 */
export const MAX_BODY_BYTES = 20 * 1024 * 1024

/**
 * Write one JSON response with no-store and sniffing protections.
 * @param {import('node:http').ServerResponse} res - response to finish.
 * @param {number} status - HTTP status.
 * @param {unknown} body - JSON-serializable payload.
 */
function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(payload)
}

/**
 * @param {import('node:http').ServerResponse} res - response to finish.
 * @param {string} allow - allowed methods for the Allow header.
 */
function sendMethodNotAllowed(res, allow) {
  res.setHeader('allow', allow)
  sendJson(res, 405, {
    ok: false,
    error: { code: 'method-not-allowed', message: `Use ${allow}` },
  })
}

/**
 * Read and parse a bounded JSON request body.
 * @param {import('node:http').IncomingMessage} req - request body stream.
 * @param {number} limit - maximum bytes.
 * @returns {Promise<unknown>} parsed JSON.
 */
export function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers?.['content-length'])
    if (Number.isFinite(declared) && declared > limit) {
      req.resume?.()
      reject(new PromptError('payload-too-large', `Request body must be at most ${limit} bytes`, 413))
      return
    }
    const chunks = []
    let total = 0
    let oversized = false
    req.on('data', (chunk) => {
      if (oversized) return
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += bytes.length
      if (total > limit) {
        oversized = true
        chunks.length = 0
        return
      }
      chunks.push(bytes)
    })
    req.on('error', () => {
      reject(new PromptError('invalid-request', 'Request body could not be read'))
    })
    req.on('end', () => {
      if (oversized) {
        reject(new PromptError('payload-too-large', `Request body must be at most ${limit} bytes`, 413))
        return
      }
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(value)
      } catch {
        reject(new PromptError('invalid-request', 'Request body must be valid JSON'))
      }
    })
  })
}

/**
 * Validate the action envelope before touching stored prompts.
 * @param {unknown} body - parsed request JSON.
 * @returns {{action: string, [key: string]: unknown}} validated envelope.
 */
function requestOf(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new PromptError('invalid-request', 'Request body must be a JSON object')
  }
  if (typeof body.action !== 'string' || body.action === '') {
    throw new PromptError('invalid-request', 'Request body must name an action')
  }
  return body
}

/**
 * Build the HTTP handler registered for {@link API_PATH}.
 * @param {{
 *   store: {snapshot: () => any, saveGlobal: (text: unknown) => Promise<any>, saveFolder: (input: any) => Promise<any>, deleteFolder: (key: unknown) => Promise<boolean>, importState: (document: unknown, mode?: 'merge'|'replace') => Promise<any>},
 *   logger?: {warn?: (...args: unknown[]) => void, error?: (...args: unknown[]) => void},
 *   isReady?: () => boolean,
 * }} options - handler collaborators.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: {principal?: {kind?: string}}) => Promise<void>}
 */
export function createApiHandler({ store, logger, isReady = () => true }) {
  const logFailure = (error) => {
    if (error instanceof PromptError) return
    try {
      if (typeof logger?.warn === 'function') logger.warn('prompt-injector API request failed', error)
      else if (typeof logger?.error === 'function') logger.error('prompt-injector API request failed', error)
    } catch {
      /* logging must not change the API response */
    }
  }
  const rejection = (res, error) => {
    if (error instanceof PromptError) {
      sendJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } })
      return
    }
    logFailure(error)
    sendJson(res, 500, {
      ok: false,
      error: { code: 'internal', message: 'Prompt Injector could not complete the request' },
    })
  }

  return async function promptInjectorApi(req, res, peer) {
    try {
      // The route is already auth:'required'; checking the principal keeps any
      // narrower non-owner peer from reading or changing the owner's prompts.
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, {
          ok: false,
          error: { code: 'forbidden', message: 'Only an authenticated owner may manage prompt injections' },
        })
        return
      }
      if (!isReady()) {
        sendJson(res, 503, {
          ok: false,
          error: { code: 'not-ready', message: 'Prompt Injector is still starting or has stopped' },
        })
        return
      }

      if (req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          state: store.snapshot(),
          limits: { maxTextLength: MAX_TEXT_LENGTH, maxFolders: MAX_FOLDERS },
        })
        return
      }
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'GET, POST')
        return
      }

      const essence = String(req.headers?.['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
      if (essence !== 'application/json') {
        sendJson(res, 415, {
          ok: false,
          error: { code: 'unsupported-media-type', message: 'content-type must be application/json' },
        })
        return
      }

      const body = requestOf(await readJsonBody(req))
      switch (body.action) {
        case 'saveGlobal': {
          if (typeof body.text !== 'string') {
            throw new PromptError('invalid-text', 'Prompt text must be a string')
          }
          const global = await store.saveGlobal(body.text)
          sendJson(res, 200, { ok: true, state: store.snapshot(), global })
          return
        }
        case 'saveFolder': {
          if (typeof body.path !== 'string' || typeof body.text !== 'string') {
            throw new PromptError('invalid-request', 'saveFolder requires string path and text')
          }
          if (body.includeSubfolders !== undefined && typeof body.includeSubfolders !== 'boolean') {
            throw new PromptError('invalid-request', 'includeSubfolders must be a boolean')
          }
          const folder = await store.saveFolder({
            path: body.path,
            text: body.text,
            includeSubfolders: body.includeSubfolders,
          })
          sendJson(res, 200, { ok: true, state: store.snapshot(), folder })
          return
        }
        case 'deleteFolder': {
          if (typeof body.key !== 'string' || body.key === '') {
            throw new PromptError('invalid-request', 'deleteFolder requires a folder key')
          }
          const removed = await store.deleteFolder(body.key)
          sendJson(res, 200, { ok: true, state: store.snapshot(), removed })
          return
        }
        case 'importState': {
          if (body.mode !== 'merge' && body.mode !== 'replace') {
            throw new PromptError('invalid-request', 'importState requires mode "merge" or "replace"')
          }
          if (body.document === undefined) {
            throw new PromptError('invalid-request', 'importState requires a document')
          }
          const result = await store.importState(body.document, body.mode)
          sendJson(res, 200, { ok: true, state: store.snapshot(), result })
          return
        }
        default:
          throw new PromptError('invalid-action', `Unknown action: ${body.action}`)
      }
    } catch (error) {
      rejection(res, error)
    }
  }
}
