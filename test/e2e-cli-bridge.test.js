import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayEngine } from '../src/core/engine.js'

test('Real OS subprocess bridge: Codex drives Gemini CLI, persists native session_id, and propagates guard env', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relaymux-e2e-cli-'))
  const homeDir = join(dir, 'home')
  const jsScript = join(dir, 'fake-gemini.mjs')
  const isWin = process.platform === 'win32'
  const fakeGemini = isWin ? join(dir, 'fake-gemini.cmd') : join(dir, 'fake-gemini.sh')

  const body = `const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('gemini-cli 2.5.0-fake');
  process.exit(0);
}
const promptIdx = args.indexOf('-p');
const prompt = promptIdx >= 0 ? args[promptIdx + 1] : '';
const resumeIdx = args.indexOf('--resume');
const resumeId = resumeIdx >= 0 ? args[resumeIdx + 1] : null;
console.log(JSON.stringify({
  session_id: resumeId || 'gem_native_777',
  response: JSON.stringify({
    receivedPrompt: prompt,
    resumedFrom: resumeId,
    depth: process.env.RELAYMUX_DEPTH,
    chain: process.env.RELAYMUX_CALL_CHAIN,
  }),
}));
`

  if (isWin) {
    writeFileSync(jsScript, body, 'utf8')
    writeFileSync(fakeGemini, `@echo off\r\n"${process.execPath}" "${jsScript}" %*\r\n`, 'utf8')
  } else {
    writeFileSync(fakeGemini, `#!${process.execPath}\n${body}`, 'utf8')
    chmodSync(fakeGemini, 0o755)
  }

  try {
    const engine = new RelayEngine({
      homeDir,
      env: { ...process.env, RELAYMUX_GEMINI_BIN: fakeGemini },
    })

    // 第一轮：Codex 委派 Gemini
    const turn1 = await engine.ask({
      agent: 'gemini',
      callerAgent: 'codex',
      prompt: 'Audit frontend bundle',
      sandbox: 'read-only',
    })
    assert.equal(turn1.ok, true)
    assert.equal(turn1.agent, 'gemini')
    const parsed1 = JSON.parse(turn1.response)
    assert.equal(parsed1.receivedPrompt, 'Audit frontend bundle')
    assert.equal(parsed1.depth, '1')
    assert.equal(parsed1.chain, 'codex,gemini')

    // 第二轮：使用同一 sessionId 续跑，验证自动传递 --resume gem_native_777
    const turn2 = await engine.ask({
      agent: 'gemini',
      callerAgent: 'codex',
      sessionId: turn1.sessionId,
      prompt: 'Now summarize top 2 fixes',
      sandbox: 'read-only',
    })
    assert.equal(turn2.ok, true)
    const parsed2 = JSON.parse(turn2.response)
    assert.equal(parsed2.resumedFrom, 'gem_native_777')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
