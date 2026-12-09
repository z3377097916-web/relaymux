/**
 * 驱动注册表：统一管理 8 大内建 CLI 驱动、OpenAI-Compatible API 节点、
 * 用户自定义 CLI 驱动以及内建 Mock 仿真驱动。
 */

import { BUILTIN_CLI_DRIVERS, createCustomCliDriver } from './cli-drivers.js'
import { createMockDriver } from './mock.js'
import { createOpenAiCompatDriver } from './openai-compat.js'

export class DriverRegistry {
  constructor(config = {}) {
    this.drivers = new Map()
    this._detectionCache = null
    this._detectionTimestamp = 0

    for (const driver of BUILTIN_CLI_DRIVERS) {
      this.register(driver)
    }

    // 注册默认通用 openai-compat 驱动（可通过 OPENAI_BASE_URL / RELAYMUX_OPENAI_BASE_URL 激活）
    this.register(createOpenAiCompatDriver('openai-compat', {
      name: 'OpenAI-Compatible Endpoint (Env)',
      vendor: 'OpenAI-Compatible',
    }))

    // 注册用户配置的命名 OpenAI 兼容节点（如 ollama / deepseek-api / openrouter）
    const compatConfigs = config.openaiCompat || {}
    for (const [id, spec] of Object.entries(compatConfigs)) {
      if (spec && typeof spec === 'object') {
        this.register(createOpenAiCompatDriver(id, spec))
      }
    }

    // 注册用户自定义 CLI 驱动
    const customConfigs = config.customAgents || {}
    for (const [id, def] of Object.entries(customConfigs)) {
      if (def && typeof def === 'object' && def.command) {
        this.register(createCustomCliDriver(id, def))
      }
    }

    // 注册内置零 Key 测试与演示驱动
    this.register(createMockDriver('mock', 'General Peer Simulator'))
    this.register(createMockDriver('mock-strict', 'Strict Security Reviewer Simulator'))
  }

  register(driver) {
    if (!driver || !driver.id) throw new Error('Driver must declare an id')
    this.drivers.set(driver.id.toLowerCase(), driver)
    this._detectionCache = null
  }

  get(id) {
    if (!id) return null
    return this.drivers.get(String(id).trim().toLowerCase()) || null
  }

  ids() {
    return Array.from(this.drivers.keys())
  }

  /**
   * 并行探测所有已注册驱动的本机可用性与版本（带 15 秒短期缓存避免高频重复 spawn）。
   */
  async detectAll({ refresh = false, env = process.env } = {}) {
    const now = Date.now()
    if (!refresh && this._detectionCache && now - this._detectionTimestamp < 15_000) {
      return this._detectionCache
    }
    const list = Array.from(this.drivers.values())
    const results = await Promise.all(
      list.map(async (driver) => {
        try {
          return await driver.detect(env)
        } catch (error) {
          return {
            id: driver.id,
            name: driver.name,
            vendor: driver.vendor,
            kind: driver.kind,
            available: false,
            executable: null,
            version: null,
            strengths: driver.strengths || [],
            error: error instanceof Error ? error.message : String(error),
          }
        }
      }),
    )
    this._detectionCache = results
    this._detectionTimestamp = now
    return results
  }
}
