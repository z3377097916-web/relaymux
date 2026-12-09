# Contributing to RelayMux

Thank you for helping make multi-AI CLI collaboration safer, faster, and genuinely interoperable!

## Core Engineering Principles

1. **Keep Zero Runtime Dependencies**: Use Node.js (`>=20`) built-in `node:*` modules only so anyone can run `relaymux` instantly with zero supply-chain risk.
2. **Safe by Default**: Never build shell command strings from untrusted prompts or file paths — always pass argv arrays (`shell: false`).
3. **Cross-Platform Parity**: Keep macOS, Linux, and Windows working cleanly in CI.
4. **Test Everything**: Add automated tests in `test/` using `node:test` and `node:assert/strict`.

## Local Development Workflow

```bash
git clone https://github.com/z3377097916-web/relaymux.git
cd relaymux

# Run syntax check + full test suite
npm run check

# Run tests with detailed output
npm run test:verbose

# Try the 5-second zero-API-key demo
npm run demo
```

## Adding a New AI CLI Driver

1. Add the driver spec in `src/drivers/cli-drivers.js` (define `id`, `name`, `vendor`, `binary`, `strengths`, `buildInvocation`, and `installHint`).
2. Add invocation & output-parsing unit tests in `test/drivers.test.js`.
3. Document the driver flags and session-resume semantics in `docs/DRIVERS.md` and `README.md`.

## Pull Requests

- Keep PRs focused and small where possible.
- Ensure `npm run check` passes with 0 failures.
- Update both `README.md` and `README.zh-CN.md` when adding user-facing features or CLI commands.
