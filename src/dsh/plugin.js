/**
 * DeepSeek Harness (DSH) 原生 Cordis 插件适配器。
 *
 * 安装方式：
 *   dsh plugin --profile web add github:z3377097916-web/relaymux
 *
 * 特性：
 * - 同时兼容 npm/pnpm 常规部署与 Electron Desktop app.asar 打包部署
 * - 在 DSH 中原生注册 7 个 relay_* 工具（自动绑定 callerAgent='dsh' 防套娃自调）
 * - 严格遵守安全规范：不在 DSH 宿主暴露任何无鉴权 HTTP 路由
 * - 通过 ctx.effect 注册完整清理器，支持热重载与干净卸载
 */

import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { RelayEngine } from '../core/engine.js'

export const name = 'relaymux'
export const inject = ['tools']

let defineToolCache = null

function pickExport(mod, key) {
  const fn = (mod && mod[key]) || (mod && mod.default && mod.default[key])
  return typeof fn === 'function' ? fn : null
}

/**
 * 兼容普通 node_modules 安装与 Electron app.asar 打包运行的 DSH 模块加载器。
 */
export async function loadHarnessModule(specifier) {
  const errors = []
  try {
    return await import(specifier)
  } catch (error) {
    errors.push(`direct import: ${error && error.code ? error.code : String(error && error.message)}`)
  }

  const bases = []
  if (process.argv[1]) bases.push(process.argv[1])
  if (process.argv[2]) bases.push(join(process.argv[2], '_'))
  bases.push(process.execPath)

  for (const base of bases) {
    try {
      const resolved = createRequire(base).resolve(specifier)
      return await import(pathToFileURL(resolved).href)
    } catch (error) {
      errors.push(`${base}: ${error && error.code ? error.code : String(error && error.message)}`)
    }
  }
  throw new Error(`Unable to resolve DSH module "${specifier}": ${errors.join('; ')}`)
}

export async function loadDefineTool(customLoader) {
  if (typeof customLoader === 'function') return customLoader
  if (defineToolCache) return defineToolCache
  const mod = await loadHarnessModule('@deepseek-ai/dsh-tools')
  const fn = pickExport(mod, 'defineTool')
  if (!fn) throw new Error('@deepseek-ai/dsh-tools did not export defineTool')
  defineToolCache = fn
  return fn
}

/**
 * 构造符合 DSH defineTool 契约的 7 个原生工具定义。
 */
export function buildDshToolSpecs(engine) {
  const jsonOutput = {
    schema: {
      type: 'object',
      additionalProperties: true,
      properties: {
        ok: { type: 'boolean', required: true, description: 'Whether the relay action succeeded.' },
        summary: { type: 'string', required: true, description: 'Concise human-readable summary.' },
        dataJson: { type: 'string', required: true, description: 'Structured JSON payload.' },
      },
    },
    render: (_args, value) => [{
      type: 'text',
      text: `${value.summary}\n\n${value.dataJson}`,
    }],
  }

  const wrap = (fn) => async (args, exec) => {
    const cwd = (exec && exec.cwd) || process.cwd()
    const signal = (exec && exec.signal) || null
    try {
      const { summary, data, ok = true } = await fn(args || {}, { cwd, signal, exec })
      return {
        ok: Boolean(ok),
        summary,
        dataJson: JSON.stringify(data, null, 2),
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      return {
        ok: false,
        summary: `RelayMux error: ${msg}`,
        dataJson: JSON.stringify({
          ok: false,
          code: error && error.code ? error.code : 'RELAY_ERROR',
          error: msg,
        }, null, 2),
      }
    }
  }

  return [
    {
      name: 'relay_list_agents',
      description: 'Discover all available peer AI CLIs & API endpoints on this machine (Codex/GPT, Gemini CLI, Claude Code, Kimi, Grok, OpenCode, Hermes, OpenAI-compat, mock).',
      parameters: {
        refresh: { type: 'boolean', description: 'Force fresh PATH probe instead of using 15s cache.' },
      },
      output: jsonOutput,
      execute: wrap(async (args) => {
        const agents = await engine.listAgents({ refresh: Boolean(args.refresh) })
        const ready = agents.filter((a) => a.available).map((a) => a.id)
        return {
          ok: true,
          summary: `Detected ${ready.length}/${agents.length} available peer agent(s): ${ready.join(', ') || 'none'}.`,
          data: { agents },
        }
      }),
    },
    {
      name: 'relay_ask',
      description: 'Delegate a task from DeepSeek Harness to Codex (GPT), Gemini CLI, Claude Code, Kimi, Grok, or any peer agent. Defaults to read-only; use sandbox="worktree" for isolated Git worktree code edits.',
      parameters: {
        agent: { type: 'string', description: 'Target peer id ("auto", "codex", "gemini", "claude", "kimi", "grok", "opencode", "hermes", "mock").' },
        prompt: { type: 'string', required: true, description: 'Task instructions for the peer agent.' },
        sandbox: { type: 'string', enum: ['read-only', 'worktree', 'workspace-write'], description: 'Execution isolation mode (default: read-only).' },
        model: { type: 'string', description: 'Optional model override.' },
        session_id: { type: 'string', description: 'Optional RelayMux session id to continue.' },
        timeout_ms: { type: 'number', description: 'Optional timeout in milliseconds.' },
      },
      output: jsonOutput,
      execute: wrap(async (args, { cwd, signal }) => {
        const res = await engine.ask({
          agent: args.agent || 'auto',
          prompt: args.prompt,
          cwd,
          sandbox: args.sandbox,
          model: args.model || null,
          sessionId: args.session_id || null,
          callerAgent: 'dsh',
          timeoutMs: args.timeout_ms,
          signal,
        })
        const patchHint = res.patch ? ` | patch=${res.patch.id} (${res.patch.fileCount} files)` : ''
        return {
          ok: res.ok,
          summary: res.ok
            ? `[${res.agent}] completed in ${res.durationMs}ms (session=${res.sessionId}${patchHint}).`
            : `[${res.agent}] failed: ${res.error}`,
          data: res,
        }
      }),
    },
    {
      name: 'relay_parallel',
      description: 'Run multiple peer AI agents concurrently on the same or separate subtasks and compare outputs.',
      parameters: {
        tasksJson: { type: 'string', required: true, description: 'JSON array of task objects: [{ "agent": "gemini", "prompt": "..." }, ...].' },
        max_concurrency: { type: 'number', description: 'Max parallel workers (default 4).' },
      },
      output: jsonOutput,
      execute: wrap(async (args, { cwd }) => {
        const tasks = JSON.parse(args.tasksJson)
        const res = await engine.parallel({
          tasks,
          cwd,
          maxConcurrency: args.max_concurrency,
          callerAgent: 'dsh',
        })
        return {
          ok: res.ok,
          summary: `Parallel fan-out finished: ${res.succeeded}/${res.totalTasks} succeeded in ${res.totalDurationMs}ms.`,
          data: res,
        }
      }),
    },
    {
      name: 'relay_cross_review',
      description: 'Run an independent blind cross-model code review on current git diff using 2+ heterogeneous peer AI models.',
      parameters: {
        agents: { type: 'string', description: 'Optional comma-separated reviewer ids (e.g. "codex,gemini"). Omit to auto-pick.' },
        staged: { type: 'boolean', description: 'Review only staged git changes.' },
        focus: { type: 'string', description: 'Custom review focus areas.' },
      },
      output: jsonOutput,
      execute: wrap(async (args, { cwd }) => {
        const agentList = typeof args.agents === 'string' && args.agents.trim()
          ? args.agents.split(',').map((s) => s.trim()).filter(Boolean)
          : []
        const res = await engine.crossReview({
          agents: agentList,
          cwd,
          staged: Boolean(args.staged),
          focus: args.focus || undefined,
          callerAgent: 'dsh',
        })
        return {
          ok: res.ok,
          summary: res.consensus.summary,
          data: res,
        }
      }),
    },
    {
      name: 'relay_patches',
      description: 'List pending/applied Git worktree patches from delegated agents, or inspect the unified diff of one patch_id.',
      parameters: {
        patch_id: { type: 'string', description: 'Optional patch id to view full unified diff.' },
      },
      output: jsonOutput,
      execute: wrap(async (args) => {
        if (args.patch_id) {
          const patch = engine.getPatch(args.patch_id, true)
          if (!patch) return { ok: false, summary: `Patch not found: ${args.patch_id}`, data: { ok: false } }
          return {
            ok: true,
            summary: `Patch ${patch.id} [${patch.status}] by ${patch.agent}: ${patch.fileCount} files (+${patch.insertions}/-${patch.deletions}).`,
            data: patch,
          }
        }
        const patches = engine.listPatches(25)
        return {
          ok: true,
          summary: `Found ${patches.length} recorded worktree patch(es).`,
          data: { patches },
        }
      }),
    },
    {
      name: 'relay_apply_patch',
      description: 'Safely apply a reviewed worktree patch into the main workspace after git apply --check verification.',
      parameters: {
        patch_id: { type: 'string', required: true, description: 'Patch id to apply.' },
        dry_run: { type: 'boolean', description: 'Verify without modifying files.' },
      },
      output: jsonOutput,
      execute: wrap(async (args) => {
        const res = await engine.applyPatch(args.patch_id, { dryRun: Boolean(args.dry_run) })
        return { ok: res.ok, summary: res.message, data: res }
      }),
    },
    {
      name: 'relay_discard_patch',
      description: 'Discard a pending worktree sandbox patch without touching the main workspace.',
      parameters: {
        patch_id: { type: 'string', required: true, description: 'Patch id to discard.' },
      },
      output: jsonOutput,
      execute: wrap(async (args) => {
        const res = await engine.discardPatch(args.patch_id)
        return { ok: res.ok, summary: res.message, data: res }
      }),
    },
  ]
}

/**
 * Cordis 插件生命周期入口。
 */
export async function apply(ctx, pluginConfig = {}) {
  const logger = ctx && ctx.logger ? ctx.logger : { info: () => {}, warn: () => {} }
  const engine = pluginConfig.engine || new RelayEngine({ configOverrides: pluginConfig })

  let defineTool
  try {
    defineTool = await loadDefineTool(pluginConfig._defineTool)
  } catch (error) {
    logger.warn(`relaymux: failed to load defineTool from @deepseek-ai/dsh-tools: ${error instanceof Error ? error.message : String(error)}`)
    return { registered: 0, engine }
  }

  const specs = buildDshToolSpecs(engine)
  const disposers = []

  for (const spec of specs) {
    const toolDef = defineTool(spec)
    const dispose = ctx.tools.register(toolDef)
    if (typeof dispose === 'function') {
      disposers.push(dispose)
    }
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => {
      for (const dispose of disposers) {
        try {
          dispose()
        } catch {
          // 忽略卸载阶段次生异常
        }
      }
    })
  }

  logger.info(`relaymux: registered ${specs.length} cross-CLI delegation tools in DeepSeek Harness`)
  return { registered: specs.length, engine, disposers }
}
