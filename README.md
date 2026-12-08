# Agent Router for DeepSeek Harness

`dsh-agent-router` 是一个带 Web 面板的 DSH bundle：主模型负责理解、调度和验收，当前工作区选择的 **Gemini / Antigravity CLI** 或 **Codex CLI** 负责执行。两路可独立启停、选择模型与推理强度，也可并行委派用于对照、复核或拆分任务。

## 安装

前提：已安装 DeepSeek Harness，并按所选用执行器完成 Antigravity CLI（`agy`）和/或 Codex CLI（`codex`）的安装与登录。

```bash
git clone https://github.com/CAI-MH/dsh-agent-router.git
cd dsh-agent-router
npm ci --ignore-scripts
```

在 DSH 的 **Plugins → Add plugin** 中选择该目录；如提示重启，重启 DSH Desktop。插件默认不自动委派，可在输入框左侧的「AI 路由」面板中启用执行器并打开自动路由。

> 从旧私有包名 `dsh-gemini-autorouter` 迁移时，先停用并移除旧 bundle，再安装本包。为兼容既有配置，工作区存储域、HTTP 路径和部分界面标识仍保留 `gemini-autorouter`；对外包名与显示名已改为中性的 Agent Router。升级前建议备份配置。

## 快速配置 Codex / Gemini

**只需配置其中一路即可使用；双路并行是可选能力。** 插件复用 CLI 已保存的登录态，不主动读取 CLI 凭据文件。请不要把账号密码、API Key 或 OAuth 令牌写进提示词；记录脱敏只能降低风险，不能替代输入前的机密审查。

### 1. 配置 Codex CLI（使用 Codex 时）

```bash
npm install -g @openai/codex
codex login
codex login status
codex debug models
```

`codex login` 按提示完成 ChatGPT/Codex 登录。最后一条命令应返回当前账号可见的模型目录；后续在插件面板中从该目录选择模型和强度，不必手工猜模型 ID。

### 2. 配置 Gemini / Antigravity CLI（使用 Gemini 时）

从 [Antigravity 官方下载页](https://antigravity.google/download) 获取应用，并按 [官方 CLI 快速开始](https://antigravity.google/docs/getting-started?tab=cli) 安装、启用 `agy` 和完成账号登录。本项目不分发 `agy`，也不接管 Antigravity 登录。本机核对版本为 `agy 1.5.20`；若你的版本没有下列命令，请先按官方文档升级。随后检查：

```bash
agy --version
agy models
```

默认也会查找 `~/.local/bin/agy`。如果 `agy` 不在 PATH，可先用 `~/.local/bin/agy --version` 和 `~/.local/bin/agy models` 验证；`agy models` 能返回模型目录即表示可供插件读取。

### 3. CLI 不在默认位置时

通常无需修改配置。插件会在 `~/.local/bin` 和 PATH 中查找 `agy` / `codex`，并检查常见 Homebrew 目录中的 `codex`。自定义位置可在安装前把 `binary` / `codexBinary` 合并进 `cordis.patch.yml` 的现有配置，例如：

```yaml
- insert:
    - id: gemini-autorouter
      name: 'dsh-agent-router'
      config:
        autoRoute: false
        binary: '/absolute/path/to/agy'
        codexBinary: '/absolute/path/to/codex'
```

也可在启动 DSH 的环境中设置 `AGY_BIN` / `CODEX_BIN`，修改后需重启 DSH Desktop。不要把令牌写进该文件。Windows 的 CLI 发现与执行尚未实测，建议先在当前环境运行诊断。

### 4. 在 DSH 中启用

1. 打开目标工作区，点击输入框左侧「AI 路由」→「路由」。
2. 在「多路设置」中启用已配置好的 Gemini、Codex，或同时启用两路。
3. 分别选择模型与推理强度；列表来自 CLI 当前账号的实时目录，缓存 60 秒。
4. 选择主执行器。主路处理普通委派，另一路保持独立，不会被关闭。
5. 打开「诊断」，先点「运行诊断」，确认 CLI、登录态、模型和强度均正常；再按需点「实际测试」。实际测试会发起真实模型调用。
6. 打开「自动委派」。未开启时仍可手动调用 `agent_delegate`、`gemini_delegate` 或 `codex_delegate`。

若提示 CLI 不可用，先在同一台机器运行上面的版本和模型目录命令；若模型失效，重新从目录选择或点「修复模型配置」；若认证失败，回到对应 CLI 重新登录。网络或资格检查失败不会自动重置模型。

## 工作区配置优先级

从 `0.6.0` 起，委派默认**始终使用当前工作区保存的 AI 路由配置**：

- **DSH 主模型**：资料索引、事实衔接、用户授权范围内的平台操作、同步版本与版本一致性核验、结果整合与实际验收。涉及同步版本或版本一致性处理时，由 DSH 主模型直接执行，不委派外部执行器。
- **轻量派发（0.7.4 起）**：默认只提供原始目标、必要资料路径、不可修改范围和预期交付物；不替执行器预设写作、分析或实现步骤，也不额外规定格式清单、详细指标或未要求的中间产物。只有用户明确要求，或涉及权限安全、数学正确性、生产操作和既有兼容约束时，才补充必要硬性规则。
- **外部执行**：使用工作区保存的主执行器、模型与推理强度，不按文案、数据、编码等任务类型隐式切换；具体写作、分析和实现由执行器自主完成。
- **复杂度参数**：`complexity` 仅为兼容既有调用的任务标注，不改变执行器、模型或强度。
- **单次覆盖**：只有用户明确要求指定执行器、模型或强度时，才使用 `executor/model/effort` 覆盖本次调用。

仅在用户明确要求双模型对照、多路独立复核或多路拆分子任务时使用 `agent_delegate_many`，不得由主模型自行以此绕过主执行器；显式选择某一路时使用该路在工作区保存的模型与强度。

## 调用记录与诊断

从 `0.7.0` 起，面板提供「记录/诊断」：

- 按工作区显示最近调用，全局最多保留 100 条；记录执行器、模型、强度、耗时、会话 ID、错误码、有限 stderr 摘要和脱敏后的 120 字任务摘要，不保存完整提示词。
- 「运行诊断」读取 CLI 版本、Codex 登录态、模型目录、当前模型/强度有效性及最近失败。
- 「实际测试」使用当前保存的执行器模型和强度发起一次真实调用，并写入记录。
- 「修复模型配置」只修复目录中不存在的模型或不支持的强度；认证、资格检查和网络错误不会触发模型变更。
- `agent_router_diagnose` 工具支持 `check / test / repair`，让其他工作区也能通过 Agent 排查。

`Eligibility check failed` 或 `loadCodeAssist: EOF` 会分类为 `ELIGIBILITY_NETWORK`，显示 Cloud Code 资格检查端点及网络/代理建议。它不代表模型配置错误，修复按钮不会因此重置模型。

## 多路配置与并行委派

从 `0.5.0` 起，Gemini 和 Codex 不再互斥：

- 每张执行器卡片都有独立启停、模型和推理强度。
- `primaryExecutor` 只决定普通任务的主路由，不会关闭另一路。
- 可同时启用两路；普通任务默认走主执行器。
- 双模型对照、独立复核或拆分任务时使用 `agent_delegate_many`。
- 两路都停用时，自动路由会关闭；重新开启前至少启用一路。
- 旧的单执行器配置会迁移：原执行器保持启用，另一路初始停用。

### `agent_delegate_many`

同一提示词并行交给所有已启用执行器：

```json
{
  "prompt": "分别审查这个方案，指出风险，不要修改文件。",
  "timeoutMs": 180000
}
```

也可指定执行器子集，或通过 `tasks` 分别分配子任务：

```json
{
  "tasks": [
    { "executor": "gemini", "prompt": "给出方案与风险，不要修改文件。" },
    { "executor": "codex", "model": "gpt-6.2-sol", "effort": "high", "prompt": "独立复核该方案，不要修改文件。" }
  ]
}
```

返回 `status=SUCCESS|PARTIAL|FAILED`、`total/succeeded/failed` 和每项独立结果。最多 4 路；多路写文件时必须分配不重叠范围，由 DSH 检查实际差异与合并结果。

## 详细面板

从 `0.7.2` 起，入口收进对话输入框左侧工具栏（`conversation.input.left`），提供紧凑的自动委派开关、「路由」与「诊断」按钮；点击后通过浮层（Portal 到 `document.body`）在触发按钮上方展开完整设置或记录/诊断面板，不改变输入区高度、不推挤界面，支持 `Esc` 或点击外部收起：

- 当前执行器：`Gemini · Antigravity` 或 `Codex CLI`。
- 具体模型：Gemini 按模型族拆分，Codex 使用 `codex debug models` 中当前账号可见的模型。
- 推理强度：只展示所选模型实际声明支持的强度；Codex 可包含 `low / medium / high / xhigh / max / ultra`，具体以模型目录为准。
- 自动委派开关：开启时适合的任务默认走 `agent_delegate`；关闭时不自动委派，但手动调用仍可用。

点击「模型设置」展开三项选择。每次选择都会立即保存，执行器、模型、强度与开关均按当前工作区绝对路径独立保存，重启后保留。旧的仅 `enabled` 记录可继续读取。

## 账户额度

从 `0.8.0` 起，「路由」面板的两张执行器卡片会显示当前 CLI 登录账户的剩余额度、重置时间和最近读取时间，并提供单路刷新与「刷新额度」全量刷新：

- Gemini / Antigravity 通过只读的 `agy usage --json` 获取分组额度，展示 5 小时、周等实际返回的窗口。
- Codex 通过本地 `codex app-server` 的只读 `account/rateLimits/read` 协议获取额度；不启动对话，不发起模型生成。旧版 CLI 若不支持该协议，会显示读取失败，而不是猜测额度。
- 两路独立读取、独立失败，缓存 60 秒并合并并发请求；普通状态轮询只使用缓存，不会反复启动额度查询进程。
- 额度读取复用 CLI 已有登录态，不读取或导出凭据，也不保存账户 ID；Codex 查询完成后会终止本次创建的 app-server 子进程。

## 子 Agent 调度

从 `0.9.0` 起，路由面板提供独立的「允许子 Agent 调度」开关，默认关闭并按工作区保存：

- 开启后，子 Agent 可使用 `agent_delegate`、`agent_delegate_many`、`gemini_delegate` 和 `codex_delegate`，默认继承主 Agent 当前工作区保存的主执行器、模型和推理强度。
- 子 Agent 只继承配置，不能修改工作区设置，也不能通过单次 `model` / `effort` 参数覆盖配置；主 Agent 的模型、强度和开关不受影响。
- 配置修改、诊断实际测试和修复只开放给主 Agent；子 Agent 仅保留只读状态查询。工具可见性、直接执行和 HTTP 业务函数均有身份校验。
- 此开关独立于主 Agent 自动委派。运行时关闭后，子 Agent 后续步骤不再显示委派工具，直接调用也会被拒绝。

## 工具

### `agent_router_set`

修改当前工作区的 `enabled`、`executor`、`model`、`effort` 中任意一项或多项，并持久保存。

### `agent_delegate`

按当前工作区选择执行器、模型和强度委派任务。可在本次调用中覆盖：

```json
{
  "prompt": "分析当前项目，给出改进建议，不要修改文件。",
  "executor": "codex",
  "model": "gpt-6.2-sol",
  "effort": "high",
  "timeoutMs": 300000
}
```

返回结果包含实际 `executor/model/effort`、`response`、`conversationId`、用量或具体错误。`conversationId` 可用于续接同一执行器的会话。

### `gemini_delegate` / `codex_delegate`

明确指定某一个执行器的手动入口，不受当前工作区默认执行器限制。

### `gemini_router_set` / `gemini_router_status`

兼容原开关与状态查询。状态同时包含两类 CLI 的可用性和模型目录。

## CLI 与安全边界

- Gemini：`~/.local/bin/agy`，使用 Antigravity 已保存的登录态和 `--sandbox`。
- Codex：`codex` CLI，使用当前 ChatGPT/Codex 登录态；首次执行使用 `--sandbox workspace-write`，续接沿用原会话配置。
- 不使用 `--dangerously-bypass-approvals-and-sandbox`，不向提示词写入 API Key 或 OAuth 令牌。
- 本地 HTTP 接口只接受回环连接，并校验 `Host`、`Origin` 与 `Sec-Fetch-Site`；不要通过不受信任的反向代理暴露这些接口。
- 调用记录写入前会限制长度并脱敏常见密钥、Bearer 令牌、密码赋值、邮箱和本机用户名路径；这是风险降低措施，**不能保证识别所有敏感内容**，请不要在提示词中提交机密。
- 模型目录缓存 60 秒；界面与工具共用同一个 Host 状态和偏好更新函数。
- 涉及文件或代码时，外部执行器自称完成并不等于验证完成，DSH 仍需检查实际改动并运行测试。

可执行文件覆盖配置：`binary`（Antigravity）、`codexBinary`（Codex）；也支持环境变量 `AGY_BIN`、`CODEX_BIN`。

配置与调用记录保存在本机 DSH `storageDomain` 中，仓库不包含任何本机配置、登录态、完整任务提示词或调用历史。只有执行委派或「实际测试」时，提示词才会交给你选择的 CLI 及其模型服务；插件自身不发送遥测数据。

已知限制：Gemini 当前通过 CLI 的 `-p` 参数传递完整提示词，本机具有相应权限的进程查看或监控工具可能看到该参数；Codex 通过 stdin 传入。超时或取消会终止直接 CLI 子进程，但 CLI 自行派生的后代进程不保证全部停止，终止状态应以实际进程和文件检查为准。

## 默认配置

`cordis.patch.yml` 中的 `autoRoute: false` 只决定没有显式记录的新工作区默认值，不覆盖已保存的选择。新工作区的 Gemini/Codex 默认模型分别通过 `model/effort`、`codexModel/codexEffort` 配置；已有工作区始终以持久化记录为准，不再设置或使用独立的复杂任务模型。

## 本地验证

```bash
npm ci --ignore-scripts
npm test
```

默认测试全部使用 mock，不读取 CLI 登录态、不发起外部模型调用，可在干净机器和 CI 中运行。测试覆盖：

- 旧工作区记录迁移、偏好保存与重新打开。
- 工具与界面 HTTP 操作的状态一致性，以及非法 Host/Origin 拒绝。
- 常见凭据、密码、邮箱和本机路径的记录脱敏。
- Gemini 与 Codex 的参数构造、输出解析及错误分类。
- 两路额度解析、Codex JSON-RPC 握手与进程清理、缓存、单路刷新和失败隔离。
- 子 Agent 默认关闭、开启继承配置、禁止覆盖模型/强度、工具与 HTTP 防绕过、运行时切换和持久化重开。
- Codex 新建和续接会话的参数差异。
- 工具注册、提示词注入及 lossless JSON 输出。

如需显式验证本机真实 CLI 链路，先完成两类 CLI 的登录并确认模型可用，再自行运行：

```bash
npm run test:live
```

`test:live` 会发起真实模型调用，可能产生额度消耗；它不属于默认测试或 CI。

## 文件

- `index.js`：工具、按 Agent 的提示词、偏好与面板 HTTP 路由。
- `client.js`：`conversation.input.left` 紧凑工具栏与浮层面板。
- `engine.js`：两类 CLI 的模型目录、执行、续接、取消与输出解析。
- `quota.js`：Gemini/Codex 额度协议读取、解析、独立缓存与错误降级。
- `workspace-store.js`：基于 `storageDomain` 的工作区偏好持久化。
