/**
 * RelayMux 核心编排引擎：
 * 统一协调单点委派 (ask)、多路并行 (parallel)、独立盲审交叉 Code Review (crossReview)、
 * Worktree 沙箱隔离与补丁生命周期、会话接力以及防套娃递归熔断。
 */

import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadConfig, VALID_SANDBOX_MODES } from './config.js'
import { buildChildGuardEnv, checkRecursionGuard, isBlockedSecretFile, redactSecrets } from './guard.js'
import { selectBestAgent, selectReviewPanel } from './router.js'
import { RelayStore } from './store.js'
import {
  applyStoredPatch,
  captureWorktreePatch,
  createWorktreeSandbox,
  discardStoredPatch,
  readCurrentGitDiff,
} from './worktree.js'
import { DriverRegistry } from '../drivers/registry.js'

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
}

function readAttachedFiles(files, cwd, maxBytes, redactEnabled) {
  if (!Array.isArray(files) || files.length === 0) return { block: '', skipped: [] }
  const sections = []
  const skipped = []

  for (const rel of files.slice(0, 12)) {
    const abs = resolve(cwd, String(rel))
    if (isBlockedSecretFile(abs)) {
      skipped.push({ file: rel, reason: 'Blocked sensitive credential/key file by safety guard' })
      continue
    }
    if (!existsSync(abs)) {
      skipped.push({ file: rel, reason: 'File not found' })
      continue
    }
    try {
      const st = statSync(abs)
      if (!st.isFile()) {
        skipped.push({ file: rel, reason: 'Not a regular file' })
        continue
      }
      let content = readFileSync(abs, 'utf8')
      if (Buffer.byteLength(content, 'utf8') > maxBytes) {
        content = content.slice(0, maxBytes) + `\n... [truncated at ${maxBytes} bytes]`
      }
      const clean = redactSecrets(content, redactEnabled).text
      sections.push(`--- FILE: ${rel} ---\n${clean}\n--- END FILE: ${rel} ---`)
    } catch (error) {
      skipped.push({ file: rel, reason: error instanceof Error ? error.message : String(error) })
    }
  }

  return {
    block: sections.length > 0 ? `\n\n[Attached Context Files]\n${sections.join('\n\n')}` : '',
    skipped,
  }
}

function buildFallbackHistoryPrompt(prompt, sessionHistory) {
  if (!Array.isArray(sessionHistory) || sessionHistory.length === 0) return prompt
  const lines = ['[Prior Conversation Summary in This Relay Session]']
  for (const turn of sessionHistory.slice(-6)) {
    lines.push(`User: ${String(turn.prompt || '').slice(0, 600)}`)
    lines.push(`Assistant: ${String(turn.response || '').slice(0, 800)}`)
  }
  lines.push('[Current Task]')
  lines.push(prompt)
  return lines.join('\n')
}

function parseReviewJson(rawText, agentId) {
  const text = String(rawText || '').trim()
  const candidates = [text]
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced && fenced[1]) candidates.unshift(fenced[1].trim())
  const braceStart = text.indexOf('{')
  const braceEnd = text.lastIndexOf('}')
  if (braceStart >= 0 && braceEnd > braceStart) {
    candidates.push(text.slice(braceStart, braceEnd + 1))
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object') {
        const rawScore = Number(parsed.score)
        const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 80
        const verdict = normalizeVerdict(parsed.verdict, score)
        const findings = Array.isArray(parsed.findings)
          ? parsed.findings.map((f) => ({
              reviewer: agentId,
              severity: normalizeSeverity(f && f.severity),
              category: String((f && f.category) || 'general'),
              title: String((f && f.title) || 'Finding'),
              detail: String((f && f.detail) || ''),
              suggestion: String((f && f.suggestion) || ''),
            }))
          : []
        return {
          parsed: true,
          reviewer: agentId,
          verdict,
          score,
          summary: String(parsed.summary || '').trim() || `Review by ${agentId} (${verdict}, ${score}/100)`,
          findings,
        }
      }
    } catch {
      // 尝试下一个候选
    }
  }

  // 非 JSON 响应时优雅降级
  const lowered = text.toLowerCase()
  const verdict = lowered.includes('request_changes') || lowered.includes('critical')
    ? 'REQUEST_CHANGES'
    : lowered.includes('approve')
      ? 'APPROVE'
      : 'COMMENT'
  return {
    parsed: false,
    reviewer: agentId,
    verdict,
    score: verdict === 'APPROVE' ? 88 : verdict === 'REQUEST_CHANGES' ? 65 : 78,
    summary: text.slice(0, 600) || `Unstructured review returned by ${agentId}`,
    findings: [],
  }
}

function normalizeVerdict(raw, score) {
  const up = String(raw || '').trim().toUpperCase()
  if (up === 'APPROVE' || up === 'APPROVED' || up === 'PASS') return 'APPROVE'
  if (up === 'REQUEST_CHANGES' || up === 'REJECT' || up === 'FAIL') return 'REQUEST_CHANGES'
  if (up === 'COMMENT' || up === 'WARN') return 'COMMENT'
  return score >= 85 ? 'APPROVE' : score >= 70 ? 'COMMENT' : 'REQUEST_CHANGES'
}

function normalizeSeverity(raw) {
  const low = String(raw || '').trim().toLowerCase()
  if (['critical', 'high', 'medium', 'low'].includes(low)) return low
  return 'medium'
}

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 }

function aggregateReviewConsensus(reviews) {
  const successful = reviews.filter((r) => r.ok && r.review)
  if (successful.length === 0) {
    return {
      verdict: 'ERROR',
      averageScore: 0,
      reviewerCount: 0,
      consensusFindings: [],
      allFindings: [],
      summary: 'All reviewers failed to complete the review.',
    }
  }

  const avgScore = Math.round(
    successful.reduce((sum, r) => sum + r.review.score, 0) / successful.length,
  )

  const allFindings = successful
    .flatMap((r) => r.review.findings)
    .sort((a, b) => (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0))

  // 按 category + 关键词重叠识别多个独立模型共同指出的高置信度共识问题
  const groupedByCategory = new Map()
  for (const finding of allFindings) {
    const key = `${finding.category}:${finding.severity}`
    if (!groupedByCategory.has(key)) groupedByCategory.set(key, [])
    groupedByCategory.get(key).push(finding)
  }

  const consensusFindings = []
  for (const items of groupedByCategory.values()) {
    const distinctReviewers = new Set(items.map((i) => i.reviewer))
    if (distinctReviewers.size >= 2) {
      consensusFindings.push({
        category: items[0].category,
        severity: items[0].severity,
        reviewers: Array.from(distinctReviewers),
        title: items[0].title,
        details: items.map((i) => `[${i.reviewer}] ${i.detail || i.title}`),
      })
    }
  }

  const hasRequestChanges = successful.some((r) => r.review.verdict === 'REQUEST_CHANGES')
  const hasHighOrCritical = allFindings.some((f) => f.severity === 'critical' || f.severity === 'high')
  let verdict = 'APPROVE'
  if (hasRequestChanges || hasHighOrCritical || avgScore < 72) {
    verdict = 'REQUEST_CHANGES'
  } else if (successful.some((r) => r.review.verdict === 'COMMENT') || avgScore < 85) {
    verdict = 'COMMENT'
  }

  return {
    verdict,
    averageScore: avgScore,
    reviewerCount: successful.length,
    consensusFindings,
    allFindings,
    summary: `Consensus ${verdict} (${avgScore}/100 across ${successful.length} independent reviewer(s), ${allFindings.length} total finding(s), ${consensusFindings.length} multi-model consensus item(s)).`,
  }
}

export class RelayEngine {
  constructor(options = {}) {
    this.env = options.env || process.env
    this.config = loadConfig({
      env: this.env,
      homeDir: options.homeDir,
      overrides: options.configOverrides,
    })
    this.store = options.store || new RelayStore(this.config.homeDir)
    this.registry = options.registry || new DriverRegistry(this.config)
  }

  async listAgents({ refresh = false } = {}) {
    return this.registry.detectAll({ refresh, env: this.env })
  }

  /**
   * 单点委派核心方法：支持 agent="auto" 智能路由、Worktree 沙箱、会话接力与安全熔断。
   */
  async ask({
    agent = 'auto',
    prompt,
    cwd = process.cwd(),
    sandbox,
    model = null,
    sessionId = null,
    files = [],
    callerAgent = '',
    timeoutMs,
    signal = null,
  }) {
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      const err = new Error('Parameter "prompt" must be a non-empty string.')
      err.code = 'INVALID_PROMPT'
      throw err
    }

    const effectiveCwd = resolve(cwd || process.cwd())
    const effectiveSandbox = VALID_SANDBOX_MODES.includes(sandbox)
      ? sandbox
      : this.config.defaultSandbox
    const effectiveTimeout = Number.isInteger(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : this.config.defaultTimeoutMs

    // 1. 解析目标 Agent（支持 "auto" 智能路由）
    let targetAgentId = String(agent || 'auto').trim().toLowerCase()
    let routingNote = null
    if (targetAgentId === 'auto') {
      const detected = await this.listAgents()
      const routed = selectBestAgent({
        prompt,
        availableAgents: detected,
        callerAgent,
      })
      if (!routed.agent) {
        const err = new Error(routed.reason)
        err.code = 'NO_AVAILABLE_AGENT'
        throw err
      }
      targetAgentId = routed.agent
      routingNote = routed.reason
    }

    const driver = this.registry.get(targetAgentId)
    if (!driver) {
      const err = new Error(
        `Unknown agent "${targetAgentId}". Available registered drivers: ${this.registry.ids().join(', ')}.`,
      )
      err.code = 'UNKNOWN_AGENT'
      throw err
    }

    // 2. 防套娃递归熔断与环路检查
    const guardInfo = checkRecursionGuard({
      targetAgent: targetAgentId,
      callerAgent,
      env: this.env,
      maxDepth: this.config.maxDepth,
      allowSelfLoop: this.config.allowSelfLoop,
    })

    // 3. 处理会话接力
    const activeSessionId = sessionId ? String(sessionId).trim() : genId('sess')
    const existingSession = sessionId ? this.store.getSession(activeSessionId) : null
    const sessionHistory = existingSession ? existingSession.turns || [] : []
    const nativeSessionId = existingSession && existingSession.agent === targetAgentId
      ? existingSession.nativeSessionId
      : null

    // 4. 拼装脱敏后的提示词与上下文文件
    const cleanPrompt = redactSecrets(prompt, this.config.redactSecrets).text
    const attached = readAttachedFiles(
      files,
      effectiveCwd,
      this.config.maxContextFileBytes,
      this.config.redactSecrets,
    )
    let fullPrompt = `${cleanPrompt}${attached.block}`
    if (!driver.supportsNativeResume && sessionHistory.length > 0) {
      fullPrompt = buildFallbackHistoryPrompt(fullPrompt, sessionHistory)
    }

    const runId = genId('run')
    const startedAt = new Date().toISOString()

    this.store.publish('run:started', {
      runId,
      agent: targetAgentId,
      callerAgent: callerAgent || 'user',
      sandbox: effectiveSandbox,
      sessionId: activeSessionId,
      cwd: effectiveCwd,
      promptPreview: cleanPrompt.slice(0, 180),
      depth: guardInfo.nextDepth,
      chain: guardInfo.nextChain,
    })

    // 5. 若启用 worktree 沙箱，先创建隔离副本并在 finally 中保证清理
    let worktreeSandbox = null
    let execCwd = effectiveCwd
    if (effectiveSandbox === 'worktree') {
      worktreeSandbox = await createWorktreeSandbox({
        cwd: effectiveCwd,
        worktreesDir: this.store.dirs.worktreesDir,
        runId,
      })
      execCwd = worktreeSandbox.worktreePath
    }

    const childEnv = buildChildGuardEnv({
      baseEnv: this.env,
      targetAgent: targetAgentId,
      callerAgent,
      runId,
      nextDepth: guardInfo.nextDepth,
      nextChain: guardInfo.nextChain,
    })

    let invokeResult = null
    let patchResult = null

    try {
      invokeResult = await driver.invoke({
        prompt: fullPrompt,
        cwd: execCwd,
        sandbox: effectiveSandbox,
        model,
        nativeSessionId,
        sessionHistory,
        timeoutMs: effectiveTimeout,
        signal,
        env: childEnv,
      })

      if (worktreeSandbox) {
        const patchId = genId('patch')
        patchResult = await captureWorktreePatch({
          sandbox: worktreeSandbox,
          patchId,
          runId,
          agent: targetAgentId,
          prompt: cleanPrompt,
          store: this.store,
        })
      }
    } finally {
      if (worktreeSandbox) {
        await worktreeSandbox.cleanup()
      }
    }

    // 6. 脱敏输出并截断防上下文爆炸
    const rawOutput = invokeResult.text || ''
    const redactedOut = redactSecrets(rawOutput, this.config.redactSecrets)
    const finalText = redactedOut.text.length > this.config.maxOutputChars
      ? `${redactedOut.text.slice(0, this.config.maxOutputChars)}\n... [truncated by RelayMux at ${this.config.maxOutputChars} chars]`
      : redactedOut.text

    const redactedErr = invokeResult.error
      ? redactSecrets(invokeResult.error, this.config.redactSecrets).text
      : null

    // 7. 更新会话与运行账本
    const nextTurns = [
      ...sessionHistory,
      {
        runId,
        timestamp: startedAt,
        prompt: cleanPrompt.slice(0, 1000),
        response: finalText.slice(0, 1500),
        ok: invokeResult.ok,
      },
    ]

    this.store.upsertSession({
      id: activeSessionId,
      agent: targetAgentId,
      model: invokeResult.model || model || null,
      cwd: effectiveCwd,
      nativeSessionId: invokeResult.nativeSessionId || nativeSessionId || null,
      turns: nextTurns,
    })

    const runSummary = {
      runId,
      sessionId: activeSessionId,
      agent: targetAgentId,
      callerAgent: callerAgent || 'user',
      model: invokeResult.model || model || null,
      sandbox: effectiveSandbox,
      cwd: effectiveCwd,
      ok: invokeResult.ok,
      exitCode: invokeResult.exitCode,
      timedOut: Boolean(invokeResult.timedOut),
      durationMs: invokeResult.durationMs,
      depth: guardInfo.nextDepth,
      chain: guardInfo.nextChain,
      routingNote,
      patchId: patchResult && patchResult.hasChanges ? patchResult.patch.id : null,
      secretsRedacted: redactedOut.redactedCount,
      promptPreview: cleanPrompt.slice(0, 200),
      responsePreview: finalText.slice(0, 400),
      error: redactedErr,
      startedAt,
      finishedAt: new Date().toISOString(),
    }
    this.store.appendRun(runSummary)

    return {
      ok: invokeResult.ok,
      runId,
      sessionId: activeSessionId,
      agent: targetAgentId,
      model: invokeResult.model || model || null,
      sandbox: effectiveSandbox,
      durationMs: invokeResult.durationMs,
      depth: guardInfo.nextDepth,
      chain: guardInfo.nextChain,
      routingNote,
      response: finalText,
      error: redactedErr,
      skippedFiles: attached.skipped,
      secretsRedacted: redactedOut.redactedCount,
      patch: patchResult && patchResult.hasChanges ? patchResult.patch : null,
    }
  }

  /**
   * 受控并发的多 Agent 并行扇出执行。
   */
  async parallel({
    tasks = [],
    cwd = process.cwd(),
    maxConcurrency,
    callerAgent = '',
    timeoutMs,
  }) {
    if (!Array.isArray(tasks) || tasks.length === 0) {
      const err = new Error('Parameter "tasks" must be a non-empty array.')
      err.code = 'INVALID_TASKS'
      throw err
    }

    const limit = Math.max(1, Math.min(maxConcurrency || this.config.maxConcurrency, tasks.length))
    const results = new Array(tasks.length)
    let cursor = 0
    const startedAt = Date.now()

    const worker = async () => {
      while (true) {
        const index = cursor
        cursor += 1
        if (index >= tasks.length) break
        const task = tasks[index]
        try {
          const res = await this.ask({
            agent: task.agent || 'auto',
            prompt: task.prompt,
            cwd: task.cwd || cwd,
            sandbox: task.sandbox || 'read-only',
            model: task.model || null,
            sessionId: task.sessionId || null,
            files: task.files || [],
            callerAgent,
            timeoutMs: task.timeoutMs || timeoutMs,
          })
          results[index] = { label: task.label || `${res.agent}#${index + 1}`, ...res }
        } catch (error) {
          results[index] = {
            label: task.label || `${task.agent || 'auto'}#${index + 1}`,
            ok: false,
            agent: task.agent || 'auto',
            error: error instanceof Error ? error.message : String(error),
            code: error && error.code ? error.code : 'TASK_FAILED',
          }
        }
      }
    }

    await Promise.all(Array.from({ length: limit }, () => worker()))
    return {
      ok: results.every((r) => r && r.ok),
      totalTasks: results.length,
      succeeded: results.filter((r) => r && r.ok).length,
      failed: results.filter((r) => !r || !r.ok).length,
      totalDurationMs: Date.now() - startedAt,
      results,
    }
  }

  /**
   * 独立盲审交叉 Code Review：将同一份 Diff 并行交给 2+ 个异构模型独立评审并计算共识报告。
   */
  async crossReview({
    agents = [],
    cwd = process.cwd(),
    diff = null,
    staged = false,
    baseRef = null,
    files = [],
    focus = 'correctness, security, edge cases, architecture, and performance',
    callerAgent = '',
    timeoutMs,
  }) {
    const effectiveCwd = resolve(cwd || process.cwd())
    let diffText = typeof diff === 'string' ? diff : ''
    let repoMeta = null

    if (!diffText.trim()) {
      const gitDiff = await readCurrentGitDiff(effectiveCwd, { staged, baseRef, files })
      diffText = gitDiff.diff
      repoMeta = { repoRoot: gitDiff.repoRoot, branch: gitDiff.branch, head: gitDiff.head }
    }

    if (!diffText.trim()) {
      return {
        ok: true,
        emptyDiff: true,
        consensus: {
          verdict: 'APPROVE',
          averageScore: 100,
          reviewerCount: 0,
          consensusFindings: [],
          allFindings: [],
          summary: 'No changes detected in git diff; nothing to review.',
        },
        reviews: [],
        repoMeta,
      }
    }

    let selectedAgents = Array.isArray(agents)
      ? agents.map((a) => String(a).trim().toLowerCase()).filter(Boolean)
      : []

    if (selectedAgents.length === 0) {
      const detected = await this.listAgents()
      selectedAgents = selectReviewPanel({ availableAgents: detected, count: 2, callerAgent })
      if (selectedAgents.length === 0) {
        const err = new Error(
          'No peer CLI/API agents are currently installed for automatic cross-review. ' +
          'Install at least one CLI (codex, gemini, claude, dsh, kimi, grok) or pass agents: ["mock", "mock-strict"] to try a local demo.',
        )
        err.code = 'NO_REVIEWERS_AVAILABLE'
        throw err
      }
    }

    const cleanDiff = redactSecrets(diffText, this.config.redactSecrets).text
    const cappedDiff = cleanDiff.length > 48_000
      ? `${cleanDiff.slice(0, 48_000)}\n... [diff truncated at 48000 chars]`
      : cleanDiff

    const reviewPrompt = [
      '[RELAYMUX_BLIND_REVIEW]',
      'You are performing an independent blind code review. Do NOT modify any files.',
      `Focus areas: ${focus}.`,
      'Return ONLY a valid JSON object matching this exact schema:',
      '{',
      '  "verdict": "APPROVE" | "COMMENT" | "REQUEST_CHANGES",',
      '  "score": 0-100,',
      '  "summary": "concise 1-2 sentence summary",',
      '  "findings": [',
      '    { "severity": "critical"|"high"|"medium"|"low", "category": "security"|"correctness"|"performance"|"maintainability", "title": "...", "detail": "...", "suggestion": "..." }',
      '  ]',
      '}',
      '',
      '--- BEGIN DIFF ---',
      cappedDiff,
      '--- END DIFF ---',
    ].join('\n')

    const fanout = await this.parallel({
      tasks: selectedAgents.map((agentId) => ({
        label: `review:${agentId}`,
        agent: agentId,
        prompt: reviewPrompt,
        sandbox: 'read-only',
        cwd: effectiveCwd,
      })),
      cwd: effectiveCwd,
      callerAgent,
      timeoutMs,
    })

    const reviews = fanout.results.map((r) => ({
      agent: r.agent,
      ok: r.ok,
      runId: r.runId || null,
      durationMs: r.durationMs || 0,
      error: r.error || null,
      review: r.ok ? parseReviewJson(r.response, r.agent) : null,
    }))

    const consensus = aggregateReviewConsensus(reviews)

    return {
      ok: consensus.reviewerCount > 0,
      emptyDiff: false,
      repoMeta,
      diffChars: cleanDiff.length,
      reviewers: selectedAgents,
      consensus,
      reviews,
    }
  }

  listPatches(limit = 40) {
    return this.store.listPatches(limit)
  }

  getPatch(patchId, includeDiff = true) {
    return this.store.getPatch(patchId, includeDiff)
  }

  async applyPatch(patchId, { dryRun = false } = {}) {
    return applyStoredPatch({ patchId, store: this.store, dryRun })
  }

  async discardPatch(patchId) {
    return discardStoredPatch({ patchId, store: this.store })
  }

  listSessions(limit = 30) {
    return this.store.listSessions(limit)
  }

  listRuns(limit = 50) {
    return this.store.listRuns(limit)
  }

  getStats() {
    return this.store.getStats()
  }
}
