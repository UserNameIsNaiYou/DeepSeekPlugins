# dsh-project-prompts（DSH 项目提示词库）

把网上看到的好提示词存成项目内纯本地 Markdown 文件，在 DSH 右侧栏常驻页签里随时粘贴入库、单击复制。

- **随项目走**：读写 `<工作区 cwd>/Prompts/prompts.md`（与 `Rules/` 并列），切对话自动切库，直接随仓库进 Git。
- **纯本地 Markdown**：只有 `正文 + tag`（tag 可选，默认 `未分类`），无 UUID、无 frontmatter、无回收站、无统计文件，记事本打开就能直接改。
- **零 AI 介入**：不注册任何工具、不注入上下文、不加写守卫，纯给人在侧栏点选复制。
- **右侧栏高频交互**：搜索 + tag 筛选 + 顶部一键粘贴新建（`Ctrl+Enter` 保存）+ 单击条目直接复制。

## 文件格式

`<工作区>/Prompts/prompts.md`：

```markdown
## 代码

先定位根因，不要急着改代码。

---

把这段逻辑拆成纯函数，保持对外行为不变。

## 未分类

说人话，去掉 AI 味和套话。
```

## 开发

```sh
pnpm build   # tsc: src/ → lib/
pnpm check   # 类型检查（src + tests）
pnpm test    # 构建 + 类型检查 + node --test
```

要求 Node ≥ 24，运行时零第三方依赖（仅用 `node:` 内置模块）。
