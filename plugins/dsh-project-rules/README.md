# dsh-project-rules（DSH 项目规范规则库）

把项目规范沉淀成纯本地、可跨工具复用的 Markdown 规则库，并让 AI 在新对话里自动看到、按需取用、按清单落实。

- **首步 user 快照**：新对话第 1 步注入整棵 tag 树摘要，保住 Prompt Cache（代价：中途改规则当前会话不可见，新开对话生效）。
- **按需取全文**：`query_rules` 按 tag/关键词/id 筛选，返回头部带回执。
- **双口令提炼**：说「提炼规则」进入只读复盘（`<readonly-history>`），说「可以落盘」才写入；重叠规则走追加式合并。
- **双层写守卫**：`tools.guard()` + `tools/pre-execute` 拦截对规则库目录的直接写入。
- **本地管理台**：左 tag 树（命中热力、0 命中标灰）+ 右六字段编辑，直落盘；`.trash` 回收站可恢复。
- **命中统计**：仅 `query_rules` 计数（同次调用同条只记一次，提炼期不计），JSONL 落盘。

规则库位置：`<工作区 cwd>\Rules\rules\<tag 层级>\<id>.md`（tag 即文件夹层级，支持中文）。规则随工程走，打开哪个工作区就读写它的 `Rules/`，切项目自动切库。

详细说明见 [docs/DETAIL.md](docs/DETAIL.md)；宿主 API 契约与核实记录见 [docs/VERSION-NOTES.md](docs/VERSION-NOTES.md)。

## 开发

```sh
pnpm install
pnpm build   # tsc: src/ → lib/
pnpm check   # 类型检查（src + tests）
pnpm test    # 构建 + 类型检查 + node --test（当前 43 个测试）
```

要求 Node ≥ 24（测试直接用 `node --test` 跑 TypeScript 测试文件）。运行时零第三方依赖，只 import `node:` 内置模块。

## 结构

```
src/core/     零依赖纯内核：types / paths / store / tagtree / telemetry / render
src/dsh/      薄适配层：dsh-contracts（手抄宿主契约）/ helpers / write-guard / snapshot / extract / tools
src/web/      管理台：server（挂在 DSH webServer 的 /project-rules 前缀）/ console（自包含单页）
client/       设置页入口（settings.section 插槽）
locale/       meta 标题与描述（zh / en）
```
