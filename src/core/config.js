/**
 * 配置管理与路径解析模块。
 * 支持环境变量覆盖、用户级配置文件 (~/.relaymux/config.json) 以及调用时显式覆盖。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_CONFIG = Object.freeze({
  defaultTimeoutMs: 300_000,
  maxDepth: 2,
  maxConcurrency: 4,
  defaultSandbox: 'read-only',
  redactSecrets: true,
  allowSelfLoop: false,
  maxContextFileBytes: 128 * 1024,
  maxOutputChars: 120_000,
  uiHost: '127.0.0.1',
  uiPort: 4318,
  customAgents: {},
  openaiCompat: {},
})

export const VALID_SANDBOX_MODES = Object.freeze(['read-only', 'worktree', 'workspace-write'])

/**
 * 解析 RelayMux 的本地状态根目录，优先读取 RELAYMUX_HOME 以便测试和隔离部署。
 */
export function resolveHomeDir(env = process.env) {
  const custom = env && typeof env.RELAYMUX_HOME === 'string' ? env.RELAYMUX_HOME.trim() : ''
  if (custom) return resolve(custom)
  return join(homedir(), '.relaymux')
}

/**
 * 确保所有运行时子目录存在，并返回标准路径映射。
 */
export function ensureDataDirs(homeDir = resolveHomeDir()) {
  const dirs = {
    home: homeDir,
    configFile: join(homeDir, 'config.json'),
    runsFile: join(homeDir, 'runs.jsonl'),
    sessionsDir: join(homeDir, 'sessions'),
    patchesDir: join(homeDir, 'patches'),
    worktreesDir: join(homeDir, 'worktrees'),
    backupsDir: join(homeDir, 'backups'),
  }
  for (const dir of [dirs.home, dirs.sessionsDir, dirs.patchesDir, dirs.worktreesDir, dirs.backupsDir]) {
    mkdirSync(dir, { recursive: true })
  }
  return dirs
}

/**
 * 读取并校验合并后的配置。
 */
export function loadConfig(options = {}) {
  const env = options.env || process.env
  const homeDir = options.homeDir || resolveHomeDir(env)
  const configPath = join(homeDir, 'config.json')

  let fileConfig = {}
  if (existsSync(configPath)) {
    try {
      const raw = readFileSync(configPath, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        fileConfig = parsed
      }
    } catch {
      // 配置文件损坏时降级使用默认配置，不阻塞核心功能启动
      fileConfig = {}
    }
  }

  const envOverrides = {}
  if (env.RELAYMUX_MAX_DEPTH !== undefined) {
    const parsed = Number.parseInt(env.RELAYMUX_MAX_DEPTH, 10)
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10) {
      envOverrides.maxDepth = parsed
    }
  }
  if (env.RELAYMUX_TIMEOUT_MS !== undefined) {
    const parsed = Number.parseInt(env.RELAYMUX_TIMEOUT_MS, 10)
    if (Number.isInteger(parsed) && parsed >= 1_000) {
      envOverrides.defaultTimeoutMs = parsed
    }
  }
  if (env.RELAYMUX_REDACT_SECRETS === 'false' || env.RELAYMUX_REDACT_SECRETS === '0') {
    envOverrides.redactSecrets = false
  }

  const merged = {
    ...DEFAULT_CONFIG,
    ...fileConfig,
    ...envOverrides,
    ...(options.overrides || {}),
    customAgents: {
      ...(fileConfig.customAgents || {}),
      ...((options.overrides && options.overrides.customAgents) || {}),
    },
    openaiCompat: {
      ...(fileConfig.openaiCompat || {}),
      ...((options.overrides && options.overrides.openaiCompat) || {}),
    },
    homeDir,
    configPath,
  }

  if (!VALID_SANDBOX_MODES.includes(merged.defaultSandbox)) {
    merged.defaultSandbox = 'read-only'
  }
  if (!Number.isInteger(merged.maxDepth) || merged.maxDepth < 1) {
    merged.maxDepth = DEFAULT_CONFIG.maxDepth
  }
  if (!Number.isInteger(merged.maxConcurrency) || merged.maxConcurrency < 1) {
    merged.maxConcurrency = DEFAULT_CONFIG.maxConcurrency
  }

  return merged
}

/**
 * 持久化保存用户配置文件（仅写入配置字段，不写入运行时派生路径）。
 */
export function saveUserConfig(configPatch, homeDir = resolveHomeDir()) {
  const dirs = ensureDataDirs(homeDir)
  let current = {}
  if (existsSync(dirs.configFile)) {
    try {
      current = JSON.parse(readFileSync(dirs.configFile, 'utf8'))
    } catch {
      current = {}
    }
  }
  const next = {
    ...current,
    ...configPatch,
  }
  delete next.homeDir
  delete next.configPath
  writeFileSync(dirs.configFile, JSON.stringify(next, null, 2) + '\n', 'utf8')
  return next
}
