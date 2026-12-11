# AGENTS.md

这是一个 DeepSeek Harness（DSH）插件集合仓库。以下是给 AI 的操作说明。

## 仓库是什么

- `plugins/<插件名>/` 下每个目录是一个独立的 DSH 插件（npm 包）。
- DSH 加载的是插件的 `lib/`（由 `src/` 编译而来）。

## 安装插件（新电脑 / 首次）

- 在 DSH 里用 `plugin_manager` 的 `install_bundle`，`target` 填插件的**绝对路径**（例如 `<仓库>/plugins/<插件名>`）。
- 不要手写 profile 的 `package.json` 或 `cordis.patch.yml`，不要手跑 pnpm；`install_bundle` 会处理这些。
- 装完提醒用户：重启 DSH 或新开会话验证。

## 更新插件

- 本机：改完 `src/` 后运行 `pnpm build`（或 `pnpm -r build`），再提交推送到 GitHub。
- 其它电脑：`git pull` 后重启 DSH 即生效，不需要卸载重装。

## 新增插件

- 在 `plugins/` 下新建插件目录，完成后用 `plugin_manager` 的 `install_bundle` 安装。
- 推送前确认 `lib/` 是最新构建产物。
