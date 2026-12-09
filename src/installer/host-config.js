/**
 * 一键无损宿主配置安装器与卸载器。
 * 支持幂等写入与无痕回滚以下全部主流 AI Coding 客户端：
 * - codex        (~/.codex/config.toml)              [TOML 区块安全编辑，不破坏原注释]
 * - claude       (~/.claude.json)                    [JSON mcpServers]
 * - gemini       (~/.gemini/settings.json)           [JSON mcpServers]
 * - cursor       (~/.cursor/mcp.json)                [JSON mcpServers]
 * - antigravity  (~/.gemini/antigravity/mcp_config.json) [JSON mcpServers]
 *
 * 每次修改前自动备份原配置文件到 ~/.relaymux/backups/。
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureDataDirs, resolveHomeDir } from '../core/config.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const BIN_ENTRY = resolve(__dirname, '../../bin/relaymux.js')

export const SUPPORTED_HOSTS = Object.freeze(['codex', 'claude', 'gemini', 'cursor', 'antigravity'])

/**
 * 解析各宿主配置文件的绝对路径（支持注入 userHome 方便隔离单测）。
 */
export function getHostTargets(userHome = homedir()) {
  return {
    codex: {
      id: 'codex',
      name: 'OpenAI Codex CLI',
      format: 'toml',
      configPath: join(userHome, '.codex', 'config.toml'),
      detectDir: join(userHome, '.codex'),
    },
    claude: {
      id: 'claude',
      name: 'Anthropic Claude Code',
      format: 'json',
      configPath: join(userHome, '.claude.json'),
      detectDir: join(userHome, '.claude'),
    },
    gemini: {
      id: 'gemini',
      name: 'Google Gemini CLI',
      format: 'json',
      configPath: join(userHome, '.gemini', 'settings.json'),
      detectDir: join(userHome, '.gemini'),
    },
    cursor: {
      id: 'cursor',
      name: 'Cursor IDE',
      format: 'json',
      configPath: join(userHome, '.cursor', 'mcp.json'),
      detectDir: join(userHome, '.cursor'),
    },
    antigravity: {
      id: 'antigravity',
      name: 'Google Antigravity',
      format: 'json',
      configPath: join(userHome, '.gemini', 'antigravity', 'mcp_config.json'),
      detectDir: join(userHome, '.gemini', 'antigravity'),
    },
  }
}

/**
 * 生成供宿主拉起 RelayMux MCP Server 的默认启动命令。
 * 优先使用当前 Node 绝对路径 + bin/relaymux.js，确保在 GUI 客户端不依赖 shell PATH 也能稳定启动。
 */
export function buildServerEntry({ mode = 'local', nodeBin = process.execPath, binPath = BIN_ENTRY } = {}) {
  if (mode === 'npx') {
    return {
      command: 'npx',
      args: ['-y', 'relaymux', 'serve'],
    }
  }
  return {
    command: nodeBin,
    args: [binPath, 'serve'],
  }
}

function escapeTomlString(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * 幂等更新 TOML 文件中的 [mcp_servers.relaymux] 区块（保留文件其余全部内容与注释）。
 */
export function upsertCodexToml(existingText, serverEntry) {
  const cleaned = removeCodexTomlSection(existingText || '')
  const argsList = serverEntry.args.map((a) => `"${escapeTomlString(a)}"`).join(', ')
  const block = [
    '# Managed by RelayMux (safe to edit or remove via `relaymux uninstall --target codex`)',
    '[mcp_servers.relaymux]',
    `command = "${escapeTomlString(serverEntry.command)}"`,
    `args = [${argsList}]`,
    'startup_timeout_sec = 30',
  ].join('\n')

  const trimmed = cleaned.trimEnd()
  return trimmed.length > 0 ? `${trimmed}\n\n${block}\n` : `${block}\n`
}

/**
 * 从 Codex config.toml 中安全移除 [mcp_servers.relaymux] 区块。
 */
export function removeCodexTomlSection(existingText = '') {
  const lines = String(existingText).split(/\r?\n/)
  const output = []
  let skipping = false

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!skipping && trimmed === '# Managed by RelayMux (safe to edit or remove via `relaymux uninstall --target codex`)') {
      // 检查紧随其后是否是 relaymux 节，若是则一并跳过注释行
      const nextLine = (lines[i + 1] || '').trim()
      if (/^\[mcp_servers\.relaymux\]/i.test(nextLine)) {
        continue
      }
    }

    if (/^\[mcp_servers\.relaymux(?:\.[^\]]+)?\]$/i.test(trimmed)) {
      skipping = true
      continue
    }

    if (skipping && /^\[[^\]]+\]$/.test(trimmed)) {
      skipping = false
    }

    if (!skipping) {
      output.push(line)
    }
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n')
}

function backupIfExists(filePath, backupsDir, hostId) {
  if (!existsSync(filePath)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = join(backupsDir, `${hostId}-${stamp}.bak`)
  copyFileSync(filePath, backupPath)
  return backupPath
}

/**
 * 将 RelayMux MCP Server 写入指定宿主配置文件。
 */
export function installIntoHost(hostId, options = {}) {
  const targets = getHostTargets(options.userHome)
  const target = targets[hostId]
  if (!target) {
    throw new Error(`Unsupported host "${hostId}". Supported hosts: ${SUPPORTED_HOSTS.join(', ')}`)
  }

  const serverEntry = buildServerEntry(options)
  const homeDir = options.homeDir || resolveHomeDir(options.env)
  const dirs = ensureDataDirs(homeDir)
  const dryRun = Boolean(options.dryRun)
  const existed = existsSync(target.configPath)

  let nextContent = ''
  if (target.format === 'toml') {
    const raw = existed ? readFileSync(target.configPath, 'utf8') : ''
    nextContent = upsertCodexToml(raw, serverEntry)
  } else {
    let parsed = {}
    if (existed) {
      const raw = readFileSync(target.configPath, 'utf8').trim()
      if (raw) {
        parsed = JSON.parse(raw)
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Existing JSON config at ${target.configPath} is not a JSON object.`)
    }
    if (!parsed.mcpServers || typeof parsed.mcpServers !== 'object') {
      parsed.mcpServers = {}
    }
    parsed.mcpServers.relaymux = {
      command: serverEntry.command,
      args: serverEntry.args,
    }
    nextContent = JSON.stringify(parsed, null, 2) + '\n'
  }

  let backupPath = null
  if (!dryRun) {
    mkdirSync(dirname(target.configPath), { recursive: true })
    backupPath = backupIfExists(target.configPath, dirs.backupsDir, hostId)
    writeFileSync(target.configPath, nextContent, 'utf8')
  }

  return {
    ok: true,
    host: hostId,
    name: target.name,
    configPath: target.configPath,
    dryRun,
    created: !existed,
    backupPath,
    serverEntry,
  }
}

/**
 * 从指定宿主配置文件中无痕移除 RelayMux 条目。
 */
export function uninstallFromHost(hostId, options = {}) {
  const targets = getHostTargets(options.userHome)
  const target = targets[hostId]
  if (!target) {
    throw new Error(`Unsupported host "${hostId}". Supported hosts: ${SUPPORTED_HOSTS.join(', ')}`)
  }

  if (!existsSync(target.configPath)) {
    return {
      ok: true,
      host: hostId,
      name: target.name,
      configPath: target.configPath,
      changed: false,
      message: 'Config file does not exist; nothing to remove.',
    }
  }

  const homeDir = options.homeDir || resolveHomeDir(options.env)
  const dirs = ensureDataDirs(homeDir)
  const dryRun = Boolean(options.dryRun)
  const raw = readFileSync(target.configPath, 'utf8')

  let nextContent = raw
  let changed = false

  if (target.format === 'toml') {
    nextContent = removeCodexTomlSection(raw)
    changed = nextContent.trim() !== raw.trim()
  } else {
    const parsed = JSON.parse(raw)
    if (parsed && parsed.mcpServers && Object.prototype.hasOwnProperty.call(parsed.mcpServers, 'relaymux')) {
      delete parsed.mcpServers.relaymux
      nextContent = JSON.stringify(parsed, null, 2) + '\n'
      changed = true
    }
  }

  let backupPath = null
  if (changed && !dryRun) {
    backupPath = backupIfExists(target.configPath, dirs.backupsDir, `${hostId}-uninstall`)
    writeFileSync(target.configPath, nextContent, 'utf8')
  }

  return {
    ok: true,
    host: hostId,
    name: target.name,
    configPath: target.configPath,
    dryRun,
    changed,
    backupPath,
  }
}

/**
 * 检测本机各宿主配置目录存在状态以及是否已接入 RelayMux。
 */
export function inspectHostConfigs(userHome = homedir()) {
  const targets = getHostTargets(userHome)
  const results = []

  for (const host of Object.values(targets)) {
    const configExists = existsSync(host.configPath)
    const dirExists = existsSync(host.detectDir)
    let installed = false

    if (configExists) {
      try {
        const raw = readFileSync(host.configPath, 'utf8')
        if (host.format === 'toml') {
          installed = /^\[mcp_servers\.relaymux\]/m.test(raw)
        } else {
          const parsed = JSON.parse(raw)
          installed = Boolean(parsed && parsed.mcpServers && parsed.mcpServers.relaymux)
        }
      } catch {
        installed = false
      }
    }

    results.push({
      id: host.id,
      name: host.name,
      configPath: host.configPath,
      hostPresent: configExists || dirExists,
      configExists,
      installed,
    })
  }

  return results
}
