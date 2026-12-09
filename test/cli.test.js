import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const __dirname = dirname(fileURLToPath(import.meta.url))
const BIN_PATH = resolve(__dirname, '../bin/relaymux.js')

async function runBin(args, homeDir) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    env: { ...process.env, RELAYMUX_HOME: homeDir, NO_COLOR: '1' },
    timeout: 20_000,
  })
}

test('CLI commands (--version, doctor, demo, ask, parallel, sessions) work end-to-end', async () => {
  const homeDir = mkdtempSync(join(tmpdir(), 'relaymux-cli-test-'))
  try {
    const ver = await runBin(['--version'], homeDir)
    assert.equal(ver.stdout.trim(), '1.0.0')

    const doc = await runBin(['doctor', '--json'], homeDir)
    const docJson = JSON.parse(doc.stdout)
    assert.equal(docJson.ok, true)
    assert.ok(docJson.agents.length >= 10)

    const demo = await runBin(['demo', '--json'], homeDir)
    const demoJson = JSON.parse(demo.stdout)
    assert.equal(demoJson.ok, true)
    assert.equal(demoJson.step3_safeApply.applied, true)
    assert.equal(demoJson.step2_blindCrossReview.reviewerCount, 2)

    const ask = await runBin(['ask', 'mock', 'Check CLI ask', '--json'], homeDir)
    const askJson = JSON.parse(ask.stdout)
    assert.equal(askJson.ok, true)
    assert.ok(askJson.sessionId)

    const parallel = await runBin(['parallel', '--agents', 'mock,mock-strict', 'Compare outputs', '--json'], homeDir)
    const parJson = JSON.parse(parallel.stdout)
    assert.equal(parJson.ok, true)
    assert.equal(parJson.succeeded, 2)

    const sess = await runBin(['sessions', '--json'], homeDir)
    const sessJson = JSON.parse(sess.stdout)
    assert.ok(sessJson.stats.totalRuns >= 3)
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})
