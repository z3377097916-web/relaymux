/**
 * 驱动基础设施：跨平台可执行文件查找、安全子进程执行（禁止 shell 拼接防注入）、
 * 超时熔断、AbortSignal 传递与版本探测。
 */

import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

function getFallbackBinDirs(env = process.env) {
  if (process.platform === 'win32') return []
  const home = (env && env.HOME) || homedir()
  return [
    join(home, '.local', 'bin'),
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.cargo', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
}

/**
 * 跨平台查找命令对应的绝对可执行路径（零外部依赖）。
 * 除读取 PATH 外，在 macOS/Linux 下自动兜底检索常见用户 bin 目录，
 * 解决桌面端 GUI 客户端（Cursor/DSH/Claude Desktop）拉起 MCP 时 PATH 被裁剪的问题。
 */
export function findExecutable(command, env = process.env) {
  if (!command || typeof command !== 'string') return null
  const isWin = process.platform === 'win32'

  // 如果已经包含路径分隔符，直接检查该路径
  if (command.includes('/') || command.includes('\\')) {
    return isExecutableFile(command, isWin) ? command : null
  }

  const pathEnv = (env && (env.PATH || env.Path)) || ''
  const pathDirs = [...pathEnv.split(delimiter).filter(Boolean), ...getFallbackBinDirs(env)]
  const seenDirs = new Set()
  const exts = isWin
    ? ((env && env.PATHEXT) || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : ['']

  for (const dir of pathDirs) {
    if (seenDirs.has(dir)) continue
    seenDirs.add(dir)
    for (const ext of exts) {
      const candidate = join(dir, isWin && ext && !command.toLowerCase().endsWith(ext.toLowerCase()) ? `${command}${ext}` : command)
      if (isExecutableFile(candidate, isWin)) {
        return candidate
      }
    }
  }
  return null
}

function isExecutableFile(filePath, isWin) {
  try {
    const stat = statSync(filePath)
    if (!stat.isFile()) return false
    accessSync(filePath, isWin ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * 为 Windows cmd.exe /d /s /c 构造安全转义后的单个参数（防空格拆参、防命令注入、消除 DEP0190）。
 */
export function escapeWinCmdArg(arg) {
  const s = String(arg ?? '').replace(/\r?\n/g, ' ')
  if (s.length === 0) return '""'
  if (!/[\s"&()<>|^%!]/.test(s)) return s
  // 转义双引号与反斜杠尾随，并用双引号包裹保护空格与元字符
  const escaped = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1')
    .replace(/%/g, '%%')
  return `"${escaped}"`
}

/**
 * 以零 Shell 拼接方式执行外部 CLI，支持 stdin 注入、超时强杀、AbortSignal 取消与输出截断保护。
 * 在 Windows 下针对 .cmd/.bat 封装脚本使用 cmd.exe /d /s /c + windowsVerbatimArguments 精确转义传参。
 */
export function runSubprocess({
  command,
  args = [],
  cwd = process.cwd(),
  env = process.env,
  stdinText = null,
  timeoutMs = 300_000,
  maxOutputBytes = 4 * 1024 * 1024,
  signal = null,
}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const startedAt = Date.now()
    let settled = false
    let timedOut = false
    let aborted = false
    let stdoutBytes = 0
    let stderrBytes = 0
    const stdoutChunks = []
    const stderrChunks = []

    const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)
    let spawnBin = command
    let spawnArgs = args
    const spawnOpts = {
      cwd,
      env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }

    if (isWinCmd) {
      spawnBin = env.ComSpec || process.env.ComSpec || 'cmd.exe'
      const verbatim = [escapeWinCmdArg(command), ...args.map(escapeWinCmdArg)].join(' ')
      spawnArgs = ['/d', '/s', '/c', `"${verbatim}"`]
      spawnOpts.windowsVerbatimArguments = true
    }

    const child = spawn(spawnBin, spawnArgs, spawnOpts)

    const terminateChild = () => {
      if (child.killed) return
      try {
        child.kill('SIGTERM')
      } catch {
        // 忽略已退出进程错误
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // 忽略
        }
      }, 3000)
      if (typeof killTimer.unref === 'function') killTimer.unref()
    }

    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          terminateChild()
        }, timeoutMs)
      : null
    if (timer && typeof timer.unref === 'function') timer.unref()

    const onAbort = () => {
      aborted = true
      terminateChild()
    }
    if (signal) {
      if (signal.aborted) {
        onAbort()
      } else {
        signal.addEventListener('abort', onAbort, { once: true })
      }
    }

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    child.stdout.on('data', (chunk) => {
      if (stdoutBytes < maxOutputBytes) {
        const remaining = maxOutputBytes - stdoutBytes
        stdoutChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk)
      }
      stdoutBytes += chunk.length
    })

    child.stderr.on('data', (chunk) => {
      if (stderrBytes < maxOutputBytes) {
        const remaining = maxOutputBytes - stderrBytes
        stderrChunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk)
      }
      stderrBytes += chunk.length
    })

    child.on('error', (err) => {
      if (settled) return
      settled = true
      cleanup()
      rejectPromise(err)
    })

    child.on('close', (code, exitSignal) => {
      if (settled) return
      settled = true
      cleanup()
      resolvePromise({
        exitCode: code,
        exitSignal,
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        truncated: stdoutBytes > maxOutputBytes || stderrBytes > maxOutputBytes,
      })
    })

    try {
      if (typeof stdinText === 'string' && stdinText.length > 0) {
        child.stdin.write(stdinText)
      }
      child.stdin.end()
    } catch {
      // 某些短命进程可能提前关闭 stdin
    }
  })
}

/**
 * 快速探测外部 CLI 版本字符串（默认 2.5s 超时，防止挂起）。
 */
export async function probeCliVersion(executable, versionArgs = ['--version'], env = process.env) {
  try {
    const res = await runSubprocess({
      command: executable,
      args: versionArgs,
      env,
      timeoutMs: 2500,
    })
    const combined = `${res.stdout}\n${res.stderr}`.trim()
    const firstLine = combined.split('\n').map((l) => l.trim()).find(Boolean) || ''
    return firstLine.slice(0, 120)
  } catch {
    return ''
  }
}

/**
 * 尝试从 CLI stdout（单 JSON 或 JSONL 流）提取结构化文本与原生 session_id。
 */
export function parseStructuredCliOutput(stdout = '') {
  const trimmed = String(stdout || '').trim()
  if (!trimmed) return { text: '', nativeSessionId: null, rawJson: null }

  // 1. 尝试整体 JSON 解析（Claude / Gemini / Grok --output-format json）
  try {
    const parsed = JSON.parse(trimmed)
    const extracted = extractFieldsFromJson(parsed)
    if (extracted.text || extracted.nativeSessionId) {
      return { ...extracted, rawJson: parsed }
    }
  } catch {
    // 非单个 JSON 对象，继续尝试 JSONL
  }

  // 2. 尝试 JSONL / NDJSON 流（Codex --json / Kimi stream-json / OpenCode --format json）
  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean)
  let nativeSessionId = null
  const textFragments = []
  let jsonLineCount = 0

  for (const line of lines) {
    if (!line.startsWith('{')) continue
    try {
      const obj = JSON.parse(line)
      jsonLineCount += 1
      const sid = findSessionId(obj)
      if (sid) nativeSessionId = sid

      // Codex JSONL: item.completed / agent_message
      if (obj.type === 'item.completed' && obj.item && typeof obj.item.text === 'string') {
        textFragments.push(obj.item.text)
      } else if (obj.type === 'message' && obj.role === 'assistant' && typeof obj.content === 'string') {
        textFragments.push(obj.content)
      } else if (typeof obj.result === 'string') {
        textFragments.push(obj.result)
      } else if (typeof obj.response === 'string') {
        textFragments.push(obj.response)
      } else if (obj.type === 'text' && typeof obj.part?.text === 'string') {
        textFragments.push(obj.part.text)
      } else if (typeof obj.delta === 'string') {
        textFragments.push(obj.delta)
      }
    } catch {
      // 忽略非 JSON 行
    }
  }

  if (jsonLineCount > 0 && textFragments.length > 0) {
    return {
      text: textFragments.join('\n').trim(),
      nativeSessionId,
      rawJson: null,
    }
  }

  // 3. Kimi / 其他文本流末尾提取 "To resume this session: ... <session_id>"
  const resumeMatch = trimmed.match(/To resume this session:[^\n]*?(session_[A-Za-z0-9_-]+|[a-f0-9-]{8,})/i)
  if (resumeMatch) {
    nativeSessionId = nativeSessionId || resumeMatch[1]
  }

  return { text: trimmed, nativeSessionId, rawJson: null }
}

function findSessionId(obj) {
  if (!obj || typeof obj !== 'object') return null
  const directKeys = ['session_id', 'sessionId', 'thread_id', 'threadId', 'conversation_id', 'conversationId']
  for (const key of directKeys) {
    if (typeof obj[key] === 'string' && obj[key].trim()) {
      return obj[key].trim()
    }
  }
  if (obj.session && typeof obj.session.id === 'string') return obj.session.id
  return null
}

function extractFieldsFromJson(obj) {
  if (!obj || typeof obj !== 'object') return { text: '', nativeSessionId: null }
  const nativeSessionId = findSessionId(obj)
  for (const key of ['result', 'response', 'output', 'content', 'text', 'message']) {
    if (typeof obj[key] === 'string' && obj[key].trim()) {
      return { text: obj[key].trim(), nativeSessionId }
    }
  }
  if (Array.isArray(obj.choices) && obj.choices[0]?.message?.content) {
    return { text: String(obj.choices[0].message.content).trim(), nativeSessionId }
  }
  return { text: '', nativeSessionId }
}
