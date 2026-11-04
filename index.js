/**
 * Host half of the APK lab.
 *
 * One loopback-only route with three operations:
 *  - info: the workspace root the panel is confined to
 *  - scan: .apk/.xapk/.apks files found under that root (bounded depth, bounded count)
 *  - note: append one analysis record to `apk-lab-notes.md` in the workspace root
 *
 * Every path is resolved through the composed filesystem provider and must stay inside
 * the workspace root; the note write is the only mutation and it is contained + version-guarded.
 */

const ROUTE = '/api/apk-lab'
const NOTE_FILE = 'apk-lab-notes.md'
const MAX_BODY = 2 * 1024 * 1024
const MAX_NOTE = 256 * 1024
const MAX_APKS = 300
const MAX_DEPTH = 3
const SKIP_DIRS = new Set(['node_modules', '.git', '.gradle', '.idea', 'build', 'dist', 'out', '.dart_tool', 'Pods', '.pnpm'])

const message = (error) => {
  const code = error && error.code ? String(error.code) + ': ' : ''
  const text = error && error.message ? error.message : String(error)
  return code + text
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

const loopback = (req) => {
  const address = String((req && req.socket && req.socket.remoteAddress) || '')
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('request body exceeds ' + MAX_BODY + ' bytes'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

const normalize = (value) => String(value).replace(/\\/g, '/').replace(/\/+$/, '')

const relativeTo = (rootPath, absolute) => {
  const root = normalize(rootPath)
  const target = normalize(absolute)
  if (target.toLowerCase() === root.toLowerCase()) return '.'
  return target.toLowerCase().startsWith(root.toLowerCase() + '/') ? target.slice(root.length + 1) : target
}

async function resolveInside(fs, root, rootPath, requested) {
  const relative = String(requested == null ? '' : requested).trim()
  const target = await fs.resolve(relative === '' ? '.' : relative, { cwd: rootPath })
  if (!fs.contains(root, target)) throw new Error('path is outside the workspace: ' + (relative || '.'))
  return target
}

async function scanApks(fs, root, workspaceRoot) {
  const found = []
  let truncated = false

  const walk = async (target, depth) => {
    if (found.length >= MAX_APKS) {
      truncated = true
      return
    }
    let entries
    try {
      entries = await fs.listDir(target)
    } catch (error) {
      return
    }
    for (const entry of entries) {
      if (found.length >= MAX_APKS) {
        truncated = true
        return
      }
      if (entry.type === 'directory') {
        if (depth >= MAX_DEPTH || SKIP_DIRS.has(entry.name)) continue
        await walk(entry.target, depth + 1)
        continue
      }
      if (entry.type !== 'file' || !/\.(apk|xapk|apks)$/i.test(entry.name)) continue
      found.push({
        path: relativeTo(workspaceRoot, fs.processPath(entry.target)),
        size: typeof entry.size === 'number' ? entry.size : null,
      })
    }
  }

  await walk(root, 0)
  found.sort((a, b) => a.path.localeCompare(b.path))
  return { apks: found, truncated }
}

async function handleOperation(wctx, body) {
  const fs = wctx.fs
  const rootPath = wctx.workingDirectory.defaultDirectory
  const root = await fs.resolve(rootPath)
  const workspaceRoot = fs.processPath(root)
  const op = String((body && body.op) || '')

  if (op === 'info') {
    return { status: 200, body: { ok: true, root: workspaceRoot, noteFile: NOTE_FILE } }
  }

  if (op === 'scan') {
    const result = await scanApks(fs, root, workspaceRoot)
    return { status: 200, body: { ok: true, root: workspaceRoot, apks: result.apks, truncated: result.truncated } }
  }

  if (op === 'note') {
    const record = String((body && body.content) == null ? '' : body.content)
    if (!record.trim()) return { status: 400, body: { ok: false, error: 'empty note' } }
    if (record.length > MAX_NOTE) {
      return { status: 413, body: { ok: false, error: 'note is larger than ' + MAX_NOTE + ' characters' } }
    }
    const target = await resolveInside(fs, root, rootPath, NOTE_FILE)
    const info = await fs.stat(target)
    if (info && info.type !== 'file') {
      return { status: 400, body: { ok: false, error: NOTE_FILE + ' is not a regular file' } }
    }
    const previous = info ? await fs.readText(target) : ''
    const prefix = previous.trim() ? previous.replace(/\s*$/, '') + '\n\n' : ''
    const next = prefix + record.replace(/\s*$/, '') + '\n'
    const outcome = await fs.writeText(
      target,
      next,
      info ? { kind: 'replaceIfVersion', version: info.version } : { kind: 'createIfAbsent' },
      undefined,
      { mode: 'workspace-write', workspaceRoot },
    )
    return {
      status: 200,
      body: { ok: true, path: NOTE_FILE, operation: outcome.operation, size: next.length },
    }
  }

  return { status: 400, body: { ok: false, error: 'unknown op: ' + op } }
}

async function handle(wctx, req, res) {
  if (!loopback(req)) return send(res, 403, { ok: false, error: 'forbidden: loopback only' })
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'method not allowed: ' + String(req.method || '') })

  let body
  try {
    body = JSON.parse(await readBody(req))
  } catch (error) {
    return send(res, 400, { ok: false, error: 'invalid request body: ' + message(error) })
  }

  try {
    const result = await handleOperation(wctx, body)
    return send(res, result.status, result.body)
  } catch (error) {
    return send(res, 400, { ok: false, error: message(error) })
  }
}

export function apply(ctx) {
  ctx.inject(['fs', 'webServer', 'workingDirectory'], (wctx) => {
    wctx.effect(() => {
      try {
        const table = wctx.webServer.exact
        if (table && typeof table.has === 'function' && table.has(ROUTE)) return () => {}
        return wctx.webServer.register({
          kind: 'exact',
          path: ROUTE,
          handler: (req, res) => handle(wctx, req, res),
        })
      } catch (error) {
        if (wctx.logger && typeof wctx.logger.warn === 'function') {
          wctx.logger.warn('[apk-lab] route registration failed: ' + message(error))
        }
        return () => {}
      }
    })
  })
}
