import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import {
  createCatalogReader,
  buildAgyArgs,
  buildCodexArgs,
  jsonSafe,
  listCodexModels,
  listGeminiModels,
  isExecutableAvailable,
  parseAgyOutput,
  parseCodexOutput,
  redact,
  resolveAgyBinary,
  resolveCodexBinary,
  runAntigravity,
  runCodex,
  runCaptured,
} from './engine.js'
import { openWorkspaceStore, WORKSPACE_STORE_SPEC } from './workspace-store.js'
import { classifyFailure, publicRunRecord } from './diagnostics.js'
import { createQuotaReader, readCodexQuota, readGeminiQuota } from './quota.js'

const LIVE = process.env.DSH_ROUTER_LIVE_TEST === '1'
const mockGeminiModels = [{ id: 'gemini-3.8-flash', name: 'Mock Gemini', defaultEffort: 'low', efforts: ['low', 'high'] }]
const mockCodexModels = [{ id: 'gpt-6.2-sol', name: 'Mock Codex', defaultEffort: 'low', efforts: ['low', 'medium', 'high'] }]
const markerFrom = prompt => String(prompt).match(/只回复：([A-Z][A-Z0-9_]+)/)?.[1] ?? 'ROUTER_OK'
const mockRunCodex = async options => ({
  ok: true,
  status: 'SUCCESS',
  executor: 'codex',
  model: options.model ?? mockCodexModels[0].id,
  effort: options.effort ?? '',
  sandbox: 'workspace-write',
  response: markerFrom(options.prompt),
  conversationId: options.conversationId ?? 'mock-codex-thread',
  durationSeconds: 0.01,
})
const mockRunAntigravity = async options => ({
  ok: true,
  status: 'SUCCESS',
  executor: 'gemini',
  model: options.effort ? `${options.model}-${options.effort}` : options.model,
  effort: options.effort ?? '',
  sandbox: true,
  response: markerFrom(options.prompt),
  conversationId: options.conversationId ?? 'mock-gemini-conversation',
  durationSeconds: 0.01,
})
const listCodexModelsForTest = LIVE ? listCodexModels : async () => mockCodexModels
const listGeminiModelsForTest = LIVE ? listGeminiModels : async () => mockGeminiModels
const runCodexForTest = LIVE ? runCodex : mockRunCodex
const runAntigravityForTest = LIVE ? runAntigravity : mockRunAntigravity
const runCapturedForTest = LIVE ? runCaptured : async ({ args = [] }) => ({
  ok: true,
  stdout: args.includes('--version') ? 'mock-cli-version' : 'Logged in (mock)',
  stderr: '',
  durationSeconds: 0.01,
})

let appliedCleanup

try {
  assert.equal(parseAgyOutput('{"status":"SUCCESS","response":"ok"}').response, 'ok')
  assert.equal(parseAgyOutput('not-json'), undefined)
  assert.equal(redact('Bearer secret-token'), 'Bearer [REDACTED]')
  const syntheticKey = ['sk', 'proj', 'not-a-real-key-1234567890'].join('-')
  const cleaned = redact(`key=${syntheticKey} password=not-a-real-password /Users/not-public/project user@example.invalid`)
  assert.ok(!cleaned.includes(syntheticKey))
  assert.ok(!cleaned.includes('not-a-real-password'))
  assert.ok(!cleaned.includes('/Users/not-public'))
  assert.ok(!cleaned.includes('user@example.invalid'))
  const publicFailure = publicRunRecord({
    ok: false,
    error: { code: 'TEST', message: 'Bearer not-a-real-token password=not-a-real-password' },
    stderr: `api_key=${syntheticKey}`,
  })
  assert.ok(!JSON.stringify(publicFailure).includes('not-a-real-token'))
  assert.ok(!JSON.stringify(publicFailure).includes('not-a-real-password'))
  assert.ok(!JSON.stringify(publicFailure).includes(syntheticKey))
  const syntheticJsonPassword = 'SYNTHETIC_JSON_PASSWORD_ONLY'
  const jsonSecrets = JSON.stringify({
    password: syntheticJsonPassword,
    access_token: syntheticKey,
    nested: { client_secret: 'SYNTHETIC_NESTED_SECRET_ONLY' },
  })
  const redactedJson = redact(jsonSecrets)
  assert.ok(!redactedJson.includes(syntheticJsonPassword))
  assert.ok(!redactedJson.includes(syntheticKey))
  assert.ok(!redactedJson.includes('SYNTHETIC_NESTED_SECRET_ONLY'))
  const parsedRedactedJson = JSON.parse(redactedJson)
  assert.equal(parsedRedactedJson.password, '[REDACTED]')
  assert.equal(parsedRedactedJson.nested.client_secret, '[REDACTED]')
  const jsonFailure = publicRunRecord({ ok: false, error: { code: 'TEST', message: jsonSecrets }, stderr: jsonSecrets })
  assert.ok(!JSON.stringify(jsonFailure).includes(syntheticJsonPassword))
  assert.ok(!JSON.stringify(jsonFailure).includes(syntheticKey))
  assert.ok(!JSON.stringify(jsonFailure).includes('SYNTHETIC_NESTED_SECRET_ONLY'))
  assert.equal(isExecutableAvailable(process.execPath), true)
  assert.equal(isExecutableAvailable('node'), true)
  assert.equal(isExecutableAvailable('.'), false)
  assert.equal(isExecutableAvailable('./README.md'), false)
  assert.equal(isExecutableAvailable('dsh-router-definitely-not-a-real-command'), false)
  assert.deepEqual(buildAgyArgs({ prompt: '你好', model: 'm', timeoutMs: 1000 }), [
    '-p', '你好', '--model', 'm', '--output-format', 'json', '--print-timeout', '1s', '--sandbox',
  ])
  assert.ok(buildAgyArgs({ prompt: 'x', model: 'gemini-4-neon', effort: 'high', timeoutMs: 1000 }).includes('gemini-4-neon-high'))
  assert.ok(buildAgyArgs({ prompt: 'x', model: 'gemini-pro-orchestrator', effort: '', timeoutMs: 1000 }).includes('gemini-pro-orchestrator'))
  assert.ok(!buildAgyArgs({ prompt: 'x', model: 'gemini-pro-orchestrator', effort: '', timeoutMs: 1000 }).includes('gemini-pro-orchestrator-low'))
  assert.ok(buildCodexArgs({ model: 'gpt-test', effort: 'low' }).includes('model_reasoning_effort="low"'))
  assert.ok(buildCodexArgs({ model: 'gpt-test', effort: 'low', conversationId: 'abc' }).includes('resume'))
  assert.equal(jsonSafe({ a: undefined, b: null }).a, undefined)
  assert.equal('a' in jsonSafe({ a: undefined, b: null }), false)
  const codexParsed = parseCodexOutput([
    '{"type":"thread.started","thread_id":"thread-1"}',
    '{"type":"item.completed","item":{"type":"agent_message","text":"CODEX_OK"}}',
    '{"type":"turn.completed","usage":{"input_tokens":1}}',
  ].join('\n'))
  assert.equal(codexParsed.response, 'CODEX_OK')
  assert.equal(codexParsed.conversationId, 'thread-1')
  assert.equal(classifyFailure({ ok: false, error: { message: 'Eligibility check failed' }, stderr: 'Post https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist: EOF' }).code, 'ELIGIBILITY_NETWORK')

  assert.equal(WORKSPACE_STORE_SPEC.layout, 'single')
  assert.deepEqual(WORKSPACE_STORE_SPEC.compatibleVersions, [1, 2, 3, 4])
  assert.throws(() => WORKSPACE_STORE_SPEC.tables.workspaces.valueSchema.parse({ enabled: 'yes', updatedAt: 'bad' }))

  const records = new Map()
  const runRecords = new Map()
  const makeTable = map => ({
    get: key => map.get(key),
    async put(key, value) { map.set(key, value) },
    entries: () => map.entries(),
    async deleteMany(keys) { for (const key of keys) map.delete(key); return keys.length },
  })
  const workspaceTable = makeTable(records)
  const runsTable = makeTable(runRecords)
  const domain = { table: name => name === 'runs' ? runsTable : workspaceTable, async close() {} }
  const storageDomain = { async open() { return domain } }
  const firstStore = await openWorkspaceStore(storageDomain)
  assert.equal(firstStore.isEnabled('/new-workspace', false), false)
  await firstStore.setEnabled('/new-workspace', true)
  await firstStore.update('/new-workspace', { executor: 'codex', model: 'gpt-test', effort: 'high' })
  await firstStore.close()
  const reopenedStore = await openWorkspaceStore(storageDomain)
  assert.equal(reopenedStore.isEnabled('/new-workspace', false), true)
  assert.equal(reopenedStore.get('/new-workspace').model, 'gpt-test')
  await reopenedStore.update('/new-workspace', { enabled: false })
  assert.equal(reopenedStore.get('/new-workspace').executor, 'codex')
  await reopenedStore.close()

  const pluginStore = await openWorkspaceStore(storageDomain)
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
    .replace(/import \{[\s\S]*?\} from '\.\/engine\.js'/, `const {
      existsSync, defineTool, createCatalogReader, isExecutableAvailable, jsonSafe, listCodexModels, listGeminiModels,
      resolveAgyBinary, resolveCodexBinary, redact, runCaptured, runAntigravity, runCodex,
    } = globalThis.__geminiRouterTestDeps`)
    .replace("import { openWorkspaceStore } from './workspace-store.js'", 'const { openWorkspaceStore } = globalThis.__geminiRouterTestDeps')
    .replace("import { classifyFailure, publicRunRecord } from './diagnostics.js'", 'const { classifyFailure, publicRunRecord } = globalThis.__geminiRouterTestDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/quota\.js'/, 'const { createQuotaReader, readCodexQuota, readGeminiQuota } = globalThis.__geminiRouterTestDeps')
  const realTools = process.env.DSH_TEST_DEFINE_TOOL
    ? await import(process.env.DSH_TEST_DEFINE_TOOL)
    : undefined
  globalThis.__geminiRouterTestDeps = {
    existsSync,
    defineTool: realTools?.defineTool ?? (definition => definition),
    createCatalogReader,
    isExecutableAvailable,
    jsonSafe,
    listCodexModels: listCodexModelsForTest,
    listGeminiModels: listGeminiModelsForTest,
    resolveAgyBinary,
    resolveCodexBinary,
    redact,
    runCaptured: runCapturedForTest,
    runAntigravity: runAntigravityForTest,
    runCodex: runCodexForTest,
    classifyFailure,
    publicRunRecord,
    openWorkspaceStore: async () => pluginStore,
    createQuotaReader,
    readCodexQuota,
    readGeminiQuota,
  }
  const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

  const tools = new Map()
  const sections = []
  const routes = []
  const agent = {
    id: 'plugin-smoke-test',
    session: { header: { cwd: process.cwd() } },
    ctx: {
      get(service) {
        if (service !== 'systemPrompt') return undefined
        return {
          section(section) {
            sections.push(section)
            return () => sections.splice(sections.indexOf(section), 1)
          },
        }
      },
    },
  }
  const exec = { agent, signal: new AbortController().signal }
  const ctx = {
    storageDomain: {},
    workingDirectory: { async ensure(candidate) { assert.equal(candidate.id, agent.id); return process.cwd() } },
    agents: { list: () => [agent], get: id => id === agent.id ? agent : undefined },
    on() { return () => {} },
    webServer: {
      register(route) { routes.push(route); return () => routes.splice(routes.indexOf(route), 1) },
    },
    tools: {
      register(definition) { tools.set(definition.name, definition); return () => tools.delete(definition.name) },
    },
    effect(fn) { appliedCleanup = fn() },
  }

  plugin.apply(ctx, {
    autoRoute: false,
    model: 'gemini-3.8-flash',
    effort: 'low',
    complexModel: 'gemini-4-hydrogen',
    complexEffort: 'low',
    codexModel: 'gpt-6-luna',
    codexEffort: 'medium',
    codexComplexModel: 'gpt-6-luna',
    codexComplexEffort: 'medium',
    timeoutMs: 90000,
  })

  assert.equal(tools.size, 8)
  const statusTool = tools.get('gemini_router_status')
  const setTool = tools.get('agent_router_set')
  const initialStatus = await statusTool.execute({}, exec)
  assert.equal(initialStatus.enabled, false)
  assert.equal(initialStatus.executor, 'gemini')
  assert.deepEqual(initialStatus.enabledExecutors, ['gemini'])
  assert.equal(initialStatus.providers.gemini.enabled, true)
  assert.equal(initialStatus.providers.codex.enabled, false)
  assert.equal(initialStatus.persisted, true)
  assert.equal(initialStatus.promptRegistered, true)
  assert.equal(initialStatus.storageError, null)
  assert.ok(initialStatus.geminiModels.length > 0)
  assert.ok(initialStatus.codexModels.length > 0)
  assert.equal(JSON.stringify(initialStatus).includes('undefined'), false)
  assert.equal(sections[0].name, 'gemini-autorouter')
  assert.match(sections[0].text(), /未开启 AI 自动路由/)

  await setTool.execute({ enabled: true }, exec)
  assert.match(sections[0].text(), /默认调用 agent_delegate/)
  assert.match(sections[0].text(), /始终使用当前工作区保存的主执行器、模型和推理强度/)
  assert.match(sections[0].text(), /complexity 仅是任务复杂度标注，不改变任何路由配置/)
  assert.doesNotMatch(sections[0].text(), /按任务类型路由/)
  assert.match(sections[0].text(), /资料索引、事实衔接、用户授权范围内的平台操作/)
  assert.match(sections[0].text(), /同步版本与版本一致性核验/)
  assert.match(sections[0].text(), /涉及同步版本或版本一致性处理时，由 DSH 主模型直接执行，不委派外部执行器/)
  assert.match(sections[0].text(), /默认轻量派发/)

  const orchestratorPreference = await setTool.execute({ model: 'gemini-pro-orchestrator' }, exec)
  assert.equal(orchestratorPreference.effort, '')
  await setTool.execute({ model: 'gemini-3.8-flash', effort: 'low' }, exec)

  const codexModel = initialStatus.codexModels[0]
  const codexEffort = codexModel.defaultEffort || codexModel.efforts[0]
  await assert.rejects(setTool.execute({ executor: 'codex' }, exec), /尚未启用/)
  assert.equal((await statusTool.execute({}, exec)).executor, 'gemini')
  const selected = await setTool.execute({ executor: 'codex', codexEnabled: true, model: codexModel.id, effort: codexEffort }, exec)
  assert.equal(selected.executor, 'codex')
  assert.equal(selected.model, codexModel.id)
  assert.equal(selected.effort, codexEffort)
  assert.deepEqual(selected.enabledExecutors, ['gemini', 'codex'])
  assert.match(sections[0].text(), /Codex CLI/)

  const invokeRoute = async (route, request) => {
    const response = { status: 0, body: '', writeHead(code) { this.status = code }, end(body) { this.body = body } }
    await route.handler(request, response)
    return { status: response.status, value: JSON.parse(response.body) }
  }
  const baseRequest = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:50444', 'sec-fetch-site': 'same-origin' } }
  const statusRoute = routes.find(route => route.path === '/api/gemini-autorouter/status')
  const preferencesRoute = routes.find(route => route.path === '/api/gemini-autorouter/preferences')
  const httpStatus = await invokeRoute(statusRoute, { ...baseRequest, method: 'GET', url: '/?sessionId=' + encodeURIComponent(agent.id) })
  assert.equal(httpStatus.value.executor, 'codex')
  assert.equal(httpStatus.value.model, codexModel.id)
  assert.equal(httpStatus.value.effort, codexEffort)
  assert.deepEqual(httpStatus.value.enabledExecutors, ['gemini', 'codex'])

  const httpSet = await invokeRoute(preferencesRoute, {
    ...baseRequest,
    method: 'POST',
    headers: { ...baseRequest.headers, 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ sessionId: agent.id, enabled: false })) },
  })
  assert.equal(httpSet.value.enabled, false)
  assert.equal((await statusTool.execute({}, exec)).enabled, false)
  await setTool.execute({ enabled: true }, exec)

  const hostileRequest = await invokeRoute(preferencesRoute, {
    ...baseRequest,
    method: 'POST',
    headers: {
      ...baseRequest.headers,
      host: 'attacker.example:50444',
      origin: 'http://attacker.example:50444',
      'content-type': 'application/json',
    },
    async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ sessionId: agent.id, enabled: false })) },
  })
  assert.equal(hostileRequest.status, 403)
  assert.equal((await statusTool.execute({}, exec)).enabled, true)
  const crossOriginRequest = await invokeRoute(statusRoute, {
    ...baseRequest,
    method: 'GET',
    headers: { ...baseRequest.headers, origin: 'http://attacker.example:50444' },
    url: '/?sessionId=' + encodeURIComponent(agent.id),
  })
  assert.equal(crossOriginRequest.status, 403)

  const codexResult = await tools.get('agent_delegate').execute({
    prompt: '这是 DSH Codex 自动路由冒烟测试。不要使用任何工具，不要读取或修改文件，只回复：CODEX_ROUTER_OK',
    timeoutMs: 90000,
  }, exec)
  assert.equal(codexResult.ok, true, JSON.stringify(codexResult))
  assert.equal(codexResult.executor, 'codex')
  assert.equal(codexResult.model, codexModel.id)
  assert.equal(codexResult.effort, codexEffort)
  assert.match(codexResult.response, /CODEX_ROUTER_OK/)
  assert.equal(codexResult.sandbox, 'workspace-write')

  const resumedCodex = await runCodexForTest({
    prompt: '继续刚才的 Codex 会话。不要使用工具，只回复：CODEX_RESUME_OK',
    model: codexModel.id,
    effort: codexEffort,
    conversationId: codexResult.conversationId,
    cwd: process.cwd(),
    timeoutMs: 90000,
  })
  assert.equal(resumedCodex.ok, true, JSON.stringify(resumedCodex))
  assert.match(resumedCodex.response, /CODEX_RESUME_OK/)

  const geminiResult = await tools.get('gemini_delegate').execute({
    prompt: '这是 DSH Agent 自动路由冒烟测试。不要使用任何工具，不要读取或修改文件，只回复：AGENT_ROUTER_OK',
    timeoutMs: 90000,
  }, exec)
  assert.equal(geminiResult.ok, true, JSON.stringify(geminiResult))
  assert.equal(geminiResult.executor, 'gemini')
  assert.match(geminiResult.response, /AGENT_ROUTER_OK/)

  const multiResult = await tools.get('agent_delegate_many').execute({
    prompt: '这是 DSH 多路并行路由测试。不要使用任何工具，不要读取或修改文件，只回复：MULTI_ROUTE_OK',
    timeoutMs: 90000,
  }, exec)
  assert.equal(multiResult.ok, true, JSON.stringify(multiResult))
  assert.equal(multiResult.status, 'SUCCESS')
  assert.equal(multiResult.total, 2)
  assert.equal(multiResult.succeeded, 2)
  assert.deepEqual(multiResult.results.map(result => result.executor).sort(), ['codex', 'gemini'])
  for (const result of multiResult.results) assert.match(result.response, /MULTI_ROUTE_OK/)

  const taskResult = await tools.get('agent_delegate_many').execute({
    tasks: [
      { executor: 'codex', prompt: '不要使用工具，只回复：CODEX_TASK_OK', timeoutMs: 90000 },
      { executor: 'gemini', prompt: '不要使用工具，只回复：GEMINI_TASK_OK', timeoutMs: 90000 },
    ],
  }, exec)
  assert.equal(taskResult.ok, true, JSON.stringify(taskResult))
  assert.ok(pluginStore.listRuns(process.cwd(), 100).length >= 6)
  assert.ok(pluginStore.listRuns(process.cwd(), 100).every(run => run.promptPreview.length <= 120))
  const codexTask = taskResult.results.find(result => result.executor === 'codex')
  const geminiTask = taskResult.results.find(result => result.executor === 'gemini')
  assert.match(codexTask.response, /CODEX_TASK_OK/)
  assert.match(geminiTask.response, /GEMINI_TASK_OK/)

  console.log(JSON.stringify({
    ok: true,
    testMode: LIVE ? 'live-cli' : 'mock-only',
    tools: [...tools.keys()],
    persistenceReopen: 'passed',
    workspacePreferences: 'passed',
    httpToolConsistency: 'passed',
    multiRoute: { total: multiResult.total, succeeded: multiResult.succeeded, status: multiResult.status },
    distinctTasks: taskResult.status,
    codex: { model: codexResult.model, effort: codexResult.effort, response: codexResult.response.trim() },
    gemini: { model: geminiResult.model, effort: geminiResult.effort, response: geminiResult.response.trim() },
  }, null, 2))
} catch (error) {
  console.error(error?.stack ?? error)
  process.exitCode = 1
} finally {
  if (typeof appliedCleanup === 'function') await appliedCleanup()
  delete globalThis.__geminiRouterTestDeps
}
