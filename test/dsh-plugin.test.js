import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, inject, name } from '../src/index.js'

test('DSH Cordis plugin exports valid metadata, registers 7 tools, blocks dsh self-loop, and disposes cleanly', async () => {
  assert.equal(name, 'relaymux')
  assert.deepEqual(inject, ['tools'])

  const homeDir = mkdtempSync(join(tmpdir(), 'relaymux-dsh-test-'))
  const registeredTools = new Map()
  const effectCleanups = []

  const fakeCtx = {
    logger: { info: () => {}, warn: () => {} },
    tools: {
      register(def) {
        registeredTools.set(def.name, def)
        return () => registeredTools.delete(def.name)
      },
    },
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') effectCleanups.push(cleanup)
    },
  }

  try {
    const mounted = await apply(fakeCtx, {
      homeDir,
      _defineTool: (spec) => spec,
    })

    assert.equal(mounted.registered, 7)
    assert.ok(registeredTools.has('relay_list_agents'))
    assert.ok(registeredTools.has('relay_ask'))
    assert.ok(registeredTools.has('relay_cross_review'))
    assert.ok(registeredTools.has('relay_apply_patch'))

    // 测试执行 relay_ask(agent="mock")
    const askTool = registeredTools.get('relay_ask')
    const out = await askTool.execute({ agent: 'mock', prompt: 'Hello from DSH' }, { cwd: process.cwd() })
    assert.equal(out.ok, true)
    assert.match(out.summary, /\[mock\] completed/)

    // 验证 DSH 内部调用自己 (agent="dsh") 会被防套娃环路熔断器拦截
    const selfLoopOut = await askTool.execute({ agent: 'dsh', prompt: 'Recursive call' }, { cwd: process.cwd() })
    assert.equal(selfLoopOut.ok, false)
    assert.match(selfLoopOut.dataJson, /RECURSION_CYCLE_DETECTED/)

    // 验证卸载时 ctx.effect 清理器完全移除已注册工具
    assert.equal(effectCleanups.length, 1)
    effectCleanups[0]()
    assert.equal(registeredTools.size, 0)
  } finally {
    rmSync(homeDir, { recursive: true, force: true })
  }
})
