import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
const ERROR_PREVIEW_CHARS = 4000
const AGY_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

export function jsonSafe(value) {
  if (Array.isArray(value)) return value.map(jsonSafe)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([, member]) => member !== undefined)
      .map(([key, member]) => [key, jsonSafe(member)]))
  }
  return value
}

export function createCatalogReader({ listGemini, listCodex, now = () => Date.now(), ttlMs = 60000 }) {
  let cache
  let cacheAt = 0
  let pending
  return async () => {
    if (cache && now() - cacheAt < ttlMs) return cache
    if (pending) return pending
    pending = (async () => {
      const [gemini, codex] = await Promise.allSettled([
        Promise.resolve().then(() => listGemini()),
        Promise.resolve().then(() => listCodex()),
      ])
      cache = {
        geminiModels: gemini.status === 'fulfilled' ? gemini.value : [],
        codexModels: codex.status === 'fulfilled' ? codex.value : [],
        geminiCatalogError: gemini.status === 'rejected' ? String(gemini.reason?.message ?? gemini.reason) : null,
        codexCatalogError: codex.status === 'rejected' ? String(codex.reason?.message ?? codex.reason) : null,
      }
      cacheAt = now()
      return cache
    })()
    try {
      return await pending
    } finally {
      pending = undefined
    }
  }
}

function isExecutableFile(executable) {
  try {
    if (!statSync(executable).isFile()) return false
    if (process.platform !== 'win32') accessSync(executable, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function resolveAgyBinary(configured) {
  if (typeof configured === 'string' && configured.trim()) return configured.trim()
  if (typeof process.env.AGY_BIN === 'string' && process.env.AGY_BIN.trim()) return process.env.AGY_BIN.trim()
  const executable = process.platform === 'win32' ? 'agy.exe' : 'agy'
  const homeBinary = join(homedir(), '.local', 'bin', executable)
  return isExecutableFile(homeBinary) ? homeBinary : executable
}

export function isExecutableAvailable(executable) {
  if (typeof executable !== 'string' || !executable) return false
  if (isExecutableFile(executable)) return true
  if (executable.includes('/') || executable.includes('\\')) return false
  const extensions = process.platform === 'win32' ? ['', '.exe'] : ['']
  const directories = [
    join(homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    ...(process.env.PATH ?? '').split(delimiter),
  ]
  return directories.some(directory => directory && extensions.some(extension => isExecutableFile(join(directory, `${executable}${extension}`))))
}

export function resolveCodexBinary(configured) {
  if (typeof configured === 'string' && configured.trim()) return configured.trim()
  if (typeof process.env.CODEX_BIN === 'string' && process.env.CODEX_BIN.trim()) return process.env.CODEX_BIN.trim()
  const executable = process.platform === 'win32' ? 'codex.exe' : 'codex'
  for (const candidate of [join('/opt/homebrew/bin', executable), join('/usr/local/bin', executable)]) {
    if (isExecutableFile(candidate)) return candidate
  }
  return executable
}

export function resolveAgyModel(model, effort) {
  if (!effort || !AGY_EFFORTS.includes(effort)) return model
  const suffix = AGY_EFFORTS.find(level => model.endsWith(`-${level}`))
  return `${suffix ? model.slice(0, -(suffix.length + 1)) : model}-${effort}`
}

export function buildAgyArgs({ prompt, model, effort, timeoutMs, conversationId }) {
  const args = [
    '-p', prompt,
    '--model', resolveAgyModel(model, effort),
    '--output-format', 'json',
    '--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`,
    '--sandbox',
  ]
  if (conversationId) args.push('--conversation', conversationId)
  return args
}

export function buildCodexArgs({ model, effort, conversationId }) {
  const args = ['exec']
  if (conversationId) {
    args.push('resume', conversationId, '-', '--json', '--skip-git-repo-check')
  } else {
    args.push(
      '-',
      '--json',
      '--color', 'never',
      '--skip-git-repo-check',
      '--sandbox', 'workspace-write',
    )
  }
  if (model) args.push('--model', model)
  if (effort) args.push('-c', `model_reasoning_effort=${JSON.stringify(effort)}`)
  return args
}

export function redact(value) {
  return String(value ?? '')
    .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/\b(AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z._-]+|AKIA[0-9A-Z]{16})\b/g, '[REDACTED_CREDENTIAL]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-(?:proj-)?[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g, '[REDACTED_CREDENTIAL]')
    .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED_CREDENTIALS]@')
    .replace(/(Bearer\s+)[^\s]+/gi, '$1[REDACTED]')
    .replace(/((?:"|')?\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|token)\b(?:"|')?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}]+)/gi, (_match, prefix, secret) => {
      const quote = secret.startsWith('"') || secret.startsWith("'") ? secret[0] : ''
      return `${prefix}${quote}[REDACTED]${quote}`
    })
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\/Users\/[^/\s]+/g, '/Users/[REDACTED_USER]')
    .replace(/\/home\/[^/\s]+/g, '/home/[REDACTED_USER]')
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/g, '[REDACTED_HOME_PATH]')
}

function preview(value) {
  const text = redact(value).trim()
  return text.length > ERROR_PREVIEW_CHARS ? `${text.slice(0, ERROR_PREVIEW_CHARS)}…` : text
}

export function parseAgyOutput(stdout) {
  const text = String(stdout ?? '').trim()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {}
  const lines = text.split(/\r?\n/).filter(line => line.trim())
  if (lines.length > 1) {
    try {
      return JSON.parse(lines.at(-1))
    } catch {}
  }
  return undefined
}

export function parseCodexOutput(stdout) {
  let conversationId
  let response = ''
  let usage
  let failure
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === 'thread.started') conversationId = event.thread_id
    if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
      response = event.item.text
    }
    if (event.type === 'turn.completed') usage = event.usage
    if (event.type === 'turn.failed' || event.type === 'error') {
      failure = event.error?.message ?? event.message ?? 'Codex 执行失败。'
    }
  }
  return { conversationId, response, usage, failure }
}

export async function runCaptured({ executable, args, cwd, timeoutMs, signal, stdinText }) {
  const startedAt = Date.now()
  const env = {
    ...process.env,
    NO_COLOR: '1',
    PATH: [join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(delimiter),
  }

  return await new Promise(resolve => {
    let child
    let stdout = ''
    let stderr = ''
    let outputBytes = 0
    let outputExceeded = false
    let timedOut = false
    let aborted = false
    let settled = false
    let forceTimer
    let timeoutTimer

    const finish = value => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      clearTimeout(forceTimer)
      signal?.removeEventListener('abort', onAbort)
      resolve(jsonSafe({
        cwd,
        durationSeconds: (Date.now() - startedAt) / 1000,
        ...value,
      }))
    }
    const kill = () => {
      child.kill('SIGTERM')
      clearTimeout(forceTimer)
      forceTimer = setTimeout(() => child.kill('SIGKILL'), 5000)
    }
    const onAbort = () => {
      aborted = true
      kill()
    }

    try {
      child = spawn(executable, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (error) {
      finish({ ok: false, error: { code: 'SPAWN_FAILED', message: redact(error?.message ?? error) } })
      return
    }

    timeoutTimer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', chunk => {
      outputBytes += chunk.length
      if (outputBytes > MAX_OUTPUT_BYTES) {
        outputExceeded = true
        kill()
        return
      }
      if (!outputExceeded) stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', chunk => {
      if (Buffer.byteLength(stderr) < MAX_OUTPUT_BYTES) stderr += chunk.toString('utf8')
    })
    child.stdin.on('error', error => {
      if (error?.code !== 'EPIPE') stderr += `${redact(error?.message ?? error)}\n`
    })
    child.on('error', error => {
      const missing = error?.code === 'ENOENT'
      finish({
        ok: false,
        error: {
          code: missing ? 'CLI_NOT_FOUND' : 'SPAWN_FAILED',
          message: missing ? `找不到 CLI：${executable}。请检查插件的可执行文件配置。` : redact(error?.message ?? error),
        },
        stderr: preview(stderr),
      })
    })
    child.on('close', (exitCode, exitSignal) => {
      if (aborted || signal?.aborted) {
        finish({ ok: false, error: { code: 'ABORTED', message: '委派已取消。' }, stderr: preview(stderr) })
        return
      }
      if (timedOut) {
        finish({ ok: false, error: { code: 'TIMEOUT', message: `委派超过 ${timeoutMs}ms，已终止直接 CLI 子进程；请检查是否仍有后代进程。` }, stderr: preview(stderr) })
        return
      }
      if (outputExceeded) {
        finish({ ok: false, error: { code: 'OUTPUT_TOO_LARGE', message: 'CLI 输出超过 16 MiB，已终止。' } })
        return
      }
      finish({ ok: exitCode === 0, exitCode, exitSignal: exitSignal ?? null, stdout, stderr: preview(stderr) })
    })

    if (typeof stdinText === 'string') child.stdin.end(stdinText)
    else child.stdin.end()
  })
}

export async function runAntigravity({ binary, prompt, model, effort, timeoutMs, conversationId, cwd, signal }) {
  const effectiveModel = resolveAgyModel(model, effort)
  const raw = await runCaptured({
    executable: resolveAgyBinary(binary),
    args: buildAgyArgs({ prompt, model, effort, timeoutMs, conversationId }),
    cwd,
    timeoutMs: timeoutMs + 10000,
    signal,
  })
  const parsed = parseAgyOutput(raw.stdout)
  const common = { cwd, executor: 'gemini', model: effectiveModel, effort: effort ?? null, sandbox: true, durationSeconds: raw.durationSeconds }
  if (raw.error || raw.ok === false && !parsed) return jsonSafe({ ...common, ok: false, error: raw.error ?? { code: 'INVALID_AGY_OUTPUT', message: '无法解析 Antigravity 的 JSON 输出。' }, stderr: raw.stderr, stdoutPreview: preview(raw.stdout) })
  if (raw.ok && parsed?.status === 'SUCCESS') {
    return jsonSafe({
      ...common,
      ok: true,
      status: parsed.status,
      response: typeof parsed.response === 'string' ? parsed.response : '',
      conversationId: parsed.conversation_id ?? null,
      agyDurationSeconds: parsed.duration_seconds ?? null,
      numTurns: parsed.num_turns ?? null,
      usage: parsed.usage ?? null,
      ...(raw.stderr ? { stderr: raw.stderr } : {}),
    })
  }
  return jsonSafe({
    ...common,
    ok: false,
    exitCode: raw.exitCode,
    status: parsed?.status ?? null,
    conversationId: parsed?.conversation_id ?? null,
    error: { code: 'AGY_FAILED', message: `Antigravity 未成功完成（status=${parsed?.status ?? 'unknown'}，exitCode=${raw.exitCode}）。` },
    response: typeof parsed?.response === 'string' ? parsed.response : null,
    stderr: raw.stderr,
  })
}

export async function runCodex({ binary, prompt, model, effort, timeoutMs, conversationId, cwd, signal }) {
  const raw = await runCaptured({
    executable: resolveCodexBinary(binary),
    args: buildCodexArgs({ model, effort, conversationId }),
    cwd,
    timeoutMs,
    signal,
    stdinText: prompt,
  })
  const parsed = parseCodexOutput(raw.stdout)
  const common = {
    cwd,
    executor: 'codex',
    model: model ?? null,
    effort: effort ?? null,
    sandbox: 'workspace-write',
    durationSeconds: raw.durationSeconds,
  }
  if (raw.ok && !parsed.failure && parsed.response) {
    return jsonSafe({ ...common, ok: true, status: 'SUCCESS', ...parsed })
  }
  return jsonSafe({
    ...common,
    ok: false,
    exitCode: raw.exitCode,
    status: 'FAILED',
    ...parsed,
    error: raw.error ?? { code: 'CODEX_FAILED', message: parsed.failure ?? `Codex 未成功完成（exitCode=${raw.exitCode}）。` },
    stderr: raw.stderr,
  })
}

export async function listCodexModels(binary, timeoutMs = 20000) {
  const raw = await runCaptured({ executable: resolveCodexBinary(binary), args: ['debug', 'models'], timeoutMs })
  if (!raw.ok) throw new Error(raw.error?.message ?? raw.stderr ?? '无法读取 Codex 模型目录。')
  const parsed = JSON.parse(raw.stdout)
  return (parsed.models ?? []).filter(model => model.visibility !== 'hide' && typeof model.slug === 'string').map(model => ({
    id: model.slug,
    name: model.display_name ?? model.slug,
    defaultEffort: model.default_reasoning_level ?? null,
    efforts: (model.supported_reasoning_levels ?? []).map(level => level.effort).filter(level => typeof level === 'string'),
  }))
}

export async function listGeminiModels(binary, timeoutMs = 20000) {
  const raw = await runCaptured({ executable: resolveAgyBinary(binary), args: ['models'], timeoutMs })
  if (!raw.ok) throw new Error(raw.error?.message ?? raw.stderr ?? '无法读取 Antigravity 模型目录。')
  const groups = new Map()
  for (const line of raw.stdout.split(/\r?\n/)) {
    const match = line.trim().match(/^(\S+)\s+(.+)$/)
    if (!match) continue
    const [, fullId, fullName] = match
    const suffix = AGY_EFFORTS.find(level => fullId.endsWith(`-${level}`))
    const id = suffix ? fullId.slice(0, -(suffix.length + 1)) : fullId
    const name = suffix ? fullName.replace(new RegExp(`\\s*\\(${suffix}\\)$`, 'i'), '') : fullName
    const current = groups.get(id) ?? { id, name, defaultEffort: suffix ?? null, efforts: [] }
    if (suffix && !current.efforts.includes(suffix)) current.efforts.push(suffix)
    groups.set(id, current)
  }
  return [...groups.values()].map(model => ({
    ...model,
    efforts: AGY_EFFORTS.filter(level => model.efforts.includes(level)),
  }))
}
