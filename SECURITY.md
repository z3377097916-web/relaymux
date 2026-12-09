# Security Policy

RelayMux orchestrates local AI coding agents and touches local repositories, so security is treated as a first-class architectural invariant rather than an afterthought.

## Built-in Security Controls

1. **Zero Runtime Dependencies**: RelayMux runs on pure Node.js (`>=20`) standard modules only (`0` third-party runtime packages), eliminating transitive supply-chain attack surface.
2. **No Shell Interpolation (`shell: false`)**: Every external CLI and Git invocation passes explicit argument arrays to `child_process.spawn` / `execFile`. Long prompts flow over `stdin`.
3. **Read-Only by Default**: `relay_ask` defaults to `sandbox="read-only"`. Code edits are recommended via `sandbox="worktree"`, which isolates peer edits inside a detached `git worktree`, captures a reviewable Unified Diff, cleans up the temporary worktree in `finally`, and requires explicit `git apply --check` verification before touching the main workspace.
4. **Anti-Recursion & Cycle Circuit Breaker**: Every delegated child receives `RELAYMUX_DEPTH` and `RELAYMUX_CALL_CHAIN`. Default `maxDepth = 2` and circular chains (e.g. `codex -> gemini -> codex`) are blocked before spawning.
5. **Secret Redaction & Credential File Blocking**: High-confidence secret patterns (OpenAI, Anthropic, GitHub, Google, AWS, Slack, Bearer tokens, PEM private keys) are automatically masked in prompts, logs, and outputs. Attached context files matching `.env*`, `.credentials.yaml`, `*.pem`, `*.key`, or `~/.ssh/*` are blocked automatically.
6. **Hardened Local Mission Control (`relaymux ui`)**:
   - Binds strictly to `127.0.0.1` by default.
   - Generates a fresh 256-bit cryptographically random Bearer token per launch, verified with `crypto.timingSafeEqual`.
   - Rejects cross-origin `Origin` headers with HTTP `403` to prevent malicious browser tabs from invoking local APIs.
   - Applies strict `Content-Security-Policy` and `X-Content-Type-Options: nosniff` headers.
7. **Zero Unauthenticated DSH HTTP Routes**: When loaded as a native DeepSeek Harness Cordis plugin, RelayMux registers only standard DSH tools and exposes no unauthenticated HTTP endpoints on the DSH host.

## Reporting a Vulnerability

If you discover a security vulnerability, please **do not** open a public issue with exploit details. Instead, open a private security advisory on GitHub or contact the repository maintainer with:
- Affected version and OS / Node.js version
- Minimal reproduction steps
- Suggested remediation if available

We will acknowledge reports promptly and prioritize fixes.
