// dsh-agent-router — 按工作区选择 Gemini/Codex、模型和推理强度，DSH 调度与验收。
import { existsSync } from 'node:fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  createCatalogReader,
  isExecutableAvailable,
  jsonSafe,
  listCodexModels,
  listGeminiModels,
  resolveAgyBinary,
  resolveCodexBinary,
  redact,
  runCaptured,
  runAntigravity,
  runCodex,
} from './engine.js'
import { openWorkspaceStore } from './workspace-store.js'
import { classifyFailure, publicRunRecord } from './diagnostics.js'
import { createQuotaReader, readCodexQuota, readGeminiQuota } from './quota.js'

export const name = 'dsh-agent-router'
export const inject = ['tools', 'workingDirectory', 'storageDomain', 'agents', 'webServer']

const DEFAULT_CONFIG = {
  autoRoute: false,
  binary: '',
  codexBinary: '',
  model: 'gemini-3.8-flash',
  effort: 'low',
  codexModel: 'gpt-6-luna',
  codexEffort: 'medium',
  timeoutMs: 180000,
}
const AGY_SUFFIX = /-(low|medium|high|xhigh|max)$/

const render = (_args, value) => [
  { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
]

function enabledPromptText(selection) {
  const names = { gemini: 'Gemini / Antigravity', codex: 'Codex CLI' }
  const active = selection.enabledExecutors.map(executor => `${names[executor]}（${selection.providers[executor].model} / ${selection.providers[executor].effort || '模型默认'}）`).join('；')
  return [
    `## AI 自动路由（当前工作区已开启：${selection.enabledExecutors.length} 路）`,
    `当前工作区已开启自动路由。主执行器为 ${names[selection.primaryExecutor]}，模型 ${selection.model}，推理强度 ${selection.effort || '模型默认'}。已启用：${active}。DSH 主模型负责资料索引、事实衔接、用户授权范围内的平台操作、同步版本与版本一致性核验、结果整合与实际验收。涉及同步版本或版本一致性处理时，由 DSH 主模型直接执行，不委派外部执行器。具体写作、分析和实现交由执行器自主完成。用户明确要求不用外部执行器、指定其他工具或其他执行方式时，以用户要求为准。`,
    '适合外部执行的实际问答、分析、编码和文档任务，默认调用 agent_delegate，始终使用当前工作区保存的主执行器、模型和推理强度，不要先自行完成同一项工作。不要按任务类型、文案/数据属性或复杂度隐式更换执行器、模型或强度。仅涉及路由状态或使用方法的简单说明可直接回答。',
    '默认轻量派发：提供原始目标、必要资料路径、不可修改范围和预期交付物即可，不替执行器预设写作、分析或实现步骤，不额外规定格式清单、详细指标或未要求的中间产物。只有用户明确要求，或涉及权限安全、数学正确性、生产操作和既有兼容约束时，才补充必要硬性规则。complexity 仅是任务复杂度标注，不改变任何路由配置。当前工作区由插件自动解析，不要编造 workspace 参数。只有用户明确指定 Gemini/Codex、模型或强度时，才通过 agent_delegate 的 executor/model/effort 做本次覆盖。',
    '仅在用户明确要求双模型对照、多路独立复核或多路拆分子任务时，才使用 agent_delegate_many；不得由主模型自行以此绕过工作区主执行器。使用时可用同一 prompt 并发调用 executors 指定的执行器，默认使用所有已启用执行器；也可用 tasks 给每个执行器不同子任务。多路写文件时必须分配不重叠范围，DSH 负责检查实际差异与合并结果。',
    '返回后检查 ok/status。涉及文件或代码时，DSH 必须检查实际改动并运行适当测试，不能把外部执行器自称完成当作已经验证。失败时报告具体错误，不静默改用主模型重做，也不重复启动可能仍在运行的同一任务。保护用户已有改动与凭据。用户要求调整路由、启用多个执行器或模型时，调用 agent_router_set；关闭自动路由时设置 enabled=false。',
  ].join('\n\n')
}

function disabledPromptText() {
  return '## Gemini/Codex 多路自动路由\n当前工作区未开启 AI 自动路由，不要仅因本段提示就自动委派。用户要求开启、关闭、启用多个执行器、选择 Gemini/Codex、模型或推理强度时使用 agent_router_set；查询状态使用 gemini_router_status。用户明确要求手动调用时，仍可使用 agent_delegate 或 agent_delegate_many。'
}

function isSubagent(agent) {
  return agent?.session?.header?.origin === 'subagent'
}

function subagentEnabledPromptText(selection) {
  const names = { gemini: 'Gemini / Antigravity', codex: 'Codex CLI' }
  const active = selection.enabledExecutors.map(executor => `${names[executor]}（${selection.providers[executor].model} / ${selection.providers[executor].effort || '模型默认'}）`).join('；')
  return [
    `## AI 外部执行器调度（子 Agent 已开启：${selection.enabledExecutors.length} 路）`,
    `当前工作区已开启「允许子 Agent 调度」。主执行器为 ${names[selection.primaryExecutor]}，模型 ${selection.model}，推理强度 ${selection.effort || '模型默认'}。${active ? `已启用：${active}。` : ''}`,
    '当主 Agent 分配的任务需要外部执行器协助时，可调用 agent_delegate（默认使用当前工作区保存的主执行器、模型和推理强度）、gemini_delegate、codex_delegate 或 agent_delegate_many，也可调用只读的 gemini_router_status 查看状态。子 Agent 只继承主 Agent 保存的配置，不可通过参数覆盖模型或推理强度。',
    '子 Agent 仅拥有委派与只读状态查询权限，不可修改工作区路由配置，也不可执行诊断测试或修复。外部执行器返回后需检查 ok/status；涉及文件或代码改动时，不能把外部执行器自称完成当作已经验证，需核验实际结果并如实向主 Agent 汇报。',
  ].join('\n\n')
}

function subagentDisabledPromptText() {
  return '## AI 外部执行器调度（子 Agent 未开启）\n当前工作区未开启「允许子 Agent 调度」。子 Agent 当前不可调用外部执行器委派工具，也不可修改工作区路由配置或执行诊断测试/修复；仅可使用只读的 gemini_router_status 查询状态。请在自身可用工具范围内完成主 Agent 分配的任务；如确需外部执行器，请在返回结果中向主 Agent 说明，由主 Agent 或用户在工作区路由面板中开启该开关。'
}

function validTimeout(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1000 && value <= 600000
}

export function apply(ctx, config) {
  const cfg = { ...DEFAULT_CONFIG, ...(config ?? {}) }
  cfg.model = cfg.model.replace(AGY_SUFFIX, '')

  ctx.effect(() => {
    const disposers = []
    const agentSetups = new Map()
    const agentCleanups = new Map()
    const agentCwds = new Map()
    const disposedAgents = new Set()
    let store
    let storageError
    const readCatalogs = createCatalogReader({
      listGemini: () => listGeminiModels(cfg.binary),
      listCodex: () => listCodexModels(cfg.codexBinary),
    })
    const quotaReader = createQuotaReader({
      readGemini: () => readGeminiQuota({ binary: cfg.binary }),
      readCodex: () => readCodexQuota({ binary: cfg.codexBinary }),
    })

    const storeReady = (async () => {
      try {
        store = await openWorkspaceStore(ctx.storageDomain)
      } catch (error) {
        storageError = String(error?.message ?? error)
        console.error('[dsh-agent-router] 工作区设置存储打开失败:', error)
      }
    })()

    const defaultSelection = executor => executor === 'codex'
      ? {
          executor,
          model: cfg.codexModel,
          effort: cfg.codexEffort,
        }
      : {
          executor,
          model: cfg.model,
          effort: cfg.effort,
        }

    const routingFor = cwd => {
      const record = store?.get(cwd)
      let primaryExecutor = record?.primaryExecutor ?? record?.executor ?? 'gemini'
      const providers = {}
      for (const executor of ['gemini', 'codex']) {
        const fallback = defaultSelection(executor)
        const saved = record?.providers?.[executor]
        const legacy = record?.executor === executor ? { model: record.model, effort: record.effort } : {}
        providers[executor] = {
          enabled: saved?.enabled ?? (record?.providers ? false : primaryExecutor === executor),
          model: saved?.model ?? legacy.model ?? fallback.model,
          effort: saved?.effort ?? legacy.effort ?? fallback.effort,
        }
      }
      if (!providers[primaryExecutor].enabled) {
        primaryExecutor = ['gemini', 'codex'].find(executor => providers[executor].enabled) ?? primaryExecutor
      }
      const enabledExecutors = ['gemini', 'codex'].filter(executor => providers[executor].enabled)
      const enabled = (store?.isEnabled(cwd, cfg.autoRoute === true) ?? cfg.autoRoute === true) && enabledExecutors.length > 0
      const subagentEnabled = store?.isSubagentEnabled?.(cwd, false) ?? store?.get?.(cwd)?.subagentEnabled ?? false
      return {
        enabled,
        subagentEnabled,
        executor: primaryExecutor,
        primaryExecutor,
        model: providers[primaryExecutor].model,
        effort: providers[primaryExecutor].effort ?? '',
        providers,
        enabledExecutors,
      }
    }

    const resolveActivationCwd = activationCtx => {
      const agent = activationCtx?.agent
      return agent?.session?.header?.cwd ?? activationCtx?.cwd ?? (agent ? agentCwds.get(agent.id) : undefined)
    }

    const delegateWhen = activationCtx => {
      if (!isSubagent(activationCtx?.agent)) return true
      const cwd = resolveActivationCwd(activationCtx)
      return Boolean(cwd && routingFor(cwd).subagentEnabled)
    }

    const mainAgentOnlyWhen = activationCtx => !isSubagent(activationCtx?.agent)

    const selectionFor = (cwd, overrides = {}) => {
      const base = routingFor(cwd)
      const executor = overrides.executor ?? base.primaryExecutor
      const saved = base.providers[executor]
      const model = overrides.model ?? saved.model
      const modelOverridden = overrides.model !== undefined && overrides.model !== saved.model
      return {
        ...base,
        executor,
        model,
        effort: overrides.effort ?? (modelOverridden ? '' : saved.effort ?? ''),
      }
    }

    const registerAgent = agent => {
      const id = agent.id
      if (agentSetups.has(id)) return agentSetups.get(id)
      const setup = (async () => {
        await storeReady
        if (disposedAgents.has(id)) return
        const initialCwd = await ctx.workingDirectory.ensure(agent)
        if (disposedAgents.has(id)) return
        agentCwds.set(id, initialCwd)
        const systemPrompt = agent.ctx?.get?.('systemPrompt')
        if (systemPrompt === undefined || disposedAgents.has(id)) return
        const dispose = systemPrompt.section({
          name: 'gemini-autorouter',
          order: 865,
          text: () => {
            const cwd = agent.session?.header?.cwd ?? initialCwd
            const selection = selectionFor(cwd)
            if (isSubagent(agent)) {
              return selection.subagentEnabled ? subagentEnabledPromptText(selection) : subagentDisabledPromptText()
            }
            return selection.enabled ? enabledPromptText(selection) : disabledPromptText()
          },
        })
        agentCleanups.set(id, dispose)
      })().catch(error => {
        agentSetups.delete(id)
        console.error(`[dsh-agent-router] Agent ${id} 路由提示词注册失败:`, error)
      })
      agentSetups.set(id, setup)
      return setup
    }

    disposers.push(ctx.on('agent/created', async ({ agent }) => {
      disposedAgents.delete(agent.id)
      await registerAgent(agent)
    }))
    disposers.push(ctx.on('agent/disposed', ({ agent }) => {
      disposedAgents.add(agent.id)
      agentCleanups.get(agent.id)?.()
      agentCleanups.delete(agent.id)
      agentSetups.delete(agent.id)
      agentCwds.delete(agent.id)
    }))
    for (const agent of ctx.agents.list()) void registerAgent(agent)

    const statusForAgent = async agent => {
      const cwd = await ctx.workingDirectory.ensure(agent)
      await storeReady
      await registerAgent(agent)
      const selection = selectionFor(cwd)
      const catalogs = await readCatalogs()
      const agyBinary = resolveAgyBinary(cfg.binary)
      const codexBinary = resolveCodexBinary(cfg.codexBinary)
      const geminiAvailable = isExecutableAvailable(agyBinary)
      const codexAvailable = isExecutableAvailable(codexBinary)
      const currentBinary = selection.executor === 'codex' ? codexBinary : agyBinary
      return jsonSafe({
        ok: store !== undefined,
        ...selection,
        autoRoute: selection.enabled,
        defaultAutoRoute: cfg.autoRoute === true,
        workspace: cwd,
        persisted: store !== undefined,
        storageError: storageError ?? null,
        promptRegistered: agentCleanups.has(agent.id),
        binary: currentBinary,
        binaryExists: selection.executor === 'codex' ? codexAvailable : geminiAvailable,
        geminiAvailable,
        codexAvailable,
        agyBinary,
        codexBinary,
        timeoutMs: cfg.timeoutMs,
        sandbox: true,
        ...catalogs,
        quota: quotaReader.getCached(),
      })
    }

    const quotaForAgent = async (agent, { force = false, provider } = {}) => {
      const cwd = await ctx.workingDirectory.ensure(agent)
      const quota = await quotaReader.read({ force, provider })
      return jsonSafe({
        ok: true,
        workspace: cwd,
        quota,
      })
    }

    const setPreferencesForAgent = async (agent, patch) => {
      if (isSubagent(agent)) throw new Error('子 Agent 不允许修改 AI 路由配置。')
      const cwd = await ctx.workingDirectory.ensure(agent)
      await storeReady
      if (store === undefined) throw new Error(`工作区设置存储不可用：${storageError ?? '未知错误'}`)
      const before = routingFor(cwd)
      const providers = Object.fromEntries(['gemini', 'codex'].map(executor => [executor, { ...before.providers[executor] }]))
      const allowedProviders = ['gemini', 'codex']
      for (const key of ['executor', 'primaryExecutor', 'provider']) {
        if (patch[key] !== undefined && !allowedProviders.includes(patch[key])) throw new Error(`${key} 只能是 gemini 或 codex。`)
      }
      if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') throw new Error('enabled 必须是 boolean。')
      if (patch.subagentEnabled !== undefined && typeof patch.subagentEnabled !== 'boolean') throw new Error('subagentEnabled 必须是 boolean。')
      for (const key of ['geminiEnabled', 'codexEnabled']) {
        if (patch[key] !== undefined && typeof patch[key] !== 'boolean') throw new Error(`${key} 必须是 boolean。`)
      }
      for (const key of ['model', 'effort']) {
        if (patch[key] !== undefined && typeof patch[key] !== 'string') throw new Error(`${key} 提供时必须是字符串。`)
      }
      if (patch.model !== undefined && !patch.model.trim()) throw new Error('model 提供时必须是非空字符串。')

      for (const executor of allowedProviders) {
        const key = `${executor}Enabled`
        if (patch[key] !== undefined) providers[executor].enabled = patch[key]
      }
      if (patch.providers !== undefined) {
        if (typeof patch.providers !== 'object' || patch.providers === null || Array.isArray(patch.providers)) throw new Error('providers 必须是对象。')
        for (const executor of allowedProviders) {
          const update = patch.providers[executor]
          if (update === undefined) continue
          if (typeof update !== 'object' || update === null || Array.isArray(update)) throw new Error(`providers.${executor} 必须是对象。`)
          if (update.enabled !== undefined && typeof update.enabled !== 'boolean') throw new Error(`providers.${executor}.enabled 必须是 boolean。`)
          if (update.model !== undefined && (typeof update.model !== 'string' || !update.model.trim())) throw new Error(`providers.${executor}.model 必须是非空字符串。`)
          if (update.effort !== undefined && typeof update.effort !== 'string') throw new Error(`providers.${executor}.effort 必须是字符串。`)
          const modelChanged = update.model !== undefined && update.model.trim() !== providers[executor].model
          providers[executor] = {
            ...providers[executor],
            ...update.enabled === undefined ? {} : { enabled: update.enabled },
            ...update.model === undefined ? {} : { model: update.model.trim() },
            effort: update.effort?.trim() ?? (modelChanged ? '' : providers[executor].effort ?? ''),
          }
        }
      }

      let primaryExecutor = patch.primaryExecutor ?? patch.executor ?? before.primaryExecutor
      const targetProvider = patch.provider ?? primaryExecutor
      if (patch.model !== undefined || patch.effort !== undefined) {
        const model = patch.model?.trim() ?? providers[targetProvider].model
        const modelChanged = model !== providers[targetProvider].model
        providers[targetProvider] = {
          ...providers[targetProvider],
          model,
          effort: patch.effort?.trim() ?? (modelChanged ? '' : providers[targetProvider].effort ?? ''),
        }
      }
      const requestedPrimary = patch.primaryExecutor ?? patch.executor
      if (requestedPrimary !== undefined && !providers[requestedPrimary].enabled) {
        throw new Error(`主执行器 ${requestedPrimary} 尚未启用；请先启用该执行器，再切换主路。`)
      }
      if (!providers[primaryExecutor].enabled) {
        primaryExecutor = allowedProviders.find(executor => providers[executor].enabled) ?? primaryExecutor
      }
      const enabledExecutors = allowedProviders.filter(executor => providers[executor].enabled)
      if (enabledExecutors.length === 0 && patch.enabled === true) throw new Error('开启自动路由前，至少启用一个执行器。')
      const enabled = enabledExecutors.length === 0 ? false : patch.enabled ?? before.enabled
      const subagentEnabled = patch.subagentEnabled ?? before.subagentEnabled
      const record = await store.update(cwd, {
        enabled,
        subagentEnabled,
        executor: primaryExecutor,
        primaryExecutor,
        model: providers[primaryExecutor].model,
        effort: providers[primaryExecutor].effort ?? '',
        providers,
      })
      await registerAgent(agent)
      return jsonSafe({
        ok: true,
        ...record,
        enabledExecutors,
        autoRoute: record.enabled,
        workspace: cwd,
        persisted: true,
        promptRegistered: agentCleanups.has(agent.id),
        message: record.enabled ? `已保存 ${enabledExecutors.length} 路执行器配置，自动路由已开启。` : '当前工作区已关闭自动路由，执行器偏好和手动委派仍保留。',
      })
    }

    const diagnoseForAgent = async (agent, requestedExecutor) => {
      const cwd = await ctx.workingDirectory.ensure(agent)
      await storeReady
      const routing = routingFor(cwd)
      const executor = requestedExecutor ?? routing.primaryExecutor
      if (!['gemini', 'codex'].includes(executor)) throw new Error('executor 只能是 gemini 或 codex。')
      const selection = selectionFor(cwd, { executor })
      const catalogs = await readCatalogs()
      const models = executor === 'codex' ? catalogs.codexModels : catalogs.geminiModels
      const catalogError = executor === 'codex' ? catalogs.codexCatalogError : catalogs.geminiCatalogError
      const binary = executor === 'codex' ? resolveCodexBinary(cfg.codexBinary) : resolveAgyBinary(cfg.binary)
      const binaryExists = isExecutableAvailable(binary)
      const version = binaryExists ? await runCaptured({ executable: binary, args: ['--version'], cwd, timeoutMs: 10000 }) : null
      const auth = executor === 'codex' && binaryExists
        ? await runCaptured({ executable: binary, args: ['login', 'status'], cwd, timeoutMs: 10000 })
        : null
      const currentModel = models.find(model => model.id === selection.model) ?? null
      const effortValid = currentModel && selection.effort ? currentModel.efforts.includes(selection.effort) : null
      const recentRuns = store?.listRuns?.(cwd, 20).filter(run => run.executor === executor) ?? []
      const latestFailure = recentRuns.find(run => !run.ok) ?? null
      const failureDiagnosis = latestFailure ? classifyFailure({
        ok: false,
        error: { code: latestFailure.errorCode, message: latestFailure.errorMessage },
        stderr: latestFailure.stderr,
      }) : null
      const proxyEnvironment = {
        HTTPS_PROXY: Boolean(process.env.HTTPS_PROXY || process.env.https_proxy),
        HTTP_PROXY: Boolean(process.env.HTTP_PROXY || process.env.http_proxy),
        ALL_PROXY: Boolean(process.env.ALL_PROXY || process.env.all_proxy),
      }
      if (failureDiagnosis?.code === 'ELIGIBILITY_NETWORK' && !Object.values(proxyEnvironment).some(Boolean)) {
        failureDiagnosis.advice += ' 当前 DSH 进程未检测到常见代理环境变量；若网络需要代理，请为 DSH/Antigravity 进程配置后重启。'
      }
      const issues = []
      if (!binaryExists) issues.push({ code: 'CLI_NOT_FOUND', message: `找不到 CLI：${binary}`, repairable: false })
      if (version && !version.ok) issues.push({ code: 'CLI_VERSION_FAILED', message: version.stderr || version.error?.message || '无法读取 CLI 版本', repairable: false })
      if (catalogError) issues.push({ code: 'CATALOG_FAILED', message: catalogError, repairable: false })
      if (models.length > 0 && !currentModel) issues.push({ code: 'MODEL_NOT_IN_CATALOG', message: `当前模型 ${selection.model} 不在可用目录中。`, repairable: true })
      if (effortValid === false) issues.push({ code: 'EFFORT_NOT_SUPPORTED', message: `${selection.model} 不支持强度 ${selection.effort}。`, repairable: true })
      if (auth && !auth.ok) issues.push({ code: 'AUTH', message: auth.stderr || auth.stdout || 'Codex 登录状态异常', repairable: false })
      if (failureDiagnosis) issues.push({ ...failureDiagnosis, message: latestFailure.errorMessage || latestFailure.stderr || failureDiagnosis.title, repairable: failureDiagnosis.code === 'MODEL_CONFIG' })
      return jsonSafe({
        ok: true,
        healthy: issues.length === 0,
        executor,
        workspace: cwd,
        binary,
        binaryExists,
        version: version?.stdout?.trim() || null,
        authStatus: auth ? (auth.ok ? auth.stdout.trim() || 'ok' : auth.stderr || 'failed') : null,
        proxyEnvironment,
        model: selection.model,
        effort: selection.effort ?? '',
        modelCount: models.length,
        currentModelValid: models.length > 0 ? Boolean(currentModel) : null,
        effortValid,
        issues,
        latestFailure,
        recentRuns: recentRuns.slice(0, 10),
      })
    }

    const repairForAgent = async (agent, executor) => {
      if (isSubagent(agent)) throw new Error('子 Agent 不允许执行 agent_router_diagnose 的 repair 操作。')
      const diagnosis = await diagnoseForAgent(agent, executor)
      const cwd = await ctx.workingDirectory.ensure(agent)
      const catalogs = await readCatalogs()
      const models = diagnosis.executor === 'codex' ? catalogs.codexModels : catalogs.geminiModels
      const needsModelRepair = diagnosis.issues.some(issue => issue.code === 'MODEL_NOT_IN_CATALOG' || issue.code === 'EFFORT_NOT_SUPPORTED')
      if (needsModelRepair && models.length > 0) {
        const current = models.find(model => model.id === diagnosis.model)
        const next = current ?? models[0]
        const effort = next.efforts.includes(diagnosis.effort) ? diagnosis.effort : next.defaultEffort ?? next.efforts[0] ?? ''
        const saved = await setPreferencesForAgent(agent, { provider: diagnosis.executor, model: next.id, effort })
        return jsonSafe({ ok: true, repaired: true, message: `已修复为 ${next.id} / ${effort || '模型默认'}。`, diagnosis, saved })
      }
      const networkIssue = diagnosis.issues.find(issue => issue.code === 'ELIGIBILITY_NETWORK' || issue.code === 'NETWORK')
      return jsonSafe({
        ok: !networkIssue,
        repaired: false,
        message: networkIssue
          ? '模型配置有效，未做修改。请按诊断建议检查网络/代理，然后点击“实际测试”。'
          : '没有可自动修复的模型配置问题；请查看诊断明细。',
        diagnosis,
      })
    }

    const testForAgent = async (agent, exec, executor) => {
      if (isSubagent(agent)) throw new Error('子 Agent 不允许执行 agent_router_diagnose 的 test 操作。')
      const result = await delegateTask({
        prompt: '这是 AI 路由面板发起的实际连通性测试。不要使用任何工具，不要读取或修改文件，只回复：ROUTER_DIAGNOSTIC_OK',
        timeoutMs: 60000,
      }, exec, executor)
      return jsonSafe({ ...result, diagnosis: classifyFailure(result) })
    }

    const writeJson = (res, status, value) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(jsonSafe(value)))
    }
    const loopbackHttpUrl = value => {
      if (typeof value !== 'string' || !value) return null
      try {
        const url = new URL(value.includes('://') ? value : `http://${value}`)
        const hostname = url.hostname.replace(/^\[|\]$/g, '')
        if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1'].includes(hostname)) return null
        return url
      } catch {
        return null
      }
    }
    const trustedRequest = req => {
      const address = req.socket?.remoteAddress ?? ''
      if (!(address === '::1' || address === '::ffff:127.0.0.1' || address.startsWith('127.'))) return false
      const hostUrl = loopbackHttpUrl(req.headers.host)
      if (!hostUrl) return false
      const origin = req.headers.origin
      if (origin !== undefined) {
        const originUrl = loopbackHttpUrl(origin)
        if (!originUrl || originUrl.origin !== hostUrl.origin) return false
      }
      const site = req.headers['sec-fetch-site']
      return site === undefined || site === 'same-origin' || site === 'none'
    }
    const readBody = async req => {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 16384) throw new Error('请求体过大。')
        chunks.push(chunk)
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    }
    const agentForSession = sessionId => {
      if (typeof sessionId !== 'string' || !sessionId) throw new Error('sessionId 必填。')
      const agent = ctx.agents.get(sessionId)
      if (agent === undefined) throw new Error('当前会话尚未就绪，请稍后重试。')
      return agent
    }
    const route = (path, handler) => {
      disposers.push(ctx.webServer.register({ kind: 'exact', path, handler }))
    }

    route('/api/gemini-autorouter/status', async (req, res) => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        writeJson(res, 200, await statusForAgent(agentForSession(url.searchParams.get('sessionId'))))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/quota', async (req, res) => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        const agent = agentForSession(url.searchParams.get('sessionId'))
        const refresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true'
        const rawProvider = url.searchParams.get('provider')
        const provider = rawProvider === null || rawProvider === '' ? undefined : rawProvider
        if (provider !== undefined && provider !== 'gemini' && provider !== 'codex') {
          throw new Error('provider 只能是 gemini 或 codex。')
        }
        writeJson(res, 200, await quotaForAgent(agent, { force: refresh, provider }))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/set', async (req, res) => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return writeJson(res, 415, { ok: false, error: 'json-required' })
      }
      try {
        const body = await readBody(req)
        writeJson(res, 200, await setPreferencesForAgent(agentForSession(body?.sessionId), { enabled: body?.enabled }))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/preferences', async (req, res) => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
        return writeJson(res, 415, { ok: false, error: 'json-required' })
      }
      try {
        const body = await readBody(req)
        const agent = agentForSession(body?.sessionId)
        const allowed = ['enabled', 'subagentEnabled', 'executor', 'primaryExecutor', 'provider', 'geminiEnabled', 'codexEnabled', 'model', 'effort', 'providers']
        const patch = Object.fromEntries(allowed.filter(key => body?.[key] !== undefined).map(key => [key, body[key]]))
        if (Object.keys(patch).length === 0) throw new Error('至少提供一个要修改的设置。')
        writeJson(res, 200, await setPreferencesForAgent(agent, patch))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })

    route('/api/gemini-autorouter/runs', async (req, res) => {
      if (req.method !== 'GET') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        const agent = agentForSession(url.searchParams.get('sessionId'))
        const cwd = await ctx.workingDirectory.ensure(agent)
        await storeReady
        const limit = Number(url.searchParams.get('limit') ?? 20)
        writeJson(res, 200, { ok: true, workspace: cwd, runs: store?.listRuns?.(cwd, Number.isFinite(limit) ? limit : 20) ?? [] })
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/diagnostics', async (req, res) => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const body = await readBody(req)
        writeJson(res, 200, await diagnoseForAgent(agentForSession(body?.sessionId), body?.executor))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/test', async (req, res) => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const body = await readBody(req)
        const agent = agentForSession(body?.sessionId)
        writeJson(res, 200, await testForAgent(agent, { agent }, body?.executor))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })
    route('/api/gemini-autorouter/repair', async (req, res) => {
      if (req.method !== 'POST') return writeJson(res, 405, { ok: false, error: 'method-not-allowed' })
      if (!trustedRequest(req)) return writeJson(res, 403, { ok: false, error: 'forbidden' })
      try {
        const body = await readBody(req)
        writeJson(res, 200, await repairForAgent(agentForSession(body?.sessionId), body?.executor))
      } catch (error) {
        writeJson(res, 400, { ok: false, error: String(error?.message ?? error) })
      }
    })

    const preferenceParameters = {
      enabled: { type: 'boolean', description: 'true 开启当前工作区自动路由，false 关闭。' },
      subagentEnabled: { type: 'boolean', description: 'true 允许当前工作区的子 Agent 调用外部执行器，false 禁止（默认 false），独立于主 Agent 自动路由开关。' },
      executor: { type: 'string', enum: ['gemini', 'codex'], description: '选择主执行器；不会再关闭另一个执行器。' },
      primaryExecutor: { type: 'string', enum: ['gemini', 'codex'], description: '主执行器的显式字段，与 executor 同义。' },
      provider: { type: 'string', enum: ['gemini', 'codex'], description: 'model/effort 要修改的执行器；省略时使用主执行器。' },
      geminiEnabled: { type: 'boolean', description: '启用或停用 Gemini 这一路，不影响 Codex。' },
      codexEnabled: { type: 'boolean', description: '启用或停用 Codex 这一路，不影响 Gemini。' },
      model: { type: 'string', description: '指定 provider 的模型 ID；不提供时保留现有模型。' },
      effort: { type: 'string', description: '指定 provider 的推理强度；空字符串表示模型默认。' },
    }

    disposers.push(ctx.tools.register(defineTool({
      name: 'agent_router_set',
      description: '设置当前工作区的 Gemini/Codex 多路启用状态、主执行器、具体模型、推理强度、自动路由开关或允许子 Agent 调度开关，并持久保存。executor/primaryExecutor 只切主路，不关闭另一路；geminiEnabled/codexEnabled 可独立启停；subagentEnabled 独立控制子 Agent 是否可调度外部执行器。至少提供一个字段。',
      parameters: preferenceParameters,
      output: { schema: { type: 'object', additionalProperties: true }, render },
      async execute(args, exec) {
        if (exec?.agent === undefined) throw new Error('无法确定当前 Agent，不能解析会话工作区。')
        if (isSubagent(exec.agent)) throw new Error('子 Agent 不允许修改 AI 路由配置。')
        const allowed = ['enabled', 'subagentEnabled', 'executor', 'primaryExecutor', 'provider', 'geminiEnabled', 'codexEnabled', 'model', 'effort', 'providers']
        const patch = Object.fromEntries(allowed.filter(key => args?.[key] !== undefined).map(key => [key, args[key]]))
        if (Object.keys(patch).length === 0) throw new Error('至少提供一个要修改的设置字段。')
        return await setPreferencesForAgent(exec.agent, patch)
      },
    }), { when: mainAgentOnlyWhen }))

    disposers.push(ctx.tools.register(defineTool({
      name: 'gemini_router_set',
      description: '开启或关闭当前工作区的 AI 自动路由并持久保存（兼容原 Gemini 开关）。不影响执行器、模型、强度或手动委派。',
      parameters: { enabled: { type: 'boolean', required: true, description: 'true 开启，false 关闭。' } },
      output: { schema: { type: 'object', additionalProperties: true }, render },
      async execute(args, exec) {
        if (typeof args?.enabled !== 'boolean') throw new Error('enabled 必填。')
        if (exec?.agent === undefined) throw new Error('无法确定当前 Agent。')
        if (isSubagent(exec.agent)) throw new Error('子 Agent 不允许修改 AI 路由配置。')
        return await setPreferencesForAgent(exec.agent, { enabled: args.enabled })
      },
    }), { when: mainAgentOnlyWhen }))

    const delegateParameters = forced => ({
      prompt: { type: 'string', required: true, description: '自包含任务提示词：原始目标、必要资料路径、不可修改范围和预期交付物。优先引用文件路径，避免粘贴超大文档；不要求细化执行步骤、格式清单或额外指标。' },
      ...forced ? {} : { executor: { type: 'string', enum: ['gemini', 'codex'], description: '本次执行器覆盖值；省略时使用当前工作区保存的执行器。' } },
      complexity: { type: 'string', enum: ['simple', 'complex'], description: '任务复杂度标注，仅为兼容既有调用保留；不会改变工作区保存的执行器、模型或强度。' },
      model: { type: 'string', description: '用户明确要求时使用的本次模型 ID 覆盖值；单独更换模型且未传 effort 时，强度重置为模型默认。' },
      effort: { type: 'string', description: '可选的本次推理强度覆盖值；空字符串表示使用模型默认。' },
      conversationId: { type: 'string', description: '可选的既有执行器会话 ID，用于延续同一会话。' },
      timeoutMs: { type: 'number', description: '可选超时毫秒数，范围 1000–600000。' },
    })

    const delegateTask = async (input, exec, forcedExecutor) => {
      if (typeof input.prompt !== 'string' || !input.prompt.trim()) throw new Error('prompt 必填，且必须包含任务目标与预期交付物。')
      if (input.prompt.length > 120000) throw new Error('prompt 超过 120000 字符；请改为引用相关文件路径并保留必要上下文。')
      if (input.complexity !== undefined && !['simple', 'complex'].includes(input.complexity)) throw new Error('complexity 只能是 simple 或 complex。')
      for (const key of ['model', 'conversationId']) {
        if (input[key] !== undefined && (typeof input[key] !== 'string' || !input[key].trim())) throw new Error(`${key} 提供时必须是非空字符串。`)
      }
      if (input.effort !== undefined && typeof input.effort !== 'string') throw new Error('effort 提供时必须是字符串。')
      if (input.executor !== undefined && !['gemini', 'codex'].includes(input.executor)) throw new Error('executor 只能是 gemini 或 codex。')
      const timeoutMs = input.timeoutMs ?? cfg.timeoutMs
      if (!validTimeout(timeoutMs)) throw new Error('timeoutMs 必须是 1000–600000 之间的数字。')
      if (exec?.agent === undefined) throw new Error('无法确定当前 Agent，不能解析会话工作区。')
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      await storeReady
      if (isSubagent(exec.agent) && !routingFor(cwd).subagentEnabled) {
        throw new Error('当前工作区未开启“允许子 Agent 调度”，子 Agent 不能调用外部执行器。')
      }
      if (isSubagent(exec.agent) && (input.model !== undefined || input.effort !== undefined)) {
        throw new Error('子 Agent 只能继承主 Agent 保存的模型和推理强度，不允许覆盖配置。')
      }
      const selection = selectionFor(cwd, {
        ...forcedExecutor ? { executor: forcedExecutor } : input.executor ? { executor: input.executor } : {},
        ...input.model ? { model: input.model.trim() } : {},
        ...input.effort !== undefined ? { effort: input.effort.trim() } : {},
      })
      const options = {
        prompt: input.prompt,
        model: selection.model,
        effort: selection.effort,
        timeoutMs,
        conversationId: input.conversationId?.trim() || undefined,
        cwd,
        signal: exec.signal,
      }
      const startedAt = new Date().toISOString()
      let result
      try {
        result = selection.executor === 'codex'
          ? await runCodex({ binary: cfg.codexBinary, ...options })
          : await runAntigravity({ binary: cfg.binary, ...options })
      } catch (error) {
        result = {
          ok: false,
          status: 'FAILED',
          executor: selection.executor,
          model: selection.model,
          effort: selection.effort,
          error: { code: 'UNEXPECTED_EXECUTION_ERROR', message: String(error?.message ?? error) },
        }
      }
      const diagnosis = classifyFailure(result)
      const publicRecord = publicRunRecord(result)
      let runId = null
      try {
        const saved = await store?.recordRun?.({
          workspace: cwd,
          executor: selection.executor,
          model: selection.model,
          effort: selection.effort ?? '',
          startedAt,
          ok: result.ok === true,
          status: result.status ?? (result.ok ? 'SUCCESS' : 'FAILED'),
          category: publicRecord.category,
          durationSeconds: result.durationSeconds ?? (Date.now() - Date.parse(startedAt)) / 1000,
          conversationId: result.conversationId ?? null,
          promptPreview: redact(input.prompt).replace(/\s+/g, ' ').trim().slice(0, 120),
          ...publicRecord,
        })
        runId = saved?.id ?? null
      } catch (error) {
        console.error('[dsh-agent-router] 调用记录保存失败:', error)
      }
      return jsonSafe({ ...result, runId, diagnosis })
    }

    const registerDelegate = (toolName, description, forcedExecutor) => {
      disposers.push(ctx.tools.register(defineTool({
        name: toolName,
        description,
        parameters: delegateParameters(Boolean(forcedExecutor)),
        timeoutMs: 610000,
        output: { schema: { type: 'object', additionalProperties: true }, render },
        async execute(args, exec) {
          return await delegateTask(args ?? {}, exec, forcedExecutor)
        },
      }), { when: delegateWhen }))
    }

    registerDelegate('agent_delegate', '把实际任务委派给当前工作区保存的 Gemini/Antigravity 或 Codex CLI 配置执行。默认严格使用已保存的主执行器、模型和强度；complexity 不会切换配置。仅在用户明确要求时覆盖执行器、模型或强度。', undefined)
    registerDelegate('gemini_delegate', '明确把任务委派给 Antigravity CLI 中的 Gemini；支持模型、强度、会话续接和超时覆盖。自动路由关闭时也可手动调用。', 'gemini')
    registerDelegate('codex_delegate', '明确把任务委派给 Codex CLI（当前 ChatGPT/Codex 登录态）；支持模型、推理强度、会话续接和超时覆盖。自动路由关闭时也可手动调用。', 'codex')

    disposers.push(ctx.tools.register(defineTool({
      name: 'agent_delegate_many',
      description: '并行委派给多个执行器：prompt + executors 对同一任务做多路对照；tasks 可分别指定不同子任务、执行器、模型、强度或会话。省略 executors 时使用当前工作区所有已启用执行器。最多 4 路，逐项返回结果，允许部分失败。',
      parameters: {
        prompt: { type: 'string', description: '所有选中执行器共同执行的完整提示词；不提供时必须提供 tasks。' },
        executors: { type: 'array', items: { type: 'string', enum: ['gemini', 'codex'] }, description: '要并行调用的执行器；省略时使用所有已启用执行器。' },
        tasks: {
          type: 'array',
          description: '独立子任务数组，每项可设置 prompt、executor、complexity、model、effort、conversationId、timeoutMs。',
          items: {
            type: 'object',
            properties: {
              prompt: { type: 'string', required: true, description: '该子任务的完整提示词。' },
              executor: { type: 'string', enum: ['gemini', 'codex'], description: '该子任务执行器；省略时使用主执行器。' },
              complexity: { type: 'string', enum: ['simple', 'complex'], description: '任务复杂度标注；不改变该工作区保存的执行器、模型或强度。' },
              model: { type: 'string', description: '本次模型 ID。' },
              effort: { type: 'string', description: '本次推理强度；空字符串表示模型默认。' },
              conversationId: { type: 'string', description: '既有会话 ID。' },
              timeoutMs: { type: 'number', description: '本次超时毫秒数。' },
            },
            additionalProperties: false
          },
        },
        timeoutMs: { type: 'number', description: '所有任务的默认超时毫秒数，范围 1000–600000。' },
      },
      timeoutMs: 610000,
      output: { schema: { type: 'object', additionalProperties: true }, render },
      async execute(args, exec) {
        const input = args ?? {}
        if (exec?.agent === undefined) throw new Error('无法确定当前 Agent，不能解析会话工作区。')
        const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
        await storeReady
        if (isSubagent(exec.agent) && !routingFor(cwd).subagentEnabled) {
          throw new Error('当前工作区未开启“允许子 Agent 调度”，子 Agent 不能调用外部执行器。')
        }
        let requests
        if (input.tasks !== undefined) {
          if (!Array.isArray(input.tasks) || input.tasks.length < 1 || input.tasks.length > 4) throw new Error('tasks 必须包含 1–4 个子任务。')
          requests = input.tasks.map(task => ({ ...task, timeoutMs: task.timeoutMs ?? input.timeoutMs }))
        } else {
          if (typeof input.prompt !== 'string' || !input.prompt.trim()) throw new Error('prompt 与 tasks 至少提供一项。')
          const executors = input.executors ?? routingFor(cwd).enabledExecutors
          if (!Array.isArray(executors) || executors.length < 1 || executors.length > 4) throw new Error('executors 必须包含 1–4 个执行器；请先在工作区启用执行器。')
          requests = executors.map(executor => ({ prompt: input.prompt, executor, timeoutMs: input.timeoutMs }))
        }
        const results = await Promise.all(requests.map(async request => {
          try {
            return await delegateTask(request, exec)
          } catch (error) {
            return jsonSafe({ ok: false, status: 'FAILED', executor: request.executor ?? null, error: { code: 'DELEGATE_INPUT', message: String(error?.message ?? error) } })
          }
        }))
        const succeeded = results.filter(result => result.ok).length
        return jsonSafe({
          ok: succeeded === results.length,
          status: succeeded === results.length ? 'SUCCESS' : succeeded > 0 ? 'PARTIAL' : 'FAILED',
          total: results.length,
          succeeded,
          failed: results.length - succeeded,
          durationSeconds: Math.max(0, ...results.map(result => result.durationSeconds ?? 0)),
          results,
        })
      },
    }), { when: delegateWhen }))

    disposers.push(ctx.tools.register(defineTool({
      name: 'agent_router_diagnose',
      description: '检查或实测当前工作区的 Gemini/Codex 路由：读取 CLI 版本、登录态、模型配置、最近失败和分类建议。action=check 只诊断；test 发起一次真实测试；repair 仅自动修复失效的模型/强度，不擅改网络或认证。',
      parameters: {
        executor: { type: 'string', enum: ['gemini', 'codex'], description: '要诊断的执行器；省略时使用主执行器。' },
        action: { type: 'string', enum: ['check', 'test', 'repair'], description: 'check 只读诊断，test 实际调用，repair 修复无效模型配置；省略为 check。' },
      },
      timeoutMs: 90000,
      output: { schema: { type: 'object', additionalProperties: true }, render },
      async execute(args, exec) {
        if (exec?.agent === undefined) throw new Error('无法确定当前 Agent，不能解析会话工作区。')
        const action = args?.action ?? 'check'
        if (isSubagent(exec.agent) && (action === 'test' || action === 'repair')) {
          throw new Error(`子 Agent 不允许执行 agent_router_diagnose 的 ${action} 操作。`)
        }
        const executor = args?.executor ?? routingFor(await ctx.workingDirectory.ensure(exec.agent, exec.signal)).primaryExecutor
        if (action === 'test') return await testForAgent(exec.agent, exec, executor)
        if (action === 'repair') return await repairForAgent(exec.agent, executor)
        return await diagnoseForAgent(exec.agent, executor)
      },
    }), { when: mainAgentOnlyWhen }))

    disposers.push(ctx.tools.register(defineTool({
      name: 'gemini_router_status',
      description: '检查当前工作区的 Gemini/Codex 执行器、模型、推理强度、自动路由开关、CLI 可用性和模型目录；不发起模型调用。',
      parameters: {},
      output: { schema: { type: 'object', additionalProperties: true }, render },
      async execute(_args, exec) {
        if (exec?.agent === undefined) throw new Error('无法确定当前 Agent，不能解析会话工作区。')
        return await statusForAgent(exec.agent)
      },
    })))

    return async () => {
      for (const dispose of agentCleanups.values()) dispose()
      agentCleanups.clear()
      agentCwds.clear()
      for (const dispose of disposers.splice(0)) dispose()
      await storeReady
      await store?.close()
    }
  }, 'dsh-agent-router')
}

export default { name, inject, apply }
