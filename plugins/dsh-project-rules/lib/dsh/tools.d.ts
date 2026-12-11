/**
 * 五个插件工具：query_rules / extract_rules / add_rule / update_rule / remove_rule。
 *
 * 全部零依赖手写 ToolDefinition（运行时形状见 docs/VERSION-NOTES.md §2）。
 * 双口令约束：add/update/remove 仅在本 turn 已获「可以落盘」授权时执行
 * （管理台走本地 HTTP，不经这些工具，故不受限）。
 * @module
 */
import type { DshContext } from './dsh-contracts.js';
import type { ExtractMachine } from './extract.js';
/** 安装五个工具。返回卸载函数。 */
export declare function installTools(ctx: DshContext, machine: ExtractMachine, opts?: {
    projectRulesRoot?: string;
}): () => void;
