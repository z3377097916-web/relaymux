/**
 * Live Mission Control 本地 Web 指挥舱服务器。
 * 安全设计（零暴露、防跨站）：
 * - 默认强制仅绑定 127.0.0.1
 * - 每次启动生成 256-bit 随机 Bearer Token（常量时间比对）
 * - 严格验证 Origin 头，拒绝任何来自第三方网页的跨站请求
 * - 提供 SSE 实时事件流 + Worktree Diff 审阅与一键 Apply/Discard + 交互式 PlayGround
 */

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RelayEngine } from '../core/engine.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DASHBOARD_TEMPLATE = readFileSync(join(__dirname, 'dashboard.html'), 'utf8')

function safeTokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function isAllowedOrigin(origin, host, port) {
  if (!origin) return true
  const allowed = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    `http://${host}:${port}`,
  ])
  return allowed.has(origin)
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > maxBytes) {
        const err = new Error('Request body exceeds 1MB limit')
        err.statusCode = 413
        rejectPromise(err)
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolvePromise({})
      try {
        resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        const err = new Error('Invalid JSON body')
        err.statusCode = 400
        rejectPromise(err)
      }
    })
    req.on('error', rejectPromise)
  })
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

function renderLockedHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>RelayMux Mission Control — Auth Required</title>
  <style>
    body { margin:0; min-height:100vh; display:grid; place-items:center; background:#090d16; color:#e2e8f0; font-family:ui-sans-serif,system-ui,sans-serif; }
    .card { width:min(420px,90vw); padding:28px; border-radius:16px; background:#111827; border:1px solid #1e293b; box-shadow:0 20px 60px rgba(0,0,0,.45); }
    h1 { margin:0 0 8px; font-size:20px; }
    p { margin:0 0 18px; color:#94a3b8; font-size:14px; line-height:1.5; }
    input { width:100%; box-sizing:border-box; padding:10px 12px; border-radius:10px; border:1px solid #334155; background:#0b1220; color:#f8fafc; font-family:ui-monospace,monospace; font-size:13px; }
    button { margin-top:12px; width:100%; padding:10px; border:0; border-radius:10px; background:linear-gradient(135deg,#38bdf8,#818cf8); color:#090d16; font-weight:700; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>RelayMux Mission Control</h1>
    <p>Local authentication is enabled to protect your machine from cross-site browser requests. Paste the session token printed in your terminal:</p>
    <form onsubmit="event.preventDefault(); location.href='/?token='+encodeURIComponent(document.getElementById('tok').value.trim())">
      <input id="tok" placeholder="64-character hex token" autocomplete="off" required />
      <button type="submit">Unlock Dashboard</button>
    </form>
  </div>
</body>
</html>`
}

export async function startMissionControl(options = {}) {
  const engine = options.engine || new RelayEngine(options)
  const host = options.host || '127.0.0.1'
  const requestedPort = options.port ?? engine.config.uiPort ?? 4318
  const authToken = options.authToken || randomBytes(32).toString('hex')
  const sseClients = new Set()

  let boundPort = requestedPort

  const broadcast = (event) => {
    const line = `data: ${JSON.stringify(event)}\n\n`
    for (const res of sseClients) {
      try {
        res.write(line)
      } catch {
        sseClients.delete(res)
      }
    }
  }
  engine.store.on('event', broadcast)

  const heartbeat = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': heartbeat\n\n')
      } catch {
        sseClients.delete(res)
      }
    }
  }, 20_000)
  if (typeof heartbeat.unref === 'function') heartbeat.unref()

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${host}:${boundPort}`)
    const origin = req.headers.origin

    // 严格校验 Origin，阻断任何第三方网页跨站调用本地接口
    if (!isAllowedOrigin(origin, host, boundPort)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden cross-origin request' })
      return
    }

    // 静态首页：只有携带合法 token 才注入前端访问令牌，否则显示安全解锁页
    if (req.method === 'GET' && url.pathname === '/') {
      const provided = url.searchParams.get('token') || ''
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      })
      if (!safeTokenMatch(provided, authToken)) {
        res.end(renderLockedHtml())
        return
      }
      const html = DASHBOARD_TEMPLATE.replace('__RELAYMUX_TOKEN__', authToken)
      res.end(html)
      return
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, service: 'relaymux-mission-control' })
      return
    }

    // /api/* 全部强制鉴权
    if (url.pathname.startsWith('/api/')) {
      const authHeader = String(req.headers.authorization || '')
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
      const queryToken = req.method === 'GET' && url.pathname === '/api/events'
        ? (url.searchParams.get('token') || '')
        : ''
      if (!safeTokenMatch(bearer || queryToken, authToken)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized: valid Bearer token required' })
        return
      }

      try {
        if (req.method === 'GET' && url.pathname === '/api/state') {
          const refresh = url.searchParams.get('refresh') === '1'
          const agents = await engine.listAgents({ refresh })
          sendJson(res, 200, {
            ok: true,
            agents,
            stats: engine.getStats(),
            runs: engine.listRuns(40),
            patches: engine.listPatches(30),
            sessions: engine.listSessions(20),
          })
          return
        }

        if (req.method === 'GET' && url.pathname === '/api/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          })
          res.write(`data: ${JSON.stringify({ type: 'connected', timestamp: new Date().toISOString() })}\n\n`)
          sseClients.add(res)
          req.on('close', () => sseClients.delete(res))
          return
        }

        if (req.method === 'POST' && url.pathname === '/api/ask') {
          const body = await readJsonBody(req)
          const result = await engine.ask({
            agent: body.agent || 'auto',
            prompt: body.prompt,
            cwd: body.cwd || process.cwd(),
            sandbox: body.sandbox || 'read-only',
            model: body.model || null,
            sessionId: body.sessionId || null,
            callerAgent: 'mission-control',
          })
          sendJson(res, 200, result)
          return
        }

        if (req.method === 'POST' && url.pathname === '/api/review') {
          const body = await readJsonBody(req)
          const result = await engine.crossReview({
            agents: Array.isArray(body.agents) ? body.agents : [],
            cwd: body.cwd || process.cwd(),
            diff: body.diff || null,
            staged: Boolean(body.staged),
            focus: body.focus || undefined,
            callerAgent: 'mission-control',
          })
          sendJson(res, 200, result)
          return
        }

        const patchDetailMatch = url.pathname.match(/^\/api\/patches\/([a-zA-Z0-9_-]+)$/)
        if (req.method === 'GET' && patchDetailMatch) {
          const patch = engine.getPatch(patchDetailMatch[1], true)
          if (!patch) return sendJson(res, 404, { ok: false, error: 'Patch not found' })
          return sendJson(res, 200, { ok: true, patch })
        }

        const patchApplyMatch = url.pathname.match(/^\/api\/patches\/([a-zA-Z0-9_-]+)\/apply$/)
        if (req.method === 'POST' && patchApplyMatch) {
          const body = await readJsonBody(req)
          const result = await engine.applyPatch(patchApplyMatch[1], { dryRun: Boolean(body.dryRun) })
          return sendJson(res, 200, result)
        }

        const patchDiscardMatch = url.pathname.match(/^\/api\/patches\/([a-zA-Z0-9_-]+)\/discard$/)
        if (req.method === 'POST' && patchDiscardMatch) {
          const result = await engine.discardPatch(patchDiscardMatch[1])
          return sendJson(res, 200, result)
        }

        sendJson(res, 404, { ok: false, error: 'API route not found' })
        return
      } catch (error) {
        const status = error && error.statusCode ? error.statusCode : 500
        sendJson(res, status, {
          ok: false,
          code: error && error.code ? error.code : 'INTERNAL_ERROR',
          error: error instanceof Error ? error.message : String(error),
        })
        return
      }
    }

    sendJson(res, 404, { ok: false, error: 'Not found' })
  })

  await new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise)
    server.listen(requestedPort, host, () => {
      server.removeListener('error', rejectPromise)
      const addr = server.address()
      boundPort = typeof addr === 'object' && addr ? addr.port : requestedPort
      resolvePromise()
    })
  })

  const baseUrl = `http://${host}:${boundPort}`
  const accessUrl = `${baseUrl}/?token=${authToken}`

  return {
    server,
    host,
    port: boundPort,
    authToken,
    baseUrl,
    accessUrl,
    close: async () => {
      clearInterval(heartbeat)
      engine.store.off('event', broadcast)
      for (const client of sseClients) {
        try {
          client.end()
        } catch {
          // 忽略
        }
      }
      sseClients.clear()
      await new Promise((resolveClose) => server.close(() => resolveClose()))
    },
  }
}
