import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { escapeWinCmdArg, parseStructuredCliOutput } from '../src/drivers/base.js'
import { BUILTIN_CLI_DRIVERS } from '../src/drivers/cli-drivers.js'
import { createOpenAiCompatDriver } from '../src/drivers/openai-compat.js'
import { DriverRegistry } from '../src/drivers/registry.js'
import { classifyTaskIntent, selectBestAgent } from '../src/core/router.js'

test('CLI drivers construct exact safe flags for codex, gemini, claude, kimi, grok', () => {
  const byId = new Map(BUILTIN_CLI_DRIVERS.map((d) => [d.id, d]))

  // Codex: read-only & resume
  const codexInv = byId.get('codex').buildInvocation({
    prompt: 'Analyze bug',
    cwd: '/repo',
    sandbox: 'read-only',
    nativeSessionId: 'thr_123',
  })
  assert.deepEqual(codexInv.args, ['exec', 'resume', 'thr_123', '-C', '/repo', '--sandbox', 'read-only', '--json', '-'])
  assert.equal(codexInv.stdinText, 'Analyze bug')

  // Gemini: long prompt switches to stdin
  const longPrompt = 'x'.repeat(5000)
  const geminiInv = byId.get('gemini').buildInvocation({ prompt: longPrompt, sandbox: 'worktree', model: 'gemini-3-pro' })
  assert.ok(geminiInv.args.includes('--approval-mode'))
  assert.ok(geminiInv.args.includes('yolo'))
  assert.equal(geminiInv.stdinText, longPrompt)

  // Claude: read-only maps to plan, worktree maps to acceptEdits
  const claudeRo = byId.get('claude').buildInvocation({ prompt: 'Hi', sandbox: 'read-only' })
  assert.ok(claudeRo.args.includes('plan'))
  const claudeWt = byId.get('claude').buildInvocation({ prompt: 'Edit', sandbox: 'worktree' })
  assert.ok(claudeWt.args.includes('acceptEdits'))

  // Kimi: never combines -p with --auto or --yolo
  const kimiInv = byId.get('kimi').buildInvocation({ prompt: 'Summarize', sandbox: 'worktree' })
  assert.ok(kimiInv.args.includes('-p'))
  assert.ok(!kimiInv.args.includes('--auto'))
  assert.ok(!kimiInv.args.includes('--yolo'))
})

test('parseStructuredCliOutput handles JSON, Codex JSONL, and Kimi resume suffix', () => {
  const jsonParsed = parseStructuredCliOutput(JSON.stringify({ result: 'All good', session_id: 's_42' }))
  assert.equal(jsonParsed.text, 'All good')
  assert.equal(jsonParsed.nativeSessionId, 's_42')

  const jsonl = [
    JSON.stringify({ type: 'thread.started', thread_id: 'thr_99' }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Line 1' } }),
    JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Line 2' } }),
  ].join('\n')
  const jsonlParsed = parseStructuredCliOutput(jsonl)
  assert.equal(jsonlParsed.nativeSessionId, 'thr_99')
  assert.equal(jsonlParsed.text, 'Line 1\nLine 2')

  const kimiPlain = 'Answer is 2\nTo resume this session: kimi -r session_abc123'
  const kimiParsed = parseStructuredCliOutput(kimiPlain)
  assert.equal(kimiParsed.nativeSessionId, 'session_abc123')
})

test('OpenAI-compatible driver talks to local HTTP /chat/completions cleanly', async () => {
  let receivedBody = null
  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      receivedBody = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        model: 'local-qwen',
        choices: [{ message: { role: 'assistant', content: 'Hello from local Ollama mock!' } }],
        usage: { total_tokens: 18 },
      }))
    })
  })

  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port

  try {
    const driver = createOpenAiCompatDriver('local-llm', {
      baseUrl: `http://127.0.0.1:${port}/v1`,
      model: 'local-qwen',
    })
    const info = await driver.detect({})
    assert.equal(info.available, true)

    const result = await driver.invoke({ prompt: 'Say hello', timeoutMs: 5000 })
    assert.equal(result.ok, true)
    assert.equal(result.text, 'Hello from local Ollama mock!')
    assert.equal(receivedBody.model, 'local-qwen')
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('Smart router routes frontend/long-context tasks to Gemini and backend tasks to Codex while excluding caller', () => {
  const pool = [
    { id: 'codex', available: true },
    { id: 'gemini', available: true },
    { id: 'claude', available: true },
  ]
  assert.equal(classifyTaskIntent('Redesign the Tailwind CSS landing page layout').id, 'long-context-or-frontend')

  const uiPick = selectBestAgent({ prompt: 'Redesign the React Tailwind UI layout', availableAgents: pool, callerAgent: 'codex' })
  assert.equal(uiPick.agent, 'gemini')

  const backendPick = selectBestAgent({ prompt: 'Fix concurrency deadlock in SQL backend', availableAgents: pool, callerAgent: 'gemini' })
  assert.equal(backendPick.agent, 'codex')

  const noSelfPick = selectBestAgent({ prompt: 'Fix SQL concurrency bug', availableAgents: pool, callerAgent: 'codex' })
  assert.equal(noSelfPick.agent, 'claude')
})

test('escapeWinCmdArg safely quotes spaces and cmd.exe metacharacters', () => {
  assert.equal(escapeWinCmdArg('--json'), '--json')
  assert.equal(escapeWinCmdArg('Audit frontend bundle'), '"Audit frontend bundle"')
  assert.equal(escapeWinCmdArg('a&b|c'), '"a&b|c"')
  assert.equal(escapeWinCmdArg('say "hi"'), '"say \\"hi\\""')
})

test('DriverRegistry registers custom CLI agents and built-in mocks', () => {
  const registry = new DriverRegistry({
    customAgents: {
      mytool: { command: 'node', args: ['-e', 'console.log("hi")'], strengths: ['custom'] },
    },
  })
  assert.ok(registry.get('mytool'))
  assert.ok(registry.get('mock'))
  assert.ok(registry.get('codex'))
  assert.ok(registry.get('gemini'))
})
