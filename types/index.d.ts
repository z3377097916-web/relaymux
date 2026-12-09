/**
 * TypeScript declarations for RelayMux (zero-dependency ESM + native DSH Cordis plugin).
 */

export type SandboxMode = 'read-only' | 'worktree' | 'workspace-write'

export interface AgentInfo {
  id: string
  name: string
  vendor: string
  kind: 'cli' | 'openai-compat' | 'mock'
  available: boolean
  executable: string | null
  version: string | null
  strengths: string[]
  installHint?: string
}

export interface AskOptions {
  agent?: string
  prompt: string
  cwd?: string
  sandbox?: SandboxMode
  model?: string | null
  sessionId?: string | null
  files?: string[]
  callerAgent?: string
  timeoutMs?: number
  signal?: AbortSignal | null
}

export interface PatchRecord {
  id: string
  runId: string
  agent: string
  status: 'pending' | 'applied' | 'discarded'
  repoRoot: string
  baseCommit: string
  baseBranch: string
  fileCount: number
  insertions: number
  deletions: number
  files: Array<{ path: string; insertions: number; deletions: number; binary: boolean }>
  diff?: string
  diffPreview?: string
  createdAt: string
}

export interface AskResult {
  ok: boolean
  runId: string
  sessionId: string
  agent: string
  model: string | null
  sandbox: SandboxMode
  durationMs: number
  depth: number
  chain: string[]
  routingNote: string | null
  response: string
  error: string | null
  secretsRedacted: number
  patch: PatchRecord | null
}

export interface CrossReviewOptions {
  agents?: string[]
  cwd?: string
  diff?: string | null
  staged?: boolean
  baseRef?: string | null
  files?: string[]
  focus?: string
  callerAgent?: string
  timeoutMs?: number
}

export class RelayEngine {
  constructor(options?: { env?: NodeJS.ProcessEnv; homeDir?: string; configOverrides?: Record<string, unknown> })
  listAgents(options?: { refresh?: boolean }): Promise<AgentInfo[]>
  ask(options: AskOptions): Promise<AskResult>
  parallel(options: { tasks: AskOptions[]; cwd?: string; maxConcurrency?: number; callerAgent?: string; timeoutMs?: number }): Promise<Record<string, unknown>>
  crossReview(options?: CrossReviewOptions): Promise<Record<string, unknown>>
  listPatches(limit?: number): PatchRecord[]
  getPatch(patchId: string, includeDiff?: boolean): PatchRecord | null
  applyPatch(patchId: string, options?: { dryRun?: boolean }): Promise<{ ok: boolean; message: string; patch: PatchRecord }>
  discardPatch(patchId: string): Promise<{ ok: boolean; message: string; patch: PatchRecord }>
  listSessions(limit?: number): Array<Record<string, unknown>>
  listRuns(limit?: number): Array<Record<string, unknown>>
  getStats(): Record<string, unknown>
}

export const name: 'relaymux'
export const inject: readonly ['tools']
export function apply(ctx: unknown, config?: Record<string, unknown>): Promise<{ registered: number; engine: RelayEngine }>
export function startMcpServer(options?: Record<string, unknown>): { transport: unknown; engine: RelayEngine }
export function startMissionControl(options?: { host?: string; port?: number; authToken?: string; engine?: RelayEngine }): Promise<{
  host: string
  port: number
  authToken: string
  baseUrl: string
  accessUrl: string
  close: () => Promise<void>
}>
export function runDoctor(options?: Record<string, unknown>): Promise<Record<string, unknown>>
export function installIntoHost(hostId: string, options?: Record<string, unknown>): Record<string, unknown>
export function uninstallFromHost(hostId: string, options?: Record<string, unknown>): Record<string, unknown>
