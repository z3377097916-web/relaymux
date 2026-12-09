import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  inspectHostConfigs,
  installIntoHost,
  SUPPORTED_HOSTS,
  uninstallFromHost,
} from '../src/installer/host-config.js'

test('Host installer safely updates Codex TOML and JSON hosts idempotently, creates backups, and uninstalls cleanly', () => {
  const sandboxRoot = mkdtempSync(join(tmpdir(), 'relaymux-install-test-'))
  const userHome = join(sandboxRoot, 'userhome')
  const relayHome = join(sandboxRoot, 'relayhome')

  try {
    // 预置带有注释和其他配置的 Codex config.toml 与 Claude .claude.json
    mkdirSync(join(userHome, '.codex'), { recursive: true })
    const codexPath = join(userHome, '.codex', 'config.toml')
    writeFileSync(
      codexPath,
      '# User top comment\nmodel = "gpt-5"\n\n[mcp_servers.other]\ncommand = "other-mcp"\n',
      'utf8',
    )

    const claudePath = join(userHome, '.claude.json')
    writeFileSync(claudePath, JSON.stringify({ theme: 'dark', mcpServers: { keepMe: { command: 'x' } } }, null, 2), 'utf8')

    // 安装到所有 5 个支持宿主
    for (const host of SUPPORTED_HOSTS) {
      const res = installIntoHost(host, { userHome, homeDir: relayHome })
      assert.equal(res.ok, true)
    }

    // 二次幂等安装不应重复写入 Codex section
    installIntoHost('codex', { userHome, homeDir: relayHome })
    const tomlAfter = readFileSync(codexPath, 'utf8')
    assert.equal((tomlAfter.match(/\[mcp_servers\.relaymux\]/g) || []).length, 1)
    assert.ok(tomlAfter.includes('# User top comment'))
    assert.ok(tomlAfter.includes('[mcp_servers.other]'))

    // Claude 原有字段与 mcpServers.keepMe 完整保留
    const claudeJson = JSON.parse(readFileSync(claudePath, 'utf8'))
    assert.equal(claudeJson.theme, 'dark')
    assert.ok(claudeJson.mcpServers.keepMe)
    assert.ok(claudeJson.mcpServers.relaymux)

    // inspectHostConfigs 准确识别全部已接入
    const inspected = inspectHostConfigs(userHome)
    assert.equal(inspected.filter((h) => h.installed).length, SUPPORTED_HOSTS.length)

    // 卸载后完全恢复干净且不伤害原有配置
    for (const host of SUPPORTED_HOSTS) {
      const un = uninstallFromHost(host, { userHome, homeDir: relayHome })
      assert.equal(un.ok, true)
      assert.equal(un.changed, true)
      assert.ok(un.backupPath && existsSync(un.backupPath))
    }

    const tomlCleaned = readFileSync(codexPath, 'utf8')
    assert.ok(!tomlCleaned.includes('[mcp_servers.relaymux]'))
    assert.ok(tomlCleaned.includes('[mcp_servers.other]'))

    const claudeCleaned = JSON.parse(readFileSync(claudePath, 'utf8'))
    assert.equal(claudeCleaned.mcpServers.relaymux, undefined)
    assert.ok(claudeCleaned.mcpServers.keepMe)
  } finally {
    rmSync(sandboxRoot, { recursive: true, force: true })
  }
})
