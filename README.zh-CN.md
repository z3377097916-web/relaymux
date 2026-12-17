<div align="center">

<img src="docs/assets/banner.svg" alt="RelayMux — 零依赖多 AI CLI 互控中继引擎" width="100%" />

<br />

[English](README.md) | **简体中文**

<br />

[![CI](https://github.com/z3377097916-web/relaymux/actions/workflows/ci.yml/badge.svg)](https://github.com/z3377097916-web/relaymux/actions/workflows/ci.yml)
[![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Linux%20%7C%20Windows-64748B)](.github/workflows/ci.yml)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/运行时依赖-0-38BDF8)](package.json)
[![MCP Compatible](https://img.shields.io/badge/MCP-2025--03--26-818CF8)](docs/ARCHITECTURE.md)
[![DSH Plugin](https://img.shields.io/badge/DSH-原生插件-F472B6)](docs/DSH_PLUGIN.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-34D399)](LICENSE)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-z3377097916-web-relaymux-65fec39a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-z3377097916-web-relaymux-65fec39a)


<p>
  <strong>让 Codex (GPT)、Gemini CLI、Claude Code、DeepSeek Harness (DSH)、Kimi 与 Grok 真正安全地互相操控干活。</strong><br />
  直接复用本机已有 AI CLI 订阅与免费额度，零额外 API 账单 —— 内置 <strong>Git Worktree 沙箱隔离</strong>、<strong>异构多模型独立盲审</strong>、<strong>防套娃递归熔断</strong> 与 <strong>实时 Mission Control 指挥舱</strong>。
</p>

</div>

---

## 为什么做 RelayMux？

如今重度开发者本机往往同时装着多个顶级 AI 编程助手：**Codex (GPT)** 擅长严谨后端/重构/算法，**Gemini CLI** 拥有 1M+ 超大上下文且擅长全仓阅读与前端 UI，**Claude Code** 擅长复杂调试与安全审计，**DeepSeek Harness (DSH)**、**Kimi**、**Grok** 与本地 **Ollama** 兼具高性价比与速度。

但让它们真正协同工作，目前存在四大痛点：
- 现有桥接脚本多为**单向硬编码**（且在桌面端 GUI 拉起时常因 `PATH` 丢失找不到 CLI）。
- 让两个 AI 直接修改同一个仓库目录，极易互相覆盖、写炸主分支。
- 没有递归深度与环路检测时，极易触发 `Codex → Gemini → Codex` **无限套娃死循环烧额度**。
- 手动去 5 个客户端里分别改 TOML / JSON MCP 配置繁琐且容易改坏原有文件。

**RelayMux 用零外部运行时依赖的单一轻量包彻底解决以上问题**，同时提供三种接入形态：
1. **标准 MCP Server**：一键对接 Codex CLI、Claude Code、Gemini CLI、Cursor、Antigravity、Windsurf、Cline
2. **DeepSeek Harness (`dsh`) 原生 Cordis 插件**：一行 `dsh plugin add` 原生挂载 7 个工具
3. **独立 CLI + 安全本地 Web 指挥舱**：直接终端调用或在浏览器审阅 Diff 与实时链路

### 核心能力对比

| 能力维度 | 手写 Shell 脚本 | 普通单向桥接 | **RelayMux** |
| :--- | :---: | :---: | :---: |
| **全向网状互控（GPT ↔ Gemini ↔ Claude ↔ DSH）** | ❌ | ❌ | ✅ **内置 9+ 驱动** |
| **Git Worktree 沙箱隔离 + 预检补丁 (`git apply --check`)** | ❌ | ❌ | ✅ **默认安全隔离** |
| **独立盲审交叉 Code Review + 共识评分聚合** | ❌ | ❌ | ✅ **内置盲审聚合器** |
| **防套娃递归深度 & 环形调用熔断** | ❌ | ❌ | ✅ **`RELAYMUX_DEPTH` + 调用链** |
| **敏感密钥自动脱敏 & 私钥/凭据文件拦截** | ❌ | ⚠️ 部分 | ✅ **覆盖 9+ 常见凭据格式** |
| **一键无损安装器（自动备份 TOML/JSON + 一键回滚）** | ❌ | ❌ | ✅ **`relaymux install --all`** |
| **DeepSeek Harness 原生插件（兼容 npm 与桌面端 app.asar）** | ❌ | ❌ | ✅ **7 个原生 DSH 工具** |
| **实时 Web 指挥舱（127.0.0.1 + 256-bit 令牌 + SSE）** | ❌ | ❌ | ✅ **`relaymux ui`** |
| **外部运行时依赖数量（零供应链投毒风险）** | 不定 | 50–300 个包 | ✅ **0 依赖** |

---

## 30 秒极速上手

### 1. 克隆并体验 5 秒零 API Key 全流程演示

不需要任何 API Key 或付费账号，立刻在隔离临时 Git 仓库中完整体验「Worktree 沙箱改代码 → 捕获真实 Diff → 双模型盲审共识 → 零冲突安全合入」：

```bash
git clone https://github.com/z3377097916-web/relaymux.git
cd relaymux
node bin/relaymux.js demo
```

如需注册全局 `relaymux` 命令（因为是 **0 运行时依赖**，无需执行耗时的 `npm install`）：

```bash
npm link
relaymux doctor
```

### 2. 一条命令自动接入本机全部 AI 宿主

自动探测并幂等写入 **Codex CLI** (`~/.codex/config.toml`)、**Claude Code** (`~/.claude.json`)、**Gemini CLI** (`~/.gemini/settings.json`)、**Cursor** (`~/.cursor/mcp.json`) 与 **Antigravity** (`~/.gemini/antigravity/mcp_config.json`)，改动前自动备份原文件到 `~/.relaymux/backups/`：

```bash
# 先试跑预览，不改任何文件
relaymux install --all --dry-run

# 写入所有支持的宿主（也可按需指定：--target codex,claude,gemini）
relaymux install --all

# 随时无痕卸载还原
relaymux uninstall --all
```

### 3. 作为原生插件装入 DeepSeek Harness (DSH)

```bash
dsh plugin --profile web add github:z3377097916-web/relaymux
```

重启 DSH 后即可直接使用 `relay_list_agents`、`relay_ask`、`relay_parallel`、`relay_cross_review`、`relay_patches`、`relay_apply_patch`、`relay_discard_patch` 共 7 个原生工具。在 DSH 宿主内**不暴露任何无鉴权 HTTP 路由**，安全合规。详见 [docs/DSH_PLUGIN.md](docs/DSH_PLUGIN.md)。

---

## 实景终端演示

<div align="center">
  <img src="docs/assets/terminal-demo.svg" alt="RelayMux 终端实战演示" width="96%" />
</div>

### 高频实战对话示例

接入后，直接在你的主力 AI 对话框里自然下达指令即可：

- **在 Codex (GPT) 里指挥 Gemini CLI 写前端并沙箱隔离：**
  > 「调用 `relay_ask`，指定 `agent="gemini"` 和 `sandbox="worktree"`，让 Gemini 重构 `src/ui/dashboard.html` 的深色主题布局。先给我看补丁 Diff，确认无误再应用。」
- **在 Claude Code 里让 Codex + Gemini 做独立盲审：**
  > 「调用 `relay_cross_review`，让 `codex` 和 `gemini` 对我当前暂存区的代码改动做独立盲审，重点查并发竞争和安全漏洞，并修复它们达成共识的高危问题。」
- **在 DeepSeek Harness (DSH) 里多模型并行头脑风暴：**
  > 「调用 `relay_parallel` 同时问 `codex` 和 `gemini` 对本仓库缓存层架构的改造方案，然后综合两者优点给出落地方案。」
- **启用智能自动路由 (`agent="auto"`)：**
  > 不指定具体模型时，RelayMux 会自动分析任务意图（前端/长文优先选 Gemini，后端/算法/重构优先选 Codex/Claude，快速问答优先选 Grok/Kimi），并自动排除当前调用者自身。

---

## 系统架构

<div align="center">
  <img src="docs/assets/architecture.svg" alt="RelayMux 系统架构图" width="100%" />
</div>

详细协议与模块设计请参阅 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 内置 9+ 驱动矩阵

| Agent ID | CLI / 运行时 | 擅长场景 | 原生会话续跑 | 沙箱映射 |
| :--- | :--- | :--- | :---: | :--- |
| `codex` | OpenAI Codex CLI (`codex exec`) | 深度编程、后端重构、算法、评审 | ✅ (`exec resume`) | `--sandbox read-only / workspace-write` |
| `gemini` | Google Gemini CLI (`gemini -p`) | 1M+ 长上下文、前端 UI、全仓文档 | ✅ (`--resume`) | 默认只读 / `--approval-mode yolo` |
| `claude` | Anthropic Claude Code (`claude -p`) | 复杂调试、安全审计、架构设计 | ✅ (`--resume`) | `--permission-mode plan / acceptEdits` |
| `dsh` | DeepSeek Harness (`dsh run`) | 高性价比编程、中英双语、插件生态 | 账本上下文接力 | Worktree 隔离 |
| `kimi` | Kimi Code CLI (`kimi -p`) | 长文本分析、中文工程、快速编码 | ✅ (`-S <id>`) | 严格规避 `-p` 与 `--auto` 冲突 |
| `grok` | xAI Grok CLI (`grok -p`) | 极速响应、全栈排查、脚本生成 | ✅ (`-r <id>`) | `--permission-mode plan / acceptEdits` |
| `opencode` | OpenCode CLI (`opencode run`) | 多供应商模型切换与重构 | ✅ (`--session`) | Worktree 隔离 |
| `hermes` | Hermes Agent CLI (`hermes -z`) | 自动化脚本与调研任务 | ✅ (`--resume`) | 轮数受控 (`--max-turns`) |
| `openai-compat` | 原生 `fetch` (`/chat/completions`) | Ollama、DeepSeek API、OpenRouter、vLLM | 多轮历史接力 | 只读分析与代码审查 |
| `mock` / `mock-strict` | 内置零 Key 确定性仿真器 | 零成本 Demo、CI 与 Worktree 验证 | ✅ | 支持沙箱真实写文件生成 Diff |

还可在 `~/.relaymux/config.json` 中自由添加自定义 CLI（如 `aider`、`qwen` 等）或多个命名 Ollama / DeepSeek API 节点，参考 [examples/custom-agents.json](examples/custom-agents.json) 与 [docs/DRIVERS.md](docs/DRIVERS.md)。

---

## 实时 Web 指挥舱 (`relaymux ui`)

执行 `relaymux ui` 启动零构建本地实时控制台：
- **Peer Mesh 拓扑面板**：一眼掌握本机全部 AI CLI 与 API 节点的在线状态、版本与能力标签
- **交互式 PlayGround**：直接在浏览器选择目标 AI 与沙箱模式派发任务
- **Worktree Diff 可视化审阅**：高亮查看子 Agent 产出的 Unified Diff，支持一键 **Dry-Run 冲突检查 / Apply 合入 / Discard 丢弃**
- **SSE 实时调用时间线**：当 Codex、Claude、Gemini 或 DSH 在后台互调时，页面实时刷新调用链路与耗时统计

---

## 安全模型（默认最小权限）

详见 [SECURITY.md](SECURITY.md)：
1. **默认只读 + Git Worktree 沙箱**：未显式声明时始终以 `read-only` 运行；写代码任务在独立 detached worktree 中执行，自动捕获含新建文件在内的完整 Diff，退出时强制销毁临时目录，主分支在 `git apply --check` 通过前绝不被触碰。
2. **防套娃递归与环路熔断**：通过 `RELAYMUX_DEPTH` 与 `RELAYMUX_CALL_CHAIN` 跨进程传播调用链，默认最大嵌套深度为 `2` 且自动阻断环形调用。
3. **零命令注入**：所有外部 CLI 与 Git 命令全部使用参数数组 (`shell: false`) 启动，长提示词经由 `stdin` 安全透传。
4. **密钥脱敏与凭据拦截**：自动脱敏 OpenAI / Anthropic / GitHub / Google / AWS / Slack / Bearer Token / PEM 私钥，并阻断透传 `.env`、`.credentials.yaml`、`~/.ssh/*` 等敏感文件。
5. **本地控制面强鉴权**：`relaymux ui` 仅监听 `127.0.0.1`，每次启动生成 256-bit 随机 Bearer 令牌（常量时间校验）并强制校验 `Origin` 头防跨站 CSRF。

---

## 文档与实战剧本

- [架构与协议深度说明](docs/ARCHITECTURE.md)
- [驱动配置与 Ollama / 自定义 CLI 指南](docs/DRIVERS.md)
- [DeepSeek Harness (DSH) 原生插件集成指南](docs/DSH_PLUGIN.md)
- [实战剧本：Codex (GPT) 操控 Gemini CLI](examples/codex-to-gemini.md)
- [实战剧本：Claude Code + Codex + Gemini 盲审工作流](examples/claude-to-codex-gemini.md)
- [实战剧本：在 DeepSeek Harness 内跨模型协作](examples/dsh-workflow.md)
- [安全策略](SECURITY.md) · [贡献指南](CONTRIBUTING.md) · [更新日志](CHANGELOG.md)

---

## 参与贡献与开源协议

欢迎提交 Issue、PR、新的 CLI 驱动适配器与实战剧本！请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

本项目基于 [MIT License](LICENSE) 开源。
