# Drivers & Custom Configuration Guide

RelayMux ships with **9+ built-in peer drivers** and supports arbitrary **custom CLI drivers** as well as **OpenAI-compatible API endpoints** (Ollama, DeepSeek API, OpenRouter, vLLM, SiliconFlow, etc.).

## Built-in Drivers & Binary Overrides

Every CLI driver checks `PATH` plus common macOS/Linux user bin locations (`~/.local/bin`, `~/.npm-global/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `~/.bun/bin`, `~/.cargo/bin`) so GUI MCP hosts work reliably without manual PATH hacks.

You can override any binary path with an environment variable:

| Agent ID | Default Binary | Override Env Var |
| :--- | :--- | :--- |
| `codex` | `codex` | `RELAYMUX_CODEX_BIN` |
| `gemini` | `gemini` | `RELAYMUX_GEMINI_BIN` |
| `claude` | `claude` | `RELAYMUX_CLAUDE_BIN` |
| `dsh` | `dsh` | `RELAYMUX_DSH_BIN` |
| `kimi` | `kimi` | `RELAYMUX_KIMI_BIN` |
| `grok` | `grok` | `RELAYMUX_GROK_BIN` |
| `opencode` | `opencode` | `RELAYMUX_OPENCODE_BIN` |
| `hermes` | `hermes` | `RELAYMUX_HERMES_BIN` |

---

## Configuring `~/.relaymux/config.json`

Create `~/.relaymux/config.json` (or copy [examples/custom-agents.json](../examples/custom-agents.json)) to add local Ollama models, DeepSeek API, OpenRouter, or custom CLIs:

```json
{
  "defaultTimeoutMs": 300000,
  "maxDepth": 2,
  "maxConcurrency": 4,
  "defaultSandbox": "read-only",
  "redactSecrets": true,
  "openaiCompat": {
    "ollama": {
      "name": "Local Ollama (Qwen3 Coder)",
      "vendor": "Ollama",
      "baseUrl": "http://127.0.0.1:11434/v1",
      "model": "qwen3-coder:latest",
      "strengths": ["local", "private", "fast-coding"]
    },
    "deepseek-api": {
      "name": "DeepSeek Chat API",
      "vendor": "DeepSeek",
      "baseUrl": "https://api.deepseek.com/v1",
      "apiKeyEnv": "DEEPSEEK_API_KEY",
      "model": "deepseek-chat",
      "strengths": ["cost-effective", "reasoning", "bilingual"]
    }
  },
  "customAgents": {
    "aider": {
      "name": "Aider CLI",
      "command": "aider",
      "args": ["--yes", "--message", "{{prompt}}"],
      "strengths": ["git-edits", "refactoring"]
    }
  }
}
```

### Quick Environment-Only OpenAI-Compatible Mode

Without editing any JSON file, set environment variables and use `agent="openai-compat"`:

```bash
export RELAYMUX_OPENAI_BASE_URL="http://127.0.0.1:11434/v1"
export RELAYMUX_OPENAI_MODEL="qwen3-coder:latest"
relaymux ask openai-compat "Explain how src/core/guard.js blocks circular loops"
```
