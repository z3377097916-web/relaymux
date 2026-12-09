# Changelog

All notable changes to **RelayMux** are documented in this file.

## [1.0.0] - 2026-12-09

### Added
- **Any-to-Any Multi-AI CLI Core Engine (`src/core/engine.js`)**:
  - Smart task-aware auto-routing (`agent="auto"`) with automatic caller exclusion.
  - Persistent multi-turn session continuation (native CLI resume + local fallback ledger).
  - Controlled-concurrency parallel fan-out (`relay_parallel`).
  - Independent blind cross-model code review (`relay_cross_review`) with deterministic multi-model consensus aggregation.
- **9+ Built-in Peer Drivers (`src/drivers/`)**:
  - OpenAI Codex CLI, Google Gemini CLI, Anthropic Claude Code, DeepSeek Harness (DSH), Kimi Code CLI, xAI Grok CLI, OpenCode CLI, Hermes Agent CLI, zero-dependency OpenAI-Compatible API (`fetch`), user-defined custom CLI templates, and deterministic zero-key `mock` / `mock-strict` simulators.
  - Automatic fallback binary search across common macOS/Linux user bin directories so GUI MCP hosts find installed CLIs reliably.
- **Git Worktree Isolation Sandbox (`src/core/worktree.js`)**:
  - Detached worktree creation, full diff capture including new untracked files (`git add -N`), guaranteed cleanup, `git apply --check` dry-run & safe apply, and one-click discard.
- **Security Guardrails (`src/core/guard.js`)**:
  - Anti-recursion depth & cycle circuit breaker (`RELAYMUX_DEPTH`, `RELAYMUX_CALL_CHAIN`).
  - Multi-pattern secret redaction firewall and credential file blocker.
- **Dual Ecosystem Integration**:
  - Zero-dependency MCP JSON-RPC 2.0 stdio server (`src/mcp/`) supporting both NDJSON and `Content-Length` framing with 8 tools.
  - Native DeepSeek Harness Cordis plugin (`src/dsh/plugin.js` + `cordis.patch.yml`) supporting both npm and Electron `app.asar` hosts with 7 native tools and clean `ctx.effect` disposal.
- **One-Command Host Installer & Environment Doctor (`src/installer/`)**:
  - `relaymux doctor` and idempotent `relaymux install / uninstall` for Codex TOML, Claude Code, Gemini CLI, Cursor, and Antigravity with automatic config backups.
- **Live Mission Control Web Dashboard (`src/ui/`)**:
  - Local `127.0.0.1` authenticated web UI with 256-bit Bearer token, strict Origin CSRF protection, live SSE stream, interactive playground, and visual Diff reviewer.
- **Zero-Key Demo & Full Automated Test Suite**:
  - `relaymux demo` end-to-end walkthrough and 19 automated unit/integration/E2E tests across macOS, Linux, and Windows CI.
