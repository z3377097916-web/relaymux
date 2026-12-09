# Playbook: Independent Blind Cross-Review (Claude Code + Codex + Gemini)

## Setup

```bash
relaymux install --target claude
```

## Workflow Example

After Claude Code finishes implementing a non-trivial feature or refactor, tell Claude:

> "Before we open a PR, call `relay_cross_review` with `agents=["codex", "gemini"]` and `focus="concurrency, input validation, auth bypasses, and performance"`. Summarize any consensus findings flagged by both models, fix all high/critical findings, and re-run our unit tests."

## Why Blind Review Matters

Neither Codex nor Gemini sees the other reviewer's output or Claude's internal reasoning chain, eliminating sycophancy and surfacing real bugs that single-model self-review misses.
