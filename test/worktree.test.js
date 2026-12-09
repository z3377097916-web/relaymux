import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RelayEngine } from '../src/core/engine.js'

function initTempGitRepo() {
  const root = mkdtempSync(join(tmpdir(), 'relaymux-wt-test-'))
  const repoDir = join(root, 'repo')
  const homeDir = join(root, 'home')
  execFileSync('git', ['init', repoDir], { stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 'test@relaymux.dev'], { cwd: repoDir, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.name', 'RelayMux Test'], { cwd: repoDir, stdio: 'pipe' })
  writeFileSync(join(repoDir, 'math.js'), 'export const add = (a, b) => a + b\n', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'pipe' })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'pipe' })
  return { root, repoDir, homeDir }
}

test('Worktree sandbox isolates edits, captures new untracked files, leaves main repo untouched until apply', async () => {
  const { root, repoDir, homeDir } = initTempGitRepo()
  try {
    const engine = new RelayEngine({ homeDir })

    // 1. 委派一个在 worktree 里创建新文件的任务
    const res = await engine.ask({
      agent: 'mock',
      callerAgent: 'codex',
      cwd: repoDir,
      sandbox: 'worktree',
      prompt: 'Create utils/greet.js\n[WRITE_FILE:utils/greet.js]export const greet = (n) => `hi ${n}`\n[/WRITE_FILE]',
    })

    assert.equal(res.ok, true)
    assert.ok(res.patch, 'Expected a captured patch')
    assert.equal(res.patch.status, 'pending')
    assert.equal(res.patch.fileCount, 1)
    assert.equal(res.patch.files[0].path, 'utils/greet.js')

    // 主工作区在 apply 前必须完全未受污染
    assert.equal(existsSync(join(repoDir, 'utils/greet.js')), false)

    // 2. dry-run 检查
    const dry = await engine.applyPatch(res.patch.id, { dryRun: true })
    assert.equal(dry.ok, true)
    assert.equal(dry.dryRun, true)
    assert.equal(existsSync(join(repoDir, 'utils/greet.js')), false)

    // 3. 正式安全合入
    const applied = await engine.applyPatch(res.patch.id, { dryRun: false })
    assert.equal(applied.ok, true)
    assert.equal(applied.patch.status, 'applied')
    assert.equal(existsSync(join(repoDir, 'utils/greet.js')), true)
    assert.match(readFileSync(join(repoDir, 'utils/greet.js'), 'utf8'), /greet/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Worktree sandbox detects conflict cleanly without corrupting main repo, and supports discard', async () => {
  const { root, repoDir, homeDir } = initTempGitRepo()
  try {
    const engine = new RelayEngine({ homeDir })
    const res = await engine.ask({
      agent: 'mock',
      cwd: repoDir,
      sandbox: 'worktree',
      prompt: '[WRITE_FILE:math.js]export const add = (a, b) => Number(a) + Number(b)\n[/WRITE_FILE]',
    })
    assert.ok(res.patch)

    // 人工制造主仓库冲突修改
    writeFileSync(join(repoDir, 'math.js'), 'export const add = (x, y) => x + y + 1\n', 'utf8')

    await assert.rejects(
      () => engine.applyPatch(res.patch.id),
      (err) => err.code === 'PATCH_APPLY_CONFLICT',
    )

    // 主文件内容未被破坏
    assert.equal(readFileSync(join(repoDir, 'math.js'), 'utf8'), 'export const add = (x, y) => x + y + 1\n')

    // 丢弃冲突补丁
    const discarded = await engine.discardPatch(res.patch.id)
    assert.equal(discarded.ok, true)
    assert.equal(discarded.patch.status, 'discarded')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
