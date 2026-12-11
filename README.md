# DeepSeekPlugins

我的 DeepSeek Harness（DSH）插件集合。一个仓库放多个插件，换电脑拉下来就能用。

## 仓库结构

```
DeepSeekPlugins/
├── plugins/
│   └── dsh-project-rules/   # 每个插件一个文件夹
├── README.md
└── AGENTS.md                # 给 AI 的操作说明
```

## 新电脑第一次用

1. 装好 DSH。
2. 把本仓库 clone 到任意目录（盘符、路径随你）。
3. 在 DSH 里新建会话，**工作区选这个仓库根目录**。
4. 跟 AI 说：「帮我安装 plugins 下的所有插件」。
5. 重启 DSH，插件即可使用。

## 加新插件

在 DSH 里说：

> 「帮我创建一个插件，建在 plugins/ 下，功能是 XXX，做完推到 GitHub。」

## 更新插件

- 本机：改完 `src/` 后编译（`pnpm build`），再提交推送到 GitHub。
- 其它电脑：`git pull` 后重启 DSH 即生效，**不用卸载重装**。

## 说明

- DSH 实际加载的是每个插件的 `lib/`（由 `src/` 编译而来），所以改完源码要记得编译再提交。
- 安装统一走 DSH 的 `plugin_manager`，不要手写 profile 配置。
