# Playbook: Orchestrating Codex & Gemini Inside DeepSeek Harness (DSH)

## Setup

```bash
dsh plugin --profile web add github:z3377097916-web/relaymux
```

## Workflow Example

Inside your DeepSeek Harness conversation:

> "First call `relay_list_agents` to confirm which local CLIs are online. Then use `relay_parallel` to ask both `codex` and `gemini` how to optimize the SQL query planner in `src/db/`. Compare both proposals, implement the winning approach, and verify with `relay_cross_review`."

## Bonus: Live Mission Control

While DSH is delegating tasks in the background, open a terminal and run:

```bash
relaymux ui
```

Open the printed authenticated `127.0.0.1` URL to watch every delegation, latency metric, and worktree diff in real time.
