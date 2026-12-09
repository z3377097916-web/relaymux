/**
 * 智能任务路由器：
 * 当调用方指定 agent="auto" 时，根据任务意图特征 + 本机可用驱动能力矩阵自动选择最合适的目标 AI，
 * 并自动规避调用方自身（避免同模型自言自语）。
 */

const TASK_PROFILES = [
  {
    id: 'long-context-or-frontend',
    label: 'Long-context analysis / UI & frontend / documentation',
    keywords: [
      /\b(ui|ux|css|html|svg|react|vue|tailwind|frontend|layout|design|landing|animation|diagram)\b/i,
      /\b(entire repo|whole codebase|summarize repo|long context|documentation|readme|translate)\b/i,
      /(前端|界面|样式|布局|动画|文档|全仓|整个仓库|长文本|总结|翻译|设计)/,
    ],
    preferredOrder: ['gemini', 'claude', 'codex', 'dsh', 'kimi', 'grok', 'opencode', 'hermes'],
  },
  {
    id: 'deep-coding-or-refactor',
    label: 'Architecture / backend / algorithm / refactoring / bugfix',
    keywords: [
      /\b(refactor|algorithm|concurrency|race condition|memory leak|backend|sql|database|compiler|debug|fix test|unit test)\b/i,
      /(重构|算法|并发|死锁|后端|数据库|修复|单测|调试|架构|性能优化)/,
    ],
    preferredOrder: ['codex', 'claude', 'dsh', 'gemini', 'opencode', 'grok', 'kimi', 'hermes'],
  },
  {
    id: 'security-or-review',
    label: 'Security audit / code review / verification',
    keywords: [
      /\b(review|audit|security|vulnerability|xss|csrf|injection|diff|verify|critique)\b/i,
      /(审查|审计|安全|漏洞|注入|检查|挑刺|评审)/,
    ],
    preferredOrder: ['claude', 'codex', 'gemini', 'dsh', 'grok', 'kimi', 'opencode', 'hermes'],
  },
  {
    id: 'fast-lookup',
    label: 'Quick answer / shell one-liner / lightweight triage',
    keywords: [
      /\b(quick|brief|one-liner|regex|bash|cron|explain briefly)\b/i,
      /(快速|简短|一句话|正则|命令)/,
    ],
    preferredOrder: ['grok', 'kimi', 'gemini', 'dsh', 'codex', 'claude', 'opencode', 'hermes'],
  },
]

const DEFAULT_ORDER = ['gemini', 'codex', 'claude', 'dsh', 'kimi', 'grok', 'opencode', 'hermes']

/**
 * 识别任务对应的意图画像。
 */
export function classifyTaskIntent(prompt = '') {
  const text = String(prompt || '')
  let best = null
  let bestScore = 0
  for (const profile of TASK_PROFILES) {
    let score = 0
    for (const pattern of profile.keywords) {
      if (pattern.test(text)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      best = profile
    }
  }
  return best || { id: 'general', label: 'General software engineering task', preferredOrder: DEFAULT_ORDER }
}

/**
 * 为 "auto" 请求选择最合适的可用目标 Agent。
 */
export function selectBestAgent({ prompt, availableAgents, callerAgent = '', excludeAgents = [] }) {
  const intent = classifyTaskIntent(prompt)
  const excluded = new Set(
    [callerAgent, ...excludeAgents].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean),
  )

  const candidates = availableAgents.filter(
    (a) => a.available && a.id !== 'mock' && !excluded.has(a.id.toLowerCase()),
  )
  const fallbackPool = availableAgents.filter((a) => a.available && !excluded.has(a.id.toLowerCase()))
  const pool = candidates.length > 0 ? candidates : fallbackPool

  if (pool.length === 0) {
    return {
      agent: null,
      intent: intent.id,
      reason: 'No available peer agent found (all installed drivers are unavailable or excluded).',
    }
  }

  const byId = new Map(pool.map((a) => [a.id.toLowerCase(), a]))
  for (const preferred of intent.preferredOrder) {
    if (byId.has(preferred)) {
      const picked = byId.get(preferred)
      return {
        agent: picked.id,
        intent: intent.id,
        reason: `Auto-routed to "${picked.id}" for [${intent.label}] (highest-ranked available peer).`,
      }
    }
  }

  const first = pool[0]
  return {
    agent: first.id,
    intent: intent.id,
    reason: `Auto-routed to available peer "${first.id}" for [${intent.label}].`,
  }
}

/**
 * 为跨模型交叉审查挑选最异构的审查者组合。
 */
export function selectReviewPanel({ availableAgents, count = 2, callerAgent = '' }) {
  const excluded = new Set([String(callerAgent || '').trim().toLowerCase()].filter(Boolean))
  const realPool = availableAgents.filter(
    (a) => a.available && a.id !== 'mock' && !excluded.has(a.id.toLowerCase()),
  )
  const order = ['codex', 'gemini', 'claude', 'dsh', 'grok', 'kimi', 'opencode', 'hermes']
  const picked = []
  const byId = new Map(realPool.map((a) => [a.id.toLowerCase(), a]))

  for (const id of order) {
    if (byId.has(id) && picked.length < count) {
      picked.push(byId.get(id).id)
    }
  }
  for (const item of realPool) {
    if (!picked.includes(item.id) && picked.length < count) {
      picked.push(item.id)
    }
  }
  return picked
}
