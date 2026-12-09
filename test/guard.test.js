import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildChildGuardEnv,
  checkRecursionGuard,
  ENV_CALL_CHAIN,
  ENV_DEPTH,
  isBlockedSecretFile,
  redactSecrets,
} from '../src/core/guard.js'

test('checkRecursionGuard allows first hop and builds incremented child env', () => {
  const res = checkRecursionGuard({
    targetAgent: 'gemini',
    callerAgent: 'codex',
    env: {},
    maxDepth: 2,
  })
  assert.equal(res.allowed, true)
  assert.equal(res.nextDepth, 1)
  assert.deepEqual(res.nextChain, ['codex', 'gemini'])

  const childEnv = buildChildGuardEnv({
    baseEnv: {},
    targetAgent: 'gemini',
    callerAgent: 'codex',
    runId: 'run_1',
    nextDepth: res.nextDepth,
    nextChain: res.nextChain,
  })
  assert.equal(childEnv[ENV_DEPTH], '1')
  assert.equal(childEnv[ENV_CALL_CHAIN], 'codex,gemini')
})

test('checkRecursionGuard blocks circular delegation (codex -> gemini -> codex)', () => {
  const env = {
    [ENV_DEPTH]: '1',
    [ENV_CALL_CHAIN]: 'codex,gemini',
  }
  assert.throws(
    () => checkRecursionGuard({ targetAgent: 'codex', callerAgent: 'gemini', env, maxDepth: 3 }),
    (err) => err.code === 'RECURSION_CYCLE_DETECTED',
  )
})

test('checkRecursionGuard enforces maxDepth limit', () => {
  const env = {
    [ENV_DEPTH]: '2',
    [ENV_CALL_CHAIN]: 'codex,gemini',
  }
  assert.throws(
    () => checkRecursionGuard({ targetAgent: 'claude', callerAgent: 'gemini', env, maxDepth: 2 }),
    (err) => err.code === 'RECURSION_DEPTH_EXCEEDED',
  )
})

test('redactSecrets masks major API key formats and PEM blocks', () => {
  const sample = [
    'OPENAI=sk-proj-1234567890abcdef1234567890abcdef',
    'ANTHROPIC=sk-ant-api03-abcdef1234567890abcdef',
    'GITHUB=ghp_1234567890abcdefghij123456',
    'GOOGLE=AIzaSyA1234567890abcdefghijklmno12345',
    'AWS=AKIAIOSFODNN7EXAMPLE',
    'Authorization: Bearer super_secret_token_value_99999',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
  ].join('\n')

  const { text, redactedCount } = redactSecrets(sample, true)
  assert.ok(redactedCount >= 7, `Expected >= 7 redactions, got ${redactedCount}`)
  assert.ok(!text.includes('1234567890abcdef1234567890'))
  assert.ok(!text.includes('MIIEpAIBAAKCAQEA'))
  assert.ok(text.includes('[REDACTED]'))
  assert.ok(text.includes('[REDACTED:PRIVATE_KEY]'))
})

test('isBlockedSecretFile rejects .env, .credentials.yaml, and SSH private keys', () => {
  assert.equal(isBlockedSecretFile('/tmp/project/.env'), true)
  assert.equal(isBlockedSecretFile('/tmp/project/.env.production'), true)
  assert.equal(isBlockedSecretFile('/Users/test/.dsh/.credentials.yaml'), true)
  assert.equal(isBlockedSecretFile('/Users/test/.ssh/id_ed25519'), true)
  assert.equal(isBlockedSecretFile('/tmp/project/src/index.js'), false)
})
