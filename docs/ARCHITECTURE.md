# RelayMux Architecture & Design

RelayMux is designed around four non-negotiable engineering goals:
1. **Zero external runtime dependencies** — instant startup (< 35 ms), zero `node_modules` supply-chain surface.
2. **Any-to-any interoperability** — every host can drive every peer via standard MCP (`stdio`) or native DeepSeek Harness (`Cordis`).
3. **Safe-by-default isolation** — peer edits never silently corrupt your main Git branch.
4. **Deterministic observability** — every hop, session, diff, and consensus score is persisted atomically and streamed live via SSE.

---

## Execution Pipeline

```mermaid
flowchart LR
  Host["Calling Host (Codex / Claude / Gemini / DSH / CLI)"] --> Entry["MCP stdio or DSH Cordis Adapter"]
  Entry --> Guard["Recursion & Cycle Guard + Secret Redactor"]
  Guard --> Router["Target Resolver (explicit or auto-router)"]
  Router --> Sandbox{"sandbox mode?"}
  Sandbox -->|read-only| ExecRO["Spawn Peer CLI / Fetch API in cwd"]
  Sandbox -->|worktree| WT["git worktree add --detach"]
  WT --> ExecWT["Spawn Peer CLI in isolated worktree"]
  ExecWT --> Diff["git add -N . && git diff --binary HEAD"]
  Diff --> Cleanup["Guaranteed worktree remove in finally"]
  Cleanup --> PatchStore["Save Patch + Metadata (~/.relaymux/patches)"]
  ExecRO --> Store["Atomic JSONL Run & Session Store + SSE Bus"]
  PatchStore --> Store
  Store --> UI["Live Mission Control UI (127.0.0.1 + 256-bit Token)"]
```

---

## Key Subsystems

### 1. Dual-Framing MCP Transport (`src/mcp/protocol.js`)
Different MCP hosts use either newline-delimited JSON-RPC (`NDJSON`, MCP `2025-03-26`) or LSP-style `Content-Length: N\r\n\r\n` frames. `StdioJsonRpcTransport` auto-detects incoming framing from the first chunk and replies in the exact matching format.

### 2. Anti-Recursion & Cycle Guard (`src/core/guard.js`)
Every delegated subprocess inherits:
- `RELAYMUX_DEPTH`: incremented by `+1` on every hop (default ceiling `maxDepth = 2`)
- `RELAYMUX_CALL_CHAIN`: comma-separated lowercase agent trail (e.g. `codex,gemini`)
- `RELAYMUX_PARENT_RUN_ID`: parent run identifier for audit correlation

If `depth >= maxDepth` or `targetAgent` already exists in `RELAYMUX_CALL_CHAIN`, RelayMux aborts before spawning any process (`RECURSION_DEPTH_EXCEEDED` or `RECURSION_CYCLE_DETECTED`).

### 3. Worktree Sandbox Lifecycle (`src/core/worktree.js`)
1. `git worktree add --detach <home>/worktrees/wt-<runId> HEAD`
2. Peer executes with `cwd = worktreePath`.
3. Before cleanup, RelayMux runs `git add -N .` (intent-to-add, no commit) so both modified tracked files and brand-new untracked files are captured by `git diff --binary --no-color HEAD`.
4. The temporary worktree is removed unconditionally inside `finally`.
5. Applying later runs `git apply --check` first; if the main branch drifted and conflicts exist, the apply is rejected with zero partial edits.

### 4. Blind Cross-Model Review Aggregator (`src/core/engine.js`)
Reviewers run in parallel with zero visibility into each other's output (preventing anchoring bias). Each reviewer returns a structured verdict (`APPROVE` | `COMMENT` | `REQUEST_CHANGES`), `score` (0–100), and typed `findings`. RelayMux deterministically elevates consensus findings flagged independently by 2+ models and computes the final verdict.

### 5. Local Storage Layout (`~/.relaymux/`)
- `config.json` — user overrides, custom CLI drivers, OpenAI-compatible endpoints
- `runs.jsonl` — append-only run telemetry ledger
- `sessions/<sessionId>.json` — atomic session state & native CLI resume IDs
- `patches/<patchId>.json` + `.patch` — worktree sandbox diff artifacts
- `backups/` — automatic backups created before `relaymux install` or `uninstall`
