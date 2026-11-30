import { redact } from './engine.js'

export function classifyFailure(result) {
  if (!result || result.ok) return null
  const text = [result.error?.code, result.error?.message, result.stderr].filter(Boolean).join('\n')
  if (/Eligibility check failed|loadCodeAssist|daily-cloudcode-pa|cloudcode-pa/i.test(text)) {
    return {
      code: 'ELIGIBILITY_NETWORK',
      title: 'Antigravity 资格检查连接失败',
      endpoint: 'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
      advice: '这是 Cloud Code 资格检查阶段的网络/代理连接问题，不是模型或强度错误。请检查 DSH 与 Antigravity 进程的 HTTPS_PROXY/https_proxy 代理环境、网络和证书，再点击“实际测试”。不要重置模型配置。',
    }
  }
  if (/TIMEOUT|timed out|超时/i.test(text)) {
    return { code: 'TIMEOUT', title: '执行超时', advice: '检查网络状况，必要时增加超时；不要重复启动可能仍在运行的任务。' }
  }
  if (/401|403|unauthor|credential|login|token|permission|登录|授权/i.test(text)) {
    return { code: 'AUTH', title: '认证或权限异常', advice: '检查对应 CLI 的登录态和账号权限。不要在聊天或日志中粘贴令牌。' }
  }
  if (/model.*not|unknown model|invalid model|不存在|不支持/i.test(text)) {
    return { code: 'MODEL_CONFIG', title: '模型配置失效', advice: '刷新模型目录，并使用“修复模型配置”选择当前账号可用的模型与强度。' }
  }
  if (/EOF|ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|network|socket|connection/i.test(text)) {
    return { code: 'NETWORK', title: '网络连接异常', advice: '检查网络、DNS、代理与证书环境，然后运行实际测试。' }
  }
  return { code: result.error?.code || 'EXECUTION_FAILED', title: '执行失败', advice: '查看错误码和 stderr 摘要；先运行诊断，再决定是否需要修改配置。' }
}

export function publicRunRecord(result) {
  const diagnosis = classifyFailure(result)
  return {
    category: diagnosis?.code ?? 'SUCCESS',
    errorCode: result.error?.code ?? null,
    errorMessage: result.error?.message == null ? null : redact(result.error.message).slice(0, 2000),
    stderr: typeof result.stderr === 'string' ? redact(result.stderr).slice(0, 2000) : null,
    diagnosis,
  }
}
