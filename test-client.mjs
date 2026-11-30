import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import React from 'react'

let factory
const context = {
  window: {
    __ModuleLoader__: {
      load(definition) { factory = definition.factory },
    },
  },
  console,
}
vm.createContext(context)
vm.runInContext(readFileSync(new URL('./client.js', import.meta.url), 'utf8'), context)
assert.equal(typeof factory, 'function')
const client = factory(name => {
  if (name === 'react') return React
  if (name === 'react-dom') return { createPortal: children => children }
  throw new Error(`Unexpected require: ${name}`)
})
const merge = client.__testMergeStatusPatch
const computePos = client.__testComputePopoverPosition
assert.equal(typeof merge, 'function')
assert.equal(typeof computePos, 'function')

// 1. Verify slot registration targets conversation.input.left (and NOT conversation.composer.dock)
const injectedSlots = []
const registeredSlots = []
client.apply({
  get(service) {
    if (service === 'locale') return null
    if (service === 'slots') {
      return {
        inject(name, cb) {
          injectedSlots.push(name)
          cb()
        },
        register(meta, render) {
          registeredSlots.push({ meta, render })
        },
      }
    }
    return null
  },
})
assert.deepEqual(injectedSlots, ['conversation.input.left'])
assert.equal(registeredSlots.length, 1)
assert.equal(registeredSlots[0].meta.name, 'conversation.input.left')
assert.equal(registeredSlots[0].meta.id, 'gemini-autorouter-switch')
assert.ok(!injectedSlots.includes('conversation.composer.dock'))

// 2. Verify status patch merge & immutability
const current = {
  enabled: true,
  primaryExecutor: 'gemini',
  providers: {
    gemini: { enabled: true, model: 'gemini-4-neon', effort: 'high' },
    codex: { enabled: true, model: 'gpt-6-luna', effort: 'medium' },
  },
}
const afterCodexClick = merge(current, { providers: { codex: { enabled: false } } })
assert.deepEqual(JSON.parse(JSON.stringify(afterCodexClick.providers.gemini)), current.providers.gemini)
assert.deepEqual(JSON.parse(JSON.stringify(afterCodexClick.providers.codex)), { enabled: false, model: 'gpt-6-luna', effort: 'medium' })
assert.equal(afterCodexClick.primaryExecutor, 'gemini')
assert.equal(current.providers.codex.enabled, true, '不得修改旧状态对象')

const afterModelChange = merge(current, { providers: { gemini: { model: 'gemini-4-carbon', effort: 'low' } } })
assert.equal(afterModelChange.providers.gemini.model, 'gemini-4-carbon')
assert.equal(afterModelChange.providers.gemini.enabled, true)
assert.deepEqual(JSON.parse(JSON.stringify(afterModelChange.providers.codex)), current.providers.codex)

// 3. Verify popover positioning: above trigger & clamped inside viewport
const posNormal = computePos({ left: 40, top: 700, bottom: 724 }, { width: 1200, height: 800 }, { width: 540 })
assert.equal(posNormal.placement, 'top')
assert.equal(posNormal.left, 40)
assert.equal(posNormal.bottom, 108)
assert.equal(posNormal.width, 540)
assert.ok(posNormal.maxHeight > 0 && posNormal.maxHeight <= 520)

const posRightOverflow = computePos({ left: 900, top: 700, bottom: 724 }, { width: 1000, height: 800 }, { width: 540 })
assert.equal(posRightOverflow.left, 1000 - 540 - 12)
assert.ok(posRightOverflow.left + posRightOverflow.width <= 1000 - 12)

const posNarrowViewport = computePos({ left: 20, top: 600, bottom: 624 }, { width: 360, height: 700 }, { width: 540 })
assert.equal(posNarrowViewport.left, 12)
assert.equal(posNarrowViewport.width, 336)

const posNearTop = computePos({ left: 40, top: 40, bottom: 64 }, { width: 1000, height: 700 }, { width: 540 })
assert.equal(posNearTop.placement, 'bottom')
assert.equal(posNearTop.top, 72)

console.log(JSON.stringify({
  ok: true,
  slotTarget: 'conversation.input.left',
  partialProviderMerge: 'passed',
  immutability: 'passed',
  popoverPositioning: 'passed',
}, null, 2))
