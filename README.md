<div align="center">

<img src="docs/assets/banner.svg" alt="RelayMux — Zero-dependency Multi-AI CLI Multiplexer" width="100%" />

<br />

**English** | [简体中文](README.zh-CN.md)

<br />

[![CI](https://github.com/z3377097916-web/relaymux/actions/workflows/ci.yml/badge.svg)](https://github.com/z3377097916-web/relaymux/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-64748B)](.github/workflows/ci.yml)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-38BDF8)](package.json)
[![MCP Compatible](https://img.shields.io/badge/MCP-2025--03--26-818CF8)](docs/ARCHITECTURE.md)
[![DSH Plugin](https://img.shields.io/badge/DSH-Native%20Plugin-F472B6)](docs/DSH_PLUGIN.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-34D399)](LICENSE)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-z3377097916-web-relaymux-65fec39a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-z3377097916-web-relaymux-65fec39a)


<p>
  <strong>Let Codex (GPT), Gemini CLI, Claude Code, DeepSeek Harness (DSH), Kimi &amp; Grok drive each other safely.</strong><br />
  Reuse your existing CLI subscriptions with zero extra API bills — backed by <strong>Git Worktree sandboxes</strong>, <strong>independent blind cross-model code review</strong>, <strong>anti-recursion circuit breakers</strong>, and a <strong>live Mission Control dashboard</strong>.
</p>

</div>

---

## Why RelayMux?

Most AI power users already have multiple coding agents installed — **Codex (GPT)** for deep architecture & backend fixes, **Gemini CLI** for 1M-context repo audits & frontend polish, **Claude Code** for refactoring & security, and **DeepSeek Harness (DSH)** / **Kimi** / **Grok** / **Ollama** for fast, cost-effective execution.

Yet getting them to collaborate today is painful:
- Existing bridge scripts are **one-way** and brittle (hardcoded flags, shell quoting bugs, broken on GUI PATHs).
- Letting two agents edit the same folder directly causes **silent overwrites and corrupted branches**.
- Asking one AI to call another without guards can trigger **infinite recursion loops** (`Codex → Gemini → Codex`).
- Manually editing TOML/JSON MCP configs across 5 tools is error-prone.

**RelayMux fixes all of this in one zero-dependency package** that works simultaneously as:
1. A **standard MCP Server** (`Codex`, `Claude Code`, `Gemini CLI`, `Cursor`, `Antigravity`, `Windsurf`, `Cline`)
2. A **native DeepSeek Harness (`dsh`) Cordis Plugin** (`dsh plugin add`)
3. A **standalone CLI & secure Local Mission Control Web UI** (`relaymux`)

### Comparison

| Capability | Ad-hoc Shell Scripts | Single-Direction Wrappers | **RelayMux** |
| :--- | :---: | :---: | :---: |
| **Any-to-Any Mesh** (`GPT ↔ Gemini ↔ Claude ↔ DSH`) | ❌ | ❌ | ✅ **9+ Built-in Drivers** |
| **Git Worktree Sandbox + Reviewable Patch (`git apply --check`)** | ❌ | ❌ | ✅ **Safe by default** |
| **Independent Blind Cross-Model Code Review + Consensus Score** | ❌ | ❌ | ✅ **Built-in Aggregator** |
| **Anti-Recursion Depth & Cycle Circuit Breaker** | ❌ | ❌ | ✅ **`RELAYMUX_DEPTH` + Chain** |
| **Secret Redaction Firewall & Sensitive File Blocker** | ❌ | ⚠️ Partial | ✅ **Auto-redacts 9+ key types** |
| **One-Command Idempotent Installer (`TOML` & `JSON` w/ backups)** | ❌ | ❌ | ✅ **`relaymux install --all`** |
| **Native DeepSeek Harness (`dsh`) Plugin (`npm` + `app.asar`)** | ❌ | ❌ | ✅ **7 Native DSH Tools** |
| **Live Mission Control Web UI (127.0.0.1 + 256-bit Token + SSE)** | ❌ | ❌ | ✅ **`relaymux ui`** |
| **Runtime Dependencies / Supply-Chain Footprint** | Varies | 50–300 pkgs | ✅ **0 dependencies** |

---

## 30-Second Quick Start

### 1. Clone & Try the 5-Second Zero-API-Key Demo

No API keys or paid subscriptions required to verify the entire pipeline (Git Worktree isolation → unified diff capture → blind 2-model cross-review → conflict-checked `git apply`):

```bash
git clone https://github.com/z3377097916-web/relaymux.git
cd relaymux
node bin/relaymux.js demo
```

Optional global CLI link (zero `npm install` needed because there are **0 runtime dependencies**):

```bash
npm link
relaymux doctor
```

### 2. Auto-Connect All Detected Hosts in One Command

RelayMux safely detects and configures **Codex CLI** (`~/.codex/config.toml`), **Claude Code** (`~/.claude.json`), **Gemini CLI** (`~/.gemini/settings.json`), **Cursor** (`~/.cursor/mcp.json`), and **Antigravity** (`~/.gemini/antigravity/mcp_config.json`) — automatically backing up every file to `~/.relaymux/backups/` first:

```bash
# Preview changes without writing files
relaymux install --all --dry-run

# Apply to all supported hosts (or pick specific ones: --target codex,claude,gemini)
relaymux install --all

# Cleanly remove anytime
relaymux uninstall --all
```

### 3. Install as a Native DeepSeek Harness (DSH) Plugin

```bash
dsh plugin --profile web add github:z3377097916-web/relaymux
```

Restart DSH and your agent immediately gains 7 native `relay_*` tools (`relay_list_agents`, `relay_ask`, `relay_parallel`, `relay_cross_review`, `relay_patches`, `relay_apply_patch`, `relay_discard_patch`) with zero unauthenticated HTTP routes exposed inside DSH. See [docs/DSH_PLUGIN.md](docs/DSH_PLUGIN.md).

---

## Live Workflow Preview

<div align="center">
  <img src="docs/assets/terminal-demo.svg" alt="RelayMux Terminal Demo" width="96%" />
</div>

### Real-World Prompts You Can Say Right Now

Once connected, just speak naturally inside your primary agent:

- **Inside Codex (GPT) → Driving Gemini CLI:**
  > *"Use `relay_ask` with `agent="gemini"` and `sandbox="worktree"` to redesign `src/ui/dashboard.html` with a high-contrast layout. Show me the patch diff first before applying."*
- **Inside Claude Code → Independent Multi-Model Blind Review:**
  > *"Run `relay_cross_review` across `codex` and `gemini` on my staged changes focusing on race conditions and security. Fix any consensus high-severity findings."*
- **Inside DeepSeek Harness (DSH) → Parallel Expert Fan-Out:**
  > *"Use `relay_parallel` to ask both `codex` and `gemini` for the cleanest caching architecture for this repo, then synthesize the best plan."*
- **Smart Auto-Routing (`agent="auto"`):**
  > *"Delegate this Tailwind UI audit with `agent="auto"`"* → automatically picks `gemini` (if available) while excluding the calling host agent!

---

## Architecture

<div align="center">
  <img src="docs/assets/architecture.svg" alt="RelayMux Architecture" width="100%" />
</div>

Read the full engineering breakdown in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Supported Peer AI Drivers (9+ Built-in)

| Agent ID | CLI / Runtime | Strengths | Native Session Resume | Sandbox Mapping |
| :--- | :--- | :--- | :---: | :--- |
| `codex` | OpenAI Codex CLI (`codex exec`) | Deep coding, backend, refactoring, review | ✅ (`exec resume`) | `--sandbox read-only / workspace-write` |
| `gemini` | Google Gemini CLI (`gemini -p`) | 1M+ long context, UI/frontend, docs | ✅ (`--resume`) | default read-only / `--approval-mode yolo` |
| `claude` | Anthropic Claude Code (`claude -p`) | Deep debugging, security audit, coding | ✅ (`--resume`) | `--permission-mode plan / acceptEdits` |
| `dsh` | DeepSeek Harness (`dsh run`) | High value, coding, bilingual | Fallback ledger | Worktree-isolated |
| `kimi` | Kimi Code CLI (`kimi -p`) | Long context, bilingual, fast analysis | ✅ (`-S <id>`) | Avoids `-p`/`--auto` flag conflict |
| `grok` | xAI Grok CLI (`grok -p`) | Ultra-fast triage, full-stack debugging | ✅ (`-r <id>`) | `--permission-mode plan / acceptEdits` |
| `opencode` | OpenCode CLI (`opencode run`) | Multi-provider coding & refactoring | ✅ (`--session`) | Worktree-isolated |
| `hermes` | Hermes Agent CLI (`hermes -z`) | Autonomous scripting & research | ✅ (`--resume`) | Turn-capped (`--max-turns`) |
| `openai-compat` | Native `fetch` (`/chat/completions`) | Ollama, DeepSeek API, OpenRouter, vLLM | Conversation ledger | Read-only analysis & review |
| `mock` / `mock-strict` | Built-in deterministic simulator | Zero-key demo, CI & worktree verification | ✅ | Supports worktree diff simulation |

You can also add **custom CLI tools** (e.g. `aider`, `qwen`, internal CLIs) or named **Ollama / DeepSeek / OpenRouter** endpoints in `~/.relaymux/config.json`. See [examples/custom-agents.json](examples/custom-agents.json) and [docs/DRIVERS.md](docs/DRIVERS.md).

---

## MCP Tools & CLI Reference

### 8 Standard MCP Tools

| Tool | Purpose |
| :--- | :--- |
| `relay_list_agents` | Detect all installed AI CLIs & configured API peers, versions, and strengths |
| `relay_ask` | Delegate a task to `auto` or a named peer with `read-only` / `worktree` / `workspace-write` |
| `relay_parallel` | Fan out multiple subtasks concurrently across heterogeneous models |
| `relay_cross_review` | Independent blind multi-model code review on `git diff` with deterministic consensus scoring |
| `relay_patches` | List all worktree sandbox patches or view the full unified diff for a `patch_id` |
| `relay_apply_patch` | Verify via `git apply --check` (supports `dry_run: true`) and apply cleanly to main repo |
| `relay_discard_patch` | Discard a pending worktree patch with zero side effects on main repo |
| `relay_sessions` | Inspect persistent multi-turn relay sessions and run telemetry |

### CLI Commands

```bash
relaymux serve                              # Start MCP stdio server (auto-detects NDJSON & Content-Length)
relaymux ui [--port 4318]                   # Launch Live Mission Control web dashboard (127.0.0.1 + Bearer token)
relaymux doctor [--json]                    # Check Node, Git, all 9+ peer CLIs, and host configs
relaymux install [--target codex|...|all]   # Idempotently connect RelayMux MCP into hosts (with backups)
relaymux uninstall [--target codex|...|all] # Cleanly remove RelayMux from host configs
relaymux ask <agent|auto> "<prompt>"        # Delegate directly from terminal (--sandbox worktree|read-only)
relaymux parallel --agents codex,gemini "…" # Compare outputs from multiple peers concurrently
relaymux review [--agents codex,gemini]     # Blind cross-model review on current git diff (--staged / --base)
relaymux patches [list|show|apply|discard]  # Inspect, dry-run, apply, or discard worktree patches
relaymux sessions [--limit 20]              # View persistent session ledger & stats
relaymux demo                               # 5-second zero-API-key full workflow demo
```

---

## Live Mission Control Dashboard (`relaymux ui`)

Run `relaymux ui` to open the built-in real-time control plane:
- **Peer Mesh Topology** — Live online/offline health cards for every CLI & API peer
- **Interactive Relay Playground** — Dispatch `read-only` or `worktree` tasks directly from your browser
- **Visual Worktree Diff Inspector** — Colorized Unified Diff preview with one-click **Dry-Run**, **Apply**, and **Discard**
- **Real-Time SSE Timeline** — Instant live updates as Codex, Claude, Gemini, or DSH invoke peers behind the scenes

---

## Security Model (Safe by Default)

RelayMux is built with paranoid local-first security from line one (see [SECURITY.md](SECURITY.md)):

1. **Read-Only Default + Git Worktree Isolation**: Delegated peers default to `sandbox="read-only"`. Code-editing tasks run inside detached `git worktree` sandboxes, capture untracked + modified files as a reviewable Unified Diff, remove the temporary worktree in `finally`, and never touch your main working tree until `git apply --check` succeeds.
2. **Anti-Recursion & Cycle Circuit Breaker**: Every spawned peer receives `RELAYMUX_DEPTH` and `RELAYMUX_CALL_CHAIN`. Circular loops (`codex → gemini → codex`) and runaway nesting (`depth >= maxDepth`, default `2`) are hard-blocked before spawning.
3. **Zero Shell Injection**: Every CLI and Git command is executed with `spawn(bin, args, { shell: false })` — prompt text is passed via stdin or direct argv elements, never interpolated into a shell command string.
4. **Secret Redaction & Credential Blocker**: Automatically masks OpenAI, Anthropic, GitHub, Google, AWS, Slack, Bearer tokens, and PEM private keys in logs and attached context files, and blocks attaching `.env`, `.credentials.yaml`, and `~/.ssh/*` files.
5. **Authenticated Local Web UI**: `relaymux ui` binds strictly to `127.0.0.1`, generates a fresh 256-bit cryptographically random Bearer token per session (`timingSafeEqual`), enforces strict `Origin` checks against cross-site browser CSRF, and sets a restrictive `Content-Security-Policy`.
6. **Zero Runtime Dependencies**: Zero `node_modules` shipped at runtime — eliminating transitive npm supply-chain risk.

---

## Documentation & Playbooks

- [Architecture & Protocol Details](docs/ARCHITECTURE.md)
- [Drivers & Custom Agent / Ollama Configuration](docs/DRIVERS.md)
- [DeepSeek Harness (DSH) Native Plugin Guide](docs/DSH_PLUGIN.md)
- [Playbook: Codex (GPT) Driving Gemini CLI](examples/codex-to-gemini.md)
- [Playbook: Claude Code + Codex + Gemini Blind Review](examples/claude-to-codex-gemini.md)
- [Playbook: Using RelayMux Inside DeepSeek Harness](examples/dsh-workflow.md)
- [Security Policy](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

---

## Contributing & License

Contributions, new CLI driver adapters, and workflow playbooks are warmly welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.

Released under the [MIT License](LICENSE).
