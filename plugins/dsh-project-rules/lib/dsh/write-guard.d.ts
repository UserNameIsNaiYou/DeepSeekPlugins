/**
 * 双层写守卫：拦截对规则库目录（`<会话 cwd>\Rules\`）的直接写入。
 *
 * - 第一层 `ctx.tools.guard()`：同步、与注册顺序无关、覆盖**每一次**工具派发。
 *   对 write/edit/apply_patch 做字符串级路径越界判定；对 shell 类工具
 *   （bash/pwsh/run_code）做"命令文本含该工作区 Rules 路径 + 写入指示词"启发式
 *   （宁漏勿误伤：读取类命令放行）。
 * - 第二层 `ctx.on('tools/pre-execute')`：可 async，对 write/edit/apply_patch
 *   用 `ctx.fs.resolve` + `ctx.fs.contains` 精确判定（防相对路径与别名）。
 *   不拥有决策时一律 `return await next()`。
 *
 * 规则随工作区走，根目录按每个 agent 的 cwd 动态派生，故不是单个固定路径。
 * 插件自身经 node:fs 直写（store 内核）、管理台 HTTP 服务、以及一切不经
 * 工具派发的写均不经过本守卫（设计如此）。终端里直写是 OS 层行为，接受边界。
 * @module
 */
import type { DshContext } from './dsh-contracts.js';
/** 安装双层写守卫。返回卸载函数（由调用方放进 ctx.effect）。 */
export declare function installWriteGuard(ctx: DshContext): () => void;
