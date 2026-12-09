/**
 * RelayMux MCP 工具定义与统一分发器。
 * 暴露 8 个精心设计、参数简洁且语义自解释的标准 MCP 工具，供任何宿主 Agent 调用：
 * - relay_list_agents
 * - relay_ask
 * - relay_parallel
 * - relay_cross_review
 * - relay_patches
 * - relay_apply_patch
 * - relay_discard_patch
 * - relay_sessions
 */

export const MCP_TOOLS = [
  {
    name: 'relay_list_agents',
    description:
      'Discover all AI coding CLIs and API peers available on this machine (codex, gemini, claude, dsh, kimi, grok, opencode, hermes, openai-compat, mock) along with versions, strengths, and availability.',
    inputSchema: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: 'Force re-probing local binaries instead of using the 15s cache.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_ask',
    description:
      'Delegate a task to another AI CLI agent (e.g., let Codex/GPT drive Gemini CLI, or let Claude drive Codex/DSH). Safe-by-default: defaults to sandbox="read-only". Use sandbox="worktree" to let the peer edit code in an isolated Git worktree and return a reviewable patch without touching your main branch.',
    inputSchema: {
      type: 'object',
      required: ['prompt'],
      properties: {
        agent: {
          type: 'string',
          description:
            'Target peer agent id: "auto" (smart task-based routing), "gemini", "codex", "claude", "dsh", "kimi", "grok", "opencode", "hermes", "openai-compat", "mock", or any custom agent id.',
          default: 'auto',
        },
        prompt: {
          type: 'string',
          description: 'Clear task instructions to delegate to the target agent.',
        },
        sandbox: {
          type: 'string',
          enum: ['read-only', 'worktree', 'workspace-write'],
          description:
            '"read-only" (default, safest), "worktree" (isolated Git worktree producing a reviewable patch), or "workspace-write" (direct edits in cwd).',
          default: 'read-only',
        },
        cwd: {
          type: 'string',
          description: 'Working directory for the delegated task (defaults to current directory).',
        },
        model: {
          type: 'string',
          description: 'Optional model override passed through to the target CLI/API.',
        },
        session_id: {
          type: 'string',
          description: 'Optional RelayMux session id to continue a multi-turn conversation with the peer agent.',
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional relative or absolute file paths whose contents are attached (secret files auto-blocked).',
        },
        caller_agent: {
          type: 'string',
          description: 'Name of the calling host agent (used for cycle protection & auto-routing exclusion).',
        },
        timeout_ms: {
          type: 'integer',
          description: 'Execution timeout in milliseconds (default 300000).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_parallel',
    description:
      'Fan out multiple tasks in parallel across different peer AI agents (e.g., ask Codex, Gemini, and Claude simultaneously and compare their outputs side by side).',
    inputSchema: {
      type: 'object',
      required: ['tasks'],
      properties: {
        tasks: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            required: ['prompt'],
            properties: {
              label: { type: 'string' },
              agent: { type: 'string', default: 'auto' },
              prompt: { type: 'string' },
              sandbox: { type: 'string', enum: ['read-only', 'worktree', 'workspace-write'], default: 'read-only' },
              model: { type: 'string' },
              cwd: { type: 'string' },
              files: { type: 'array', items: { type: 'string' } },
            },
          },
          description: 'List of subtasks to execute concurrently.',
        },
        cwd: { type: 'string', description: 'Default working directory for tasks.' },
        max_concurrency: { type: 'integer', description: 'Maximum concurrent subprocesses (default 4).' },
        caller_agent: { type: 'string', description: 'Calling agent name for cycle protection.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_cross_review',
    description:
      'Run an independent blind cross-model code review on current git diff (or supplied diff text) across 2+ heterogeneous AI models and return a deterministic consensus verdict, score, and prioritized findings.',
    inputSchema: {
      type: 'object',
      properties: {
        agents: {
          type: 'array',
          items: { type: 'string' },
          description: 'Reviewer agent ids (omit to auto-select 2 heterogeneous installed peers).',
        },
        cwd: { type: 'string', description: 'Git repository directory to diff.' },
        diff: { type: 'string', description: 'Optional explicit unified diff text instead of reading git diff.' },
        staged: { type: 'boolean', description: 'Review only staged git changes (--cached).' },
        base_ref: { type: 'string', description: 'Optional git base ref (e.g. "main" or "HEAD~1").' },
        files: { type: 'array', items: { type: 'string' }, description: 'Restrict git diff to specific file paths.' },
        focus: { type: 'string', description: 'Review focus areas (security, correctness, performance, architecture).' },
        caller_agent: { type: 'string', description: 'Calling agent name (excluded from auto-selected reviewers).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_patches',
    description:
      'List all Git worktree sandbox patches produced by delegated agents, or inspect the full unified diff of a specific patch_id.',
    inputSchema: {
      type: 'object',
      properties: {
        patch_id: {
          type: 'string',
          description: 'Optional patch id to inspect in full detail including unified diff.',
        },
        limit: {
          type: 'integer',
          description: 'Max patches to list when patch_id is omitted (default 20).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_apply_patch',
    description:
      'Safely apply a reviewed worktree sandbox patch into the main repository after running `git apply --check`. Supports dry_run=true for conflict pre-checks.',
    inputSchema: {
      type: 'object',
      required: ['patch_id'],
      properties: {
        patch_id: { type: 'string', description: 'Patch id returned by relay_ask(sandbox="worktree").' },
        dry_run: { type: 'boolean', description: 'If true, only verify applicability without modifying files.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_discard_patch',
    description: 'Discard a pending worktree sandbox patch, leaving the main workspace completely untouched.',
    inputSchema: {
      type: 'object',
      required: ['patch_id'],
      properties: {
        patch_id: { type: 'string', description: 'Patch id to discard.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'relay_sessions',
    description: 'List recent persistent RelayMux multi-agent sessions and run telemetry for continuation or audit.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: 'Maximum sessions to return (default 20).' },
      },
      additionalProperties: false,
    },
  },
]

/**
 * 将 MCP 工具调用映射执行到 RelayEngine，并返回标准 MCP CallToolResult。
 */
export async function executeMcpTool(engine, name, rawArgs = {}) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  try {
    let data
    switch (name) {
      case 'relay_list_agents':
        data = { agents: await engine.listAgents({ refresh: Boolean(args.refresh) }) }
        break

      case 'relay_ask':
        data = await engine.ask({
          agent: args.agent || 'auto',
          prompt: args.prompt,
          cwd: args.cwd || process.cwd(),
          sandbox: args.sandbox,
          model: args.model || null,
          sessionId: args.session_id || null,
          files: args.files || [],
          callerAgent: args.caller_agent || '',
          timeoutMs: args.timeout_ms,
        })
        break

      case 'relay_parallel':
        data = await engine.parallel({
          tasks: args.tasks,
          cwd: args.cwd || process.cwd(),
          maxConcurrency: args.max_concurrency,
          callerAgent: args.caller_agent || '',
        })
        break

      case 'relay_cross_review':
        data = await engine.crossReview({
          agents: args.agents,
          cwd: args.cwd || process.cwd(),
          diff: args.diff || null,
          staged: Boolean(args.staged),
          baseRef: args.base_ref || null,
          files: args.files || [],
          focus: args.focus || undefined,
          callerAgent: args.caller_agent || '',
        })
        break

      case 'relay_patches':
        if (args.patch_id) {
          const patch = engine.getPatch(args.patch_id, true)
          if (!patch) {
            return {
              isError: true,
              content: [{ type: 'text', text: `Patch not found: ${args.patch_id}` }],
            }
          }
          data = patch
        } else {
          data = { patches: engine.listPatches(args.limit || 20) }
        }
        break

      case 'relay_apply_patch':
        data = await engine.applyPatch(args.patch_id, { dryRun: Boolean(args.dry_run) })
        break

      case 'relay_discard_patch':
        data = await engine.discardPatch(args.patch_id)
        break

      case 'relay_sessions':
        data = {
          stats: engine.getStats(),
          sessions: engine.listSessions(args.limit || 20),
          recentRuns: engine.listRuns(15),
        }
        break

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        }
    }

    return {
      isError: data && data.ok === false,
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      structuredContent: data,
    }
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: false,
              code: error && error.code ? error.code : 'TOOL_EXECUTION_ERROR',
              error: error instanceof Error ? error.message : String(error),
            },
            null,
            2,
          ),
        },
      ],
    }
  }
}
