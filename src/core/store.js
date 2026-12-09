/**
 * 本地持久化存储与实时事件总线。
 * 采用“临时文件 + rename”原子写策略，保证跨进程并发读写安全，零 SQLite/外部库依赖。
 */

import { EventEmitter } from 'node:events'
import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ensureDataDirs, resolveHomeDir } from './config.js'

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8')
  renameSync(tmpPath, filePath)
}

function safeReadJson(filePath) {
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function sanitizeId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')
}

export class RelayStore extends EventEmitter {
  constructor(homeDir = resolveHomeDir()) {
    super()
    this.setMaxListeners(50)
    this.dirs = ensureDataDirs(homeDir)
  }

  /**
   * 广播运行时事件（供 Mission Control SSE 订阅）。
   */
  publish(type, payload) {
    const event = {
      type,
      timestamp: new Date().toISOString(),
      payload,
    }
    this.emit('event', event)
    this.emit(type, event)
    return event
  }

  /**
   * 追加一条运行记录到 runs.jsonl。
   */
  appendRun(record) {
    const entry = {
      ...record,
      recordedAt: new Date().toISOString(),
    }
    appendFileSync(this.dirs.runsFile, JSON.stringify(entry) + '\n', 'utf8')
    this.publish('run:recorded', entry)
    return entry
  }

  /**
   * 读取最近的运行记录（按时间倒序）。
   */
  listRuns(limit = 50) {
    if (!existsSync(this.dirs.runsFile)) return []
    const raw = readFileSync(this.dirs.runsFile, 'utf8')
    const lines = raw.split('\n').filter((l) => l.trim().length > 0)
    const result = []
    for (let i = lines.length - 1; i >= 0 && result.length < limit; i -= 1) {
      try {
        result.push(JSON.parse(lines[i]))
      } catch {
        // 跳过损坏行
      }
    }
    return result
  }

  /**
   * 获取指定会话记录。
   */
  getSession(sessionId) {
    const safe = sanitizeId(sessionId)
    if (!safe) return null
    return safeReadJson(join(this.dirs.sessionsDir, `${safe}.json`))
  }

  /**
   * 创建或更新会话记录，并记录最近若干轮对话摘要以支持无原生 resume 能力驱动的上下文接力。
   */
  upsertSession(session) {
    const safe = sanitizeId(session.id)
    if (!safe) throw new Error('Invalid session id')
    const filePath = join(this.dirs.sessionsDir, `${safe}.json`)
    const existing = safeReadJson(filePath)
    const now = new Date().toISOString()
    const merged = {
      id: safe,
      agent: session.agent || (existing && existing.agent) || 'unknown',
      model: session.model ?? (existing && existing.model) ?? null,
      cwd: session.cwd || (existing && existing.cwd) || process.cwd(),
      nativeSessionId: session.nativeSessionId ?? (existing && existing.nativeSessionId) ?? null,
      createdAt: (existing && existing.createdAt) || now,
      updatedAt: now,
      turns: Array.isArray(session.turns)
        ? session.turns.slice(-24)
        : (existing && existing.turns) || [],
    }
    writeJsonAtomic(filePath, merged)
    this.publish('session:updated', { id: merged.id, agent: merged.agent, turnCount: merged.turns.length })
    return merged
  }

  /**
   * 列出所有会话（按最近更新时间倒序）。
   */
  listSessions(limit = 30) {
    if (!existsSync(this.dirs.sessionsDir)) return []
    const files = readdirSync(this.dirs.sessionsDir).filter((f) => f.endsWith('.json'))
    const sessions = []
    for (const file of files) {
      const data = safeReadJson(join(this.dirs.sessionsDir, file))
      if (data) sessions.push(data)
    }
    sessions.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    return sessions.slice(0, limit)
  }

  /**
   * 保存 Worktree 沙箱产生的补丁元数据与 diff 文件。
   */
  savePatch(patchMeta, diffText = '') {
    const safe = sanitizeId(patchMeta.id)
    if (!safe) throw new Error('Invalid patch id')
    const metaPath = join(this.dirs.patchesDir, `${safe}.json`)
    const diffPath = join(this.dirs.patchesDir, `${safe}.patch`)
    if (typeof diffText === 'string') {
      writeFileSync(diffPath, diffText, 'utf8')
    }
    const stored = {
      ...patchMeta,
      id: safe,
      diffFile: diffPath,
      updatedAt: new Date().toISOString(),
    }
    writeJsonAtomic(metaPath, stored)
    this.publish('patch:updated', stored)
    return stored
  }

  /**
   * 读取补丁元数据与（可选）完整 diff 内容。
   */
  getPatch(patchId, includeDiff = false) {
    const safe = sanitizeId(patchId)
    if (!safe) return null
    const meta = safeReadJson(join(this.dirs.patchesDir, `${safe}.json`))
    if (!meta) return null
    if (!includeDiff) return meta
    let diff = ''
    if (meta.diffFile && existsSync(meta.diffFile)) {
      diff = readFileSync(meta.diffFile, 'utf8')
    }
    return { ...meta, diff }
  }

  /**
   * 列出所有补丁记录（按创建时间倒序）。
   */
  listPatches(limit = 40) {
    if (!existsSync(this.dirs.patchesDir)) return []
    const files = readdirSync(this.dirs.patchesDir).filter((f) => f.endsWith('.json'))
    const patches = []
    for (const file of files) {
      const data = safeReadJson(join(this.dirs.patchesDir, file))
      if (data) patches.push(data)
    }
    patches.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    return patches.slice(0, limit)
  }

  /**
   * 删除补丁记录及其 diff 文件。
   */
  deletePatchRecord(patchId) {
    const safe = sanitizeId(patchId)
    if (!safe) return false
    const metaPath = join(this.dirs.patchesDir, `${safe}.json`)
    const diffPath = join(this.dirs.patchesDir, `${safe}.patch`)
    let removed = false
    for (const p of [metaPath, diffPath]) {
      if (existsSync(p)) {
        unlinkSync(p)
        removed = true
      }
    }
    return removed
  }

  /**
   * 汇总运行统计数据，供 Mission Control 顶部指标卡展示。
   */
  getStats() {
    const runs = this.listRuns(200)
    const patches = this.listPatches(100)
    const sessions = this.listSessions(100)
    const byAgent = {}
    let totalDurationMs = 0
    let okCount = 0
    for (const run of runs) {
      const key = run.agent || 'unknown'
      byAgent[key] = (byAgent[key] || 0) + 1
      if (run.ok) okCount += 1
      if (typeof run.durationMs === 'number') totalDurationMs += run.durationMs
    }
    return {
      totalRuns: runs.length,
      successRate: runs.length > 0 ? Number(((okCount / runs.length) * 100).toFixed(1)) : 100,
      avgDurationMs: runs.length > 0 ? Math.round(totalDurationMs / runs.length) : 0,
      activeSessions: sessions.length,
      pendingPatches: patches.filter((p) => p.status === 'pending').length,
      appliedPatches: patches.filter((p) => p.status === 'applied').length,
      byAgent,
    }
  }
}
