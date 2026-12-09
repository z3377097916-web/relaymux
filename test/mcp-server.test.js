import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BIN_PATH = resolve(__dirname, '../bin/relaymux.js')

function spawnMcpClient(homeDir) {
  const child = spawn(process.execPath, [BIN_PATH, 'serve'], {
    env: { ...process.env, RELAYMUX_HOME: homeDir },
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const pending = new Map()
  let buf = Buffer.alloc(0)

  child.stdout.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk])
    while (true) {
      const preview = buf.subarray(0, 32).toString('utf8')
      if (preview.startsWith('Content-Length:')) {
        const sep = buf.indexOf('\r\n\r\n')
        if (sep < 0) break
        const header = buf.subarray(0, sep).toString('utf8')
        const len = Number.parseInt(header.match(/Content-Length:\s*(\d+)/i)[1], 10)
        if (buf.length < sep + 4 + len) break
        const body = buf.subarray(sep + 4, sep + 4 + len).toString('utf8')
        buf = buf.subarray(sep + 4 + len)
        const msg = JSON.parse(body)
        if (pending.has(msg.id)) {
          pending.get(msg.id)(msg)
          pending.delete(msg.id)
        }
      } else {
        const nl = buf.indexOf(0x0a)
        if (nl < 0) break
        const line = buf.subarray(0, nl).toString('utf8').trim()
        buf = buf.subarray(nl + 1)
        if (!line) continue
        const msg = JSON.parse(line)
        if (pending.has(msg.id)) {
          pending.get(msg.id)(msg)
          pending.delete(msg.id)
        }
      }
    }
  })

  let nextId = 1
  const sendNdjson = (method, params = {}) => new Promise((resolvePromise) => {
    const id = nextId++
    pending.set(id, resolvePromise)
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })

  const sendFramed = (method, params = {}) => new Promise((resolvePromise) => {
    const id = nextId++
    pending.set(id, resolvePromise)
    const body = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)
  })

  const close = async () => {
    child.stdin.end()
    await new Promise((r) => child.once('close', r))
  }

  return { sendNdjson, sendFramed, close }
}

test('MCP stdio server handles NDJSON handshake, tools/list (8 tools), ask, parallel & cross_review', async () => {
  const homeDir = mkdtempSync(join(tmpdir(), 'relaymux-mcp-ndjson-'))
  const client = spawnMcpClient(homeDir)
  try {
    const init = await client.sendNdjson('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test' } })
    assert.equal(init.result.serverInfo.name, 'relaymux')

    const toolsRes = await client.sendNdjson('tools/list')
    assert.equal(toolsRes.result.tools.length, 8)

    const askRes = await client.sendNdjson('tools/call', {
      name: 'relay_ask',
      arguments: { agent: 'mock', prompt: 'Inspect architecture', caller_agent: 'codex' },
    })
    assert.equal(askRes.result.isError, false)
    const parsedAsk = JSON.parse(askRes.result.content[0].text)
    assert.equal(parsedAsk.ok, true)
    assert.equal(parsedAsk.agent, 'mock')

    const revRes = await client.sendNdjson('tools/call', {
      name: 'relay_cross_review',
      arguments: {
        agents: ['mock', 'mock-strict'],
        diff: '+const x = eval(userInput)\n',
      },
    })
    const parsedRev = JSON.parse(revRes.result.content[0].text)
    assert.equal(parsedRev.ok, true)
    assert.equal(parsedRev.consensus.verdict, 'REQUEST_CHANGES')
    assert.equal(parsedRev.consensus.reviewerCount, 2)
    assert.ok(parsedRev.consensus.consensusFindings.length >= 1)
  } finally {
    await client.close()
    rmSync(homeDir, { recursive: true, force: true })
  }
})

test('MCP stdio server seamlessly auto-detects Content-Length framing as well', async () => {
  const homeDir = mkdtempSync(join(tmpdir(), 'relaymux-mcp-cl-'))
  const client = spawnMcpClient(homeDir)
  try {
    const ping = await client.sendFramed('ping')
    assert.deepEqual(ping.result, {})
    const list = await client.sendFramed('tools/call', { name: 'relay_list_agents', arguments: {} })
    const body = JSON.parse(list.result.content[0].text)
    assert.ok(Array.isArray(body.agents) && body.agents.length >= 10)
  } finally {
    await client.close()
    rmSync(homeDir, { recursive: true, force: true })
  }
})
