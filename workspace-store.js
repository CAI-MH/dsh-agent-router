import { randomUUID } from 'node:crypto'
import { z } from 'zod'

export const EXECUTORS = ['gemini', 'codex']
const providerSchema = z.object({
  enabled: z.boolean(),
  model: z.string().min(1),
  effort: z.string().optional(),
})
const runSchema = z.object({
  id: z.string(),
  workspace: z.string(),
  executor: z.enum(EXECUTORS),
  model: z.string(),
  effort: z.string(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime(),
  ok: z.boolean(),
  status: z.string(),
  category: z.string(),
  durationSeconds: z.number(),
  conversationId: z.string().nullable(),
  promptPreview: z.string(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  stderr: z.string().nullable(),
})

export const WORKSPACE_STORE_SPEC = {
  name: 'gemini_autorouter',
  version: 5,
  compatibleVersions: [1, 2, 3, 4],
  layout: 'single',
  invalidRecords: 'backup-and-skip',
  tables: {
    workspaces: {
      valueSchema: z.object({
        enabled: z.boolean(),
        subagentEnabled: z.boolean().optional(),
        executor: z.enum(EXECUTORS).optional(),
        primaryExecutor: z.enum(EXECUTORS).optional(),
        model: z.string().min(1).optional(),
        effort: z.string().optional(),
        providers: z.object({ gemini: providerSchema, codex: providerSchema }).optional(),
        updatedAt: z.string().datetime(),
      }),
    },
    runs: { valueSchema: runSchema },
  },
}

export async function openWorkspaceStore(storageDomain) {
  const domain = await storageDomain.open(WORKSPACE_STORE_SPEC)
  const table = domain.table('workspaces')
  const runs = domain.table('runs')

  return {
    get(cwd) { return table.get(cwd) ?? null },
    isEnabled(cwd, fallback = false) { return table.get(cwd)?.enabled ?? fallback },
    isSubagentEnabled(cwd, fallback = false) { return table.get(cwd)?.subagentEnabled ?? fallback },
    async update(cwd, patch) {
      const previous = table.get(cwd)
      const next = {
        ...previous,
        ...patch,
        enabled: patch.enabled ?? previous?.enabled ?? false,
        subagentEnabled: patch.subagentEnabled ?? previous?.subagentEnabled ?? false,
        updatedAt: new Date().toISOString(),
      }
      const parsed = WORKSPACE_STORE_SPEC.tables.workspaces.valueSchema.parse(next)
      await table.put(cwd, parsed)
      return parsed
    },
    async setEnabled(cwd, enabled) { return await this.update(cwd, { enabled }) },
    async setSubagentEnabled(cwd, subagentEnabled) { return await this.update(cwd, { subagentEnabled }) },
    entries() { return [...table.entries()] },
    async recordRun(input) {
      const now = new Date().toISOString()
      const record = runSchema.parse({
        id: randomUUID(),
        finishedAt: now,
        conversationId: null,
        errorCode: null,
        errorMessage: null,
        stderr: null,
        ...input,
      })
      await runs.put(record.id, record)
      const entries = [...runs.entries()].sort((a, b) => b[1].startedAt.localeCompare(a[1].startedAt))
      const stale = entries.slice(100).map(([id]) => id)
      if (stale.length) await runs.deleteMany(stale)
      return record
    },
    listRuns(workspace, limit = 20) {
      return [...runs.entries()].map(([, record]) => record)
        .filter(record => record.workspace === workspace)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
        .slice(0, Math.max(1, Math.min(limit, 100)))
    },
    async clearRuns(workspace) {
      const ids = [...runs.entries()].filter(([, record]) => record.workspace === workspace).map(([id]) => id)
      if (ids.length) await runs.deleteMany(ids)
      return ids.length
    },
    async close() { await domain.close() },
  }
}
