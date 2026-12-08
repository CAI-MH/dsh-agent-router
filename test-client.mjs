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
const formatQuotaReset = client.__testFormatQuotaReset
const formatQuotaWindow = client.__testFormatQuotaWindow
assert.equal(typeof merge, 'function')
assert.equal(typeof computePos, 'function')
assert.equal(typeof formatQuotaReset, 'function')
assert.equal(typeof formatQuotaWindow, 'function')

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

const afterSubagentToggle = merge(current, { subagentEnabled: true })
assert.equal(afterSubagentToggle.subagentEnabled, true)
assert.equal(afterSubagentToggle.enabled, true)
assert.equal(current.subagentEnabled, undefined, '不得修改旧状态对象')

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

// 4. Verify quota formatting helpers
const tMockMessages = {
  quotaReset: 'Resets',
  quotaResetSoon: 'Resetting soon',
  quotaResetExpired: 'Reset time passed; refresh',
  quotaResetPrefix: 'Resets', quotaResetIn: ' in ', quotaResetAfter: '',
  quotaMinutes: 'min', quotaHours: 'h', quotaDays: 'd', quotaUnitSeparator: '', quotaDurationSeparator: ' ',
  quotaWindow5h: '5h',
  quotaWindowWeekly: 'Weekly',
  quotaWindow24h: '24h',
}
const tMock = key => Object.prototype.hasOwnProperty.call(tMockMessages, key) ? tMockMessages[key] : key
assert.equal(formatQuotaWindow('5h', tMock), '5h')
assert.equal(formatQuotaWindow('weekly', tMock), 'Weekly')
assert.equal(formatQuotaWindow('24h', tMock), '24h')
assert.equal(formatQuotaWindow('12h', tMock), '12h')
const baseNow = Date.parse('2026-12-07T06:34:00.000Z')
assert.equal(formatQuotaReset('1970-01-01T00:00:00Z', tMock, baseNow), '')
assert.equal(formatQuotaReset(null, tMock, baseNow), '')
assert.match(formatQuotaReset('2026-12-07T07:32:00.000Z', tMock, baseNow), /^Resets in 58min · /)
assert.match(formatQuotaReset('2026-12-07T09:04:00.000Z', tMock, baseNow), /^Resets in 2h 30min · /)
assert.match(formatQuotaReset('2026-12-14T02:34:00.000Z', tMock, baseNow), /^Resets in 6d 20h · /)
assert.match(formatQuotaReset('2026-12-07T06:34:30.000Z', tMock, baseNow), /^Resetting soon · /)
assert.match(formatQuotaReset('2026-12-07T06:30:00.000Z', tMock, baseNow), /^Reset time passed; refresh · /)

console.log(JSON.stringify({
  ok: true,
  slotTarget: 'conversation.input.left',
  partialProviderMerge: 'passed',
  immutability: 'passed',
  popoverPositioning: 'passed',
  quotaFormatting: 'passed',
}, null, 2))
