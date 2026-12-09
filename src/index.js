/**
 * RelayMux 包主入口：
 * 1. 导出 Cordis 规范的 name / inject / apply，让 DeepSeek Harness 可直接加载本包为原生插件
 * 2. 同时导出编程式 SDK（RelayEngine、startMcpServer、startMissionControl、host installer 等）
 */

export { name, inject, apply, buildDshToolSpecs } from './dsh/plugin.js'
export { RelayEngine } from './core/engine.js'
export { loadConfig, saveUserConfig, resolveHomeDir } from './core/config.js'
export { checkRecursionGuard, redactSecrets } from './core/guard.js'
export { RelayStore } from './core/store.js'
export { DriverRegistry } from './drivers/registry.js'
export { startMcpServer, SERVER_INFO } from './mcp/server.js'
export { MCP_TOOLS, executeMcpTool } from './mcp/tools.js'
export { runDoctor } from './installer/doctor.js'
export { installIntoHost, uninstallFromHost, SUPPORTED_HOSTS } from './installer/host-config.js'
export { startMissionControl } from './ui/server.js'
