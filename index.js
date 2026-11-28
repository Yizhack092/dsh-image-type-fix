/**
 * dsh-image-type-fix — host half.
 *
 * The fix itself runs in the browser half (it rewrites the media type the
 * composer declares for an upload). This half only keeps a small, loopback-only
 * status surface so the browser half can report whether the patch is live and
 * what it corrected, which is what makes the plugin verifiable without opening
 * devtools:
 *
 *   GET  /api/dsh-image-type-fix/state   → current patch state and recent events
 *   POST /api/dsh-image-type-fix/report  → the browser half reports one event
 *
 * Nothing here touches uploads, files, or model input.
 */

const STATE_ROUTE = '/api/dsh-image-type-fix/state'
const REPORT_ROUTE = '/api/dsh-image-type-fix/report'
const VERSION = '1.0.0'
const MAX_REPORT_BYTES = 8 * 1024
const MAX_EVENTS = 30

/** Process-wide view of what the last loaded page reported. */
const state = {
  version: VERSION,
  startedAt: new Date().toISOString(),
  patchedAt: null,
  clientRev: '',
  outcome: null,
  userAgent: '',
  corrections: 0,
  rejections: 0,
  events: [],
}

/**
 * Loopback-only access: these routes expose local runtime facts, not remote data.
 * @param {import('node:http').IncomingMessage} req - incoming request.
 * @returns {boolean} whether the peer is this machine.
 */
function isLoopback(req) {
  const remote = (req.socket && req.socket.remoteAddress) || ''
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1'
}

/**
 * Write one JSON response.
 * @param {import('node:http').ServerResponse} res - response to own.
 * @param {number} status - HTTP status.
 * @param {unknown} body - JSON-serializable payload.
 */
function sendJson(res, status, body) {
  const data = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(data.length),
  })
  res.end(data)
}

/**
 * Read a small JSON body without ever buffering an unbounded request.
 * @param {import('node:http').IncomingMessage} req - request carrying the body.
 * @returns {Promise<unknown>} parsed body, or undefined when it is absent or malformed.
 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_REPORT_BYTES) {
        finish(undefined)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('error', () => finish(undefined))
    req.on('end', () => {
      if (size === 0) return finish(undefined)
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(undefined)
      }
    })
  })
}

/**
 * Record one browser-side event, keeping only bounded, non-sensitive fields.
 * @param {unknown} payload - decoded report body.
 */
function record(payload) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return
  const event = typeof payload.event === 'string' ? payload.event.slice(0, 32) : 'unknown'
  const entry = {
    at: new Date().toISOString(),
    event,
  }
  if (typeof payload.declared === 'string') entry.declared = payload.declared.slice(0, 64)
  if (typeof payload.sent === 'string') entry.sent = payload.sent.slice(0, 64)
  if (typeof payload.format === 'string') entry.format = payload.format.slice(0, 16)
  if (typeof payload.name === 'string') entry.name = payload.name.slice(0, 120)
  if (typeof payload.outcome === 'string') entry.outcome = payload.outcome.slice(0, 40)
  if (typeof payload.message === 'string') entry.message = payload.message.slice(0, 240)
  if (event === 'patched') {
    state.patchedAt = entry.at
    state.outcome = entry.outcome === undefined ? 'patched' : entry.outcome
    state.clientRev = typeof payload.rev === 'string' ? payload.rev.slice(0, 16) : ''
    if (typeof payload.userAgent === 'string') state.userAgent = payload.userAgent.slice(0, 200)
  }
  if (event === 'corrected') state.corrections += 1
  if (event === 'rejected') state.rejections += 1
  state.events.push(entry)
  while (state.events.length > MAX_EVENTS) state.events.shift()
}

/**
 * Register the status routes once the web server exists.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host plugin context.
 */
export function apply(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'exact',
        path: STATE_ROUTE,
        handler: (req, res) => {
          if (!isLoopback(req)) {
            res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
            res.end('forbidden')
            return
          }
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            res.writeHead(405, { allow: 'GET, HEAD' })
            res.end()
            return
          }
          sendJson(res, 200, {
            ok: true,
            ...state,
            // The browser half of a fresh page replaces this on every load.
            patched: state.patchedAt !== null,
          })
        },
      }),
      'image-type-fix: state route',
    )

    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'exact',
        path: REPORT_ROUTE,
        handler: async (req, res) => {
          if (!isLoopback(req)) {
            res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
            res.end('forbidden')
            return
          }
          if (req.method !== 'POST') {
            res.writeHead(405, { allow: 'POST' })
            res.end()
            return
          }
          const body = await readJsonBody(req)
          record(body)
          sendJson(res, 200, { ok: true })
        },
      }),
      'image-type-fix: report route',
    )
  })
}
