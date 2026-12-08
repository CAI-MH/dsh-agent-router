// dsh-agent-router — 多执行器独立启停、模型/强度和主路由工具栏与浮层面板。
window.__ModuleLoader__.load({
  id: 'dsh-agent-router',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const ZH = {
      label: 'AI 路由', on: '自动', off: '手动', loading: '读取中', settings: '多路设置',
      routeShort: '路由', recordsShort: '诊断', closePanel: '关闭', retry: '重试', executor: '执行器',
      workspace: '当前工作区', primary: '主执行器', model: '模型', effort: '推理强度',
      autoRoute: '自动委派', autoHint: '普通任务走主执行器；需要对照、复核或拆分时可并行调用多个已启用执行器。',
      subagentRoute: '允许子 Agent 调用外部执行器', subagentOn: '已开启', subagentOff: '已关闭',
      subagentHint: '默认关闭，仅当前工作区生效。子 Agent 默认使用主执行器；选择其他执行器时沿用其工作区模型和强度，不可修改/覆盖配置或运行诊断测试/修复。独立于主 Agent 自动委派。',
      saving: '保存中…', savedNow: '已保存', saveFailed: '保存失败',
      saved: '每一路都按当前工作区独立保存', unavailable: 'CLI 不可用', defaultEffort: '模型默认',
      noModels: '未读取到模型目录', gemini: 'Gemini · Antigravity', codex: 'Codex CLI',
      ready: 'CLI 就绪', close: '收起设置', enabled: '已启用', disabled: '已停用',
      enable: '启用此路', disable: '停用此路', makePrimary: '设为主路', primaryBadge: '主路',
      routeCount: '路可用', noEnabled: '至少启用一个执行器后才能自动委派',
      panelError: '面板渲染异常', panelErrorHint: '路由配置仍保存在当前工作区。请把下列错误发给开发者，或点击重试。',
      records: '记录/诊断', refreshRuns: '刷新记录', noRuns: '当前工作区暂无调用记录',
      diagnose: '运行诊断', liveTest: '实际测试', repair: '修复模型配置', running: '执行中…',
      recentRuns: '最近调用', diagnosticResult: '诊断结果', healthy: '未发现问题', issuesFound: '诊断发现问题', testPassed: '实际测试通过',
      quotaTitle: '账户额度', quotaLoading: '读取额度中…', quotaRefresh: '刷新', quotaRefreshing: '刷新中…',
      quotaRefreshAll: '刷新额度', quotaFailed: '额度读取失败', quotaUnavailable: '暂无额度数据',
      quotaRemaining: '剩余', quotaReset: '重置', quotaResetSoon: '即将重置',
      quotaUnlimited: '无限制额度', quotaRestricted: '普通额度已受限',
      quotaWindow5h: '5小时', quotaWindowWeekly: '周额度', quotaWindow24h: '24小时', quotaUpdated: '更新于',
      quotaResetExpired: '重置时间已过，请刷新', quotaResetPrefix: '', quotaResetIn: '', quotaResetAfter: '后重置',
      quotaMinutes: '分钟', quotaHours: '小时', quotaDays: '天', quotaUnitSeparator: '', quotaDurationSeparator: '',
    }
    const EN = {
      label: 'AI routing', on: 'Auto', off: 'Manual', loading: 'Loading', settings: 'Multi-route settings',
      routeShort: 'Route', recordsShort: 'Runs', closePanel: 'Close', retry: 'Retry', executor: 'Executor',
      workspace: 'Workspace', primary: 'Primary executor', model: 'Model', effort: 'Reasoning effort',
      autoRoute: 'Automatic delegation', autoHint: 'Use the primary executor for ordinary tasks and multiple enabled executors for comparisons or split work.',
      subagentRoute: 'Allow subagents to use external executors', subagentOn: 'Enabled', subagentOff: 'Disabled',
      subagentHint: 'Off by default and scoped to this workspace. Subagents use the primary executor by default; another executor uses its saved workspace model and effort. They cannot modify or override settings or run diagnostic test/repair. Independent of main auto-delegation.',
      saving: 'Saving…', savedNow: 'Saved', saveFailed: 'Save failed',
      saved: 'Each route is saved independently for this workspace', unavailable: 'CLI unavailable', defaultEffort: 'Model default',
      noModels: 'No model catalog available', gemini: 'Gemini · Antigravity', codex: 'Codex CLI',
      ready: 'CLI ready', close: 'Hide settings', enabled: 'Enabled', disabled: 'Disabled',
      enable: 'Enable route', disable: 'Disable route', makePrimary: 'Make primary', primaryBadge: 'Primary',
      routeCount: 'routes available', noEnabled: 'Enable at least one executor before automatic routing',
      panelError: 'Panel rendering error', panelErrorHint: 'Your workspace settings are still saved. Share this error with the developer or retry.',
      records: 'Runs / diagnostics', refreshRuns: 'Refresh runs', noRuns: 'No calls recorded for this workspace',
      diagnose: 'Run diagnostics', liveTest: 'Live test', repair: 'Repair model config', running: 'Working…',
      recentRuns: 'Recent calls', diagnosticResult: 'Diagnostic result', healthy: 'No issues found', issuesFound: 'Issues found', testPassed: 'Live test passed',
      quotaTitle: 'Account quota', quotaLoading: 'Loading quota…', quotaRefresh: 'Refresh', quotaRefreshing: 'Refreshing…',
      quotaRefreshAll: 'Refresh quota', quotaFailed: 'Quota unavailable', quotaUnavailable: 'No quota data',
      quotaRemaining: 'left', quotaReset: 'Resets', quotaResetSoon: 'Resetting soon',
      quotaUnlimited: 'Unlimited', quotaRestricted: 'Ordinary usage restricted',
      quotaWindow5h: '5h', quotaWindowWeekly: 'Weekly', quotaWindow24h: '24h', quotaUpdated: 'Updated',
      quotaResetExpired: 'Reset time passed; refresh', quotaResetPrefix: 'Resets', quotaResetIn: ' in ', quotaResetAfter: '',
      quotaMinutes: 'min', quotaHours: 'h', quotaDays: 'd', quotaUnitSeparator: '', quotaDurationSeparator: ' ',
    }
    const CSS =
      '.gar-wrap{display:inline-flex;align-items:center;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary);flex-shrink:0}' +
      '.gar-label{color:var(--dsw-alias-label-primary);font-weight:500}' +
      '.gar-summary-line{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.gar-switch{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;line-height:1;white-space:nowrap}' +
      '.gar-switch.on{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}' +
      '.gar-switch:disabled,.gar-select:disabled,.gar-action:disabled,.gar-trigger:disabled{opacity:.5;cursor:default}' +
      '.gar-track{position:relative;width:24px;height:12px;border-radius:999px;background:var(--dsw-alias-border-l2);flex:none}' +
      '.gar-switch.on .gar-track{background:var(--dsw-alias-brand-primary)}' +
      '.gar-knob{position:absolute;top:1.5px;left:1.5px;width:9px;height:9px;border-radius:50%;background:var(--dsw-alias-bg-overlay);transition:transform .15s ease}' +
      '.gar-switch.on .gar-knob{transform:translateX(12px)}' +
      '.gar-trigger{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:6px;font:inherit;line-height:1;cursor:pointer;white-space:nowrap}' +
      '.gar-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}' +
      '.gar-trigger.active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}' +
      '.gar-icon{width:13px;height:13px;flex:none;display:block}' +
      '.gar-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-error-primary);flex:none}' +
      '.gar-detail-button,.gar-action,.gar-close{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:6px;padding:3px 8px;font:inherit;cursor:pointer}' +
      '.gar-detail-button:hover,.gar-action:hover,.gar-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}' +
      '.gar-action.primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);cursor:default}' +
      '.gar-popover{position:fixed;z-index:1200;box-sizing:border-box;max-width:calc(100vw - 24px);padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-secondary);font-size:12px;box-shadow:0 10px 30px color-mix(in srgb,var(--dsw-alias-label-primary) 24%,transparent);display:flex;flex-direction:column;gap:9px;overflow:auto}' +
      '.gar-popover-head{display:flex;align-items:center;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--dsw-alias-border-l1)}' +
      '.gar-popover-title{color:var(--dsw-alias-label-primary);font-weight:600;font-size:13px}' +
      '.gar-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
      '.gar-providers{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}' +
      '.gar-provider{padding:9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;gap:8px;min-width:0}' +
      '.gar-provider.on{border-color:var(--dsw-alias-brand-primary)}' +
      '.gar-provider-head{display:flex;align-items:center;gap:6px;min-width:0}' +
      '.gar-provider-name{color:var(--dsw-alias-label-primary);font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.gar-spacer{flex:1}' +
      '.gar-fields{display:flex;flex-direction:column;gap:7px}' +
      '.gar-field{display:flex;flex-direction:column;gap:4px;min-width:0}' +
      '.gar-field-label{font-size:11px;color:var(--dsw-alias-label-secondary)}' +
      '.gar-select{box-sizing:border-box;width:100%;height:30px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;text-overflow:ellipsis}' +
      '.gar-path{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}' +
      '.gar-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}' +
      '.gar-subagent{padding:8px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;gap:4px}' +
      '.gar-subagent.on{border-color:var(--dsw-alias-brand-primary)}' +
      '.gar-subagent-head{display:flex;align-items:center;gap:8px}' +
      '.gar-subagent-title{color:var(--dsw-alias-label-primary);font-weight:500}' +
      '.gar-status{color:var(--dsw-alias-state-success-primary)}' +
      '.gar-error{color:var(--dsw-alias-state-error-primary);font-size:11px;line-height:1.45;overflow-wrap:anywhere}' +
      '.gar-boundary{display:inline-flex;align-items:center;gap:6px;padding:2px 6px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:6px;font-size:11px}' +
      '.gar-error-detail{font-family:monospace;font-size:10px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:100px;overflow:auto;color:var(--dsw-alias-label-secondary)}' +
      '.gar-runs{display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto}' +
      '.gar-run{padding:7px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;gap:4px}' +
      '.gar-run-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-primary)}' +
      '.gar-run-meta{font-size:10px;color:var(--dsw-alias-label-tertiary)}' +
      '.gar-run-error{font-size:11px;color:var(--dsw-alias-state-error-primary);white-space:pre-wrap;overflow-wrap:anywhere}' +
      '.gar-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}' +
      '.gar-quota{padding-top:7px;border-top:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;gap:6px}' +
      '.gar-quota-head{display:flex;align-items:center;gap:5px;min-width:0}' +
      '.gar-quota-title{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}' +
      '.gar-quota-badge{font-size:10px;padding:1px 5px;border-radius:4px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary);text-transform:uppercase}' +
      '.gar-quota-refresh{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:5px;padding:1px 8px;min-height:24px;font:inherit;font-size:11px;line-height:1.5;cursor:pointer}' +
      '.gar-quota-refresh:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}' +
      '.gar-quota-refresh:disabled{opacity:.5;cursor:default}' +
      '.gar-quota-list{display:flex;flex-direction:column;gap:5px}' +
      '.gar-quota-item{display:flex;flex-direction:column;gap:3px}' +
      '.gar-quota-row{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:11px}' +
      '.gar-quota-window{color:var(--dsw-alias-label-primary);font-weight:500}' +
      '.gar-quota-value{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary);font-weight:500}' +
      '.gar-quota-value.low{color:var(--dsw-alias-state-error-primary)}' +
      '.gar-quota-bar{height:4px;border-radius:999px;background:var(--dsw-alias-border-l1);overflow:hidden}' +
      '.gar-quota-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .2s ease}' +
      '.gar-quota-fill.low{background:var(--dsw-alias-state-error-primary)}' +
      '.gar-quota-meta{font-size:11px;color:var(--dsw-alias-label-tertiary)}' +
      '.gar-quota-error{max-height:72px;overflow:auto}' +
      '@media(max-width:560px){.gar-providers{grid-template-columns:1fr}}'

    async function rpc(path, body) {
      const init = body === undefined
        ? { headers: { Accept: 'application/json' } }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body),
          }
      const response = await fetch(path, init)
      const data = await response.json()
      if (!response.ok || data?.ok === false) {
        const error = new Error(data?.error?.message || data?.error || data?.diagnosis?.title || `HTTP ${response.status}`)
        error.data = data
        throw error
      }
      return data
    }

    function mergeStatusPatch(current, patch) {
      if (!patch.providers || typeof patch.providers !== 'object') return { ...current, ...patch }
      const providers = { ...(current?.providers || {}) }
      for (const [provider, update] of Object.entries(patch.providers)) {
        providers[provider] = { ...(current?.providers?.[provider] || {}), ...update }
      }
      return { ...current, ...patch, providers }
    }

    function computePopoverPosition(anchorRect, viewport, options) {
      const margin = 12
      const gap = 8
      const vw = Math.max(Number(viewport?.width) || 1024, 320)
      const vh = Math.max(Number(viewport?.height) || 768, 240)
      const preferredWidth = Number(options?.width) || 540
      const width = Math.min(preferredWidth, Math.max(260, vw - margin * 2))
      const rect = anchorRect && typeof anchorRect.top === 'number' && typeof anchorRect.left === 'number'
        ? anchorRect
        : { left: margin, top: vh - 60, right: margin + 80, bottom: vh - 32, width: 80, height: 28 }
      const maxLeft = Math.max(margin, vw - width - margin)
      const left = Math.min(Math.max(margin, rect.left), maxLeft)
      const spaceAbove = rect.top - gap - margin
      const spaceBelow = vh - (typeof rect.bottom === 'number' ? rect.bottom : rect.top + 28) - gap - margin

      if (spaceAbove >= 180 || spaceAbove >= spaceBelow) {
        const bottom = Math.max(margin, Math.min(vh - margin - 120, vh - rect.top + gap))
        const maxHeight = Math.max(160, Math.min(520, vh - bottom - margin))
        return { left: Math.round(left), bottom: Math.round(bottom), width: Math.round(width), maxHeight: Math.round(maxHeight), placement: 'top' }
      }
      const anchorBottom = typeof rect.bottom === 'number' ? rect.bottom : rect.top + 28
      const top = Math.max(margin, Math.min(vh - margin - 120, anchorBottom + gap))
      const maxHeight = Math.max(160, Math.min(520, vh - top - margin))
      return { left: Math.round(left), top: Math.round(top), width: Math.round(width), maxHeight: Math.round(maxHeight), placement: 'bottom' }
    }

    function renderPortal(node) {
      if (!node) return null
      const container = typeof document !== 'undefined' ? document.body : null
      if (!container) return node
      if (ReactDOM && typeof ReactDOM.createPortal === 'function') {
        return ReactDOM.createPortal(node, container)
      }
      return node
    }

    function RouteIcon() {
      return h('svg', {
        className: 'gar-icon', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      }, [
        h('circle', { key: 'c1', cx: '3.5', cy: '4', r: '1.8' }),
        h('circle', { key: 'c2', cx: '12.5', cy: '4', r: '1.8' }),
        h('circle', { key: 'c3', cx: '12.5', cy: '12', r: '1.8' }),
        h('path', { key: 'p1', d: 'M5.3 4h5.4M3.5 5.8v2.7a3.5 3.5 0 0 0 3.5 3.5h3.7' }),
      ])
    }

    function ActivityIcon() {
      return h('svg', {
        className: 'gar-icon', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      }, [
        h('path', { key: 'p1', d: 'M1.8 8.5h2.7l1.7-4.3 2.5 7.6 1.8-3.3h3.7' }),
      ])
    }

    function SelectField({ label, value, options, disabled, onChange, testId, className }) {
      return h('label', { className: className || 'gar-field' }, [
        h('span', { className: 'gar-field-label', key: 'label' }, label),
        h('select', {
          key: 'select', className: 'gar-select', value, disabled, onChange: event => onChange(event.target.value),
          'aria-label': label, 'data-testid': testId,
        }, options.map(option => h('option', { key: option.value, value: option.value }, option.label))),
      ])
    }

    function modelOptions(models, current) {
      const options = models.map(model => ({ value: model.id, label: model.name }))
      if (current && !options.some(option => option.value === current)) options.push({ value: current, label: current })
      return options
    }

    function effortOptions(model, current, t) {
      const options = [{ value: '', label: t('defaultEffort') }, ...(model?.efforts || []).map(value => ({ value, label: value.toUpperCase() }))]
      if (current && !options.some(option => option.value === current)) options.push({ value: current, label: current.toUpperCase() })
      return options
    }

    function pad2(value) {
      return String(value).padStart(2, '0')
    }

    function formatQuotaWindow(windowKey, t) {
      const key = String(windowKey || '').toLowerCase()
      if (key === '5h') return t('quotaWindow5h')
      if (key === 'weekly') return t('quotaWindowWeekly')
      if (key === '24h') return t('quotaWindow24h')
      return String(windowKey || '')
    }

    function formatQuotaReset(iso, t, nowMs) {
      if (typeof iso !== 'string' || !iso) return ''
      const ts = Date.parse(iso)
      if (!Number.isFinite(ts) || ts <= 0) return ''
      const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now()
      const date = new Date(ts)
      const clock = `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
      const diffMs = ts - now
      if (diffMs <= 0) return `${t('quotaResetExpired')} · ${clock}`
      if (diffMs <= 60000) return `${t('quotaResetSoon')} · ${clock}`
      const totalMins = Math.ceil(diffMs / 60000)
      const unitSeparator = t('quotaUnitSeparator')
      const durationSeparator = t('quotaDurationSeparator')
      const minute = value => `${value}${unitSeparator}${t('quotaMinutes')}`
      const hour = value => `${value}${unitSeparator}${t('quotaHours')}`
      const day = value => `${value}${unitSeparator}${t('quotaDays')}`
      let rel
      if (totalMins < 60) {
        rel = minute(totalMins)
      } else if (totalMins < 1440) {
        const hours = Math.floor(totalMins / 60)
        const mins = totalMins % 60
        rel = mins > 0 ? `${hour(hours)}${durationSeparator}${minute(mins)}` : hour(hours)
      } else {
        const days = Math.floor(totalMins / 1440)
        const hours = Math.floor((totalMins % 1440) / 60)
        rel = hours > 0 ? `${day(days)}${durationSeparator}${hour(hours)}` : day(days)
      }
      return `${t('quotaResetPrefix')}${t('quotaResetIn')}${rel}${t('quotaResetAfter')} · ${clock}`
    }

    function formatFetchedClock(iso) {
      if (typeof iso !== 'string' || !iso) return ''
      const ts = Date.parse(iso)
      if (!Number.isFinite(ts) || ts <= 0) return ''
      const date = new Date(ts)
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
    }

    function QuotaSection({ provider, quota, loading, available, t, onRefresh }) {
      const buckets = Array.isArray(quota?.buckets) ? quota.buckets : []
      const updatedClock = formatFetchedClock(quota?.fetchedAt)
      let body
      if (loading && !quota) {
        body = h('div', { className: 'gar-quota-meta', key: 'loading', 'data-testid': `gemini-autorouter-${provider}-quota-loading` }, t('quotaLoading'))
      } else if (quota && quota.ok === false) {
        body = h('div', { className: 'gar-error gar-quota-error', role: 'alert', key: 'error', 'data-testid': `gemini-autorouter-${provider}-quota-error`, title: quota.error || '' }, `${t('quotaFailed')}${quota.error ? `: ${quota.error}` : ''}`)
      } else if (quota && quota.ok === true) {
        body = h('div', { className: 'gar-quota-list', key: 'list' }, [
          buckets.length > 0
            ? buckets.map(bucket => {
                const pct = Math.max(0, Math.min(100, Math.round(Number(bucket.remainingPercent))))
                const low = pct <= 20
                const resetText = formatQuotaReset(bucket.resetAt, t)
                return h('div', { className: 'gar-quota-item', key: bucket.id || bucket.window, 'data-testid': `gemini-autorouter-${provider}-quota-bucket-${bucket.window}` }, [
                  h('div', { className: 'gar-quota-row', key: 'row' }, [
                    h('span', { className: 'gar-quota-window', key: 'win' }, formatQuotaWindow(bucket.window, t)),
                    h('span', { className: 'gar-quota-value' + (low ? ' low' : ''), key: 'pct' }, `${t('quotaRemaining')} ${pct}%`),
                  ]),
                  h('div', { className: 'gar-quota-bar', key: 'bar', 'aria-hidden': 'true' },
                    h('div', { className: 'gar-quota-fill' + (low ? ' low' : ''), style: { width: `${pct}%` } })
                  ),
                  resetText ? h('div', { className: 'gar-quota-meta', key: 'reset', title: bucket.resetAt || '' }, resetText) : null,
                ])
              })
            : quota.unlimited
              ? h('div', { className: 'gar-status', key: 'unlimited' }, t('quotaUnlimited'))
              : h('div', { className: 'gar-quota-meta', key: 'empty' }, t('quotaUnavailable')),
          quota.ordinaryUsageAllowed === false ? h('div', { className: 'gar-error', key: 'restricted' }, t('quotaRestricted')) : null,
          updatedClock ? h('div', { className: 'gar-quota-meta', key: 'updated' }, `${t('quotaUpdated')} ${updatedClock}`) : null,
        ])
      } else if (!available) {
        body = h('div', { className: 'gar-quota-meta', key: 'unavail' }, t('unavailable'))
      } else {
        body = h('div', { className: 'gar-quota-meta', key: 'idle' }, t('quotaUnavailable'))
      }

      return h('div', { className: 'gar-quota', role: 'group', 'aria-live': 'polite', 'aria-busy': loading, 'aria-label': `${t(provider)} ${t('quotaTitle')}`, 'data-testid': `gemini-autorouter-${provider}-quota` }, [
        h('div', { className: 'gar-quota-head', key: 'head' }, [
          h('span', { className: 'gar-quota-title', key: 'title' }, t('quotaTitle')),
          quota?.planType ? h('span', { className: 'gar-quota-badge', key: 'plan' }, quota.planType) : null,
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          h('button', {
            key: 'refresh', type: 'button', className: 'gar-quota-refresh',
            'data-testid': `gemini-autorouter-${provider}-quota-refresh`,
            'aria-label': `${t('quotaRefresh')} ${t(provider)} ${t('quotaTitle')}`,
            disabled: loading || !available,
            onClick: onRefresh,
          }, loading ? t('quotaRefreshing') : t('quotaRefresh')),
        ]),
        body,
      ])
    }

    function ProviderCard({ provider, config, models, available, primary, busy, catalogError, quota, quotaLoading, onRefreshQuota, t, onSave }) {
      config ||= { enabled: false, model: '', effort: '' }
      const selected = models.find(model => model.id === config.model)
      const label = t(provider)
      return h('article', { className: 'gar-provider' + (config.enabled ? ' on' : ''), 'data-testid': `gemini-autorouter-${provider}` }, [
        h('div', { className: 'gar-provider-head', key: 'head' }, [
          h('span', { className: 'gar-provider-name', key: 'name' }, label),
          primary ? h('span', { className: 'gar-status', key: 'primary' }, t('primaryBadge')) : null,
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          h('button', {
            key: 'toggle', type: 'button', className: 'gar-switch' + (config.enabled ? ' on' : ''), role: 'switch',
            'aria-checked': config.enabled, 'aria-label': `${label}: ${t('enable')}`,
            'data-testid': `gemini-autorouter-${provider}-enabled`, disabled: busy || !available,
            onClick: () => onSave({ providers: { [provider]: { enabled: !config.enabled } } }),
          }, [
            h('span', { className: 'gar-track', key: 'track', 'aria-hidden': 'true' }, h('span', { className: 'gar-knob' })),
            h('span', { key: 'text' }, config.enabled ? t('enabled') : t('disabled')),
          ]),
        ]),
        h('div', { className: 'gar-fields', key: 'fields' }, [
          h(SelectField, {
            key: 'model', label: t('model'), value: config.model, disabled: busy,
            testId: `gemini-autorouter-${provider}-model`, options: modelOptions(models, config.model),
            onChange: value => {
              const next = models.find(model => model.id === value)
              onSave({ providers: { [provider]: { model: value, effort: next?.defaultEffort || next?.efforts?.[0] || '' } } })
            },
          }),
          h(SelectField, {
            key: 'effort', label: t('effort'), value: config.effort || '', disabled: busy,
            testId: `gemini-autorouter-${provider}-effort`, options: effortOptions(selected, config.effort, t),
            onChange: value => onSave({ providers: { [provider]: { effort: value } } }),
          }),
        ]),
        h('div', { className: 'gar-provider-head', key: 'footer' }, [
          available ? h('span', { className: 'gar-status', key: 'ready' }, `✓ ${t('ready')}`) : h('span', { className: 'gar-error', key: 'unavailable' }, t('unavailable')),
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          config.enabled && !primary ? h('button', {
            key: 'make-primary', type: 'button', className: 'gar-action', disabled: busy,
            onClick: () => onSave({ primaryExecutor: provider }),
          }, t('makePrimary')) : null,
        ]),
        models.length === 0 ? h('div', { className: 'gar-error', key: 'catalog' }, `${t('noModels')} ${catalogError || ''}`) : null,
        h(QuotaSection, {
          key: 'quota', provider, quota, loading: quotaLoading, available, t, onRefresh: onRefreshQuota,
        }),
      ])
    }

    function RouterPanel(props) {
      const locale = props.localeService
      const t = props.translate
      const subscribe = React.useCallback(callback => locale ? locale.subscribe(callback) : () => {}, [locale])
      const getSnapshot = React.useCallback(() => locale ? locale.getSnapshot() : null, [locale])
      React.useSyncExternalStore(subscribe, getSnapshot)
      const [status, setStatus] = React.useState(null)
      const [error, setError] = React.useState('')
      const [saveError, setSaveError] = React.useState('')
      const [subagentSaveState, setSubagentSaveState] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [activePanel, setActivePanel] = React.useState(null)
      const [popoverPos, setPopoverPos] = React.useState(() => computePopoverPosition(null, null, { width: 540 }))
      const [runs, setRuns] = React.useState([])
      const [diagnostic, setDiagnostic] = React.useState(null)
      const [diagnosticBusy, setDiagnosticBusy] = React.useState(false)
      const [diagnosticExecutor, setDiagnosticExecutor] = React.useState('gemini')
      const [quota, setQuota] = React.useState(null)
      const [quotaLoading, setQuotaLoading] = React.useState({ gemini: false, codex: false })
      const requestVersion = React.useRef(0)
      const quotaVersion = React.useRef({ gemini: 0, codex: 0 })
      const toolbarRef = React.useRef(null)
      const settingsButtonRef = React.useRef(null)
      const recordsButtonRef = React.useRef(null)
      const popoverRef = React.useRef(null)
      const previousPanel = React.useRef(null)
      const sessionId = props.sessionId

      const refresh = React.useCallback(async () => {
        if (!sessionId) return
        const version = ++requestVersion.current
        try {
          const data = await rpc('/api/gemini-autorouter/status?sessionId=' + encodeURIComponent(sessionId))
          if (version === requestVersion.current) { setStatus(data); setError('') }
        } catch (reason) {
          if (version === requestVersion.current) setError(String(reason?.message || reason))
        }
      }, [sessionId])
      React.useEffect(() => {
        setStatus(null); setError(''); setSaveError(''); setSubagentSaveState(''); setQuota(null); setQuotaLoading({ gemini: false, codex: false })
        quotaVersion.current = { gemini: quotaVersion.current.gemini + 1, codex: quotaVersion.current.codex + 1 }
        void refresh()
        const timer = setInterval(() => void refresh(), 5000)
        return () => {
          clearInterval(timer)
          requestVersion.current += 1
          quotaVersion.current = { gemini: quotaVersion.current.gemini + 1, codex: quotaVersion.current.codex + 1 }
        }
      }, [refresh])

      const loadQuota = React.useCallback(async ({ force = false, provider } = {}) => {
        if (!sessionId) return
        const targets = provider === 'gemini' || provider === 'codex' ? [provider] : ['gemini', 'codex']
        const versions = {}
        for (const key of targets) {
          quotaVersion.current[key] += 1
          versions[key] = quotaVersion.current[key]
        }
        setQuotaLoading(current => ({
          ...current,
          ...Object.fromEntries(targets.map(key => [key, true])),
        }))
        try {
          const query = [
            'sessionId=' + encodeURIComponent(sessionId),
            ...(force ? ['refresh=1'] : []),
            ...(provider ? ['provider=' + encodeURIComponent(provider)] : []),
          ].join('&')
          const data = await rpc('/api/gemini-autorouter/quota?' + query)
          if (data?.quota && typeof data.quota === 'object') {
            setQuota(current => {
              const next = { ...(current || {}) }
              for (const key of ['gemini', 'codex']) {
                if (data.quota[key] && (!versions[key] || versions[key] === quotaVersion.current[key])) {
                  if (versions[key] || !next[key]) next[key] = data.quota[key]
                }
              }
              return next
            })
          }
        } catch (reason) {
          const message = String(reason?.message || reason)
          const failedAt = new Date().toISOString()
          setQuota(current => {
            const next = { ...(current || {}) }
            for (const key of targets) {
              if (versions[key] === quotaVersion.current[key]) {
                next[key] = { provider: key, ok: false, fetchedAt: failedAt, buckets: [], error: message }
              }
            }
            return next
          })
        } finally {
          setQuotaLoading(current => {
            const next = { ...current }
            for (const key of targets) {
              if (versions[key] === quotaVersion.current[key]) next[key] = false
            }
            return next
          })
        }
      }, [sessionId])

      const updatePosition = React.useCallback(() => {
        if (!activePanel) return
        const anchor = activePanel === 'records'
          ? (recordsButtonRef.current || toolbarRef.current)
          : (settingsButtonRef.current || toolbarRef.current)
        const rect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null
        const viewport = typeof window !== 'undefined'
          ? { width: window.innerWidth, height: window.innerHeight }
          : null
        const preferredWidth = activePanel === 'records' ? 560 : 540
        setPopoverPos(computePopoverPosition(rect, viewport, { width: preferredWidth }))
      }, [activePanel])

      React.useEffect(() => {
        if (!activePanel) return
        updatePosition()
        const onKeyDown = event => {
          if (event?.key === 'Escape') setActivePanel(null)
        }
        const onPointerDown = event => {
          const target = event?.target
          if (target) {
            if (popoverRef.current && typeof popoverRef.current.contains === 'function' && popoverRef.current.contains(target)) return
            if (toolbarRef.current && typeof toolbarRef.current.contains === 'function' && toolbarRef.current.contains(target)) return
          }
          setActivePanel(null)
        }
        const onScroll = event => {
          const target = event?.target
          if (target && popoverRef.current && typeof popoverRef.current.contains === 'function' && popoverRef.current.contains(target)) return
          updatePosition()
        }
        const hasDoc = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
        const hasWin = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        if (hasDoc) {
          document.addEventListener('keydown', onKeyDown)
          document.addEventListener('mousedown', onPointerDown, true)
        }
        if (hasWin) {
          window.addEventListener('resize', updatePosition)
          window.addEventListener('scroll', onScroll, true)
        }
        return () => {
          if (hasDoc) {
            document.removeEventListener('keydown', onKeyDown)
            document.removeEventListener('mousedown', onPointerDown, true)
          }
          if (hasWin) {
            window.removeEventListener('resize', updatePosition)
            window.removeEventListener('scroll', onScroll, true)
          }
        }
      }, [activePanel, updatePosition])

      React.useEffect(() => {
        const previous = previousPanel.current
        if (activePanel) {
          const panel = popoverRef.current
          if (panel && typeof panel.focus === 'function') panel.focus({ preventScroll: true })
        } else if (previous) {
          const trigger = previous === 'records' ? recordsButtonRef.current : settingsButtonRef.current
          if (trigger && typeof trigger.focus === 'function') trigger.focus({ preventScroll: true })
        }
        previousPanel.current = activePanel
      }, [activePanel])

      const save = async patch => {
        if (!status || busy) return
        const previousStatus = status
        const isSubagentSave = Object.prototype.hasOwnProperty.call(patch, 'subagentEnabled')
        setBusy(true); setError(''); setSaveError('')
        if (isSubagentSave) setSubagentSaveState('saving')
        setStatus(current => mergeStatusPatch(current, patch))
        try {
          let result
          try {
            result = await rpc('/api/gemini-autorouter/preferences', { sessionId, ...patch })
          } catch (reason) {
            setStatus(previousStatus)
            setSaveError(String(reason?.message || reason))
            if (isSubagentSave) setSubagentSaveState('')
            await refresh()
            return
          }
          setStatus(current => mergeStatusPatch(current, result))
          if (isSubagentSave) setSubagentSaveState('saved')
          await refresh()
        } finally { setBusy(false) }
      }

      const loadRuns = React.useCallback(async () => {
        if (!sessionId) return
        try {
          const data = await rpc('/api/gemini-autorouter/runs?sessionId=' + encodeURIComponent(sessionId) + '&limit=20')
          setRuns(Array.isArray(data.runs) ? data.runs : [])
        } catch (reason) {
          setError(String(reason?.message || reason))
        }
      }, [sessionId])

      const runDiagnostic = async action => {
        if (diagnosticBusy) return
        setDiagnosticBusy(true); setError('')
        const endpoint = action === 'test' ? 'test' : action === 'repair' ? 'repair' : 'diagnostics'
        try {
          const data = await rpc(`/api/gemini-autorouter/${endpoint}`, { sessionId, executor: diagnosticExecutor })
          setDiagnostic(data.diagnosis && !data.issues ? data.diagnosis : data)
          await loadRuns()
          await refresh()
        } catch (reason) {
          setDiagnostic(reason.data?.diagnosis || reason.data || { issues: [{ message: String(reason?.message || reason) }] })
          setError(String(reason?.message || reason))
          await loadRuns()
        } finally { setDiagnosticBusy(false) }
      }

      const togglePanel = panel => {
        const opening = activePanel !== panel
        setActivePanel(opening ? panel : null)
        if (opening && panel === 'records') void loadRuns()
        if (opening && panel === 'settings') void loadQuota({ force: false })
      }

      const providers = status?.providers || {
        gemini: { enabled: status?.executor === 'gemini', model: status?.executor === 'gemini' ? status?.model : 'gemini-3.8-flash', effort: status?.executor === 'gemini' ? status?.effort : 'low' },
        codex: { enabled: status?.executor === 'codex', model: status?.executor === 'codex' ? status?.model : 'gpt-6-luna', effort: status?.executor === 'codex' ? status?.effort : 'medium' },
      }
      const enabledExecutors = status?.enabledExecutors || ['gemini', 'codex'].filter(executor => providers[executor]?.enabled)
      const primaryExecutor = status?.primaryExecutor || status?.executor || 'gemini'
      const enabled = status?.enabled === true
      const subagentEnabled = status?.subagentEnabled === true
      const currentAvailable = primaryExecutor === 'codex' ? status?.codexAvailable : status?.geminiAvailable
      const anyAvailable = enabledExecutors.some(executor => executor === 'codex' ? status?.codexAvailable : status?.geminiAvailable)
      const primaryModels = primaryExecutor === 'codex' ? status?.codexModels || [] : status?.geminiModels || []
      const primaryModel = primaryModels.find(model => model.id === status?.model)
      const primaryOptions = enabledExecutors.map(executor => ({ value: executor, label: t(executor) }))
      const unavailable = !status || !status.persisted || !anyAvailable || enabledExecutors.length === 0
      const routeSummary = `${primaryExecutor === 'codex' ? 'Codex' : 'Gemini'} · ${primaryModel?.name || status?.model || t('loading')}${status?.effort ? ` · ${status.effort.toUpperCase()}` : ''} · ${enabledExecutors.length} ${t('routeCount')}`

      const effectiveQuota = quota || status?.quota || null
      const anyQuotaLoading = Boolean(quotaLoading.gemini || quotaLoading.codex)
      const popoverStyle = {
        left: `${popoverPos.left}px`,
        width: `${popoverPos.width}px`,
        maxHeight: `${popoverPos.maxHeight}px`,
        ...(typeof popoverPos.bottom === 'number' ? { bottom: `${popoverPos.bottom}px` } : { top: `${popoverPos.top}px` }),
      }

      const settingsPopover = activePanel === 'settings' ? h('section', {
        key: 'settings-popover',
        ref: popoverRef,
        className: 'gar-popover',
        role: 'dialog',
        'aria-modal': false,
        tabIndex: -1,
        'aria-label': t('settings'),
        'data-testid': 'gemini-autorouter-settings-panel',
        style: popoverStyle,
      }, [
        h('div', { className: 'gar-popover-head', key: 'head' }, [
          h('span', { className: 'gar-popover-title', key: 'title' }, t('settings')),
          h('span', { className: 'gar-summary-line', key: 'summary', title: routeSummary }, routeSummary),
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          h('button', {
            key: 'close', type: 'button', className: 'gar-close',
            'aria-label': t('closePanel'), 'data-testid': 'gemini-autorouter-close',
            onClick: () => setActivePanel(null),
          }, t('closePanel')),
        ]),
        h('div', { className: 'gar-path', key: 'path', title: status?.workspace || '' }, `${t('workspace')}: ${status?.workspace || ''}`),
        h('div', { className: 'gar-top', key: 'top' }, [
          h(SelectField, {
            key: 'primary', label: t('primary'), value: primaryExecutor, disabled: busy || primaryOptions.length === 0,
            testId: 'gemini-autorouter-primary', onChange: value => void save({ primaryExecutor: value }), options: primaryOptions,
          }),
          currentAvailable ? h('span', { className: 'gar-status', key: 'ready' }, `✓ ${t('ready')}`) : null,
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          h('button', {
            key: 'refresh-quota', type: 'button', className: 'gar-action',
            'data-testid': 'gemini-autorouter-quota-refresh',
            disabled: anyQuotaLoading || (!status?.geminiAvailable && !status?.codexAvailable),
            onClick: () => void loadQuota({ force: true }),
          }, anyQuotaLoading ? t('quotaRefreshing') : t('quotaRefreshAll')),
        ]),
        h('div', {
          key: 'subagent',
          className: 'gar-subagent' + (subagentEnabled ? ' on' : ''),
          'data-testid': 'gemini-autorouter-subagent-section',
          'aria-busy': subagentSaveState === 'saving',
        }, [
          h('div', { className: 'gar-subagent-head', key: 'head' }, [
            h('span', { className: 'gar-subagent-title', key: 'title' }, t('subagentRoute')),
            h('span', { className: 'gar-spacer', key: 'spacer' }),
            h('button', {
              key: 'toggle',
              type: 'button',
              className: 'gar-switch' + (subagentEnabled ? ' on' : ''),
              role: 'switch',
              'aria-checked': subagentEnabled,
              'aria-label': t('subagentRoute'),
              'aria-describedby': 'gemini-autorouter-subagent-hint',
              'data-testid': 'gemini-autorouter-subagent-toggle',
              disabled: busy || !status || !status.persisted,
              onClick: () => void save({ subagentEnabled: !subagentEnabled }),
            }, [
              h('span', { className: 'gar-track', key: 'track', 'aria-hidden': 'true' }, h('span', { className: 'gar-knob' })),
              h('span', { key: 'text', role: 'status', 'data-testid': 'gemini-autorouter-subagent-save-status' }, subagentSaveState === 'saving' ? t('saving') : subagentSaveState === 'saved' ? t('savedNow') : subagentEnabled ? t('subagentOn') : t('subagentOff')),
            ]),
          ]),
          h('div', { className: 'gar-hint', id: 'gemini-autorouter-subagent-hint', key: 'hint', 'data-testid': 'gemini-autorouter-subagent-hint' }, t('subagentHint')),
        ]),
        h('div', { className: 'gar-providers', key: 'providers' }, ['gemini', 'codex'].map(provider => h(ProviderCard, {
          key: provider, provider, config: providers[provider], models: provider === 'codex' ? status?.codexModels || [] : status?.geminiModels || [],
          available: provider === 'codex' ? status?.codexAvailable : status?.geminiAvailable,
          primary: primaryExecutor === provider, busy, catalogError: provider === 'codex' ? status?.codexCatalogError : status?.geminiCatalogError,
          quota: effectiveQuota?.[provider] || null,
          quotaLoading: Boolean(quotaLoading[provider]),
          onRefreshQuota: () => void loadQuota({ force: true, provider }),
          t, onSave: save,
        }))),
        h('div', { className: 'gar-hint', key: 'hint' }, `${t('autoHint')} ${t('saved')}。`),
        enabledExecutors.length === 0 ? h('div', { className: 'gar-error', key: 'none' }, t('noEnabled')) : null,
        saveError ? h('div', { className: 'gar-error', role: 'alert', key: 'save-error', 'data-testid': 'gemini-autorouter-save-error', title: saveError }, `${t('saveFailed')}: ${saveError}`) : null,
        error ? h('div', { className: 'gar-error', role: 'alert', key: 'error', 'data-testid': 'gemini-autorouter-refresh-error', title: error }, error) : null,
      ]) : null

      const recordsPopover = activePanel === 'records' ? h('section', {
        key: 'records-popover',
        ref: popoverRef,
        className: 'gar-popover',
        role: 'dialog',
        'aria-modal': false,
        tabIndex: -1,
        'aria-label': t('records'),
        'data-testid': 'gemini-autorouter-records-panel',
        style: popoverStyle,
      }, [
        h('div', { className: 'gar-popover-head', key: 'head' }, [
          h('span', { className: 'gar-popover-title', key: 'title' }, t('records')),
          h('span', { className: 'gar-spacer', key: 'spacer' }),
          h('button', {
            key: 'close', type: 'button', className: 'gar-close',
            'aria-label': t('closePanel'), 'data-testid': 'gemini-autorouter-close',
            onClick: () => setActivePanel(null),
          }, t('closePanel')),
        ]),
        status?.workspace ? h('div', { className: 'gar-path', key: 'path', title: status.workspace }, `${t('workspace')}: ${status.workspace}`) : null,
        h('div', { className: 'gar-actions', key: 'controls' }, [
          h(SelectField, {
            key: 'executor', label: t('executor'), value: diagnosticExecutor, disabled: diagnosticBusy,
            testId: 'gemini-autorouter-diagnostic-executor', onChange: setDiagnosticExecutor,
            options: [{ value: 'gemini', label: t('gemini') }, { value: 'codex', label: t('codex') }],
          }),
          h('button', { key: 'check', type: 'button', className: 'gar-action', 'data-testid': 'gemini-autorouter-diagnose', disabled: diagnosticBusy, onClick: () => void runDiagnostic('check') }, diagnosticBusy ? t('running') : t('diagnose')),
          h('button', { key: 'test', type: 'button', className: 'gar-action', 'data-testid': 'gemini-autorouter-test', disabled: diagnosticBusy, onClick: () => void runDiagnostic('test') }, t('liveTest')),
          h('button', { key: 'repair', type: 'button', className: 'gar-action', 'data-testid': 'gemini-autorouter-repair', disabled: diagnosticBusy, onClick: () => void runDiagnostic('repair') }, t('repair')),
          h('button', { key: 'refresh', type: 'button', className: 'gar-action', disabled: diagnosticBusy, onClick: () => void loadRuns() }, t('refreshRuns')),
        ]),
        diagnostic ? h('div', { key: 'diagnostic', 'data-testid': 'gemini-autorouter-diagnostic-result' }, [
          h('div', { className: diagnostic.healthy === true || (diagnostic.healthy === undefined && diagnostic.ok) ? 'gar-status' : 'gar-error', key: 'title' }, diagnostic.title || (diagnostic.healthy === false ? t('issuesFound') : diagnostic.healthy === true ? t('healthy') : diagnostic.ok ? t('testPassed') : t('diagnosticResult'))),
          diagnostic.message ? h('div', { className: 'gar-hint', key: 'message' }, diagnostic.message) : null,
          diagnostic.advice ? h('div', { className: 'gar-hint', key: 'advice' }, diagnostic.advice) : null,
          diagnostic.endpoint ? h('div', { className: 'gar-error-detail', key: 'endpoint' }, diagnostic.endpoint) : null,
          Array.isArray(diagnostic.issues) ? diagnostic.issues.map((issue, index) => h('div', { key: issue.code || index, className: 'gar-run' }, [
            h('div', { className: 'gar-error', key: 'message' }, `${issue.code || ''} ${issue.message || issue.title || ''}`),
            issue.advice ? h('div', { className: 'gar-hint', key: 'advice' }, issue.advice) : null,
            issue.endpoint ? h('div', { className: 'gar-error-detail', key: 'endpoint' }, issue.endpoint) : null,
          ])) : null,
          diagnostic.response ? h('pre', { className: 'gar-error-detail', key: 'response' }, diagnostic.response) : null,
          diagnostic.stderr ? h('pre', { className: 'gar-error-detail', key: 'stderr' }, diagnostic.stderr) : null,
        ]) : null,
        h('div', { className: 'gar-label', key: 'runs-title' }, t('recentRuns')),
        h('div', { className: 'gar-runs', key: 'runs' }, runs.length === 0 ? h('span', { className: 'gar-hint' }, t('noRuns')) : runs.map(run => h('article', { className: 'gar-run', key: run.id, 'data-testid': 'gemini-autorouter-run' }, [
          h('div', { className: 'gar-run-head', key: 'head' }, [
            h('span', { className: run.ok ? 'gar-status' : 'gar-error', key: 'status' }, run.ok ? '✓' : '✕'),
            h('span', { key: 'model' }, `${run.executor} · ${run.model} · ${run.effort || t('defaultEffort')}`),
            h('span', { className: 'gar-run-meta', key: 'category' }, run.category),
          ]),
          h('div', { className: 'gar-run-meta', key: 'meta' }, `${run.startedAt} · ${Number(run.durationSeconds || 0).toFixed(2)}s${run.conversationId ? ` · ${run.conversationId}` : ''}`),
          run.promptPreview ? h('div', { className: 'gar-hint', key: 'prompt' }, run.promptPreview) : null,
          run.errorMessage ? h('div', { className: 'gar-run-error', key: 'error' }, `${run.errorCode || ''}: ${run.errorMessage}`) : null,
          run.stderr ? h('pre', { className: 'gar-error-detail', key: 'stderr' }, run.stderr) : null,
        ]))),
        saveError ? h('div', { className: 'gar-error', role: 'alert', key: 'save-error', 'data-testid': 'gemini-autorouter-save-error', title: saveError }, `${t('saveFailed')}: ${saveError}`) : null,
        error ? h('div', { className: 'gar-error', role: 'alert', key: 'error', 'data-testid': 'gemini-autorouter-refresh-error', title: error }, error) : null,
      ]) : null

      return h('div', { className: 'gar-wrap', ref: toolbarRef, 'data-testid': 'gemini-autorouter-toolbar' }, [
        h('style', { key: 'style' }, CSS),
        h('button', {
          key: 'switch', type: 'button', className: 'gar-switch' + (enabled ? ' on' : ''), role: 'switch',
          'aria-checked': enabled, 'aria-label': t('autoRoute'), 'data-testid': 'gemini-autorouter-toggle',
          disabled: busy || unavailable, onClick: () => void save({ enabled: !enabled }),
          title: `${t('autoRoute')} · ${routeSummary}`,
        }, [
          h('span', { className: 'gar-track', key: 'track', 'aria-hidden': 'true' }, h('span', { className: 'gar-knob' })),
          h('span', { key: 'text' }, busy ? '…' : enabled ? t('on') : t('off')),
        ]),
        h('button', {
          key: 'details', ref: settingsButtonRef, type: 'button',
          className: 'gar-trigger' + (activePanel === 'settings' ? ' active' : ''),
          'aria-expanded': activePanel === 'settings', 'aria-haspopup': 'dialog', 'aria-label': t('settings'),
          'data-testid': 'gemini-autorouter-details', title: `${t('settings')} · ${routeSummary}`,
          onClick: () => togglePanel('settings'),
        }, [
          h(RouteIcon, { key: 'icon' }),
          h('span', { key: 'text' }, t('routeShort')),
          saveError || error ? h('span', { key: 'dot', className: 'gar-dot', title: saveError || error }) : null,
        ]),
        h('button', {
          key: 'records', ref: recordsButtonRef, type: 'button',
          className: 'gar-trigger' + (activePanel === 'records' ? ' active' : ''),
          'aria-expanded': activePanel === 'records', 'aria-haspopup': 'dialog', 'aria-label': t('records'),
          'data-testid': 'gemini-autorouter-records', title: t('records'),
          onClick: () => togglePanel('records'),
        }, [
          h(ActivityIcon, { key: 'icon' }),
          h('span', { key: 'text' }, t('recordsShort')),
        ]),
        renderPortal(settingsPopover || recordsPopover),
      ])
    }

    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null, resetKey: 0 }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      componentDidCatch(error, info) {
        console.error('[dsh-agent-router] 面板渲染异常', error, info?.componentStack)
      }
      render() {
        const t = this.props.translate || (key => Object.prototype.hasOwnProperty.call(ZH, key) ? ZH[key] : key)
        if (!this.state.error) return h(RouterPanel, { ...this.props, key: this.state.resetKey })
        const error = this.state.error
        return h('div', { className: 'gar-boundary', 'data-testid': 'gemini-autorouter-error', title: `${t('panelErrorHint')}\n${error.message}` }, [
          h('style', { key: 'style' }, CSS),
          h('span', { className: 'gar-error', key: 'title' }, t('panelError')),
          h('button', {
            key: 'retry', type: 'button', className: 'gar-detail-button',
            onClick: () => this.setState(previous => ({ error: null, resetKey: previous.resetKey + 1 })),
          }, t('retry')),
        ])
      }
    }

    exports.inject = ['slots']
    exports.apply = function apply(ctx) {
      const locale = ctx.get('locale')
      let translate = key => Object.prototype.hasOwnProperty.call(ZH, key) ? ZH[key] : key
      if (locale) {
        ctx.effect(() => {
          const zh = locale.register('gemini-autorouter', 'zh', ZH)
          const en = locale.register('gemini-autorouter', 'en', EN)
          return () => { zh(); en() }
        }, 'gemini-autorouter-locale')
        translate = locale.bind('gemini-autorouter')
      }
      const slots = ctx.get('slots')
      if (!slots) return
      try {
        slots.inject('conversation.input.left', () => {
          slots.register({
            name: 'conversation.input.left', id: 'gemini-autorouter-switch', order: 15,
            label: () => translate('label'),
          }, slotProps => h(PanelBoundary, { ...slotProps, localeService: locale, translate }))
        })
      } catch (error) {
        console.error('[dsh-agent-router] 多路面板注册失败', error)
      }
    }
    exports.__testMergeStatusPatch = mergeStatusPatch
    exports.__testRouterPanel = RouterPanel
    exports.__testComputePopoverPosition = computePopoverPosition
    exports.__testFormatQuotaReset = formatQuotaReset
    exports.__testFormatQuotaWindow = formatQuotaWindow
    return module.exports
  },
})
