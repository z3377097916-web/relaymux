/**
 * 安全护栏模块：
 * 1. 防套娃递归熔断（深度限制 + 调用链环检测，杜绝 Codex -> Gemini -> Codex 死循环）
 * 2. 多规则敏感密钥自动脱敏防火墙
 * 3. 上下文文件读取保护（阻断常见高危私钥/凭据文件意外透传）
 */

import { basename, resolve } from 'node:path'

export const ENV_DEPTH = 'RELAYMUX_DEPTH'
export const ENV_CALL_CHAIN = 'RELAYMUX_CALL_CHAIN'
export const ENV_PARENT_RUN = 'RELAYMUX_PARENT_RUN_ID'

/**
 * 默认禁止自动注入为上下文的敏感文件名模式。
 */
const BLOCKED_SECRET_FILE_PATTERNS = [
  /^\.env($|\.)/i,
  /^\.credentials\.ya?ml$/i,
  /^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^credentials\.json$/i,
  /^secrets?\.(json|ya?ml|toml)$/i,
]

/**
 * 高置信度密钥与凭据脱敏规则集。
 */
const SECRET_PATTERNS = [
  // PEM 私钥块
  {
    name: 'pem-private-key',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:PRIVATE_KEY]',
  },
  // Anthropic API Keys
  {
    name: 'anthropic-key',
    regex: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
    replace: (m) => maskToken(m, 10, 4),
  },
  // OpenAI Project / Legacy API Keys
  {
    name: 'openai-key',
    regex: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: (m) => maskToken(m, 7, 4),
  },
  // GitHub Tokens
  {
    name: 'github-token',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{22,}\b/g,
    replace: (m) => maskToken(m, 6, 4),
  },
  // Google API Keys
  {
    name: 'google-api-key',
    regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replace: (m) => maskToken(m, 8, 4),
  },
  // AWS Access Key IDs
  {
    name: 'aws-access-key',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replace: (m) => maskToken(m, 6, 4),
  },
  // Slack Tokens
  {
    name: 'slack-token',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    replace: (m) => maskToken(m, 8, 4),
  },
  // DeepSeek / Moonshot / xAI / Bearer Headers
  {
    name: 'bearer-token',
    regex: /(Authorization\s*[:=]\s*Bearer\s+)([A-Za-z0-9._~+/=-]{16,})/gi,
    replace: (_m, prefix, secret) => `${prefix}${maskToken(secret, 4, 4)}`,
  },
  // 常见键值对里的敏感凭据（例如 api_key="...", access_token=...）
  {
    name: 'kv-secret',
    regex: /(\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key)\b\s*[:=]\s*["']?)([A-Za-z0-9._~+/=-]{16,})(["']?)/gi,
    replace: (_m, prefix, secret, suffix) => `${prefix}${maskToken(secret, 4, 4)}${suffix}`,
  },
]

function maskToken(token, keepStart = 6, keepEnd = 4) {
  if (token.length <= keepStart + keepEnd + 4) {
    return '[REDACTED]'
  }
  return `${token.slice(0, keepStart)}...${token.slice(-keepEnd)}[REDACTED]`
}

/**
 * 脱敏字符串中所有匹配的密钥，并返回是否发生了替换。
 */
export function redactSecrets(input, enabled = true) {
  if (!enabled || typeof input !== 'string' || input.length === 0) {
    return { text: input, redactedCount: 0 }
  }
  let text = input
  let redactedCount = 0
  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0
    text = text.replace(rule.regex, (...args) => {
      redactedCount += 1
      return rule.replace(...args)
    })
  }
  return { text, redactedCount }
}

/**
 * 解析当前进程所处的调用深度与链路。
 */
export function readGuardState(env = process.env) {
  const rawDepth = Number.parseInt(String(env[ENV_DEPTH] ?? '0'), 10)
  const depth = Number.isInteger(rawDepth) && rawDepth >= 0 ? rawDepth : 0
  const rawChain = typeof env[ENV_CALL_CHAIN] === 'string' ? env[ENV_CALL_CHAIN] : ''
  const chain = rawChain
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  const parentRunId = typeof env[ENV_PARENT_RUN] === 'string' ? env[ENV_PARENT_RUN].trim() : ''
  return { depth, chain, parentRunId }
}

/**
 * 在派发子 Agent 前检查递归深度限制与调用环路。
 */
export function checkRecursionGuard({
  targetAgent,
  callerAgent = '',
  env = process.env,
  maxDepth = 2,
  allowSelfLoop = false,
}) {
  const state = readGuardState(env)
  const normalizedTarget = String(targetAgent || '').trim().toLowerCase()
  const normalizedCaller = String(callerAgent || '').trim().toLowerCase()

  const effectiveChain = [...state.chain]
  if (normalizedCaller && effectiveChain[effectiveChain.length - 1] !== normalizedCaller) {
    effectiveChain.push(normalizedCaller)
  }

  if (state.depth >= maxDepth) {
    const err = new Error(
      `Recursion guard triggered: current relay depth (${state.depth}) reached maxDepth (${maxDepth}). ` +
      `Call chain: [${effectiveChain.join(' -> ') || 'root'}] -> ${normalizedTarget}.`,
    )
    err.code = 'RECURSION_DEPTH_EXCEEDED'
    err.guardState = { ...state, effectiveChain, targetAgent: normalizedTarget, maxDepth }
    throw err
  }

  if (!allowSelfLoop && normalizedTarget && effectiveChain.includes(normalizedTarget)) {
    const err = new Error(
      `Cycle guard triggered: refusing circular delegation to "${normalizedTarget}". ` +
      `Active call chain: [${effectiveChain.join(' -> ')}] -> ${normalizedTarget}.`,
    )
    err.code = 'RECURSION_CYCLE_DETECTED'
    err.guardState = { ...state, effectiveChain, targetAgent: normalizedTarget, maxDepth }
    throw err
  }

  return {
    allowed: true,
    nextDepth: state.depth + 1,
    nextChain: [...effectiveChain, normalizedTarget].filter(Boolean),
    parentRunId: state.parentRunId || null,
  }
}

/**
 * 为即将拉起的子 Agent 进程构建附带链路追踪信息的环境变量。
 */
export function buildChildGuardEnv({
  baseEnv = process.env,
  targetAgent,
  callerAgent = '',
  runId = '',
  nextDepth,
  nextChain,
}) {
  const state = readGuardState(baseEnv)
  const depth = Number.isInteger(nextDepth) ? nextDepth : state.depth + 1
  const chain = Array.isArray(nextChain)
    ? nextChain
    : [...state.chain, callerAgent, targetAgent].map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)

  return {
    ...baseEnv,
    [ENV_DEPTH]: String(depth),
    [ENV_CALL_CHAIN]: chain.join(','),
    ...(runId ? { [ENV_PARENT_RUN]: String(runId) } : {}),
  }
}

/**
 * 检查上下文文件是否属于禁止透传的高危凭据文件。
 */
export function isBlockedSecretFile(filePath) {
  const normalized = resolve(filePath)
  const name = basename(normalized)
  if (normalized.includes('/.ssh/') || normalized.includes('\\.ssh\\')) {
    return true
  }
  return BLOCKED_SECRET_FILE_PATTERNS.some((pattern) => pattern.test(name))
}
