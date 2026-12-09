# DeepSeek Harness (DSH) Native Plugin Guide

RelayMux is packaged as a fully compliant **DeepSeek Harness (`dsh`) Cordis Plugin** with `dsh.bundle.patch` (`cordis.patch.yml`), compatible with both npm/pnpm Web hosts and packaged Electron Desktop (`app.asar`) builds.

## Installation

```bash
# Option A: Fast prebuilt tarball from GitHub Release (recommended — skips build approval)
dsh plugin --profile web add https://github.com/z3377097916-web/relaymux/releases/download/v1.0.0/relaymux-1.0.0.tgz

# Option B: Direct from GitHub repository
dsh plugin --profile web add github:z3377097916-web/relaymux

# For Desktop profile, replace `web` with `desktop`
```

Restart DeepSeek Harness after installation.

## Native Tools Registered Inside DSH

Once loaded, your DSH agent gains 7 native tools (no separate MCP server needed):

1. `relay_list_agents` — inspect all local peer CLIs (`codex`, `gemini`, `claude`, `kimi`, `grok`, `opencode`, `hermes`, `openai-compat`, `mock`)
2. `relay_ask` — delegate a subtask to any peer agent (`read-only`, `worktree`, or `workspace-write`)
3. `relay_parallel` — fan out a JSON array of tasks across multiple peers concurrently
4. `relay_cross_review` — run an independent blind cross-model code review on current `git diff`
5. `relay_patches` — list worktree sandbox patches or view a full unified diff
6. `relay_apply_patch` — verify with `git apply --check` and safely apply a reviewed patch
7. `relay_discard_patch` — discard a pending worktree patch cleanly

## DSH-Specific Safety Guarantees

- **Automatic Self-Loop Protection**: Every tool registered in DSH automatically injects `callerAgent: "dsh"`. If DSH tries to call `relay_ask(agent="dsh", ...)`, RelayMux blocks it immediately with `RECURSION_CYCLE_DETECTED`.
- **No Unauthenticated HTTP Routes**: RelayMux does **not** mount any HTTP routes inside the DSH host server, preventing browser CSRF / local-origin exposure.
- **Reversible Cordis Lifecycle**: All 7 tool registrations are tracked and disposed via `ctx.effect()`, so disabling, reloading, or uninstalling the plugin leaves zero dangling registrations.
