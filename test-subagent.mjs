import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createCatalogReader, isExecutableAvailable, jsonSafe, redact } from './engine.js'
import { openWorkspaceStore, WORKSPACE_STORE_SPEC } from './workspace-store.js'
import { classifyFailure, publicRunRecord } from './diagnostics.js'
import { createQuotaReader } from './quota.js'

const cwd = '/workspace-subagent-test'

// 1. Schema v5 & backward compatibility with v1-v4 records + persistence across reopen
assert.equal(WORKSPACE_STORE_SPEC.version, 5)
assert.deepEqual(WORKSPACE_STORE_SPEC.compatibleVersions, [1, 2, 3, 4])

const nowIso = new Date().toISOString()
const v1Legacy = WORKSPACE_STORE_SPEC.tables.workspaces.valueSchema.parse({ enabled: true, updatedAt: nowIso })
assert.equal(v1Legacy.subagentEnabled, undefined)
const v4Legacy = WORKSPACE_STORE_SPEC.tables.workspaces.valueSchema.parse({
  enabled: true,
  executor: 'codex',
  primaryExecutor: 'codex',
  model: 'gpt-6-luna',
  effort: 'medium',
  providers: {
    gemini: { enabled: true, model: 'gemini-4-neon', effort: 'high' },
    codex: { enabled: true, model: 'gpt-6-luna', effort: 'medium' },
  },
  updatedAt: nowIso,
})
assert.equal(v4Legacy.subagentEnabled, undefined)
assert.throws(() => WORKSPACE_STORE_SPEC.tables.workspaces.valueSchema.parse({
  enabled: false,
  subagentEnabled: 'yes',
  updatedAt: nowIso,
}))

const workspaceRecords = new Map()
const runRecords = new Map()
const makeTable = map => ({
  get: key => map.get(key),
  async put(key, value) { map.set(key, value) },
  entries: () => map.entries(),
  async deleteMany(keys) { for (const key of keys) map.delete(key); return keys.length },
})
const storageDomain = {
  async open() {
    const wsTable = makeTable(workspaceRecords)
    const runsTable = makeTable(runRecords)
    return {
      table: name => name === 'runs' ? runsTable : wsTable,
      async close() {},
    }
  },
}

// Seed a v4 legacy record without subagentEnabled, verify default false & independent persistence across reopen
workspaceRecords.set(cwd, v4Legacy)
const firstStore = await openWorkspaceStore(storageDomain)
assert.equal(firstStore.isEnabled(cwd, false), true)
assert.equal(firstStore.isSubagentEnabled(cwd, false), false)
await firstStore.setSubagentEnabled(cwd, true)
assert.equal(firstStore.isEnabled(cwd, false), true)
assert.equal(firstStore.isSubagentEnabled(cwd, false), true)
await firstStore.setEnabled(cwd, false)
assert.equal(firstStore.isEnabled(cwd, false), false)
assert.equal(firstStore.isSubagentEnabled(cwd, false), true)
await firstStore.close()

const reopenedStore = await openWorkspaceStore(storageDomain)
assert.equal(reopenedStore.isEnabled(cwd, false), false)
assert.equal(reopenedStore.isSubagentEnabled(cwd, false), true)
assert.equal(reopenedStore.get(cwd).primaryExecutor, 'codex')
await reopenedStore.close()

// Reset to a fresh legacy record (default OFF for subagent, OFF for main auto-route) for plugin integration tests
workspaceRecords.set(cwd, {
  enabled: false,
  executor: 'codex',
  primaryExecutor: 'codex',
  model: 'gpt-6-luna',
  effort: 'high',
  providers: {
    gemini: { enabled: true, model: 'gemini-4-neon', effort: 'medium' },
    codex: { enabled: true, model: 'gpt-6-luna', effort: 'high' },
  },
  updatedAt: nowIso,
})

const calls = []
const mockRun = executor => async options => {
  calls.push({ executor, options })
  return {
    ok: true,
    status: 'SUCCESS',
    executor,
    model: options.model,
    effort: options.effort,
    response: `${executor}-mock-ok`,
    conversationId: null,
  }
}

const dependencies = {
  existsSync: () => true,
  defineTool: definition => definition,
  createCatalogReader,
  isExecutableAvailable,
  jsonSafe,
  listGeminiModels: async () => [{ id: 'gemini-4-neon', name: 'Gemini 4 Neon', defaultEffort: 'medium', efforts: ['low', 'medium', 'high'] }],
  listCodexModels: async () => [{ id: 'gpt-6-luna', name: 'GPT-6-Luna', defaultEffort: 'medium', efforts: ['low', 'medium', 'high'] }],
  resolveAgyBinary: () => '/mock/agy',
  resolveCodexBinary: () => '/mock/codex',
  redact,
  runCaptured: async () => ({ ok: true, stdout: 'mock-version', stderr: '' }),
  runAntigravity: mockRun('gemini'),
  runCodex: mockRun('codex'),
  classifyFailure,
  publicRunRecord,
  openWorkspaceStore: async () => await openWorkspaceStore(storageDomain),
  createQuotaReader,
  readGeminiQuota: async () => ({ provider: 'gemini', ok: true, buckets: [] }),
  readCodexQuota: async () => ({ provider: 'codex', ok: true, buckets: [] }),
}
if (process.env.DSH_TEST_DEFINE_TOOL) {
  dependencies.defineTool = (await import(process.env.DSH_TEST_DEFINE_TOOL)).defineTool
}

globalThis.__geminiRouterSubagentDeps = dependencies
let cleanup
try {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
    .replace(/import \{ existsSync \} from 'node:fs'/, 'const { existsSync } = globalThis.__geminiRouterSubagentDeps')
    .replace(/import \{ defineTool \} from '@deepseek-ai\/dsh-tools'/, 'const { defineTool } = globalThis.__geminiRouterSubagentDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/engine\.js'/, `const {
      createCatalogReader, isExecutableAvailable, jsonSafe, listCodexModels, listGeminiModels, resolveAgyBinary, resolveCodexBinary,
      redact, runCaptured, runAntigravity, runCodex,
    } = globalThis.__geminiRouterSubagentDeps`)
    .replace("import { openWorkspaceStore } from './workspace-store.js'", 'const { openWorkspaceStore } = globalThis.__geminiRouterSubagentDeps')
    .replace("import { classifyFailure, publicRunRecord } from './diagnostics.js'", 'const { classifyFailure, publicRunRecord } = globalThis.__geminiRouterSubagentDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/quota\.js'/, 'const { createQuotaReader, readCodexQuota, readGeminiQuota } = globalThis.__geminiRouterSubagentDeps')
  const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

  const registeredTools = new Map()
  const routes = []
  const listeners = new Map()
  const makeAgent = ({ id, origin, headerCwd = cwd }) => {
    const sections = []
    return {
      id,
      session: { header: { ...(headerCwd !== undefined ? { cwd: headerCwd } : {}), ...(origin !== undefined ? { origin } : {}) } },
      sections,
      ctx: {
        get(service) {
          if (service !== 'systemPrompt') return undefined
          return {
            section(section) {
              sections.push(section)
              return () => {
                const index = sections.indexOf(section)
                if (index >= 0) sections.splice(index, 1)
              }
            },
          }
        },
      },
    }
  }

  const mainAgent = makeAgent({ id: 'main-agent', origin: 'user' })
  const subAgent = makeAgent({ id: 'sub-agent-1', origin: 'subagent' })
  const subAgentNoHeaderCwd = makeAgent({ id: 'sub-agent-2', origin: 'subagent', headerCwd: undefined })
  const agentMap = new Map([
    [mainAgent.id, mainAgent],
    [subAgent.id, subAgent],
    [subAgentNoHeaderCwd.id, subAgentNoHeaderCwd],
  ])

  const ctx = {
    storageDomain: {},
    workingDirectory: { async ensure(candidate) { assert.ok(agentMap.has(candidate.id)); return cwd } },
    agents: { list: () => [mainAgent, subAgent], get: id => agentMap.get(id) },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(fn)
      return () => listeners.get(event)?.delete(fn)
    },
    webServer: {
      register(route) { routes.push(route); return () => routes.splice(routes.indexOf(route), 1) },
    },
    tools: {
      register(definition, options = {}) {
        registeredTools.set(definition.name, { definition, when: options.when })
        return () => registeredTools.delete(definition.name)
      },
    },
    effect(fn) { cleanup = fn() },
  }

  plugin.apply(ctx, { autoRoute: false })
  await new Promise(resolve => setImmediate(resolve))

  const isVisible = (toolName, agent) => {
    const entry = registeredTools.get(toolName)
    assert.ok(entry, `tool ${toolName} should be registered`)
    return entry.when ? Boolean(entry.when({ agent })) : true
  }
  const execOf = agent => ({ agent, signal: new AbortController().signal })
  const callTool = (toolName, args, agent) => registeredTools.get(toolName).definition.execute(args, execOf(agent))

  const DELEGATE_TOOLS = ['agent_delegate', 'agent_delegate_many', 'gemini_delegate', 'codex_delegate']
  const RESTRICTED_ADMIN_TOOLS = ['agent_router_set', 'gemini_router_set', 'agent_router_diagnose']

  // 2. Default OFF: subagent cannot see delegate/admin tools, only read-only status
  for (const name of DELEGATE_TOOLS) {
    assert.equal(isVisible(name, subAgent), false, `默认关闭时子 Agent 不应看到 ${name}`)
    assert.equal(isVisible(name, mainAgent), true, `主 Agent 应始终看到 ${name}`)
  }
  for (const name of RESTRICTED_ADMIN_TOOLS) {
    assert.equal(isVisible(name, subAgent), false, `子 Agent 不应看到 ${name}`)
    assert.equal(isVisible(name, mainAgent), true, `主 Agent 应始终看到 ${name}`)
  }
  assert.equal(isVisible('gemini_router_status', subAgent), true, '子 Agent 应保留只读 gemini_router_status')
  assert.equal(isVisible('gemini_router_status', mainAgent), true)

  const subStatusOff = await callTool('gemini_router_status', {}, subAgent)
  assert.equal(subStatusOff.subagentEnabled, false)
  assert.equal(subStatusOff.enabled, false)

  // Direct execute anti-bypass when OFF
  await assert.rejects(() => callTool('agent_delegate', { prompt: 'bypass test' }, subAgent), /允许子 Agent 调度/)
  await assert.rejects(() => callTool('gemini_delegate', { prompt: 'bypass test' }, subAgent), /允许子 Agent 调度/)
  await assert.rejects(() => callTool('codex_delegate', { prompt: 'bypass test' }, subAgent), /允许子 Agent 调度/)
  await assert.rejects(() => callTool('agent_delegate_many', { prompt: 'bypass test' }, subAgent), /允许子 Agent 调度/)
  await assert.rejects(() => callTool('agent_delegate_many', { tasks: [{ prompt: 'bypass task' }] }, subAgent), /允许子 Agent 调度/)
  assert.equal(calls.length, 0, '关闭时直接执行不得触发任何外部执行器调用')

  // Config tool isolation & diagnose anti-bypass when OFF
  const snapshotBefore = JSON.stringify(workspaceRecords.get(cwd))
  await assert.rejects(() => callTool('agent_router_set', { subagentEnabled: true }, subAgent), /子 Agent 不允许修改/)
  await assert.rejects(() => callTool('gemini_router_set', { enabled: true }, subAgent), /子 Agent 不允许修改/)
  await assert.rejects(() => callTool('agent_router_diagnose', { action: 'test' }, subAgent), /子 Agent 不允许执行.*test/)
  await assert.rejects(() => callTool('agent_router_diagnose', { action: 'repair' }, subAgent), /子 Agent 不允许执行.*repair/)
  const checkDiag = await callTool('agent_router_diagnose', { action: 'check' }, subAgent)
  assert.equal(checkDiag.ok, true)
  assert.equal(calls.length, 0)
  assert.equal(JSON.stringify(workspaceRecords.get(cwd)), snapshotBefore, '子 Agent 不得修改工作区配置')

  // Dedicated subagent prompt (OFF) vs root agent prompt
  assert.equal(subAgent.sections.length, 1)
  const subPromptOff = subAgent.sections[0].text()
  assert.match(subPromptOff, /未开启「允许子 Agent 调度」/)
  assert.match(subPromptOff, /不可调用外部执行器委派工具/)
  assert.doesNotMatch(subPromptOff, /agent_router_set/)
  assert.doesNotMatch(subPromptOff, /DPH 主模型/)

  assert.equal(mainAgent.sections.length, 1)
  assert.match(mainAgent.sections[0].text(), /未开启 AI 自动路由/)
  assert.match(mainAgent.sections[0].text(), /agent_router_set/)

  // Main agent unaffected while subagentEnabled=false
  const mainDelegate = await callTool('agent_delegate', { prompt: 'main manual call' }, mainAgent)
  assert.equal(mainDelegate.ok, true)
  assert.equal(mainDelegate.executor, 'codex')
  assert.equal(mainDelegate.model, 'gpt-6-luna')
  assert.equal(mainDelegate.effort, 'high')
  assert.equal(calls.length, 1)

  // 3. Turn ON subagentEnabled via main agent tool (independently of main agent enabled=false)
  const turnedOn = await callTool('agent_router_set', { subagentEnabled: true }, mainAgent)
  assert.equal(turnedOn.ok, true)
  assert.equal(turnedOn.subagentEnabled, true)
  assert.equal(turnedOn.enabled, false, '开启子 Agent 调度不应改变主 Agent 自动委派开关')

  for (const name of DELEGATE_TOOLS) {
    assert.equal(isVisible(name, subAgent), true, `开启后子 Agent 应看到 ${name}`)
  }
  for (const name of RESTRICTED_ADMIN_TOOLS) {
    assert.equal(isVisible(name, subAgent), false, `开启后子 Agent 仍不应看到 ${name}`)
  }

  // Subagents inherit saved settings and cannot override model/effort per call.
  await assert.rejects(() => callTool('agent_delegate', { prompt: 'override model', model: 'other-model' }, subAgent), /只能继承主 Agent/)
  await assert.rejects(() => callTool('gemini_delegate', { prompt: 'override effort', effort: 'xhigh' }, subAgent), /只能继承主 Agent/)
  const manyOverride = await callTool('agent_delegate_many', { tasks: [{ prompt: 'override in many', effort: 'low' }] }, subAgent)
  assert.equal(manyOverride.ok, false)
  assert.match(manyOverride.results[0].error.message, /只能继承主 Agent/)
  assert.equal(calls.length, 1, '覆盖配置不得触发外部执行器调用')

  // Subagent can now delegate using workspace's saved executor/model/effort
  const subPrimary = await callTool('agent_delegate', { prompt: 'subagent primary task' }, subAgent)
  assert.equal(subPrimary.ok, true)
  assert.equal(subPrimary.executor, 'codex')
  assert.equal(subPrimary.model, 'gpt-6-luna')
  assert.equal(subPrimary.effort, 'high')

  const subGemini = await callTool('gemini_delegate', { prompt: 'subagent gemini task' }, subAgent)
  assert.equal(subGemini.ok, true)
  assert.equal(subGemini.executor, 'gemini')
  assert.equal(subGemini.model, 'gemini-4-neon')
  assert.equal(subGemini.effort, 'medium')

  const subCodex = await callTool('codex_delegate', { prompt: 'subagent codex task' }, subAgent)
  assert.equal(subCodex.ok, true)
  assert.equal(subCodex.executor, 'codex')
  assert.equal(subCodex.model, 'gpt-6-luna')
  assert.equal(subCodex.effort, 'high')

  const subMany = await callTool('agent_delegate_many', { prompt: 'subagent multi task' }, subAgent)
  assert.equal(subMany.ok, true)
  assert.equal(subMany.total, 2)
  assert.equal(calls.length, 6)

  // Dedicated subagent prompt (ON)
  const subPromptOn = subAgent.sections[0].text()
  assert.match(subPromptOn, /已开启「允许子 Agent 调度」/)
  assert.match(subPromptOn, /Codex CLI/)
  assert.match(subPromptOn, /gpt-6-luna/)
  assert.match(subPromptOn, /不可修改工作区路由配置/)
  assert.match(subPromptOn, /不可通过参数覆盖模型或推理强度/)
  assert.doesNotMatch(subPromptOn, /agent_router_set/)
  assert.doesNotMatch(subPromptOn, /DPH 主模型/)

  // Even when ON, subagent still cannot modify config or run diagnose test/repair
  const snapshotWhenOn = JSON.stringify(workspaceRecords.get(cwd))
  await assert.rejects(() => callTool('agent_router_set', { enabled: true }, subAgent), /子 Agent 不允许修改/)
  await assert.rejects(() => callTool('gemini_router_set', { enabled: true }, subAgent), /子 Agent 不允许修改/)
  await assert.rejects(() => callTool('agent_router_diagnose', { action: 'test' }, subAgent), /子 Agent 不允许执行.*test/)
  await assert.rejects(() => callTool('agent_router_diagnose', { action: 'repair' }, subAgent), /子 Agent 不允许执行.*repair/)
  assert.equal(JSON.stringify(workspaceRecords.get(cwd)), snapshotWhenOn)

  // Subagent dynamically created without session.header.cwd resolves cwd via agent/created -> agentCwds
  for (const fn of listeners.get('agent/created') || []) await fn({ agent: subAgentNoHeaderCwd })
  assert.equal(isVisible('agent_delegate', subAgentNoHeaderCwd), true)
  for (const fn of listeners.get('agent/disposed') || []) fn({ agent: subAgentNoHeaderCwd })

  // 4. HTTP/Tool consistency & runtime toggle OFF -> ON -> OFF
  const invokeRoute = async (route, request) => {
    const response = { status: 0, body: '', writeHead(code) { this.status = code }, end(body) { this.body = body } }
    await route.handler(request, response)
    return { status: response.status, value: JSON.parse(response.body) }
  }
  const baseRequest = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:50444', 'sec-fetch-site': 'same-origin' } }
  const statusRoute = routes.find(r => r.path === '/api/gemini-autorouter/status')
  const prefRoute = routes.find(r => r.path === '/api/gemini-autorouter/preferences')
  const setRoute = routes.find(r => r.path === '/api/gemini-autorouter/set')
  const testRoute = routes.find(r => r.path === '/api/gemini-autorouter/test')
  const repairRoute = routes.find(r => r.path === '/api/gemini-autorouter/repair')

  // Legacy /set toggles enabled without clobbering subagentEnabled
  const httpLegacySet = await invokeRoute(setRoute, {
    ...baseRequest,
    method: 'POST',
    headers: { ...baseRequest.headers, 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ sessionId: mainAgent.id, enabled: true })) },
  })
  assert.equal(httpLegacySet.status, 200)
  assert.equal(httpLegacySet.value.enabled, true)
  assert.equal(httpLegacySet.value.subagentEnabled, true)

  // HTTP identity checks must match tool checks: a subagent cannot mutate settings or run test/repair.
  const callsBeforeHttpBypass = calls.length
  const configBeforeHttpBypass = JSON.stringify(workspaceRecords.get(cwd))
  for (const { route, body, error } of [
    { route: setRoute, body: { sessionId: subAgent.id, enabled: false }, error: /子 Agent 不允许修改/ },
    { route: prefRoute, body: { sessionId: subAgent.id, subagentEnabled: false }, error: /子 Agent 不允许修改/ },
    { route: testRoute, body: { sessionId: subAgent.id, executor: 'codex' }, error: /子 Agent 不允许执行.*test/ },
    { route: repairRoute, body: { sessionId: subAgent.id, executor: 'codex' }, error: /子 Agent 不允许执行.*repair/ },
  ]) {
    const denied = await invokeRoute(route, {
      ...baseRequest,
      method: 'POST',
      headers: { ...baseRequest.headers, 'content-type': 'application/json' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) },
    })
    assert.equal(denied.status, 400)
    assert.match(denied.value.error, error)
  }
  assert.equal(calls.length, callsBeforeHttpBypass)
  assert.equal(JSON.stringify(workspaceRecords.get(cwd)), configBeforeHttpBypass)

  // Runtime toggle OFF via HTTP /preferences
  const httpTurnOff = await invokeRoute(prefRoute, {
    ...baseRequest,
    method: 'POST',
    headers: { ...baseRequest.headers, 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ sessionId: mainAgent.id, subagentEnabled: false })) },
  })
  assert.equal(httpTurnOff.status, 200)
  assert.equal(httpTurnOff.value.subagentEnabled, false)
  assert.equal(httpTurnOff.value.enabled, true, '关闭子 Agent 调度不应影响主 Agent 自动委派开关')

  const httpStatus = await invokeRoute(statusRoute, {
    ...baseRequest,
    method: 'GET',
    url: '/?sessionId=' + encodeURIComponent(mainAgent.id),
  })
  assert.equal(httpStatus.value.subagentEnabled, false)
  assert.equal(httpStatus.value.enabled, true)

  // Runtime toggle back to OFF immediately hides tools, rejects direct execute, and reverts prompt
  for (const name of DELEGATE_TOOLS) {
    assert.equal(isVisible(name, subAgent), false, `运行时关闭后子 Agent 不应再看到 ${name}`)
  }
  const callsBeforeReject = calls.length
  await assert.rejects(() => callTool('agent_delegate', { prompt: 'after toggle off' }, subAgent), /允许子 Agent 调度/)
  await assert.rejects(() => callTool('agent_delegate_many', { prompt: 'after toggle off' }, subAgent), /允许子 Agent 调度/)
  assert.equal(calls.length, callsBeforeReject)
  assert.match(subAgent.sections[0].text(), /未开启「允许子 Agent 调度」/)

  // Main agent can still run diagnose test/repair normally
  const mainTestDiag = await callTool('agent_router_diagnose', { action: 'test', executor: 'codex' }, mainAgent)
  assert.equal(mainTestDiag.ok, true)
  assert.equal(calls.length, callsBeforeReject + 1)

  console.log(JSON.stringify({
    ok: true,
    schemaV5AndCompat: 'passed',
    persistenceReopen: 'passed',
    defaultOffGating: 'passed',
    directExecuteAntiBypass: 'passed',
    configToolIsolation: 'passed',
    runtimeToggleOnOff: 'passed',
    subagentDedicatedPrompt: 'passed',
    mainAgentUnaffected: 'passed',
    httpToolConsistency: 'passed',
    mockedCalls: calls.length,
    externalCallsMade: 0,
  }, null, 2))
} finally {
  if (typeof cleanup === 'function') await cleanup()
  delete globalThis.__geminiRouterSubagentDeps
}
