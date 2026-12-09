# Playbook: Letting Codex (GPT) Drive Gemini CLI Safely

## Setup

```bash
relaymux install --target codex
relaymux doctor
```

## Workflow Example

Start Codex CLI in your repository and give it a prompt like:

> "Let's split this feature cleanly:
> 1. Use `relay_ask` with `agent="gemini"` and `sandbox="read-only"` to read the entire frontend folder and list inconsistent CSS tokens.
> 2. Once we agree on the token table, call `relay_ask` with `agent="gemini"`, `sandbox="worktree"`, and the same `session_id` to implement the UI cleanup inside an isolated Git worktree.
> 3. Inspect the returned patch with `relay_patches`, run `relay_apply_patch(dry_run=true)` first, and only apply if tests pass."

## Why This Works So Well

- **Codex (GPT)** stays focused as the architect and verifier.
- **Gemini CLI** leverages its large context window and UI strength in an isolated worktree.
- Your main branch is never touched until Codex (and you) approve the exact Unified Diff.
