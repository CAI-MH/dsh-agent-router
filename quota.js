import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import {
  jsonSafe,
  parseAgyOutput,
  redact,
  resolveAgyBinary,
  resolveCodexBinary,
  runCaptured,
} from './engine.js'

const MAX_RPC_OUTPUT_BYTES = 4 * 1024 * 1024
const ERROR_PREVIEW_CHARS = 1200

function previewError(value) {
  const text = redact(value).replace(/\s+/g, ' ').trim()
  return text.length > ERROR_PREVIEW_CHARS ? `${text.slice(0, ERROR_PREVIEW_CHARS)}…` : text
}

function normalizeIsoTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const ms = Date.parse(value)
  if (!Number.isFinite(ms) || ms <= 0) return null
  return new Date(ms).toISOString()
}

function normalizeUnixTimestamp(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null
  const ms = value > 1e12 ? value : value * 1000
  if (!Number.isFinite(ms) || ms <= 0) return null
  return new Date(ms).toISOString()
}

export function formatWindowDurationMins(mins) {
  if (typeof mins !== 'number' || !Number.isFinite(mins) || mins <= 0) return null
  const rounded = Math.round(mins)
  if (rounded === 10080) return 'weekly'
  if (rounded === 300) return '5h'
  if (rounded === 1440) return '24h'
  if (rounded % 1440 === 0) return `${rounded / 1440}d`
  if (rounded % 60 === 0) return `${rounded / 60}h`
  return `${rounded}m`
}

function windowRank(windowKey) {
  const key = String(windowKey ?? '').toLowerCase()
  if (key === '5h') return 1
  if (key === '24h' || key === '1d' || key === 'daily') return 2
  if (key === 'weekly' || key === '7d') return 3
  const match = key.match(/^(\d+)([mhd])$/)
  if (match) {
    const amount = Number(match[1])
    const unit = match[2]
    const mins = unit === 'm' ? amount : unit === 'h' ? amount * 60 : amount * 1440
    return 10 + mins
  }
  return 100000
}

function normalizeGeminiWindow(bucket) {
  const raw = String(bucket?.window ?? '').trim().toLowerCase()
  if (raw) return raw
  const id = String(bucket?.id ?? '').toLowerCase()
  if (id.includes('5h')) return '5h'
  if (id.includes('weekly')) return 'weekly'
  return String(bucket?.name ?? bucket?.id ?? 'quota').trim() || 'quota'
}

export function parseGeminiQuota(stdout, { now = () => Date.now() } = {}) {
  const parsed = parseAgyOutput(stdout)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('无法解析 Antigravity 额度 JSON 输出。')
  }
  if (parsed.status !== 'SUCCESS') {
    const detail = previewError(parsed.error?.message ?? parsed.response ?? '')
    throw new Error(detail ? `Antigravity 额度查询失败：${detail}` : `Antigravity 额度查询失败（status=${parsed.status ?? 'unknown'}）。`)
  }
  const groups = parsed.command?.data?.groups
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new Error('Antigravity 额度响应缺少分组数据。')
  }
  const group = groups.find(item =>
    /gemini/i.test(String(item?.name ?? ''))
    || (Array.isArray(item?.buckets) && item.buckets.some(bucket => /^gemini/i.test(String(bucket?.id ?? ''))))
  ) ?? groups[0]

  const rawBuckets = Array.isArray(group?.buckets) ? group.buckets : []
  const buckets = []
  for (const bucket of rawBuckets) {
    if (typeof bucket?.remaining_fraction !== 'number' || !Number.isFinite(bucket.remaining_fraction)) continue
    const remainingPercent = Math.max(0, Math.min(100, Math.round(bucket.remaining_fraction * 100)))
    const window = normalizeGeminiWindow(bucket)
    buckets.push({
      id: typeof bucket.id === 'string' && bucket.id.trim() ? bucket.id.trim() : `gemini-${window}`,
      window,
      label: typeof bucket.name === 'string' && bucket.name.trim() ? bucket.name.trim() : window,
      remainingPercent,
      usedPercent: 100 - remainingPercent,
      resetAt: normalizeIsoTimestamp(bucket.reset_time),
    })
  }
  if (buckets.length === 0) {
    throw new Error('Antigravity 额度响应不含可用额度窗口。')
  }
  buckets.sort((left, right) => windowRank(left.window) - windowRank(right.window))
  return jsonSafe({
    provider: 'gemini',
    ok: true,
    fetchedAt: new Date(now()).toISOString(),
    groupName: typeof group?.name === 'string' && group.name.trim() ? group.name.trim() : null,
    buckets,
    error: null,
  })
}

export function parseCodexRateLimits(result, { now = () => Date.now() } = {}) {
  if (!result || typeof result !== 'object') {
    throw new Error('Codex 未返回有效额度响应。')
  }
  const byId = result.rateLimitsByLimitId
  const snapshot = (byId && typeof byId === 'object' ? byId.codex : null) ?? result.rateLimits
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('Codex 未返回有效额度快照。')
  }
  const limitId = typeof snapshot.limitId === 'string' && snapshot.limitId.trim() ? snapshot.limitId.trim() : 'codex'
  const buckets = []
  for (const [slot, win] of [['primary', snapshot.primary], ['secondary', snapshot.secondary]]) {
    if (!win || typeof win !== 'object') continue
    if (typeof win.usedPercent !== 'number' || !Number.isFinite(win.usedPercent)) continue
    const usedPercent = Math.max(0, Math.min(100, Math.round(win.usedPercent)))
    const window = formatWindowDurationMins(win.windowDurationMins) ?? slot
    buckets.push({
      id: `${limitId}-${slot}-${window}`,
      window,
      label: window,
      remainingPercent: 100 - usedPercent,
      usedPercent,
      resetAt: normalizeUnixTimestamp(win.resetsAt),
    })
  }
  const unlimited = snapshot.credits?.unlimited === true
  if (buckets.length === 0 && !unlimited) {
    throw new Error('Codex 额度快照不含可用额度窗口。')
  }
  buckets.sort((left, right) => windowRank(left.window) - windowRank(right.window))
  return jsonSafe({
    provider: 'codex',
    ok: true,
    fetchedAt: new Date(now()).toISOString(),
    planType: typeof snapshot.planType === 'string' && snapshot.planType.trim() ? snapshot.planType.trim() : null,
    ordinaryUsageAllowed: typeof result.ordinaryUsageAllowed === 'boolean' ? result.ordinaryUsageAllowed : null,
    unlimited,
    buckets,
    error: null,
  })
}

export async function readGeminiQuota({
  binary,
  cwd,
  timeoutMs = 15000,
  signal,
  runner = runCaptured,
  now = () => Date.now(),
} = {}) {
  const raw = await runner({
    executable: resolveAgyBinary(binary),
    args: ['usage', '--json'],
    cwd,
    timeoutMs,
    signal,
  })
  if (!raw.ok) {
    const detail = previewError(raw.error?.message || raw.stderr || '')
    throw new Error(detail || `无法读取 Antigravity 额度（exitCode=${raw.exitCode ?? 'unknown'}）。`)
  }
  return parseGeminiQuota(raw.stdout, { now })
}

export async function readCodexQuota({
  binary,
  cwd,
  timeoutMs = 15000,
  signal,
  spawnFn = spawn,
  clientVersion = '0.9.0',
  now = () => Date.now(),
} = {}) {
  const executable = resolveCodexBinary(binary)
  const env = {
    ...process.env,
    NO_COLOR: '1',
    PATH: [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(delimiter),
  }

  return await new Promise((resolve, reject) => {
    let child
    let buffer = ''
    let stderr = ''
    let outputBytes = 0
    let initialized = false
    let settled = false
    let timeoutTimer
    let forceTimer

    const killChild = () => {
      if (!child) return
      try { child.stdin?.end() } catch {}
      try { child.kill('SIGTERM') } catch {}
      clearTimeout(forceTimer)
      forceTimer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch {}
      }, 2000)
      forceTimer.unref?.()
    }

    const cleanup = () => {
      clearTimeout(timeoutTimer)
      signal?.removeEventListener('abort', onAbort)
      killChild()
    }

    const succeed = value => {
      if (settled) return
      settled = true
      cleanup()
      resolve(value)
    }

    const fail = message => {
      if (settled) return
      settled = true
      cleanup()
      reject(new Error(previewError(message) || '无法读取 Codex 额度。'))
    }

    const onAbort = () => fail('Codex 额度读取已取消。')

    const send = payload => {
      if (settled || !child?.stdin) return
      try {
        child.stdin.write(`${JSON.stringify(payload)}\n`)
      } catch (error) {
        fail(`Codex app-server 写入失败：${error?.message ?? error}`)
      }
    }

    try {
      child = spawnFn(executable, ['app-server'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (error) {
      fail(error?.message ?? error)
      return
    }

    timeoutTimer = setTimeout(() => {
      fail(`Codex 额度读取超时（${timeoutMs}ms）。`)
    }, timeoutMs)

    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    child.stdin?.on('error', error => {
      if (error?.code !== 'EPIPE' && !settled) {
        stderr += `${redact(error?.message ?? error)}\n`
      }
    })

    child.stderr?.on('data', chunk => {
      if (Buffer.byteLength(stderr) < ERROR_PREVIEW_CHARS * 4) {
        stderr += chunk.toString('utf8')
      }
    })

    child.stdout?.on('data', chunk => {
      if (settled) return
      outputBytes += chunk.length
      if (outputBytes > MAX_RPC_OUTPUT_BYTES) {
        fail('Codex app-server 输出超过限制，已终止。')
        return
      }
      buffer += chunk.toString('utf8')
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex !== -1 && !settled) {
        const line = buffer.slice(0, newlineIndex).trim()
        buffer = buffer.slice(newlineIndex + 1)
        newlineIndex = buffer.indexOf('\n')
        if (!line) continue
        let message
        try {
          message = JSON.parse(line)
        } catch {
          continue
        }
        if (message?.id === 1 && !initialized) {
          if (message.error) {
            fail(message.error.message ?? JSON.stringify(message.error))
            return
          }
          initialized = true
          send({ jsonrpc: '2.0', method: 'initialized' })
          send({
            jsonrpc: '2.0',
            id: 2,
            method: 'account/rateLimits/read',
            params: { excludeResetCreditDetails: true },
          })
        } else if (message?.id === 2) {
          if (message.error) {
            fail(message.error.message ?? JSON.stringify(message.error))
            return
          }
          try {
            succeed(parseCodexRateLimits(message.result, { now }))
          } catch (error) {
            fail(error?.message ?? error)
          }
          return
        }
      }
    })

    child.on('error', error => {
      if (error?.code === 'ENOENT') {
        fail(`找不到 CLI：${executable}。请检查插件的可执行文件配置。`)
        return
      }
      fail(error?.message ?? error)
    })

    child.on('close', exitCode => {
      if (settled) {
        clearTimeout(forceTimer)
        return
      }
      const detail = previewError(stderr)
      fail(detail || `Codex app-server 提前退出（exitCode=${exitCode ?? 'unknown'}）。`)
    })

    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        clientInfo: {
          name: 'dsh-gemini-autorouter',
          title: 'DSH Agent Router',
          version: clientVersion,
        },
        capabilities: null,
      },
    })
  })
}

export function createQuotaReader({ readGemini, readCodex, now = () => Date.now(), ttlMs = 60000 }) {
  const readers = { gemini: readGemini, codex: readCodex }
  const entries = { gemini: null, codex: null }
  const fetchedAtMs = { gemini: 0, codex: 0 }
  const inflight = { gemini: null, codex: null }

  const readProvider = (provider, { force = false } = {}) => {
    if (!force && entries[provider] && now() - fetchedAtMs[provider] < ttlMs) {
      return Promise.resolve(entries[provider])
    }
    if (inflight[provider]) return inflight[provider]
    const task = (async () => {
      try {
        const snapshot = await Promise.resolve().then(() => readers[provider]())
        entries[provider] = jsonSafe({
          provider,
          ok: true,
          fetchedAt: snapshot?.fetchedAt ?? new Date(now()).toISOString(),
          ...snapshot,
          error: null,
        })
      } catch (reason) {
        entries[provider] = jsonSafe({
          provider,
          ok: false,
          fetchedAt: new Date(now()).toISOString(),
          buckets: [],
          error: previewError(reason?.message ?? reason) || `无法读取 ${provider} 额度。`,
        })
      }
      fetchedAtMs[provider] = now()
      return entries[provider]
    })()
    inflight[provider] = task
    return task.finally(() => {
      if (inflight[provider] === task) inflight[provider] = null
    })
  }

  const read = async ({ force = false, provider } = {}) => {
    if (provider === 'gemini' || provider === 'codex') {
      await readProvider(provider, { force })
    } else {
      await Promise.all([
        readProvider('gemini', { force }),
        readProvider('codex', { force }),
      ])
    }
    return jsonSafe({
      gemini: entries.gemini,
      codex: entries.codex,
    })
  }

  const getCached = () => {
    if (!entries.gemini && !entries.codex) return null
    return jsonSafe({
      gemini: entries.gemini,
      codex: entries.codex,
    })
  }

  return { read, getCached }
}
