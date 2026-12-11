/**
 * dsh-project-rules 插件入口（Host 半边）。
 *
 * 组装：core 纯内核（零依赖）/ dsh 薄适配层（写守卫、首步快照注入、
 * 双口令提炼状态机、五工具）/ 本地管理台服务（阶段 6）。
 * @module @local/dsh-project-rules
 */

import { join } from 'node:path'

import type { DshContext } from './dsh/dsh-contracts.js'
import { dshHome } from './core/paths.js'
import { installWriteGuard } from './dsh/write-guard.js'
import { ExtractMachine } from './dsh/extract.js'
import { installSnapshotInjection } from './dsh/snapshot.js'
import { installTools } from './dsh/tools.js'
import { installConsole } from './web/server.js'

export * from './core/types.js'
export * from './core/paths.js'
export * from './core/store.js'
export * from './core/tagtree.js'
export * from './core/telemetry.js'
export * from './core/render.js'
export { ExtractMachine } from './dsh/extract.js'

/** 必需服务（缺这些服务的 profile 里插件不激活）。 */
export const inject = ['tools', 'workingDirectory', 'agents']

/** 插件配置（当前无必填项）。 */
export interface PluginConfig {}

/**
 * Host 插件入口。
 * @param ctx - 宿主上下文。
 * @param config - 行 config（当前为空对象）。
 */
export function apply(ctx: DshContext, _config: PluginConfig): void {
  const projectRulesRoot = join(dshHome(), 'project-rules')
  const machine = new ExtractMachine()

  // 阶段 3：双层写守卫
  ctx.effect(() => installWriteGuard(ctx, projectRulesRoot), 'project-rules.write-guard')
  // 阶段 4：首步 user 快照注入 + 口令状态机推进
  ctx.effect(() => installSnapshotInjection(ctx, machine, { projectRulesRoot }), 'project-rules.snapshot')
  // 阶段 4/5：五个工具（query / extract / add / update / remove）
  ctx.effect(() => installTools(ctx, machine, { projectRulesRoot }), 'project-rules.tools')
  // 阶段 6：本地管理台（挂在 DSH webServer 的 /project-rules 前缀下，随机 token 校验）
  ctx.effect(() => installConsole(ctx), 'project-rules.console')
}
