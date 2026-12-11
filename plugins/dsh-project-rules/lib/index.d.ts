/**
 * dsh-project-rules 插件入口（Host 半边）。
 *
 * 组装：core 纯内核（零依赖）/ dsh 薄适配层（写守卫、首步快照注入、
 * 双口令提炼状态机、五工具）/ 本地管理台服务（阶段 6）。
 * @module @local/dsh-project-rules
 */
import type { DshContext } from './dsh/dsh-contracts.js';
export * from './core/types.js';
export * from './core/paths.js';
export * from './core/store.js';
export * from './core/tagtree.js';
export * from './core/telemetry.js';
export * from './core/render.js';
export { ExtractMachine } from './dsh/extract.js';
/** 必需服务（缺这些服务的 profile 里插件不激活）。 */
export declare const inject: string[];
/** 插件配置（当前无必填项）。 */
export interface PluginConfig {
}
/**
 * Host 插件入口。
 * @param ctx - 宿主上下文。
 * @param config - 行 config（当前为空对象）。
 */
export declare function apply(ctx: DshContext, _config: PluginConfig): void;
