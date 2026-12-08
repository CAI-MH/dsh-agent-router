import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createCatalogReader, redact } from './engine.js'
import { classifyFailure, publicRunRecord } from './diagnostics.js'
import { createQuotaReader } from './quota.js'

const cwd = '/workspace-route-priority-test'
const savedV3 = () => ({
  enabled: true,
  executor: 'gemini',
  primaryExecutor: 'gemini',
  model: 'gemini-4-neon',
  effort: 'high',
  providers: {
    gemini: { enabled: true, model: 'gemini-4-neon', effort: 'high' },
    codex: { enabled: true, model: 'gpt-6-astra', effort: 'medium' },
  },
})
let record = savedV3()
const runRecords = []
let failNextGemini = false
const store = {
  get(key) { assert.equal(key, cwd); return record },
  isEnabled(key, fallback) { assert.equal(key, cwd); return record?.enabled ?? fallback },
  async update(key, patch) { assert.equal(key, cwd); Object.assign(record, patch); return record },
  async recordRun(input) { const saved = { ...input, id: `run-${runRecords.length + 1}` }; runRecords.push(saved); return saved },
  listRuns(key) { assert.equal(key, cwd); return [...runRecords].reverse() },
  async close() {},
}
const calls = []
const run = executor => async options => {
  calls.push({ executor, options })
  if (executor === 'gemini' && failNextGemini) {
    failNextGemini = false
    return {
      ok: false,
      status: 'FAILED',
      executor,
      model: options.model,
      effort: options.effort,
      error: { code: 'AGY_FAILED', message: 'Eligibility check failed' },
      stderr: 'Post "https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist": EOF',
    }
  }
  return {
    ok: true,
    status: 'SUCCESS',
    executor,
    model: options.model,
    effort: options.effort,
    response: `${executor}-ok`,
    conversationId: null,
  }
}
const dependencies = {
  createCatalogReader,
  isExecutableAvailable: () => true,
  existsSync: () => true,
  defineTool: definition => definition,
  jsonSafe: value => JSON.parse(JSON.stringify(value)),
  listCodexModels: async () => [],
  listGeminiModels: async () => [],
  resolveAgyBinary: () => '/mock/agy',
  resolveCodexBinary: () => '/mock/codex',
  runAntigravity: run('gemini'),
  runCodex: run('codex'),
  redact,
  runCaptured: async () => ({ ok: true, stdout: 'mock', stderr: '' }),
  classifyFailure,
  publicRunRecord,
  openWorkspaceStore: async () => store,
  createQuotaReader,
  readGeminiQuota: async () => ({ provider: 'gemini', ok: true, buckets: [] }),
  readCodexQuota: async () => ({ provider: 'codex', ok: true, buckets: [] }),
}

// 与真实 defineTool 联跑时同时验证工具 schema；默认使用轻量 mock，不发起任何外部模型调用。
if (process.env.DSH_TEST_DEFINE_TOOL) {
  dependencies.defineTool = (await import(process.env.DSH_TEST_DEFINE_TOOL)).defineTool
}
globalThis.__geminiRouterPriorityDeps = dependencies
let cleanup
try {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
    .replace(/import \{ existsSync \} from 'node:fs'/, 'const { existsSync } = globalThis.__geminiRouterPriorityDeps')
    .replace(/import \{ defineTool \} from '@deepseek-ai\/dsh-tools'/, 'const { defineTool } = globalThis.__geminiRouterPriorityDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/engine\.js'/, `const {
      createCatalogReader, isExecutableAvailable, jsonSafe, listCodexModels, listGeminiModels, resolveAgyBinary, resolveCodexBinary,
      redact, runCaptured, runAntigravity, runCodex,
    } = globalThis.__geminiRouterPriorityDeps`)
    .replace("import { openWorkspaceStore } from './workspace-store.js'", 'const { openWorkspaceStore } = globalThis.__geminiRouterPriorityDeps')
    .replace("import { classifyFailure, publicRunRecord } from './diagnostics.js'", 'const { classifyFailure, publicRunRecord } = globalThis.__geminiRouterPriorityDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/quota\.js'/, 'const { createQuotaReader, readCodexQuota, readGeminiQuota } = globalThis.__geminiRouterPriorityDeps')
  const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

  const tools = new Map()
  const sections = []
  const agent = {
    id: 'route-priority-agent',
    session: { header: { cwd } },
    ctx: {
      get(service) {
        if (service !== 'systemPrompt') return undefined
        return { section(section) { sections.push(section); return () => {} } }
      },
    },
  }
  const ctx = {
    storageDomain: {},
    workingDirectory: { async ensure(candidate) { assert.equal(candidate, agent); return cwd } },
    agents: { list: () => [agent], get: id => id === agent.id ? agent : undefined },
    on() { return () => {} },
    webServer: { register() { return () => {} } },
    tools: { register(definition) { tools.set(definition.name, definition); return () => {} } },
    effect(fn) { cleanup = fn() },
  }
  plugin.apply(ctx, {
    autoRoute: true,
    model: 'gemini-3.8-flash',
    effort: 'low',
    // 故意保留旧版复杂任务配置，证明其不再影响任何工作区路由。
    complexModel: 'gemini-4-hydrogen',
    complexEffort: 'low',
    codexModel: 'gpt-6-luna',
    codexEffort: 'low',
    codexComplexModel: 'gpt-6-sol',
    codexComplexEffort: 'ultra',
  })
  const exec = { agent, signal: new AbortController().signal }
  await new Promise(resolve => setImmediate(resolve))
  const invoke = (input, tool = 'agent_delegate') => tools.get(tool).execute(input, exec)
  const expectRoute = (result, executor, model, effort) => {
    assert.equal(result.ok, true, JSON.stringify(result))
    assert.equal(result.executor, executor)
    assert.equal(result.model, model)
    assert.equal(result.effort, effort)
  }

  expectRoute(await invoke({ prompt: '默认任务' }), 'gemini', 'gemini-4-neon', 'high')
  expectRoute(await invoke({ prompt: '简单任务', complexity: 'simple' }), 'gemini', 'gemini-4-neon', 'high')
  const complexDefault = await invoke({ prompt: '复杂任务', complexity: 'complex' })
  expectRoute(complexDefault, 'gemini', 'gemini-4-neon', 'high')
  assert.notEqual(complexDefault.model, 'gemini-4-hydrogen')

  // 只有显式字段可以覆盖；未显式给出的字段仍遵循该执行器的工作区配置。
  expectRoute(await invoke({ prompt: '显式换执行器', executor: 'codex', complexity: 'complex' }), 'codex', 'gpt-6-astra', 'medium')
  expectRoute(await invoke({ prompt: '显式换模型', model: 'gemini-4-carbon' }), 'gemini', 'gemini-4-carbon', '')
  expectRoute(await invoke({ prompt: '显式换强度', effort: 'xhigh' }), 'gemini', 'gemini-4-neon', 'xhigh')
  expectRoute(await invoke({ prompt: '显式模型默认强度', effort: '' }), 'gemini', 'gemini-4-neon', '')
  expectRoute(await invoke({ prompt: '同模型不算更换', model: 'gemini-4-neon' }), 'gemini', 'gemini-4-neon', 'high')
  expectRoute(await invoke({ prompt: '模型与强度同时覆盖', model: 'gemini-4-carbon', effort: 'medium' }), 'gemini', 'gemini-4-carbon', 'medium')
  expectRoute(await invoke({ prompt: '强制 Codex', complexity: 'complex' }, 'codex_delegate'), 'codex', 'gpt-6-astra', 'medium')
  expectRoute(await invoke({ prompt: '强制 Gemini', complexity: 'complex' }, 'gemini_delegate'), 'gemini', 'gemini-4-neon', 'high')

  const manyTasks = await invoke({
    tasks: [
      { prompt: '默认主路', complexity: 'complex' },
      { prompt: '显式 Codex', executor: 'codex', complexity: 'complex' },
    ],
  }, 'agent_delegate_many')
  assert.equal(manyTasks.ok, true)
  expectRoute(manyTasks.results[0], 'gemini', 'gemini-4-neon', 'high')
  expectRoute(manyTasks.results[1], 'codex', 'gpt-6-astra', 'medium')

  const manyDefault = await invoke({ prompt: '用户显式要求双路' }, 'agent_delegate_many')
  assert.equal(manyDefault.total, 2)
  for (const result of manyDefault.results) {
    if (result.executor === 'gemini') expectRoute(result, 'gemini', 'gemini-4-neon', 'high')
    else expectRoute(result, 'codex', 'gpt-6-astra', 'medium')
  }
  const manySelected = await invoke({ prompt: '仅选 Gemini', executors: ['gemini'] }, 'agent_delegate_many')
  assert.equal(manySelected.total, 1)
  expectRoute(manySelected.results[0], 'gemini', 'gemini-4-neon', 'high')

  // v2 单执行器记录、v1 仅开关记录和新工作区也都不得被 complexity 改道。
  record = { enabled: true, executor: 'gemini', model: 'gemini-4-neon', effort: 'high' }
  expectRoute(await invoke({ prompt: 'v2 旧配置', complexity: 'complex' }), 'gemini', 'gemini-4-neon', 'high')
  record = { enabled: true }
  expectRoute(await invoke({ prompt: 'v1 旧配置', complexity: 'complex' }), 'gemini', 'gemini-3.8-flash', 'low')
  record = undefined
  expectRoute(await invoke({ prompt: '新工作区', complexity: 'complex' }), 'gemini', 'gemini-3.8-flash', 'low')

  record = savedV3()
  failNextGemini = true
  const failed = await invoke({ prompt: '资格检查失败记录测试' })
  assert.equal(failed.ok, false)
  assert.equal(failed.diagnosis.code, 'ELIGIBILITY_NETWORK')
  assert.equal(runRecords.at(-1).category, 'ELIGIBILITY_NETWORK')
  assert.equal(runRecords.at(-1).errorCode, 'AGY_FAILED')
  const beforeRepair = JSON.stringify(record)
  const repair = await invoke({ executor: 'gemini', action: 'repair' }, 'agent_router_diagnose')
  assert.equal(repair.repaired, false)
  assert.equal(JSON.stringify(record), beforeRepair, '网络错误不得修改有效模型配置')

  const prompt = sections[0].text()
  assert.match(prompt, /始终使用当前工作区保存的主执行器、模型和推理强度/)
  assert.match(prompt, /不要按任务类型.*隐式更换执行器、模型或强度/)
  assert.match(prompt, /complexity 仅是任务复杂度标注，不改变任何路由配置/)
  assert.match(prompt, /资料索引、事实衔接、用户授权范围内的平台操作、同步版本与版本一致性核验、结果整合与实际验收/)
  assert.match(prompt, /涉及同步版本或版本一致性处理时，由 DSH 主模型直接执行，不委派外部执行器/)
  assert.match(prompt, /默认轻量派发：提供原始目标、必要资料路径、不可修改范围和预期交付物即可/)
  assert.match(prompt, /不替执行器预设写作、分析或实现步骤/)
  assert.match(prompt, /仅在用户明确要求双模型对照、多路独立复核或多路拆分子任务时/)
  assert.doesNotMatch(prompt, /按任务类型路由/)
  assert.match(JSON.stringify(tools.get('agent_delegate')), /不会改变工作区保存的执行器、模型或强度/)

  assert.ok(calls.length >= 16)
  console.log(JSON.stringify({
    ok: true,
    workspacePrimary: 'gemini/gemini-4-neon/high',
    complexityPreservesWorkspaceRoute: true,
    taskTypeOverrideRemoved: true,
    explicitOverridesStillWork: true,
    legacyAndNewWorkspaceRoutes: 'passed',
    mockedCalls: calls.length,
    externalCallsMade: 0,
  }, null, 2))
} finally {
  if (typeof cleanup === 'function') await cleanup()
  delete globalThis.__geminiRouterPriorityDeps
}
