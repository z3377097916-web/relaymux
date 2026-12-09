/**
 * Git Worktree 隔离沙箱引擎。
 * 核心价值：让被委派的 AI Agent（如 Gemini / Codex / Claude）在独立 Git Worktree 副本中
 * 自由修改代码与跑测试，完成后自动捕获包含新建文件在内的完整 Unified Diff 补丁，
 * 主 Agent 或人类审查通过后再通过 git apply --check + git apply 安全合入主工作区。
 */

import { execFile } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

async function runGit(args, cwd, options = {}) {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd,
    maxBuffer: options.maxBuffer || 20 * 1024 * 1024,
    timeout: options.timeoutMs || 30_000,
    env: options.env || process.env,
  })
  return { stdout, stderr }
}

/**
 * 检测给定目录是否位于有效的 Git 仓库中，并返回仓库根路径与当前 HEAD。
 */
export async function detectGitRepo(cwd) {
  const absCwd = resolve(cwd || process.cwd())
  try {
    const { stdout: topOut } = await runGit(['rev-parse', '--show-toplevel'], absCwd)
    const repoRoot = topOut.trim()
    const { stdout: headOut } = await runGit(['rev-parse', 'HEAD'], repoRoot)
    const head = headOut.trim()
    let branch = 'HEAD'
    try {
      const { stdout: brOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot)
      branch = brOut.trim()
    } catch {
      branch = 'HEAD'
    }
    return { isGitRepo: true, repoRoot, head, branch }
  } catch (error) {
    return {
      isGitRepo: false,
      repoRoot: null,
      head: null,
      branch: null,
      reason: error && error.stderr ? String(error.stderr).trim() : String(error && error.message),
    }
  }
}

/**
 * 读取工作区当前的 git diff（含暂存与未暂存改动），用于跨模型交叉审查。
 */
export async function readCurrentGitDiff(cwd, options = {}) {
  const repo = await detectGitRepo(cwd)
  if (!repo.isGitRepo) {
    const err = new Error(`Target directory is not a valid Git repository: ${cwd}`)
    err.code = 'NOT_A_GIT_REPO'
    throw err
  }
  const args = ['diff', '--no-color']
  if (options.staged) {
    args.push('--cached')
  } else if (options.baseRef) {
    args.push(options.baseRef)
  } else {
    args.push('HEAD')
  }
  if (Array.isArray(options.files) && options.files.length > 0) {
    args.push('--', ...options.files)
  }
  const { stdout } = await runGit(args, repo.repoRoot)
  return {
    repoRoot: repo.repoRoot,
    head: repo.head,
    branch: repo.branch,
    diff: stdout,
  }
}

/**
 * 创建一个独立的 detached Git Worktree 沙箱目录。
 */
export async function createWorktreeSandbox({ cwd, worktreesDir, runId }) {
  const repo = await detectGitRepo(cwd)
  if (!repo.isGitRepo) {
    const err = new Error(
      `Worktree sandbox requires a Git repository with at least one commit (${repo.reason || cwd}). ` +
      'Use sandbox="read-only" for non-Git directories, or initialize Git first.',
    )
    err.code = 'GIT_WORKTREE_UNAVAILABLE'
    throw err
  }

  const safeId = String(runId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, '')
  const worktreePath = join(worktreesDir, `wt-${safeId}`)

  if (existsSync(worktreePath)) {
    rmSync(worktreePath, { recursive: true, force: true })
  }

  await runGit(['worktree', 'add', '--detach', worktreePath, repo.head], repo.repoRoot)

  return {
    repoRoot: repo.repoRoot,
    baseCommit: repo.head,
    baseBranch: repo.branch,
    worktreePath,
    cleanup: async () => {
      await removeWorktreeSafe(repo.repoRoot, worktreePath)
    },
  }
}

/**
 * 安全移除临时 worktree 目录并清理 Git 引用，绝不抛出未处理异常。
 */
export async function removeWorktreeSafe(repoRoot, worktreePath) {
  try {
    await runGit(['worktree', 'remove', '--force', worktreePath], repoRoot)
  } catch {
    try {
      if (existsSync(worktreePath)) {
        rmSync(worktreePath, { recursive: true, force: true })
      }
      await runGit(['worktree', 'prune'], repoRoot)
    } catch {
      // 兜底静默，避免清理失败掩盖主任务结果
    }
  }
}

/**
 * 从隔离 worktree 中捕获所有变更（含新建 untracked 文件），生成补丁并落盘保存。
 */
export async function captureWorktreePatch({ sandbox, patchId, runId, agent, prompt, store }) {
  // 使用 git add -N 标记新建文件，确保 git diff 捕获全部新增内容且不产生提交
  await runGit(['add', '-N', '.'], sandbox.worktreePath)

  const { stdout: diffText } = await runGit(
    ['diff', '--binary', '--no-color', sandbox.baseCommit],
    sandbox.worktreePath,
  )

  if (!diffText || diffText.trim().length === 0) {
    return { hasChanges: false, patch: null }
  }

  const { stdout: numstatOut } = await runGit(
    ['diff', '--numstat', sandbox.baseCommit],
    sandbox.worktreePath,
  )

  const files = []
  let insertions = 0
  let deletions = 0
  for (const line of numstatOut.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const parts = trimmed.split('\t')
    if (parts.length >= 3) {
      const add = parts[0] === '-' ? 0 : Number.parseInt(parts[0], 10) || 0
      const del = parts[1] === '-' ? 0 : Number.parseInt(parts[1], 10) || 0
      const filePath = parts.slice(2).join('\t')
      insertions += add
      deletions += del
      files.push({ path: filePath, insertions: add, deletions: del, binary: parts[0] === '-' })
    }
  }

  const meta = {
    id: patchId,
    runId,
    agent,
    status: 'pending',
    repoRoot: sandbox.repoRoot,
    baseCommit: sandbox.baseCommit,
    baseBranch: sandbox.baseBranch,
    promptPreview: String(prompt || '').slice(0, 240),
    files,
    fileCount: files.length,
    insertions,
    deletions,
    createdAt: new Date().toISOString(),
  }

  const stored = store.savePatch(meta, diffText)
  return {
    hasChanges: true,
    patch: {
      ...stored,
      diffPreview: diffText.length > 6000 ? `${diffText.slice(0, 6000)}\n... [truncated, ${diffText.length} chars total]` : diffText,
    },
  }
}

/**
 * 将 Worktree 沙箱产生的补丁安全合入主仓库（先做 git apply --check 零破坏冲突预检）。
 */
export async function applyStoredPatch({ patchId, store, dryRun = false }) {
  const record = store.getPatch(patchId, true)
  if (!record) {
    const err = new Error(`Patch not found: ${patchId}`)
    err.code = 'PATCH_NOT_FOUND'
    throw err
  }
  if (record.status === 'discarded') {
    const err = new Error(`Patch "${patchId}" was already discarded and cannot be applied.`)
    err.code = 'PATCH_DISCARDED'
    throw err
  }
  if (record.status === 'applied' && !dryRun) {
    return {
      ok: true,
      alreadyApplied: true,
      patch: record,
      message: `Patch "${patchId}" was already applied earlier.`,
    }
  }
  if (!record.diffFile || !existsSync(record.diffFile)) {
    const err = new Error(`Patch diff file missing on disk for "${patchId}".`)
    err.code = 'PATCH_FILE_MISSING'
    throw err
  }

  // 零破坏预检
  try {
    await runGit(['apply', '--check', record.diffFile], record.repoRoot)
  } catch (error) {
    const detail = error && error.stderr ? String(error.stderr).trim() : String(error && error.message)
    const err = new Error(`Patch "${patchId}" failed conflict check (main workspace untouched): ${detail}`)
    err.code = 'PATCH_APPLY_CONFLICT'
    throw err
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      patch: record,
      message: `Dry-run passed cleanly: patch "${patchId}" (${record.fileCount} files, +${record.insertions}/-${record.deletions}) can be applied without conflicts.`,
    }
  }

  await runGit(['apply', record.diffFile], record.repoRoot)
  const updated = store.savePatch(
    {
      ...record,
      diff: undefined,
      status: 'applied',
      appliedAt: new Date().toISOString(),
    },
    null,
  )

  return {
    ok: true,
    dryRun: false,
    patch: updated,
    message: `Applied patch "${patchId}" cleanly to ${record.repoRoot} (${record.fileCount} files, +${record.insertions}/-${record.deletions}).`,
  }
}

/**
 * 丢弃待审补丁，确保主工作区不受任何影响。
 */
export async function discardStoredPatch({ patchId, store }) {
  const record = store.getPatch(patchId, false)
  if (!record) {
    const err = new Error(`Patch not found: ${patchId}`)
    err.code = 'PATCH_NOT_FOUND'
    throw err
  }
  if (record.status === 'applied') {
    const err = new Error(`Patch "${patchId}" has already been applied; revert via git if needed.`)
    err.code = 'PATCH_ALREADY_APPLIED'
    throw err
  }
  const updated = store.savePatch(
    {
      ...record,
      status: 'discarded',
      discardedAt: new Date().toISOString(),
    },
    '',
  )
  return {
    ok: true,
    patch: updated,
    message: `Discarded patch "${patchId}". Main workspace remains clean.`,
  }
}
