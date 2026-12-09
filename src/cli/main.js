/**
 * RelayMux 主命令行解析与全套子命令实现：
 *   relaymux serve          启动标准 MCP stdio 服务器
 *   relaymux ui             启动实时 Web Mission Control 指挥舱
 *   relaymux doctor         体检本机 AI CLI、Git 与宿主配置接入状态
 *   relaymux install        一键无损将 RelayMux MCP 写入 Codex/Claude/Gemini/Cursor/Antigravity
 *   relaymux uninstall      一键无痕卸载宿主配置
 *   relaymux ask            向指定或自动路由的 AI 委派任务（支持 worktree 沙箱与会话续跑）
 *   relaymux parallel       多 AI 真并行对比执行
 *   relaymux review         异构多模型盲审当前 Git Diff
 *   relaymux patches        管理与合入 Worktree 沙箱补丁
 *   relaymux sessions       查看持久化会话账本与统计
 *   relaymux demo           5 秒零 API Key 全功能端到端演示（含真实 Git Worktree Diff）
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayEngine } from '../core/engine.js'
import { runDoctor } from '../installer/doctor.js'
import { installIntoHost, SUPPORTED_HOSTS, uninstallFromHost } from '../installer/host-config.js'
import { startMcpServer } from '../mcp/server.js'
import { startMissionControl } from '../ui/server.js'
import { c, colorizeDiff, renderHeader, renderTable } from './format.js'

const VERSION = '1.0.0'

const HELP_TEXT = `
${c.bold(c.cyan('⚡ RelayMux'))} ${c.dim(`v${VERSION}`)} — Zero-dependency Multi-AI CLI Multiplexer (MCP + Native DSH Plugin)

${c.bold('USAGE')}
  relaymux <command> [options]

${c.bold('COMMANDS')}
  ${c.cyan('serve')}                        Start standard MCP server on stdio (for Codex / Claude / Gemini / Cursor / Antigravity)
  ${c.cyan('ui')} [--port 4318]             Start local Live Mission Control web dashboard (127.0.0.1 + Bearer token)
  ${c.cyan('doctor')} [--json]              Inspect installed AI CLIs, Git worktree support, and host MCP configs
  ${c.cyan('install')} [--target <id|all>]  Auto-configure MCP in codex, claude, gemini, cursor, antigravity (with backups)
  ${c.cyan('uninstall')} [--target <id|all>] Cleanly remove RelayMux from host configs
  ${c.cyan('ask')} <agent|auto> <prompt>    Delegate a task to a peer agent (defaults to sandbox="read-only")
  ${c.cyan('parallel')} --agents a,b <p>    Fan out a prompt to multiple AI agents concurrently
  ${c.cyan('review')} [--agents a,b]        Run independent blind cross-model code review on current git diff
  ${c.cyan('patches')} [list|show|apply|discard]  Inspect, apply, or discard Git worktree sandbox patches
  ${c.cyan('sessions')} [--limit 20]        Show persistent relay sessions & telemetry stats
  ${c.cyan('demo')}                         Run a 5-second zero-API-key end-to-end walkthrough (Worktree + Blind Review)

${c.bold('EXAMPLES')}
  relaymux doctor
  relaymux install --all
  relaymux ask gemini "Audit src/ for memory leaks" --sandbox read-only
  relaymux ask codex "Add unit tests for router.js" --sandbox worktree
  relaymux review --agents codex,gemini --staged
  relaymux demo

${c.bold('DSH NATIVE PLUGIN')}
  dsh plugin --profile web add github:z3377097916-web/relaymux
`.trim()

/**
 * 简洁稳健的零依赖 CLI 参数解析器。
 */
export function parseArgs(argv) {
  const positionals = []
  const flags = {}
  const multiFlags = new Set(['file'])

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=')
      if (eqIdx > 2) {
        const key = token.slice(2, eqIdx)
        const val = token.slice(eqIdx + 1)
        assignFlag(flags, key, val, multiFlags)
      } else {
        const key = token.slice(2)
        const next = argv[i + 1]
        if (next !== undefined && !next.startsWith('-')) {
          assignFlag(flags, key, next, multiFlags)
          i += 1
        } else {
          flags[key] = true
        }
      }
    } else if (token.startsWith('-') && token.length === 2) {
      const shortMap = { h: 'help', v: 'version', m: 'model', s: 'sandbox', f: 'file', p: 'port', c: 'cwd' }
      const key = shortMap[token[1]] || token[1]
      const next = argv[i + 1]
      if (['help', 'version'].includes(key) || next === undefined || next.startsWith('-')) {
        flags[key] = true
      } else {
        assignFlag(flags, key, next, multiFlags)
        i += 1
      }
    } else {
      positionals.push(token)
    }
  }
  return { positionals, flags }
}

function assignFlag(flags, key, val, multiFlags) {
  if (multiFlags.has(key)) {
    if (!Array.isArray(flags[key])) flags[key] = []
    flags[key].push(val)
  } else {
    flags[key] = val
  }
}

export async function runCli(argv = process.argv.slice(2), io = {}) {
  const out = io.stdout || ((s) => process.stdout.write(`${s}\n`))
  const errOut = io.stderr || ((s) => process.stderr.write(`${s}\n`))
  const { positionals, flags } = parseArgs(argv)
  const cmd = positionals[0]

  if (flags.version || cmd === 'version') {
    out(VERSION)
    return 0
  }
  if (!cmd || cmd === 'help' || flags.help) {
    out(HELP_TEXT)
    return 0
  }

  try {
    switch (cmd) {
      case 'serve': {
        startMcpServer()
        return 0
      }

      case 'ui': {
        const port = flags.port ? Number.parseInt(String(flags.port), 10) : 4318
        const ui = await startMissionControl({ port })
        out(renderHeader('Live Mission Control Ready', `Listening strictly on ${ui.host}:${ui.port} with 256-bit session token`))
        out(`  ${c.bold('Secure URL:')} ${c.cyan(ui.accessUrl)}`)
        out(`  ${c.bold('Auth Token:')} ${c.dim(ui.authToken)}`)
        out(c.dim('\n  Press Ctrl+C to shut down cleanly.'))
        await new Promise((resolveStop) => {
          const shutdown = async () => {
            await ui.close()
            resolveStop()
          }
          process.once('SIGINT', shutdown)
          process.once('SIGTERM', shutdown)
        })
        return 0
      }

      case 'doctor': {
        const report = await runDoctor()
        if (flags.json) {
          out(JSON.stringify(report, null, 2))
          return 0
        }
        out(renderHeader(
          'Environment & Peer Mesh Doctor',
          `Node ${report.runtime.nodeVersion} · ${report.runtime.platform}/${report.runtime.arch} · ${report.runtime.gitVersion || 'Git missing'}`,
        ))
        out('\n' + c.bold('1. Registered Peer AI Drivers'))
        out(renderTable(
          ['Agent', 'Status', 'Kind', 'Version / Endpoint', 'Strengths'],
          report.agents.map((a) => [
            c.bold(a.id),
            a.available ? c.green('● ONLINE') : c.gray('○ offline'),
            a.kind,
            a.available ? (a.version || a.executable || '') : c.dim(a.installHint || ''),
            (a.strengths || []).slice(0, 3).join(', '),
          ]),
        ))
        out('\n' + c.bold('2. Host MCP Client Integrations'))
        out(renderTable(
          ['Host', 'Detected', 'RelayMux MCP', 'Config Path'],
          report.hosts.map((h) => [
            c.bold(h.id),
            h.hostPresent ? c.green('yes') : c.dim('no'),
            h.installed ? c.green('CONNECTED') : c.yellow('not connected'),
            c.dim(h.configPath),
          ]),
        ))
        out(`\n  ${c.bold('DeepSeek Harness (~/.dsh):')} ${report.runtime.dshDetected ? c.green('Detected') : c.dim('Not detected')}`)
        if (report.recommendations.length > 0) {
          out('\n' + c.bold('Recommendations'))
          for (const rec of report.recommendations) {
            out(`  ${c.cyan('→')} ${rec}`)
          }
        }
        return 0
      }

      case 'install':
      case 'uninstall': {
        const isUninstall = cmd === 'uninstall'
        const targetArg = flags.all ? 'all' : (flags.target || positionals[1] || 'all')
        const targets = targetArg === 'all'
          ? [...SUPPORTED_HOSTS]
          : String(targetArg).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

        const results = targets.map((hostId) => (
          isUninstall
            ? uninstallFromHost(hostId, { dryRun: Boolean(flags['dry-run']) })
            : installIntoHost(hostId, {
                dryRun: Boolean(flags['dry-run']),
                mode: flags.npx ? 'npx' : 'local',
              })
        ))

        if (flags.json) {
          out(JSON.stringify({ ok: true, action: cmd, results }, null, 2))
          return 0
        }

        out(renderHeader(isUninstall ? 'Host Config Uninstall' : 'Host MCP Auto-Install', flags['dry-run'] ? 'DRY-RUN mode (no files written)' : 'Automatic backups saved under ~/.relaymux/backups'))
        out(renderTable(
          ['Host', 'Status', 'Config Path', 'Backup'],
          results.map((r) => [
            c.bold(r.host),
            isUninstall
              ? (r.changed ? c.green('REMOVED') : c.dim('unchanged'))
              : (r.dryRun ? c.yellow('WOULD WRITE') : c.green('INSTALLED')),
            r.configPath,
            r.backupPath ? c.dim(r.backupPath) : c.dim('-'),
          ]),
        ))
        return 0
      }

      case 'ask': {
        const agent = positionals[1]
        const prompt = positionals.slice(2).join(' ')
        if (!agent || !prompt) {
          errOut(c.red('Usage: relaymux ask <agent|auto> <prompt> [--sandbox read-only|worktree|workspace-write]'))
          return 1
        }
        const engine = new RelayEngine()
        const res = await engine.ask({
          agent,
          prompt,
          cwd: flags.cwd || process.cwd(),
          sandbox: flags.sandbox,
          model: flags.model || null,
          sessionId: flags.session || null,
          files: Array.isArray(flags.file) ? flags.file : [],
          callerAgent: flags.caller || 'cli',
          timeoutMs: flags.timeout ? Number.parseInt(String(flags.timeout), 10) : undefined,
        })
        if (flags.json) {
          out(JSON.stringify(res, null, 2))
          return res.ok ? 0 : 1
        }
        out(renderHeader(
          `Delegated to ${res.agent} (${res.sandbox})`,
          `run=${res.runId} · session=${res.sessionId} · ${res.durationMs}ms${res.routingNote ? ' · ' + res.routingNote : ''}`,
        ))
        out(res.ok ? res.response : c.red(`Error: ${res.error}`))
        if (res.patch) {
          out(`\n${c.bold(c.yellow('📦 Worktree Sandbox Patch Captured:'))} ${c.bold(res.patch.id)} (${res.patch.fileCount} files, ${c.green('+' + res.patch.insertions)} / ${c.red('-' + res.patch.deletions)})`)
          out(c.dim(`   Inspect: relaymux patches show ${res.patch.id}`))
          out(c.dim(`   Apply:   relaymux patches apply ${res.patch.id}`))
          out(c.dim(`   Discard: relaymux patches discard ${res.patch.id}`))
        }
        return res.ok ? 0 : 1
      }

      case 'parallel': {
        const rawAgents = String(flags.agents || '').split(',').map((s) => s.trim()).filter(Boolean)
        const prompt = positionals.slice(1).join(' ')
        if (rawAgents.length === 0 || !prompt) {
          errOut(c.red('Usage: relaymux parallel --agents codex,gemini "<prompt>"'))
          return 1
        }
        const engine = new RelayEngine()
        const res = await engine.parallel({
          tasks: rawAgents.map((agent) => ({
            agent,
            prompt,
            sandbox: flags.sandbox || 'read-only',
          })),
          cwd: flags.cwd || process.cwd(),
          callerAgent: 'cli',
        })
        if (flags.json) {
          out(JSON.stringify(res, null, 2))
          return res.ok ? 0 : 1
        }
        out(renderHeader('Parallel Multi-Agent Fan-out', `${res.succeeded}/${res.totalTasks} succeeded in ${res.totalDurationMs}ms`))
        for (const item of res.results) {
          out(`\n${c.bold(c.cyan(`━━━ ${item.agent} (${item.ok ? `OK · ${item.durationMs}ms` : 'FAILED'}) ━━━`))}`)
          out(item.ok ? item.response : c.red(item.error))
        }
        return res.ok ? 0 : 1
      }

      case 'review': {
        const agents = flags.agents ? String(flags.agents).split(',').map((s) => s.trim()).filter(Boolean) : []
        const engine = new RelayEngine()
        const res = await engine.crossReview({
          agents,
          cwd: flags.cwd || process.cwd(),
          staged: Boolean(flags.staged),
          baseRef: flags.base || null,
          focus: flags.focus || undefined,
          callerAgent: 'cli',
        })
        if (flags.json) {
          out(JSON.stringify(res, null, 2))
          return res.ok ? 0 : 1
        }
        const verdictColor = res.consensus.verdict === 'APPROVE' ? c.green : res.consensus.verdict === 'COMMENT' ? c.yellow : c.red
        out(renderHeader('Blind Cross-Model Code Review', res.consensus.summary))
        out(`  ${c.bold('Consensus Verdict:')} ${verdictColor(c.bold(res.consensus.verdict))}  |  ${c.bold('Average Score:')} ${res.consensus.averageScore}/100`)
        if (res.reviews.length > 0) {
          out('\n' + renderTable(
            ['Reviewer', 'Verdict', 'Score', 'Findings', 'Latency'],
            res.reviews.map((r) => [
              c.bold(r.agent),
              r.ok ? r.review.verdict : c.red('ERROR'),
              r.ok ? `${r.review.score}/100` : '-',
              r.ok ? String(r.review.findings.length) : r.error,
              `${r.durationMs}ms`,
            ]),
          ))
        }
        if (res.consensus.allFindings.length > 0) {
          out('\n' + c.bold('Prioritized Findings'))
          for (const f of res.consensus.allFindings) {
            out(`  [${c.bold(f.severity.toUpperCase())}] (${f.reviewer} · ${f.category}) ${f.title}`)
            if (f.suggestion) out(`      ${c.dim('Fix: ' + f.suggestion)}`)
          }
        }
        return res.ok ? 0 : 1
      }

      case 'patches': {
        const sub = positionals[1] || 'list'
        const patchId = positionals[2]
        const engine = new RelayEngine()
        if (sub === 'list') {
          const patches = engine.listPatches(30)
          if (flags.json) {
            out(JSON.stringify({ patches }, null, 2))
            return 0
          }
          if (patches.length === 0) {
            out(c.dim('No worktree patches recorded yet.'))
            return 0
          }
          out(renderTable(
            ['Patch ID', 'Status', 'Agent', 'Files', 'Delta', 'Created'],
            patches.map((p) => [
              c.bold(p.id),
              p.status === 'pending' ? c.yellow(p.status) : p.status === 'applied' ? c.green(p.status) : c.dim(p.status),
              p.agent,
              String(p.fileCount),
              `${c.green('+' + p.insertions)}/${c.red('-' + p.deletions)}`,
              String(p.createdAt || '').slice(0, 19),
            ]),
          ))
          return 0
        }
        if (sub === 'show' && patchId) {
          const patch = engine.getPatch(patchId, true)
          if (!patch) {
            errOut(c.red(`Patch not found: ${patchId}`))
            return 1
          }
          if (flags.json) {
            out(JSON.stringify(patch, null, 2))
            return 0
          }
          out(renderHeader(`Patch ${patch.id}`, `${patch.agent} · ${patch.status} · ${patch.fileCount} file(s)`))
          out(colorizeDiff(patch.diff || ''))
          return 0
        }
        if (sub === 'apply' && patchId) {
          const res = await engine.applyPatch(patchId, { dryRun: Boolean(flags['dry-run']) })
          out(flags.json ? JSON.stringify(res, null, 2) : c.green(`✓ ${res.message}`))
          return 0
        }
        if (sub === 'discard' && patchId) {
          const res = await engine.discardPatch(patchId)
          out(flags.json ? JSON.stringify(res, null, 2) : c.yellow(`✓ ${res.message}`))
          return 0
        }
        errOut(c.red('Usage: relaymux patches [list | show <id> | apply <id> [--dry-run] | discard <id>]'))
        return 1
      }

      case 'sessions': {
        const engine = new RelayEngine()
        const limit = flags.limit ? Number.parseInt(String(flags.limit), 10) : 20
        const sessions = engine.listSessions(limit)
        const stats = engine.getStats()
        if (flags.json) {
          out(JSON.stringify({ stats, sessions }, null, 2))
          return 0
        }
        out(renderHeader('Relay Sessions & Telemetry', `Runs: ${stats.totalRuns} · Success: ${stats.successRate}% · Pending Patches: ${stats.pendingPatches}`))
        if (sessions.length === 0) {
          out(c.dim('No relay sessions yet.'))
          return 0
        }
        out(renderTable(
          ['Session ID', 'Agent', 'Turns', 'Updated', 'Workspace'],
          sessions.map((s) => [
            c.bold(s.id),
            s.agent,
            String((s.turns || []).length),
            String(s.updatedAt || '').slice(0, 19),
            c.dim(s.cwd || ''),
          ]),
        ))
        return 0
      }

      case 'demo': {
        return await runZeroKeyDemo(out, Boolean(flags.json))
      }

      default:
        errOut(c.red(`Unknown command "${cmd}". Run \`relaymux --help\` for usage.`))
        return 1
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (flags.json) {
      out(JSON.stringify({ ok: false, code: error && error.code ? error.code : 'CLI_ERROR', error: msg }, null, 2))
    } else {
      errOut(c.red(`✗ ${msg}`))
    }
    return 1
  }
}

/**
 * 零 API Key 全功能端到端演练：在临时隔离 Git 仓库里完整展示
 * Worktree 沙箱改代码 -> 捕获真实 Unified Diff -> 双模型盲审共识 -> 安全 Apply 合入！
 */
async function runZeroKeyDemo(out, jsonMode) {
  const demoRoot = mkdtempSync(join(tmpdir(), 'relaymux-demo-'))
  const demoHome = join(demoRoot, '.relaymux-home')
  const demoRepo = join(demoRoot, 'sample-repo')

  try {
    execFileSync('git', ['init', demoRepo], { stdio: 'pipe' })
    execFileSync('git', ['config', 'user.email', 'demo@relaymux.dev'], { cwd: demoRepo, stdio: 'pipe' })
    execFileSync('git', ['config', 'user.name', 'RelayMux Demo'], { cwd: demoRepo, stdio: 'pipe' })
    writeFileSync(join(demoRepo, 'app.js'), 'export function add(a, b) {\n  return a + b\n}\n', 'utf8')
    execFileSync('git', ['add', '.'], { cwd: demoRepo, stdio: 'pipe' })
    execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: demoRepo, stdio: 'pipe' })

    const engine = new RelayEngine({ homeDir: demoHome })

    // Step 1: Worktree 沙箱委派编码任务（不污染主工作区）
    const delegated = await engine.ask({
      agent: 'mock',
      callerAgent: 'codex',
      cwd: demoRepo,
      sandbox: 'worktree',
      prompt:
        'Implement multiply() helper safely.\n' +
        '[WRITE_FILE:app.js]export function add(a, b) {\n  return a + b\n}\n\nexport function multiply(a, b) {\n  return a * b\n}\n[/WRITE_FILE]',
    })

    // Step 2: 异构盲审双模型对刚生成的补丁 Diff 进行独立评审
    const storedPatch = engine.getPatch(delegated.patch.id, true)
    const review = await engine.crossReview({
      agents: ['mock', 'mock-strict'],
      cwd: demoRepo,
      diff: storedPatch.diff,
      callerAgent: 'codex',
    })

    // Step 3: 零冲突预检并安全合入主仓库
    const dryRun = await engine.applyPatch(delegated.patch.id, { dryRun: true })
    const applied = await engine.applyPatch(delegated.patch.id, { dryRun: false })

    const summary = {
      ok: true,
      demo: 'zero-key-end-to-end',
      step1_worktreeDelegation: {
        runId: delegated.runId,
        agent: delegated.agent,
        sandbox: delegated.sandbox,
        patchId: delegated.patch.id,
        files: delegated.patch.files,
      },
      step2_blindCrossReview: review.consensus,
      step3_safeApply: {
        dryRunPassed: dryRun.ok,
        applied: applied.ok,
        message: applied.message,
      },
    }

    if (jsonMode) {
      out(JSON.stringify(summary, null, 2))
      return 0
    }

    out(renderHeader('Zero-Key End-to-End Demo', 'Isolated Git Worktree Sandbox → Blind Cross-Review → Safe git apply'))
    out(`\n${c.bold(c.cyan('Step 1/3'))} Delegated edit inside isolated Git Worktree sandbox (${c.bold(delegated.patch.id)}):`)
    out(colorizeDiff(storedPatch.diff.trim()))
    out(`\n${c.bold(c.cyan('Step 2/3'))} Independent Blind Cross-Model Review (${review.reviewers.join(' + ')}):`)
    out(`  ${c.green('✓')} ${review.consensus.summary}`)
    out(`\n${c.bold(c.cyan('Step 3/3'))} Verified via \`git apply --check\` and applied cleanly:`)
    out(`  ${c.green('✓')} ${applied.message}`)
    out(`\n${c.dim('All temporary demo files cleaned up automatically. Run `relaymux doctor` to connect your real CLIs!')}`)
    return 0
  } finally {
    rmSync(demoRoot, { recursive: true, force: true })
  }
}
