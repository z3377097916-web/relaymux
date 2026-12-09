import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayEngine } from '../src/core/engine.js'
import { startMissionControl } from '../src/ui/server.js'

test('Mission Control enforces Bearer auth, blocks cross-origin requests, serves state & playground API', async () => {
  const homeDir = mkdtempSync(join(tmpdir(), 'relaymux-ui-test-'))
  const engine = new RelayEngine({ homeDir })
  const ui = await startMissionControl({ engine, host: '127.0.0.1', port: 0 })

  try {
    // 1. 无令牌请求 /api/state 必须返回 401
    const unauth = await fetch(`${ui.baseUrl}/api/state`)
    assert.equal(unauth.status, 401)

    // 2. 携带外部 Origin 请求必须返回 403（防跨站 CSRF）
    const crossOrigin = await fetch(`${ui.baseUrl}/api/state`, {
      headers: {
        Origin: 'https://evil.example.com',
        Authorization: `Bearer ${ui.authToken}`,
      },
    })
    assert.equal(crossOrigin.status, 403)

    // 3. 正确令牌请求 /api/state 成功
    const stateRes = await fetch(`${ui.baseUrl}/api/state`, {
      headers: { Authorization: `Bearer ${ui.authToken}` },
    })
    assert.equal(stateRes.status, 200)
    const state = await stateRes.json()
    assert.equal(state.ok, true)
    assert.ok(Array.isArray(state.agents) && state.agents.length >= 10)

    // 4. Playground POST /api/ask 正常工作并更新统计
    const askRes = await fetch(`${ui.baseUrl}/api/ask`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ui.authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ agent: 'mock', prompt: 'Hello Mission Control' }),
    })
    assert.equal(askRes.status, 200)
    const askData = await askRes.json()
    assert.equal(askData.ok, true)

    // 5. 未带 token 访问首页显示锁定页，带 token 渲染完整仪表板
    const lockedHtml = await (await fetch(`${ui.baseUrl}/`)).text()
    assert.match(lockedHtml, /Unlock Dashboard/)
    const unlockedHtml = await (await fetch(ui.accessUrl)).text()
    assert.match(unlockedHtml, /Peer AI Mesh Topology/)
  } finally {
    await ui.close()
    rmSync(homeDir, { recursive: true, force: true })
  }
})
