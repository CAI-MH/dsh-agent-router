import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'

const models = {
  geminiModels: [
    { id: 'gemini-4-neon', name: 'Gemini 4 Neon', defaultEffort: 'high', efforts: ['low', 'high'] },
    { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', defaultEffort: 'medium', efforts: ['low', 'medium'] },
  ],
  codexModels: [
    { id: 'gpt-6-luna', name: 'GPT-6-Luna', defaultEffort: 'medium', efforts: ['low', 'medium', 'high'] },
    { id: 'gpt-6-sol', name: 'GPT-6-Sol', defaultEffort: 'medium', efforts: ['low', 'medium', 'high'] },
  ],
}
let state = {
  ok: true,
  enabled: true,
  subagentEnabled: false,
  autoRoute: true,
  executor: 'gemini',
  primaryExecutor: 'gemini',
  model: 'gemini-4-neon',
  effort: 'high',
  enabledExecutors: ['gemini', 'codex'],
  providers: {
    gemini: { enabled: true, model: 'gemini-4-neon', effort: 'high' },
    codex: { enabled: true, model: 'gpt-6-luna', effort: 'medium' },
  },
  workspace: '/test-workspace',
  persisted: true,
  storageError: null,
  promptRegistered: true,
  geminiAvailable: true,
  codexAvailable: true,
  ...models,
}

function merge(current, patch) {
  const next = { ...current, ...patch }
  if (patch.providers) {
    next.providers = { ...current.providers }
    for (const [provider, update] of Object.entries(patch.providers)) {
      next.providers[provider] = { ...current.providers[provider], ...update }
    }
  }
  if (patch.primaryExecutor) {
    next.executor = patch.primaryExecutor
    next.model = next.providers[patch.primaryExecutor].model
    next.effort = next.providers[patch.primaryExecutor].effort
  }
  next.enabledExecutors = ['gemini', 'codex'].filter(provider => next.providers[provider].enabled)
  if (next.enabledExecutors.length === 0) next.enabled = false
  return next
}

const docListeners = new Map()
const winListeners = new Map()
const mockBody = { tagName: 'BODY' }
const addListener = (map, type, fn) => {
  if (!map.has(type)) map.set(type, new Set())
  map.get(type).add(fn)
}
const removeListener = (map, type, fn) => {
  map.get(type)?.delete(fn)
}
const dispatch = (map, type, event) => {
  for (const fn of [...(map.get(type) || [])]) fn(event)
}

const focusCalls = []
let quotaRequests = []
let preferenceRequests = []
let failNextPreference = false
let failNextStatus = false
let quotaPayload = {
  gemini: {
    provider: 'gemini',
    ok: true,
    fetchedAt: '2026-12-07T06:34:05.000Z',
    groupName: 'Gemini Models',
    buckets: [
      { id: 'gemini-5h', window: '5h', label: 'Five Hour Limit Remaining', remainingPercent: 64, usedPercent: 36, resetAt: '2026-12-07T07:33:03.000Z' },
      { id: 'gemini-weekly', window: 'weekly', label: 'Weekly Limit Remaining', remainingPercent: 90, usedPercent: 10, resetAt: '2026-12-14T02:33:03.000Z' },
    ],
    error: null,
  },
  codex: {
    provider: 'codex',
    ok: true,
    fetchedAt: '2026-12-07T06:34:05.000Z',
    planType: 'prolite',
    ordinaryUsageAllowed: true,
    unlimited: false,
    buckets: [
      { id: 'codex-primary-weekly', window: 'weekly', label: 'weekly', remainingPercent: 94, usedPercent: 6, resetAt: '2026-12-10T12:05:22.000Z' },
    ],
    error: null,
  },
}

let factory
const context = {
  window: {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (type, fn) => addListener(winListeners, type, fn),
    removeEventListener: (type, fn) => removeListener(winListeners, type, fn),
    __ModuleLoader__: { load(definition) { factory = definition.factory } },
  },
  document: {
    body: mockBody,
    addEventListener: (type, fn) => addListener(docListeners, type, fn),
    removeEventListener: (type, fn) => removeListener(docListeners, type, fn),
  },
  console,
  setInterval,
  clearInterval,
  fetch: async (path, init) => {
    if (String(path).includes('/preferences') && failNextPreference) {
      failNextPreference = false
      if (init?.body) preferenceRequests.push(JSON.parse(init.body))
      return { ok: false, json: async () => ({ ok: false, error: 'save offline' }) }
    }
    if (String(path).includes('/status') && failNextStatus) {
      failNextStatus = false
      return { ok: false, json: async () => ({ ok: false, error: 'status offline' }) }
    }
    let payload = state
    if (String(path).includes('/quota')) {
      quotaRequests.push(String(path))
      payload = { ok: true, workspace: '/test-workspace', quota: quotaPayload }
    } else if (String(path).includes('/runs')) {
      payload = { ok: true, runs: [{ id: 'run-1', workspace: '/test-workspace', executor: 'gemini', model: 'gemini-4-neon', effort: 'high', startedAt: new Date().toISOString(), ok: false, status: 'FAILED', category: 'ELIGIBILITY_NETWORK', durationSeconds: 1, conversationId: null, promptPreview: '测试', errorCode: 'AGY_FAILED', errorMessage: 'Eligibility check failed', stderr: 'loadCodeAssist: EOF' }] }
    } else if (String(path).includes('/diagnostics')) {
      payload = { ok: true, healthy: false, issues: [{ code: 'ELIGIBILITY_NETWORK', message: 'Eligibility check failed', advice: '检查网络与代理', endpoint: 'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist' }] }
    } else if (init?.body) {
      const parsed = JSON.parse(init.body)
      if (String(path).includes('/preferences')) preferenceRequests.push(parsed)
      state = merge(state, parsed)
    }
    return { ok: true, json: async () => JSON.parse(JSON.stringify(payload)) }
  },
}
vm.createContext(context)
vm.runInContext(readFileSync(new URL('./client.js', import.meta.url), 'utf8'), context)
const portalCalls = []
const client = factory(name => {
  if (name === 'react') return React
  if (name === 'react-dom') {
    return {
      createPortal(children, container) {
        portalCalls.push(container)
        return children
      },
    }
  }
  throw new Error(`Unexpected require: ${name}`)
})
const Panel = client.__testRouterPanel
assert.equal(typeof Panel, 'function')

let root
const flush = async () => {
  for (let index = 0; index < 3; index++) {
    await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
  }
}
const find = testId => root.root.findAll(node => node.props?.['data-testid'] === testId).at(0)
const assertCards = () => {
  assert.ok(find('gemini-autorouter-settings-panel'))
  assert.ok(find('gemini-autorouter-gemini'))
  assert.ok(find('gemini-autorouter-codex'))
  assert.equal(find('gemini-autorouter-records-panel'), undefined, '设置与记录浮层应互斥')
  assert.ok(root.toJSON())
}

try {
  const insideNode = { inside: true }
  const triggerRect = { left: 120, top: 710, bottom: 734, right: 190, width: 70, height: 24 }
  const createNodeMock = element => {
    const testId = element.props?.['data-testid']
    if (testId === 'gemini-autorouter-settings-panel' || testId === 'gemini-autorouter-records-panel') {
      return { contains: node => node === insideNode, focus: options => focusCalls.push({ id: testId, options }) }
    }
    if (testId === 'gemini-autorouter-toolbar') {
      return { contains: () => false, getBoundingClientRect: () => triggerRect }
    }
    if (testId === 'gemini-autorouter-details' || testId === 'gemini-autorouter-records') {
      return { getBoundingClientRect: () => triggerRect, focus: options => focusCalls.push({ id: testId, options }) }
    }
    return null
  }
  await act(async () => {
    root = TestRenderer.create(React.createElement(Panel, {
      sessionId: 'test-session', localeService: null, translate: key => key,
    }), { createNodeMock })
  })
  await flush()

  // Initially no popover is open, compact toolbar is present
  assert.ok(find('gemini-autorouter-toolbar'))
  assert.equal(find('gemini-autorouter-settings-panel'), undefined)
  assert.equal(find('gemini-autorouter-records-panel'), undefined)

  // Open settings popover -> portaled to document.body, role=dialog, positioned above trigger
  await act(async () => { find('gemini-autorouter-details').props.onClick() })
  await flush()
  assertCards()
  assert.ok(quotaRequests.some(url => url.includes('/api/gemini-autorouter/quota?sessionId=test-session')), '打开设置面板时应加载账户额度')
  assert.ok(find('gemini-autorouter-gemini-quota'))
  assert.ok(find('gemini-autorouter-gemini-quota-bucket-5h'))
  assert.ok(find('gemini-autorouter-gemini-quota-bucket-weekly'))
  assert.ok(find('gemini-autorouter-codex-quota'))
  assert.equal(find('gemini-autorouter-gemini-quota').props['aria-live'], 'polite')
  assert.match(find('gemini-autorouter-gemini-quota-refresh').props['aria-label'], /quotaRefresh.*gemini.*quotaTitle/)
  assert.ok(find('gemini-autorouter-codex-quota-bucket-weekly'))

  // Partial failure: Gemini fails while Codex remains healthy; per-card & global refresh
  quotaPayload = {
    ...quotaPayload,
    gemini: { provider: 'gemini', ok: false, fetchedAt: '2026-12-07T06:35:00.000Z', buckets: [], error: 'agy auth expired' },
  }
  await act(async () => { find('gemini-autorouter-gemini-quota-refresh').props.onClick() })
  await flush()
  assert.ok(quotaRequests.at(-1).includes('refresh=1&provider=gemini'))
  assert.ok(find('gemini-autorouter-gemini-quota-error'), 'Gemini 失败应展示错误态')
  assert.equal(find('gemini-autorouter-gemini-quota-error').props.role, 'alert')
  assert.equal(find('gemini-autorouter-gemini-quota-bucket-5h'), undefined, '失败时不得展示编造额度')
  assert.ok(find('gemini-autorouter-codex-quota-bucket-weekly'), 'Gemini 失败不得影响 Codex 卡片额度展示')

  // Global quota refresh recovers Gemini
  quotaPayload = {
    ...quotaPayload,
    gemini: {
      provider: 'gemini',
      ok: true,
      fetchedAt: '2026-12-07T06:36:00.000Z',
      buckets: [{ id: 'gemini-5h', window: '5h', label: '5h', remainingPercent: 72, usedPercent: 28, resetAt: '2026-12-07T07:33:03.000Z' }],
      error: null,
    },
  }
  await act(async () => { find('gemini-autorouter-quota-refresh').props.onClick() })
  await flush()
  assert.ok(quotaRequests.at(-1).includes('refresh=1') && !quotaRequests.at(-1).includes('provider='))
  assert.equal(find('gemini-autorouter-gemini-quota-error'), undefined)
  assert.ok(find('gemini-autorouter-gemini-quota-bucket-5h'))

  const settingsPanel = find('gemini-autorouter-settings-panel')
  assert.equal(settingsPanel.props.role, 'dialog')
  const settingKeys = settingsPanel.props.children.filter(Boolean).map(child => child.key)
  assert.ok(settingKeys.indexOf('subagent') < settingKeys.indexOf('providers'), '子 Agent 开关应位于执行器卡片之前')
  assert.ok(focusCalls.some(call => call.id === 'gemini-autorouter-settings-panel'), '打开设置后应把焦点移入浮层')
  assert.equal(settingsPanel.props.style.left, '120px')
  assert.equal(settingsPanel.props.style.bottom, '98px')
  assert.ok(portalCalls.includes(mockBody), '浮层应通过 createPortal 渲染到 document.body')

  // Inside-popover click must NOT close the popover
  await act(async () => { dispatch(docListeners, 'mousedown', { target: insideNode }) })
  assertCards()

  // Window resize repositions popover inside new viewport
  context.window.innerWidth = 500
  await act(async () => { dispatch(winListeners, 'resize', {}) })
  assert.equal(find('gemini-autorouter-settings-panel').props.style.left, '12px')
  assert.equal(find('gemini-autorouter-settings-panel').props.style.width, '476px')
  context.window.innerWidth = 1280

  await act(async () => { find('gemini-autorouter-codex-enabled').props.onClick() })
  await flush()
  assert.equal(state.providers.codex.enabled, false)
  assertCards()

  await act(async () => { find('gemini-autorouter-codex-enabled').props.onClick() })
  await flush()
  assert.equal(state.providers.codex.enabled, true)
  assertCards()

  await act(async () => { find('gemini-autorouter-codex-model').props.onChange({ target: { value: 'gpt-6-sol' } }) })
  await flush()
  assert.equal(state.providers.codex.model, 'gpt-6-sol')
  assertCards()

  await act(async () => { find('gemini-autorouter-codex-effort').props.onChange({ target: { value: 'high' } }) })
  await flush()
  assert.equal(state.providers.codex.effort, 'high')
  assertCards()

  await act(async () => { find('gemini-autorouter-primary').props.onChange({ target: { value: 'codex' } }) })
  await flush()
  assert.equal(state.primaryExecutor, 'codex')
  assertCards()

  // Subagent delegation toggle in settings panel: default OFF, independent of main auto-route toggle
  assert.ok(find('gemini-autorouter-subagent-section'))
  assert.ok(find('gemini-autorouter-subagent-hint'))
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-checked'], false)
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-describedby'], 'gemini-autorouter-subagent-hint')
  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, true)
  assert.equal(state.enabled, true, '开启子 Agent 调度不应改变主 Agent 自动委派状态')
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-checked'], true)
  assert.equal(preferenceRequests.at(-1)?.subagentEnabled, true)
  assertCards()

  await act(async () => { find('gemini-autorouter-toggle').props.onClick() })
  await flush()
  assert.equal(state.enabled, false)
  assert.equal(state.subagentEnabled, true, '关闭主 Agent 自动委派不应关闭子 Agent 调度')
  assertCards()

  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, false)
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-checked'], false)
  assert.equal(preferenceRequests.at(-1)?.subagentEnabled, false)
  assertCards()

  // Save failure + refresh success: roll back optimistic state and retain an alert.
  failNextPreference = true
  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, false)
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-checked'], false)
  assert.equal(find('gemini-autorouter-save-error').props.role, 'alert')

  // Save failure + refresh failure: retain previous status and show both errors.
  failNextPreference = true
  failNextStatus = true
  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, false)
  assert.equal(find('gemini-autorouter-subagent-toggle').props['aria-checked'], false)
  assert.ok(find('gemini-autorouter-save-error'))
  assert.equal(find('gemini-autorouter-refresh-error').props.role, 'alert')

  // A later successful save clears the error and exposes explicit saved feedback.
  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, true)
  assert.equal(find('gemini-autorouter-save-error'), undefined)
  assert.equal(find('gemini-autorouter-refresh-error'), undefined)
  assert.equal(find('gemini-autorouter-subagent-save-status').props.children, 'savedNow')
  await act(async () => { find('gemini-autorouter-subagent-toggle').props.onClick() })
  await flush()
  assert.equal(state.subagentEnabled, false)

  // Switch to records popover -> mutually exclusive with settings
  await act(async () => { find('gemini-autorouter-records').props.onClick() })
  await flush()
  assert.ok(find('gemini-autorouter-records-panel'))
  assert.equal(find('gemini-autorouter-records-panel').props.role, 'dialog')
  assert.ok(focusCalls.some(call => call.id === 'gemini-autorouter-records-panel'), '打开诊断后应把焦点移入浮层')
  assert.equal(find('gemini-autorouter-settings-panel'), undefined, '打开记录浮层时应关闭设置浮层')
  assert.ok(find('gemini-autorouter-run'))

  await act(async () => { find('gemini-autorouter-diagnose').props.onClick() })
  await flush()
  assert.ok(find('gemini-autorouter-diagnostic-result'))
  const diagnosticTree = JSON.stringify(root.toJSON())
  assert.ok(diagnosticTree.includes('issuesFound'))
  assert.ok(!diagnosticTree.includes('testPassed'))

  // Escape closes popover and cleans up listeners
  await act(async () => { dispatch(docListeners, 'keydown', { key: 'Escape' }) })
  assert.equal(find('gemini-autorouter-records-panel'), undefined)
  assert.equal(focusCalls.at(-1)?.id, 'gemini-autorouter-records', '关闭后应把焦点还给原触发按钮')
  assert.equal(docListeners.get('keydown')?.size || 0, 0)
  assert.equal(docListeners.get('mousedown')?.size || 0, 0)
  assert.equal(winListeners.get('resize')?.size || 0, 0)
  assert.equal(winListeners.get('scroll')?.size || 0, 0)

  // Open settings again and verify explicit close button works
  await act(async () => { find('gemini-autorouter-details').props.onClick() })
  assertCards()
  await act(async () => { find('gemini-autorouter-close').props.onClick() })
  assert.equal(find('gemini-autorouter-settings-panel'), undefined)

  // Open settings again and verify outside click closes popover
  await act(async () => { find('gemini-autorouter-details').props.onClick() })
  assertCards()
  await act(async () => { dispatch(docListeners, 'mousedown', { target: { outside: true } }) })
  assert.equal(find('gemini-autorouter-settings-panel'), undefined)

  // Verify no-DOM environment (no document / no window listeners) does not crash
  let noDomFactory
  const noDomContext = {
    window: { __ModuleLoader__: { load(definition) { noDomFactory = definition.factory } } },
    console,
    setInterval,
    clearInterval,
    fetch: context.fetch,
  }
  vm.createContext(noDomContext)
  vm.runInContext(readFileSync(new URL('./client.js', import.meta.url), 'utf8'), noDomContext)
  const noDomClient = noDomFactory(name => {
    if (name === 'react') return React
    if (name === 'react-dom') return { createPortal: () => { throw new Error('无 DOM 时不得调用 createPortal') } }
    throw new Error(`Unexpected require: ${name}`)
  })
  let noDomRoot
  try {
    await act(async () => {
      noDomRoot = TestRenderer.create(React.createElement(noDomClient.__testRouterPanel, {
        sessionId: 'test-session', localeService: null, translate: key => key,
      }))
    })
    await flush()
    const detailsBtn = noDomRoot.root.findAll(node => node.props?.['data-testid'] === 'gemini-autorouter-details').at(0)
    await act(async () => { detailsBtn.props.onClick() })
    assert.ok(noDomRoot.root.findAll(node => node.props?.['data-testid'] === 'gemini-autorouter-settings-panel').at(0))
  } finally {
    if (noDomRoot) noDomRoot.unmount()
  }

  console.log(JSON.stringify({
    ok: true,
    providerToggle: 'passed',
    modelChange: 'passed',
    effortChange: 'passed',
    primaryChange: 'passed',
    autoRouteToggle: 'passed',
    subagentToggle: 'passed',
    saveFailureRollback: 'passed',
    portalPopover: 'passed',
    mutualExclusion: 'passed',
    dismissAndCleanup: 'passed',
    noDomSafe: 'passed',
    quotaDisplayAndRefresh: 'passed',
  }, null, 2))
} finally {
  if (root) root.unmount()
}
