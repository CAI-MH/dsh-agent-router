import assert from 'node:assert/strict'
import { createCatalogReader } from './engine.js'

let now = 1_000_000
let geminiCalls = 0
let codexCalls = 0
let geminiModels = [{ id: 'gemini-before' }]
let geminiError = null
const codexModels = [{ id: 'codex-current' }]
const read = createCatalogReader({
  now: () => now,
  listGemini() {
    geminiCalls += 1
    if (geminiError) throw geminiError
    return Promise.resolve(geminiModels)
  },
  async listCodex() {
    codexCalls += 1
    return codexModels
  },
})

const first = await read()
assert.equal(geminiCalls, 1)
assert.equal(codexCalls, 1)
assert.equal(first.geminiModels[0].id, 'gemini-before')
assert.equal(first.geminiCatalogError, null)

const cached = await read()
assert.strictEqual(cached, first, 'TTL 内必须复用同一份缓存')
assert.equal(geminiCalls, 1)
assert.equal(codexCalls, 1)

now += 60_000
geminiModels = [{ id: 'gemini-after' }]
const refreshed = await read()
assert.notStrictEqual(refreshed, first, 'TTL 到期后必须重新读取')
assert.equal(geminiCalls, 2)
assert.equal(codexCalls, 2)
assert.equal(refreshed.geminiModels[0].id, 'gemini-after')

now += 60_001
geminiError = new Error('sign in required')
const failed = await read()
assert.equal(failed.geminiModels.length, 0)
assert.match(failed.geminiCatalogError, /sign in required/)
assert.deepEqual(failed.codexModels, codexModels, '单侧失败不得影响另一侧')
assert.equal(failed.codexCatalogError, null)

now += 60_001
geminiError = null
geminiModels = [{ id: 'gemini-recovered' }]
const recovered = await read()
assert.equal(recovered.geminiModels[0].id, 'gemini-recovered', '失败缓存到期后必须允许恢复')
assert.equal(recovered.geminiCatalogError, null)
assert.equal(geminiCalls, 4)

let releaseGemini
const gate = new Promise(resolve => { releaseGemini = resolve })
let concurrentGeminiCalls = 0
let concurrentCodexCalls = 0
const concurrentRead = createCatalogReader({
  async listGemini() {
    concurrentGeminiCalls += 1
    await gate
    return []
  },
  async listCodex() {
    concurrentCodexCalls += 1
    return []
  },
})
const leftPromise = concurrentRead()
const rightPromise = concurrentRead()
await new Promise(resolve => setImmediate(resolve))
assert.equal(concurrentGeminiCalls, 1, '并发读取必须共享 in-flight 调用')
assert.equal(concurrentCodexCalls, 1)
releaseGemini()
const [left, right] = await Promise.all([leftPromise, rightPromise])
assert.strictEqual(left, right)

console.log(JSON.stringify({
  ok: true,
  ttlReuse: 'passed',
  ttlRefresh: 'passed',
  independentFailures: 'passed',
  recoveryAfterFailure: 'passed',
  concurrentDeduplication: 'passed',
}, null, 2))
