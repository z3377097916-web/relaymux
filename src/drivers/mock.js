/**
 * 零 API Key 本地确定性仿真驱动（mock）。
 * 用途：
 * 1. `relaymux demo` 5 秒零成本全功能体验（含真实 Git Worktree 沙箱改文件 + Diff 预览）
 * 2. 自动化端到端测试与 CI 验证（不消耗任何真实模型 Token）
 * 3. 在未安装全部 CLI 时演示跨模型盲审与多路并行编排流程
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

function summarizeDirectory(cwd) {
  try {
    const entries = readdirSync(cwd, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules')
      .slice(0, 20)
    return entries.map((e) => `${e.isDirectory() ? '[dir]' : '[file]'} ${e.name}`)
  } catch {
    return []
  }
}

export function createMockDriver(id = 'mock', persona = 'Deterministic Local Simulator') {
  return {
    id,
    name: `RelayMux Mock (${persona})`,
    vendor: 'RelayMux Built-in',
    kind: 'mock',
    binary: null,
    strengths: ['zero-cost-demo', 'testing', 'worktree-verification'],
    supportsNativeResume: true,
    installHint: 'Built-in simulator; always available with zero API keys.',

    async detect() {
      return {
        id,
        name: this.name,
        vendor: this.vendor,
        kind: 'mock',
        available: true,
        executable: 'builtin://mock',
        version: '1.0.0',
        strengths: this.strengths,
        installHint: this.installHint,
      }
    },

    async invoke({ prompt, cwd = process.cwd(), sandbox = 'read-only', model, nativeSessionId, sessionHistory = [] }) {
      const startedAt = Date.now()
      const textPrompt = String(prompt || '')
      const sid = nativeSessionId || `mock-sess-${id}-${Date.now().toString(36)}`

      // 1. 盲审模式：返回标准结构化 JSON 评审结果，便于测试共识聚合器
      if (textPrompt.includes('[RELAYMUX_BLIND_REVIEW]')) {
        const hasDangerousPattern = /eval\(|child_process|password|TODO|FIXME/i.test(textPrompt)
        const score = id.includes('strict') ? (hasDangerousPattern ? 72 : 91) : (hasDangerousPattern ? 78 : 94)
        const findings = hasDangerousPattern
          ? [
              {
                severity: 'high',
                category: 'security',
                title: 'Potentially unsafe pattern detected in diff',
                detail: 'Detected sensitive token or dynamic execution pattern in modified lines; verify input validation and secret hygiene.',
                suggestion: 'Replace dynamic execution with parameterized APIs and ensure secrets are loaded from secure storage.',
              },
              {
                severity: 'low',
                category: 'maintainability',
                title: 'Add regression test for modified path',
                detail: 'Verify edge-case inputs and error branches with automated tests.',
                suggestion: 'Add unit tests covering failure modes and boundary inputs.',
              },
            ]
          : [
              {
                severity: 'low',
                category: 'maintainability',
                title: 'Clear structure and scoped diff',
                detail: 'Changes are well-scoped with no obvious security or correctness regressions detected.',
                suggestion: 'Confirm documentation matches the updated behavior.',
              },
            ]
        const payload = {
          reviewer: id,
          verdict: score >= 85 ? 'APPROVE' : score >= 75 ? 'COMMENT' : 'REQUEST_CHANGES',
          score,
          summary: `Independent blind review by ${id}: scored ${score}/100 with ${findings.length} finding(s).`,
          findings,
        }
        return {
          ok: true,
          agent: id,
          model: model || 'mock-reviewer-v1',
          text: JSON.stringify(payload, null, 2),
          stderr: '',
          error: null,
          exitCode: 0,
          timedOut: false,
          durationMs: Math.max(1, Date.now() - startedAt),
          nativeSessionId: sid,
        }
      }

      // 2. 写模式演示：允许通过 `[WRITE_FILE:relative/path]content[/WRITE_FILE]` 或 demo 指令在沙箱写入文件
      const writeMatch = textPrompt.match(/\[WRITE_FILE:([^\]]+)\]([\s\S]*?)\[\/WRITE_FILE\]/)
      if (writeMatch && sandbox !== 'read-only') {
        const relTarget = writeMatch[1].trim().replace(/^[/\\]+/, '')
        const absTarget = resolve(cwd, relTarget)
        const absRoot = resolve(cwd)
        if (!absTarget.startsWith(absRoot)) {
          return {
            ok: false,
            agent: id,
            model: model || 'mock-v1',
            text: '',
            stderr: 'Path traversal blocked',
            error: `Refused to write outside sandbox root: ${relTarget}`,
            exitCode: 1,
            timedOut: false,
            durationMs: Math.max(1, Date.now() - startedAt),
            nativeSessionId: sid,
          }
        }
        mkdirSync(dirname(absTarget), { recursive: true })
        writeFileSync(absTarget, writeMatch[2], 'utf8')
        return {
          ok: true,
          agent: id,
          model: model || 'mock-v1',
          text: `[${id}] Wrote ${relTarget} inside ${sandbox} sandbox (${writeMatch[2].length} bytes).`,
          stderr: '',
          error: null,
          exitCode: 0,
          timedOut: false,
          durationMs: Math.max(1, Date.now() - startedAt),
          nativeSessionId: sid,
        }
      }

      // 3. 常规只读/对话分析模式
      const listing = summarizeDirectory(cwd)
      const pkgPath = join(cwd, 'package.json')
      let projectHint = ''
      if (existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
          projectHint = `Detected Node project "${pkg.name || 'unnamed'}" (v${pkg.version || '0.0.0'}).`
        } catch {
          // 忽略
        }
      }

      const historyNote = sessionHistory.length > 0
        ? `Continued session with ${sessionHistory.length} previous turn(s).`
        : 'Fresh session started.'

      const response = [
        `[${id} | sandbox=${sandbox}] ${historyNote}`,
        projectHint,
        `Task received: ${textPrompt.slice(0, 300)}`,
        listing.length > 0 ? `Workspace snapshot (${listing.length} entries): ${listing.slice(0, 8).join(', ')}` : '',
      ].filter(Boolean).join('\n')

      return {
        ok: true,
        agent: id,
        model: model || 'mock-v1',
        text: response,
        stderr: '',
        error: null,
        exitCode: 0,
        timedOut: false,
        durationMs: Math.max(1, Date.now() - startedAt),
        nativeSessionId: sid,
      }
    },
  }
}
