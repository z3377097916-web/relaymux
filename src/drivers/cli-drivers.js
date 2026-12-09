/**
 * 8 大主流 AI Coding CLI 精准适配器定义：
 * Codex CLI (GPT) / Gemini CLI / Claude Code / DeepSeek Harness (DSH) /
 * Kimi Code CLI / Grok CLI / OpenCode CLI / Hermes Agent CLI
 *
 * 每个适配器均声明精确的非交互参数构造、权限/沙箱映射、原生会话续跑方式与输出解析器，
 * 并且允许通过自定义命令行模板扩展新 CLI。
 */

import { findExecutable, parseStructuredCliOutput, probeCliVersion, runSubprocess } from './base.js'

function createCliDriver(spec) {
  return {
    id: spec.id,
    name: spec.name,
    vendor: spec.vendor,
    kind: 'cli',
    binary: spec.binary,
    strengths: spec.strengths,
    supportsNativeResume: Boolean(spec.supportsNativeResume),
    installHint: spec.installHint,

    async detect(env = process.env) {
      const binName = (env && env[spec.binEnvVar]) || spec.binary
      const executable = findExecutable(binName, env)
      if (!executable) {
        return {
          id: spec.id,
          name: spec.name,
          vendor: spec.vendor,
          kind: 'cli',
          available: false,
          executable: null,
          version: null,
          strengths: spec.strengths,
          installHint: spec.installHint,
        }
      }
      const version = await probeCliVersion(executable, spec.versionArgs || ['--version'], env)
      return {
        id: spec.id,
        name: spec.name,
        vendor: spec.vendor,
        kind: 'cli',
        available: true,
        executable,
        version: version || 'installed',
        strengths: spec.strengths,
        installHint: spec.installHint,
      }
    },

    buildInvocation(params) {
      return spec.buildInvocation(params)
    },

    async invoke(params) {
      const env = params.env || process.env
      const binName = env[spec.binEnvVar] || spec.binary
      const executable = findExecutable(binName, env)
      if (!executable) {
        const err = new Error(
          `Agent "${spec.id}" CLI binary "${binName}" was not found in PATH. ${spec.installHint || ''}`.trim(),
        )
        err.code = 'AGENT_NOT_INSTALLED'
        throw err
      }

      const invocation = spec.buildInvocation(params)
      const res = await runSubprocess({
        command: executable,
        args: invocation.args,
        cwd: params.cwd || process.cwd(),
        env,
        stdinText: invocation.stdinText ?? null,
        timeoutMs: params.timeoutMs,
        signal: params.signal,
      })

      const parsed = spec.parseOutput ? spec.parseOutput(res) : parseStructuredCliOutput(res.stdout)
      const ok = !res.timedOut && !res.aborted && res.exitCode === 0
      const fallbackErr = res.timedOut
        ? `Agent "${spec.id}" timed out after ${params.timeoutMs}ms`
        : res.aborted
          ? `Agent "${spec.id}" execution was aborted`
          : (res.stderr || res.stdout || `Exited with code ${res.exitCode}`).trim()

      return {
        ok,
        agent: spec.id,
        model: params.model || null,
        text: ok ? (parsed.text || res.stdout.trim()) : (parsed.text || ''),
        stderr: res.stderr.trim(),
        error: ok ? null : fallbackErr,
        exitCode: res.exitCode,
        timedOut: res.timedOut,
        durationMs: res.durationMs,
        nativeSessionId: parsed.nativeSessionId || params.nativeSessionId || null,
        commandPreview: [binName, ...invocation.args].join(' '),
      }
    },
  }
}

export const BUILTIN_CLI_DRIVERS = [
  createCliDriver({
    id: 'codex',
    name: 'OpenAI Codex CLI (GPT)',
    vendor: 'OpenAI',
    binary: 'codex',
    binEnvVar: 'RELAYMUX_CODEX_BIN',
    strengths: ['deep-coding', 'backend', 'refactoring', 'algorithms', 'code-review'],
    supportsNativeResume: true,
    installHint: 'Install via: npm install -g @openai/codex',
    buildInvocation({ prompt, cwd, sandbox = 'read-only', model, nativeSessionId }) {
      const args = ['exec']
      if (nativeSessionId) {
        args.push('resume', nativeSessionId)
      }
      if (cwd) args.push('-C', cwd)
      // 映射沙箱：read-only 默认最小权限，worktree / workspace-write 允许在指定目录写文件
      const codexSandbox = sandbox === 'read-only' ? 'read-only' : 'workspace-write'
      args.push('--sandbox', codexSandbox)
      if (model) args.push('-m', model)
      args.push('--json', '-')
      return { args, stdinText: prompt }
    },
  }),

  createCliDriver({
    id: 'gemini',
    name: 'Google Gemini CLI',
    vendor: 'Google',
    binary: 'gemini',
    binEnvVar: 'RELAYMUX_GEMINI_BIN',
    strengths: ['long-context', 'frontend-ui', 'documentation', 'architecture', 'multimodal'],
    supportsNativeResume: true,
    installHint: 'Install via: npm install -g @google/gemini-cli',
    buildInvocation({ prompt, sandbox = 'read-only', model, nativeSessionId }) {
      const args = ['--output-format', 'json']
      if (model) args.push('-m', model)
      if (nativeSessionId) args.push('--resume', nativeSessionId)
      if (sandbox !== 'read-only') {
        args.push('--approval-mode', 'yolo')
      }
      // 长提示词优先走 stdin，避免命令行长度限制
      if (prompt.length > 4000) {
        args.push('-p', 'Follow the complete task instructions provided on stdin.')
        return { args, stdinText: prompt }
      }
      args.push('-p', prompt)
      return { args, stdinText: null }
    },
  }),

  createCliDriver({
    id: 'claude',
    name: 'Anthropic Claude Code',
    vendor: 'Anthropic',
    binary: 'claude',
    binEnvVar: 'RELAYMUX_CLAUDE_BIN',
    strengths: ['deep-coding', 'debugging', 'security-audit', 'architecture', 'code-review'],
    supportsNativeResume: true,
    installHint: 'Install via: npm install -g @anthropic-ai/claude-code',
    buildInvocation({ prompt, sandbox = 'read-only', model, nativeSessionId }) {
      const args = ['-p', '--output-format', 'json']
      if (model) args.push('--model', model)
      if (nativeSessionId) args.push('--resume', nativeSessionId)
      args.push('--permission-mode', sandbox === 'read-only' ? 'plan' : 'acceptEdits')
      return { args, stdinText: prompt }
    },
  }),

  createCliDriver({
    id: 'dsh',
    name: 'DeepSeek Harness (DSH)',
    vendor: 'DeepSeek',
    binary: 'dsh',
    binEnvVar: 'RELAYMUX_DSH_BIN',
    strengths: ['cost-effective', 'coding', 'chinese-english', 'plugin-ecosystem'],
    supportsNativeResume: false,
    installHint: 'Install via: npm install -g @deepseek-ai/dsh',
    buildInvocation({ prompt, cwd, model }) {
      const args = ['run']
      if (cwd) args.push('--cwd', cwd)
      if (model) args.push('--model', model)
      args.push('--prompt', prompt)
      return { args, stdinText: null }
    },
  }),

  createCliDriver({
    id: 'kimi',
    name: 'Kimi Code CLI',
    vendor: 'Moonshot AI',
    binary: 'kimi',
    binEnvVar: 'RELAYMUX_KIMI_BIN',
    strengths: ['long-context', 'chinese-english', 'fast-coding', 'analysis'],
    supportsNativeResume: true,
    installHint: 'Install Kimi Code CLI and sign in via `kimi login`',
    buildInvocation({ prompt, model, nativeSessionId }) {
      // 注意：kimi -p 禁止与 --auto / --yolo 组合，必须严格分开
      const args = ['--output-format', 'stream-json']
      if (model) args.push('-m', model)
      if (nativeSessionId) args.push('-S', nativeSessionId)
      if (prompt.length > 4000) {
        args.push('-p', 'Read and execute the full instructions from stdin.')
        return { args, stdinText: prompt }
      }
      args.push('-p', prompt)
      return { args, stdinText: null }
    },
  }),

  createCliDriver({
    id: 'grok',
    name: 'xAI Grok CLI',
    vendor: 'xAI',
    binary: 'grok',
    binEnvVar: 'RELAYMUX_GROK_BIN',
    strengths: ['fast-response', 'full-stack', 'debugging', 'quick-lookup'],
    supportsNativeResume: true,
    installHint: 'Install Grok CLI and sign in via `grok login`',
    buildInvocation({ prompt, cwd, sandbox = 'read-only', model, nativeSessionId }) {
      const args = ['--output-format', 'json']
      if (cwd) args.push('--cwd', cwd)
      if (model) args.push('-m', model)
      if (nativeSessionId) args.push('-r', nativeSessionId)
      args.push('--permission-mode', sandbox === 'read-only' ? 'plan' : 'acceptEdits')
      if (prompt.length > 4000) {
        args.push('-p', 'Follow the complete instructions provided via stdin.')
        return { args, stdinText: prompt }
      }
      args.push('-p', prompt)
      return { args, stdinText: null }
    },
  }),

  createCliDriver({
    id: 'opencode',
    name: 'OpenCode CLI',
    vendor: 'OpenCode',
    binary: 'opencode',
    binEnvVar: 'RELAYMUX_OPENCODE_BIN',
    strengths: ['multi-provider', 'coding', 'refactoring'],
    supportsNativeResume: true,
    installHint: 'Install via: npm install -g opencode-ai',
    buildInvocation({ prompt, model, nativeSessionId }) {
      const args = ['run', '--format', 'json']
      if (model) args.push('-m', model)
      if (nativeSessionId) args.push('--session', nativeSessionId)
      args.push(prompt)
      return { args, stdinText: null }
    },
  }),

  createCliDriver({
    id: 'hermes',
    name: 'Hermes Agent CLI',
    vendor: 'Hermes',
    binary: 'hermes',
    binEnvVar: 'RELAYMUX_HERMES_BIN',
    strengths: ['autonomous-tasks', 'scripting', 'research'],
    supportsNativeResume: true,
    installHint: 'Install Hermes Agent CLI',
    buildInvocation({ prompt, model, nativeSessionId }) {
      const args = ['-Q', '--max-turns', '6']
      if (model) args.push('-m', model)
      if (nativeSessionId) args.push('--resume', nativeSessionId)
      args.push('-z', prompt)
      return { args, stdinText: null }
    },
  }),
]

/**
 * 根据用户 config.json 中的 customAgents 声明创建自定义 CLI 驱动。
 * 示例配置：{ "command": "aider", "args": ["--message", "{{prompt}}"], "strengths": ["coding"] }
 */
export function createCustomCliDriver(id, def) {
  return createCliDriver({
    id,
    name: def.name || `Custom CLI (${id})`,
    vendor: def.vendor || 'Custom',
    binary: def.command,
    binEnvVar: `RELAYMUX_${String(id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}_BIN`,
    strengths: Array.isArray(def.strengths) ? def.strengths : ['custom'],
    supportsNativeResume: false,
    versionArgs: def.versionArgs || ['--version'],
    installHint: def.installHint || `Ensure "${def.command}" is available on PATH.`,
    buildInvocation({ prompt, cwd, model }) {
      const rawArgs = Array.isArray(def.args) ? def.args : ['{{prompt}}']
      let usedPromptPlaceholder = false
      const args = rawArgs.map((arg) => {
        let out = String(arg)
        if (out.includes('{{prompt}}')) {
          usedPromptPlaceholder = true
          out = out.replaceAll('{{prompt}}', prompt)
        }
        out = out.replaceAll('{{cwd}}', cwd || process.cwd())
        out = out.replaceAll('{{model}}', model || def.defaultModel || '')
        return out
      })
      return {
        args,
        stdinText: usedPromptPlaceholder ? null : prompt,
      }
    },
  })
}
