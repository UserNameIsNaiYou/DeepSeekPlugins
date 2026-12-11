/**
 * 首步快照注入：会话第 1 步（turn 1 / step 1）以 **user 消息**注入整棵 tag 树。
 *
 * 为什么用 user 消息而非 system prompt：保住 Prompt Cache——system prompt
 * 每步都会参与组装，而 user 快照只进一次、之后保持稳定。
 * 代价（已与用户确认）：会话中途改规则，当前会话不可见；新开对话才生效。
 *
 * 同一监听器还负责推进提炼状态机（口令由用户消息文本触发）。
 * @module
 */
import type { DshContext } from './dsh-contracts.js';
import type { ExtractMachine } from './extract.js';
/** 安装首步快照注入 + 口令状态机推进。返回卸载函数。 */
export declare function installSnapshotInjection(ctx: DshContext, machine: ExtractMachine, opts?: {
    projectRulesRoot?: string;
}): () => void;
