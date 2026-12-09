/**
 * 环境体检引擎 (`relaymux doctor`)：
 * 一次性检查 Node.js、Git、全部已注册 AI CLI / API 驱动以及宿主 MCP/DSH 配置接入状态，
 * 并生成精准的可复制建议命令。
 */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { RelayEngine } from '../core/engine.js'
import { findExecutable, probeCliVersion } from '../drivers/base.js'
import { inspectHostConfigs } from './host-config.js'

export async function runDoctor(options = {}) {
  const env = options.env || process.env
  const userHome = options.userHome || homedir()
  const engine = options.engine || new RelayEngine(options)

  const gitBin = findExecutable('git', env)
  const gitVersion = gitBin ? await probeCliVersion(gitBin, ['--version'], env) : null
  const agents = await engine.listAgents({ refresh: true })
  const hosts = inspectHostConfigs(userHome)
  const dshDir = join(userHome, '.dsh')
  const dshDetected = existsSync(dshDir)

  const realPeers = agents.filter((a) => a.available && a.kind !== 'mock')
  const recommendations = []

  if (!gitBin) {
    recommendations.push('Install Git to enable isolated Git Worktree sandboxing (`sandbox="worktree"`).')
  }
  if (realPeers.length === 0) {
    recommendations.push(
      'No external AI CLIs detected on PATH yet. Try `relaymux demo` for a zero-key local walkthrough, or install Codex / Gemini CLI / Claude Code / DSH, or configure an OpenAI-compatible/Ollama endpoint in ~/.relaymux/config.json.',
    )
  } else if (realPeers.length === 1) {
    recommendations.push(
      `Only "${realPeers[0].id}" is detected so far. Add a second peer (e.g. Gemini CLI, Codex CLI, Claude Code, or local Ollama) to unlock heterogeneous cross-model code review.`,
    )
  }

  const uninstalledHosts = hosts.filter((h) => h.hostPresent && !h.installed).map((h) => h.id)
  if (uninstalledHosts.length > 0) {
    recommendations.push(
      `Run \`relaymux install --all\` to connect RelayMux MCP into detected hosts: ${uninstalledHosts.join(', ')}.`,
    )
  }
  if (dshDetected) {
    recommendations.push(
      'DeepSeek Harness (~/.dsh) detected! Install native DSH plugin with: dsh plugin --profile web add github:z3377097916-web/relaymux',
    )
  }

  return {
    ok: true,
    runtime: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      gitAvailable: Boolean(gitBin),
      gitVersion: gitVersion || null,
      relayHome: engine.config.homeDir,
      configFileExists: existsSync(engine.config.configPath),
      dshDetected,
    },
    agents,
    hosts,
    summary: {
      totalDrivers: agents.length,
      availableRealPeers: realPeers.length,
      connectedHosts: hosts.filter((h) => h.installed).length,
    },
    recommendations,
  }
}
