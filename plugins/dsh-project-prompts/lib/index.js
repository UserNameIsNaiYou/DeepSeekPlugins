/**
 * dsh-project-prompts 插件入口（Host 半边）。
 *
 * 零 AI 介入：不注册工具、不注入上下文、不拦截文件系统；
 * 仅在 webServer 就绪后挂载本地 `/project-prompts` 接口供右侧栏页签读写
 * `<工作区>/Prompts/prompts.md`。
 * @module @local/dsh-project-prompts
 */
import { installPromptServer } from './web/server.js';
export * from './core/types.js';
export * from './core/paths.js';
export * from './core/markdown.js';
export * from './core/store.js';
export { installPromptServer } from './web/server.js';
/** 必需服务为空：webServer 通过子 fiber 延迟挂载，避免启动竞态。 */
export const inject = [];
/** Host 插件入口。 */
export function apply(ctx, _config) {
    ctx.inject(['webServer'], consoleCtx => installPromptServer(consoleCtx));
}
