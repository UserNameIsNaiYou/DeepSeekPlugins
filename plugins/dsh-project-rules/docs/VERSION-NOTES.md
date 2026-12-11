# 版本对齐核实（阶段 1 成果）

核实日期：2026-12-10。核实方式：dsh-doc 技能 + 只读源码检查（`cordis_inspect_list` 目录 +
直接阅读本机安装的包源码）。**本文件是后续所有阶段的 API 依据；如 DSH 升级，先重核此文件。**

## 环境事实

| 项 | 值 |
| --- | --- |
| DSH CLI 包 | `@deepseek-ai/dsh` **0.2.2-rc.5**（比方案 B 假设的 "v0.1 预览版" 新） |
| 运行形态 | Desktop（Electron），profile = `desktop` |
| `DSH_HOME` | `C:\Users\Administrator\.dsh`（env 存在；代码里兜底 `os.homedir()/.dsh`） |
| profile 目录 | `C:\Users\Administrator\.dsh\profiles\desktop`（**禁止手写**其 `cordis.patch.yml`，一律走 `plugin_manager install_bundle`） |
| 工作区 Node | v24.21.0（原生 TS 类型剥离 → `node --test` 可直接跑 `.ts` 测试） |
| pnpm + registry | 可用（实测 `pnpm view typescript version` 成功） |

## API 契约（全部从 0.2.2-rc.5 源码逐条核实）

来源路径前缀：`<DSH_INSTALL_DIR>` = `...\app.asar\dsh\node_modules\@deepseek-ai\`。

### 1. Bundle 清单与挂载（host-plugin.md + 模板 + composition-reference.md）

- `package.json` 声明 `"dsh": {"bundle": {"patch": "./cordis.patch.yml"}}`；导出 `"."`。
- `cordis.patch.yml`：`- insert: [{id, name: <本包名>, config: {}}]`——**行 name = 自己的包名**
  即自挂载；相对路径以 patch 文件为锚。
- Host 导出形式（不混用）：`export function apply(ctx, config) {}`，可选
  `export const inject = [...]`、`export const Config`（schemastery）。
- 一切注册在 `apply` 内用 `ctx.effect` / `ctx.on` 完成；`install_bundle` 安装到 profile，
  **不要**手工写 profile 的 patch / 在 `$DSH_HOME` 下建包 / 在 profile 目录跑 pnpm。
- 展示元数据（装前必须齐）：`locale/en.json` + 用户语言 `locale/zh.json` 的
  `meta.title` / `meta.description`；`./icon` 导出（SVG ≤256KiB，包内路径）；`files` 列表。

### 2. 工具注册（dsh-tools/src/contracts.ts + schema.ts + json-schema.ts）

- `ctx.tools.register(definition, options?)`，definition 运行时形状（**可零依赖手写**）：
  - `name: string`（唯一；`run_code` 保留名）
  - `description: string`（发给模型）
  - `parameters`：raw JSON Schema **object 根**（`type/oneOf/properties/required/
    additionalProperties/items/enum/const` + 注解 `description/title/default/examples`，
    其余关键字一律拒绝）
  - `output: { schema: <raw JSON Schema>, render(args, value) => ContentBlock[] }`（**必填**，
    register 时校验 render 是函数、schema 属子集）
  - `async execute(args, exec) => Promise<JsonValue>`
  - 可选 `timeoutMs`、`presentCall/presentResult/projectContent/finalizeContent`、
    `deferLoading`、`isConcurrencySafe`
- `ToolRunContext`（execute 第二参）：`{ callId, name, arguments, agent?, toolSet?, parent?,
  rootCallId, token, signal, deferContext(userMsg), concludeTurn() }`。
- execute 里抛 Error → 渲染为失败工具结果（模型可见 message）；`ToolArgsError`
  （code `INVALID_ARGS`）需 import dsh-tools，本插件零依赖故手写校验 + 普通 Error。
- 注册返回 disposer；重复名同层抛错。

### 3. 写守卫（practices.md + dsh-tools/src/contracts.ts）

- **第一层（同步、与顺序无关）**：`ctx.tools.guard((exec: Readonly<ToolExecution>) =>
  string | { reason: string, info? } | undefined)`。跑在**所有** `tools/pre-execute`
  之后、工具体之前；守卫无 allow 结果，后注册监听无法把拒绝翻回允许。覆盖**每一次工具派发**
  （不只 write/edit/apply_patch）。
- **第二层（精确路径）**：`ctx.on('tools/pre-execute', async (exec, next) =>
  PreToolDecision)`，可 `await`：对 write/edit/apply_patch 用 `ctx.fs.resolve(path,
  { cwd })` + `ctx.fs.contains(rulesRoot, target)` 精确判定（防相对路径/别名/大小写绕过），
  命中返回 `{ kind: 'deny', reason }`，其余一律 `return await next()`。
- **方案 B 修订**：原计划的 `fs/write-intent` / `fs/edit-intent` / `fs/delete-intent`
  实测为**单槽"写意图/版本守卫"决策事件**（乐观锁用途，被 observation-policy 类插件占用），
  **不是权限钩子**，不能当拒绝层用 → 已改为上述"guard + pre-execute"双层。
  `ToolExecution` 关键字段：`name`、`arguments`（解析后的 JSON）、`agent?`、`signal`。

### 4. 首步快照注入（dsh-agent-instructions/src/index.ts 实战范例）

```ts
ctx.on('agent/pre-step', async ({ agent, messages, turn, step, signal }, next) => {
  const decision = await next()           // 必须先放行别人
  // …组装 desired: UserMessage…
  // 插在最后一个被认领的用户消息之后；绝不丢 decision 其他字段：
  const last = decision.messages.findLastIndex(m => messages.includes(m))
  return { ...decision, messages: decision.messages.toSpliced(last + 1, 0, desired) }
})
```

- 事件签名：`'agent/pre-step'({ agent, messages: UserMessage[], turn, step, signal,
  modelSelection }, next) => Promise<PreStepDecision>`（waterfall）。
- 注入时机：`turn === 1 && step === 1`（step 编号按 turn 重置，故两条件都要）。
- **UserMessage 手写构造**（零依赖，等价 `createUserMessage`）：
  `{ id: <uuid>, role: 'user', content: [{ type: 'text', text }], source:
  { kind: 'project-rules', form: 'instructions', ... } }`，深冻结。
  `MessageSourceMap` 是合并扩展接口（dsh-tools 自己注册过 `'tool-registry'` kind），
  文档明言"user messages carry any producer's kind, consumers fall through unknown kinds"
  ——自定义 kind 运行时被容忍。`form: 'instructions'` 语义正确（AGENTS.md 同类）。
- 已注入判定：扫 `decision.messages` + session surface 里 source.kind === 'project-rules'
  的消息（幂等，防重复注入）。
- cwd：`await ctx.workingDirectory.ensure(agent, signal)` → 绝对路径字符串。

### 5. 会话历史读取（dsh-session/src/types.ts 的 SessionEventMap）

- `agent.session.surface.nodes`：seq 数组；`agent.session.eventAt(seq)` → 事件或
  `undefined`。事件判别式联合：`switch (event.type)` 可窄化 `event.data`。
- 提炼复盘需要的类型：
  - `'user/message'` → data 即 UserMessage
  - `'assistant/message'` → `{ turn, step, message: AssistantMessage, usage?, interrupted? }`
  - `'tool/call'` → `{ turn, step, callId, name, arguments: string }`（原始 JSON 字符串）
  - `'tool/result'` → `{ turn, step, message: ToolResultMessage, error?, meta? }`
  - 边界类：`turn/start|end`、`step/start|end`、`system/message`、`developer/message`…
- 快照消息（source.kind === 'project-rules'）在复盘渲染时跳过。

### 6. 稳定性纪律（practices.md，全部采纳）

- 不拥有决策的 waterfall 监听必须 `return next()`；改写 pre-step decision 必须展开
  `{ ...decision, messages }`。
- 逐 agent 的注册放 `agent.ctx`（`ctx.on('agent/created', ...)` 里拿），包进
  `agent.ctx.effect()` 并把 disposer 同时留在插件自己的 effect 里。
- **不要**往 session log 追加自定义事件类型（未知类型会拒开 Session）——遥测走自己的
  JSONL 文件，规则内容走自己的 Markdown 文件。
- 不监听 `system-prompt/assemble`；可选服务放 `inject`，缺服务的 profile 里插件静默不激活。

### 7. 客户端半边（阶段 6 用，已核实存在）

- `package.json` 增加 `"dsh": {"client": {"platform": "web", "immediately": true,
  "inject": [...]}}` + `"./client"` 导出；`client/index.js` 用
  `ctx.slots.inject(ownerKey, () => ctx.slots.register(...))` 进插槽。
- React 由浏览器模块表提供；禁止 import 任何 `@deepseek-ai/dsh-client-ui-*`。
- UI 用主题 token（`--dsw-alias-*`）。

## 本插件的工程决策（依上述事实拍板）

1. **零运行时依赖**：只 import `node:` 内置。`defineTool`/`createUserMessage`/
   错误类全部按上面核实的运行时形状手写（dsh/ 适配层内，约几十行，配单测）。
   类型安全用本地 `src/dsh/dsh-contracts.d.ts`（从 0.2.2-rc.5 源码逐条抄录的
   最小契约声明，纯 `import type`，tsc 擦除，运行时不解析）。
   规避一切"bundle 依赖解析/registry 版本漂移"风险。
2. **TypeScript + tsc 编译 `lib/`**：源码 `src/`（erasableSyntaxOnly，Node 24 也能直接
   剥离跑测试），`tsc -p tsconfig.json` 产出 `lib/index.js` 供 Loader import（纯 JS，
   与官方模板一致，加载确定性最高）。测试 `node --test tests/`。
3. **存储布局**（`paths.ts`）：
   `<DSH_HOME>\project-rules\<工作区标识>\{ rules\, .trash\, telemetry\hits.jsonl,
   workspace.json }`；`<工作区标识>` = cwd 规范化小写后的 sha1 前 12 位十六进制；
   rules\ 内 **tag 点号树即文件夹层级**（中文合法），一条规则一个 `<id>.md`
   （id = `r-` + 8 位随机十六进制），frontmatter 自描述。写守卫的拦截范围 =
   整个 `<DSH_HOME>\project-rules\`。
4. **命中口径**：仅 `query_rules` 返回的规则计数（同次调用同 id 只 +1）；
   提炼状态激活期间的查询不计。

## 实施进度（滚动更新）

| 阶段 | 状态 | 证据 |
| --- | --- | --- |
| 1 版本对齐核实 | ✅ | 本文件 §1–§7；DSH 0.2.2-rc.5 契约逐条核实 |
| 2 core 纯内核 | ✅ | 单测覆盖 types/paths/store/tagtree/telemetry + 端到端闭环 |
| 3 骨架 + 写守卫 | ✅ | `install_bundle` → `application: applied`；`list_plugins` 中 `include:project-rules` 为 `fiberPhase: active`；守卫 9 个 mock 测试 |
| 4 首步快照 + query 闭环 | ✅ | subagent 探针实测：`<project-rules>` 正文出现在**用户消息**中，五个工具全部可见 |
| 5 提炼状态机 + add/update/remove | ✅ | 双口令、零写盘、追加式合并、软删恢复均有集成测试 |
| 6 管理台 + 设置页入口 | ✅（代码）/ ⏳（live 验证待重启） | 路由挂在 webServer；7 个 API 测试含 token 校验 |
| 7 端到端验收 | ⏳ | 待用户重启 DSH 后抽验 |

测试规模：51 个，全绿（`node --test --test-isolation=none --test-concurrency=1`）。

## 与原方案的两处设计偏离（工程判断，已记录）

1. **管理台不另起 HTTP 服务器**：原方案为「仅监听 127.0.0.1 的独立本地 HTTP 服务 + 随机 token」。
   实际改为挂在 DSH 自有 `webServer` 的 `/project-rules` 前缀下——该服务本身只在 127.0.0.1 提供，
   且省掉跨端口 token 传递与 CORS 复杂度。防御强度等价（仍校验 32 位随机 token，经
   `/project-rules/open` 下发并种 HttpOnly cookie），故障面更小。profile 无 webServer 时管理台
   静默缺席，工具与快照不受影响。

2. **写守卫第二层不用 `fs/*-intent`**（见 §3）：那三个事件是单槽「写意图/版本守卫」，被 observation
   policy 类插件占用，用作拒绝会越权且互相干扰。改为 `tools.guard()`（同步、覆盖每一次工具派发、
   顺序无关）+ `tools/pre-execute`（可 async，`fs.resolve` + `fs.contains` 精确判定）双层。

## 已知边界与风险（如实记录）

- 本 Harness 的 `cordis_inspect_query` 传 `input` 存在缺陷（对象被字符串化，Provider
  拒收），精确契约改用源码直读获得——结论不受影响，但此路径已绕开。
- 终端/shell 里脚本直写规则目录是 OS 层行为，插件层拦不住（已与用户确认接受；
  守卫的 shell 启发式只做"命令文本含规则库路径"的拦截，宁漏勿误伤）。
- `fs/*-intent` 事件不可用作授权（见 §3 修订），不要回头再踩。
- run_code 的文件写若不经 FileSystem 服务则第二层不触发；第一层 guard 仍能看到
  `run_code` 工具调用本身（参数含代码文本时按路径启发式拦）。
