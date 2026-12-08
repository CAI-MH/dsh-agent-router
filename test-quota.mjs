import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { PassThrough } from 'node:stream'
import {
  createQuotaReader,
  formatWindowDurationMins,
  parseCodexRateLimits,
  parseGeminiQuota,
  readCodexQuota,
  readGeminiQuota,
} from './quota.js'
import { createCatalogReader, isExecutableAvailable, redact } from './engine.js'
import { classifyFailure, publicRunRecord } from './diagnostics.js'

const FIXED_NOW = Date.parse('2026-12-07T06:34:05.000Z')

// 1. parseGeminiQuota: real agy usage --json shape
{
  const raw = JSON.stringify({
    conversation_id: '',
    status: 'SUCCESS',
    response: 'Gemini Models\tWeekly Limit Remaining\t90%\t2026-12-14T02:33:03Z\n',
    duration_seconds: 0,
    num_turns: 0,
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            ],
          },
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.9026, reset_time: '2026-12-14T02:33:03Z' },
              { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.6404, reset_time: '2026-12-07T07:33:03Z' },
              { id: 'gemini-unused', name: 'Unused Bucket', window: '24h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            ],
          },
        ],
      },
    },
  })
  const parsed = parseGeminiQuota(raw, { now: () => FIXED_NOW })
  assert.equal(parsed.provider, 'gemini')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.groupName, 'Gemini Models')
  assert.equal(parsed.buckets.length, 3)
  assert.equal(parsed.buckets[0].window, '5h', '5h 窗口应排在前面')
  assert.equal(parsed.buckets[0].remainingPercent, 64)
  assert.equal(parsed.buckets[0].usedPercent, 36)
  assert.equal(parsed.buckets[0].resetAt, '2026-12-07T07:33:03.000Z')
  assert.equal(parsed.buckets[1].window, '24h')
  assert.equal(parsed.buckets[1].resetAt, null, 'Unix epoch 0 不得显示为 1970 重置时间')
  assert.equal(parsed.buckets[2].window, 'weekly')
  assert.equal(parsed.buckets[2].remainingPercent, 90)
  assert.equal(parsed.buckets[2].resetAt, '2026-12-14T02:33:03.000Z')

  assert.throws(() => parseGeminiQuota('not-json'), /无法解析/)
  assert.throws(() => parseGeminiQuota(JSON.stringify({ status: 'FAILED', response: 'auth error' })), /额度查询失败/)
  assert.throws(() => parseGeminiQuota(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [] } } })), /缺少分组/)
  assert.throws(() => parseGeminiQuota(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [] }] } } })), /不含可用额度窗口/)
}

// 2. parseCodexRateLimits & formatWindowDurationMins
{
  assert.equal(formatWindowDurationMins(300), '5h')
  assert.equal(formatWindowDurationMins(1440), '24h')
  assert.equal(formatWindowDurationMins(10080), 'weekly')
  assert.equal(formatWindowDurationMins(2880), '2d')
  assert.equal(formatWindowDurationMins(120), '2h')
  assert.equal(formatWindowDurationMins(45), '45m')
  assert.equal(formatWindowDurationMins(null), null)

  const parsed = parseCodexRateLimits({
    ordinaryUsageAllowed: true,
    accountId: 'secret-account-id-must-not-leak',
    rateLimits: {
      limitId: 'fallback',
      primary: { usedPercent: 99, windowDurationMins: 300, resetsAt: 1796894722 },
      secondary: null,
      planType: 'free',
    },
    rateLimitsByLimitId: {
      codex: {
        limitId: 'codex',
        primary: { usedPercent: 6, windowDurationMins: 10080, resetsAt: 1796894722 },
        secondary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1796630000 },
        credits: { hasCredits: false, unlimited: false, balance: '0' },
        planType: 'prolite',
      },
    },
  }, { now: () => FIXED_NOW })

  assert.equal(parsed.provider, 'codex')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.planType, 'prolite')
  assert.equal(parsed.ordinaryUsageAllowed, true)
  assert.equal('accountId' in parsed, false, '不得暴露 accountId')
  assert.equal(JSON.stringify(parsed).includes('secret-account-id'), false)
  assert.equal(parsed.buckets.length, 2)
  assert.equal(parsed.buckets[0].window, '5h')
  assert.equal(parsed.buckets[0].remainingPercent, 75)
  assert.equal(parsed.buckets[0].usedPercent, 25)
  assert.equal(parsed.buckets[0].resetAt, new Date(1796630000 * 1000).toISOString())
  assert.equal(parsed.buckets[1].window, 'weekly')
  assert.equal(parsed.buckets[1].remainingPercent, 94)
  assert.equal(parsed.buckets[1].usedPercent, 6)
  assert.equal(parsed.buckets[1].resetAt, new Date(1796894722 * 1000).toISOString())

  const unlimited = parseCodexRateLimits({
    ordinaryUsageAllowed: true,
    rateLimits: {
      limitId: 'codex',
      primary: null,
      secondary: null,
      credits: { hasCredits: true, unlimited: true, balance: null },
      planType: 'enterprise',
    },
  }, { now: () => FIXED_NOW })
  assert.equal(unlimited.unlimited, true)
  assert.equal(unlimited.buckets.length, 0)

  assert.throws(() => parseCodexRateLimits(null), /未返回有效额度响应/)
  assert.throws(() => parseCodexRateLimits({}), /未返回有效额度快照/)
  assert.throws(() => parseCodexRateLimits({ rateLimits: { primary: null, secondary: null } }), /不含可用额度窗口/)
}

// 3. readCodexQuota: JSON-RPC handshake, notifications, errors, timeout, redaction
function createMockChild() {
  const child = new EventEmitter()
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.killedWith = []
  child.kill = signal => { child.killedWith.push(signal || 'SIGTERM') }
  return child
}

{
  const sent = []
  const child = createMockChild()
  let stdinBuf = ''
  child.stdin.on('data', chunk => {
    stdinBuf += chunk.toString('utf8')
    const lines = stdinBuf.split('\n')
    stdinBuf = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      sent.push(msg)
      if (msg.method === 'initialize') {
        child.stdout.write(`${JSON.stringify({ method: 'remoteControl/status/changed', params: {} })}\n`)
        child.stdout.write(`${JSON.stringify({ id: msg.id, result: { userAgent: 'codex/test' } })}\n`)
      } else if (msg.method === 'account/rateLimits/read') {
        child.stdout.write(`${JSON.stringify({ method: 'account/updated', params: { authMode: 'chatgpt' } })}\n`)
        child.stdout.write(`${JSON.stringify({
          id: msg.id,
          result: {
            ordinaryUsageAllowed: true,
            rateLimits: {
              limitId: 'codex',
              primary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1796894722 },
              secondary: null,
              planType: 'prolite',
            },
          },
        })}\n`)
      }
    }
  })

  const snapshot = await readCodexQuota({
    binary: '/mock/codex',
    spawnFn: (exe, args) => {
      assert.equal(exe, '/mock/codex')
      assert.deepEqual(args, ['app-server'])
      return child
    },
    now: () => FIXED_NOW,
  })
  assert.equal(sent.map(m => m.method).join(','), 'initialize,initialized,account/rateLimits/read')
  assert.equal(snapshot.ok, true)
  assert.equal(snapshot.buckets[0].remainingPercent, 88)
  assert.equal(snapshot.planType, 'prolite')
  assert.ok(child.killedWith.includes('SIGTERM'), '读取完成后必须关闭 app-server 子进程')
}

// 3b. readCodexQuota RPC error + secret redaction
{
  const child = createMockChild()
  child.stdin.on('data', chunk => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (!line.trim()) continue
      const msg = JSON.parse(line)
      if (msg.method === 'initialize') {
        child.stdout.write(`${JSON.stringify({ id: msg.id, result: {} })}\n`)
      } else if (msg.method === 'account/rateLimits/read') {
        child.stdout.write(`${JSON.stringify({ id: msg.id, error: { code: -32000, message: 'Unauthorized Bearer super-secret-token' } })}\n`)
      }
    }
  })
  await assert.rejects(
    () => readCodexQuota({ binary: '/mock/codex', spawnFn: () => child }),
    error => {
      assert.match(error.message, /Bearer \[REDACTED\]/)
      assert.equal(error.message.includes('super-secret-token'), false)
      return true
    },
  )
}

// 3c. readCodexQuota ENOENT & timeout & premature exit
{
  const missingChild = createMockChild()
  setImmediate(() => {
    const err = new Error('spawn /missing/codex ENOENT')
    err.code = 'ENOENT'
    missingChild.emit('error', err)
  })
  await assert.rejects(
    () => readCodexQuota({ binary: '/missing/codex', spawnFn: () => missingChild }),
    /找不到 CLI/,
  )

  const slowChild = createMockChild()
  await assert.rejects(
    () => readCodexQuota({ binary: '/mock/codex', timeoutMs: 40, spawnFn: () => slowChild }),
    /超时/,
  )
  assert.ok(slowChild.killedWith.includes('SIGTERM'))

  const crashedChild = createMockChild()
  setImmediate(() => {
    crashedChild.stderr.write('sqlite runtime error')
    crashedChild.emit('close', 1)
  })
  await assert.rejects(
    () => readCodexQuota({ binary: '/mock/codex', spawnFn: () => crashedChild }),
    /sqlite runtime error/,
  )
}

// 4. readGeminiQuota error redaction
{
  await assert.rejects(
    () => readGeminiQuota({
      binary: '/mock/agy',
      runner: async () => ({ ok: false, exitCode: 1, stderr: 'Authorization: Bearer my-secret-token', stdout: '' }),
    }),
    error => {
      assert.match(error.message, /Bearer \[REDACTED\]/)
      assert.equal(error.message.includes('my-secret-token'), false)
      return true
    },
  )
}

// 5. createQuotaReader: TTL reuse, force refresh, per-provider refresh, independent failure isolation, deduplication
{
  let now = FIXED_NOW
  let geminiCalls = 0
  let codexCalls = 0
  let geminiShouldFail = false
  let geminiPct = 80
  let codexPct = 90

  const reader = createQuotaReader({
    now: () => now,
    ttlMs: 60000,
    async readGemini() {
      geminiCalls += 1
      if (geminiShouldFail) throw new Error('agy login required Bearer tok123')
      return { provider: 'gemini', ok: true, buckets: [{ id: 'g-5h', window: '5h', remainingPercent: geminiPct, usedPercent: 100 - geminiPct, resetAt: null }] }
    },
    async readCodex() {
      codexCalls += 1
      return { provider: 'codex', ok: true, buckets: [{ id: 'c-w', window: 'weekly', remainingPercent: codexPct, usedPercent: 100 - codexPct, resetAt: null }] }
    },
  })

  assert.equal(reader.getCached(), null)
  const first = await reader.read()
  assert.equal(geminiCalls, 1)
  assert.equal(codexCalls, 1)
  assert.equal(first.gemini.ok, true)
  assert.equal(first.gemini.buckets[0].remainingPercent, 80)
  assert.equal(first.codex.ok, true)
  assert.equal(first.codex.buckets[0].remainingPercent, 90)
  assert.ok(reader.getCached())

  // TTL reuse
  const cached = await reader.read()
  assert.equal(geminiCalls, 1)
  assert.equal(codexCalls, 1)
  assert.deepEqual(cached, first)

  // Single-provider forced refresh only hits codex
  codexPct = 77
  const codexOnly = await reader.read({ force: true, provider: 'codex' })
  assert.equal(geminiCalls, 1, '单路刷新不得重新请求另一路')
  assert.equal(codexCalls, 2)
  assert.equal(codexOnly.codex.buckets[0].remainingPercent, 77)
  assert.equal(codexOnly.gemini.buckets[0].remainingPercent, 80)

  // Independent failure isolation
  now += 61000
  geminiShouldFail = true
  codexPct = 70
  const partial = await reader.read()
  assert.equal(partial.gemini.ok, false)
  assert.deepEqual(partial.gemini.buckets, [], '失败时不得编造额度')
  assert.match(partial.gemini.error, /Bearer \[REDACTED\]/)
  assert.equal(partial.codex.ok, true, 'Gemini 失败不得影响 Codex 额度读取')
  assert.equal(partial.codex.buckets[0].remainingPercent, 70)

  // Recovery on force refresh
  geminiShouldFail = false
  geminiPct = 55
  const recovered = await reader.read({ force: true, provider: 'gemini' })
  assert.equal(recovered.gemini.ok, true)
  assert.equal(recovered.gemini.buckets[0].remainingPercent, 55)

  // Concurrent deduplication
  let release
  const gate = new Promise(resolve => { release = resolve })
  let concGemini = 0
  let concCodex = 0
  const concReader = createQuotaReader({
    async readGemini() { concGemini += 1; await gate; return { provider: 'gemini', ok: true, buckets: [] } },
    async readCodex() { concCodex += 1; return { provider: 'codex', ok: true, buckets: [] } },
  })
  const p1 = concReader.read()
  const p2 = concReader.read()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(concGemini, 1)
  assert.equal(concCodex, 1)
  release()
  await Promise.all([p1, p2])
}

// 5b. A cold single-provider read must not invoke or wait for the other provider
{
  let coldCodexCalls = 0
  const coldReader = createQuotaReader({
    readGemini: async () => ({ provider: 'gemini', ok: true, buckets: [{ id: 'g', window: '5h', remainingPercent: 66 }] }),
    async readCodex() { coldCodexCalls += 1; return { provider: 'codex', ok: true, buckets: [] } },
  })
  const cold = await coldReader.read({ provider: 'gemini', force: true })
  assert.equal(coldCodexCalls, 0)
  assert.equal(cold.gemini.buckets[0].remainingPercent, 66)
  assert.equal(cold.codex, null)
}

// 6. HTTP route /api/gemini-autorouter/quota integration via mocked index.js
{
  let geminiReads = 0
  let codexReads = 0
  const store = {
    get: () => ({ enabled: true, executor: 'gemini', primaryExecutor: 'gemini', model: 'gemini-4-neon', effort: 'high', providers: { gemini: { enabled: true, model: 'gemini-4-neon', effort: 'high' }, codex: { enabled: true, model: 'gpt-6-luna', effort: 'medium' } } }),
    isEnabled: () => true,
    async update(_cwd, patch) { return patch },
    async close() {},
  }
  globalThis.__geminiQuotaRouteDeps = {
    existsSync: () => true,
    defineTool: definition => definition,
    createCatalogReader,
    isExecutableAvailable,
    jsonSafe: value => JSON.parse(JSON.stringify(value)),
    listCodexModels: async () => [],
    listGeminiModels: async () => [],
    resolveAgyBinary: () => '/mock/agy',
    resolveCodexBinary: () => '/mock/codex',
    redact,
    runCaptured: async () => ({ ok: true, stdout: '', stderr: '' }),
    runAntigravity: async () => ({ ok: true }),
    runCodex: async () => ({ ok: true }),
    classifyFailure,
    publicRunRecord,
    openWorkspaceStore: async () => store,
    createQuotaReader,
    readGeminiQuota: async () => {
      geminiReads += 1
      return { provider: 'gemini', ok: true, fetchedAt: new Date(FIXED_NOW).toISOString(), buckets: [{ id: 'g-5h', window: '5h', remainingPercent: 64, usedPercent: 36, resetAt: '2026-12-07T07:33:03.000Z' }] }
    },
    readCodexQuota: async () => {
      codexReads += 1
      throw new Error('codex offline')
    },
  }
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
    .replace(/import \{ existsSync \} from 'node:fs'/, 'const { existsSync } = globalThis.__geminiQuotaRouteDeps')
    .replace(/import \{ defineTool \} from '@deepseek-ai\/dsh-tools'/, 'const { defineTool } = globalThis.__geminiQuotaRouteDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/engine\.js'/, `const {
      createCatalogReader, isExecutableAvailable, jsonSafe, listCodexModels, listGeminiModels, resolveAgyBinary, resolveCodexBinary,
      redact, runCaptured, runAntigravity, runCodex,
    } = globalThis.__geminiQuotaRouteDeps`)
    .replace("import { openWorkspaceStore } from './workspace-store.js'", 'const { openWorkspaceStore } = globalThis.__geminiQuotaRouteDeps')
    .replace("import { classifyFailure, publicRunRecord } from './diagnostics.js'", 'const { classifyFailure, publicRunRecord } = globalThis.__geminiQuotaRouteDeps')
    .replace(/import \{[\s\S]*?\} from '\.\/quota\.js'/, 'const { createQuotaReader, readCodexQuota, readGeminiQuota } = globalThis.__geminiQuotaRouteDeps')
  const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)

  const routes = []
  let cleanup
  const agent = { id: 'quota-agent', session: { header: { cwd: '/quota-ws' } }, ctx: { get: () => undefined } }
  const ctx = {
    storageDomain: {},
    workingDirectory: { async ensure() { return '/quota-ws' } },
    agents: { list: () => [agent], get: id => id === agent.id ? agent : undefined },
    on: () => () => {},
    webServer: { register(route) { routes.push(route); return () => {} } },
    tools: { register() { return () => {} } },
    effect(fn) { cleanup = fn() },
  }
  try {
    plugin.apply(ctx, {})
    const quotaRoute = routes.find(route => route.path === '/api/gemini-autorouter/quota')
    const statusRoute = routes.find(route => route.path === '/api/gemini-autorouter/status')
    assert.ok(quotaRoute)

    const invoke = async (route, request) => {
      const res = { status: 0, body: '', writeHead(code) { this.status = code }, end(body) { this.body = body } }
      await route.handler(request, res)
      return { status: res.status, value: JSON.parse(res.body) }
    }
    const baseReq = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:50444', 'sec-fetch-site': 'same-origin' } }

    // Before first quota read, /status does NOT trigger CLI quota calls
    const statusBefore = await invoke(statusRoute, { ...baseReq, method: 'GET', url: '/?sessionId=quota-agent' })
    assert.equal(statusBefore.status, 200)
    assert.equal(statusBefore.value.quota, null)
    assert.equal(geminiReads, 0)
    assert.equal(codexReads, 0)

    // GET /quota triggers both independently
    const res1 = await invoke(quotaRoute, { ...baseReq, method: 'GET', url: '/?sessionId=quota-agent' })
    assert.equal(res1.status, 200)
    assert.equal(res1.value.ok, true)
    assert.equal(res1.value.quota.gemini.ok, true)
    assert.equal(res1.value.quota.gemini.buckets[0].remainingPercent, 64)
    assert.equal(res1.value.quota.codex.ok, false)
    assert.match(res1.value.quota.codex.error, /codex offline/)
    assert.equal(geminiReads, 1)
    assert.equal(codexReads, 1)

    // Subsequent /status includes cached quota without re-reading
    const statusAfter = await invoke(statusRoute, { ...baseReq, method: 'GET', url: '/?sessionId=quota-agent' })
    assert.equal(statusAfter.value.quota.gemini.buckets[0].remainingPercent, 64)
    assert.equal(geminiReads, 1)

    // refresh=1&provider=gemini only refreshes gemini
    const res2 = await invoke(quotaRoute, { ...baseReq, method: 'GET', url: '/?sessionId=quota-agent&refresh=1&provider=gemini' })
    assert.equal(res2.status, 200)
    assert.equal(geminiReads, 2)
    assert.equal(codexReads, 1)

    // Invalid provider / method / untrusted rejected
    const badProvider = await invoke(quotaRoute, { ...baseReq, method: 'GET', url: '/?sessionId=quota-agent&provider=other' })
    assert.equal(badProvider.status, 400)
    const badMethod = await invoke(quotaRoute, { ...baseReq, method: 'POST', url: '/?sessionId=quota-agent' })
    assert.equal(badMethod.status, 405)
    const untrusted = await invoke(quotaRoute, { socket: { remoteAddress: '10.0.0.1' }, headers: {}, method: 'GET', url: '/?sessionId=quota-agent' })
    assert.equal(untrusted.status, 403)
  } finally {
    await cleanup?.()
  }
}

console.log(JSON.stringify({
  ok: true,
  geminiParser: 'passed',
  codexParser: 'passed',
  codexRpcProtocol: 'passed',
  redactionAndErrors: 'passed',
  quotaReaderCacheAndIsolation: 'passed',
  coldSingleProviderIsolation: 'passed',
  quotaHttpRoute: 'passed',
}, null, 2))
