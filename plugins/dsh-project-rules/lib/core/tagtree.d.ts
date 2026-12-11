/**
 * tag 点号树的构建与快照渲染（纯函数，零 IO）。
 *
 * 快照 = 会话第 1 步注入的 user 消息正文：整棵 tag 树，每条一行
 * 「缩进 tag 段 — 适用场景摘要 ｜ 标题 [id]」（场景判是否相关，标题说明约束）。
 * @module
 */
import type { HitStats, Rule } from './types.js';
/** tag 树节点（根节点 segment 为空串）。 */
export interface TagNode {
    /** 本段名（根为 ''）。 */
    readonly segment: string;
    /** 子节点（按段名码点序）。 */
    readonly children: readonly TagNode[];
    /** 本段直接挂载的规则（按 tag/createdAt/id 稳定序）。 */
    readonly rules: readonly Rule[];
}
/** 构建整棵 tag 树。 */
export declare function buildTagTree(rules: readonly Rule[]): TagNode;
/**
 * 渲染首步快照正文（模型可见的完整文本）。
 * @param rules - 全量规则。
 * @returns `<project-rules>…</project-rules>` 文本块；空库时返回说明块。
 */
export declare function renderSnapshotText(rules: readonly Rule[]): string;
/**
 * 管理台用的"树 + 命中统计"渲染数据（阶段 6 web 用；先给纯结构）。
 * @param rules - 全量规则。
 * @param stats - 命中统计表（id → 次数/最近时间）。
 * @returns 每条规则一行：`tag — 标题 [id] · N 次 · 最近 X`（0 命中标 0 次）。
 */
export declare function renderConsoleLines(rules: readonly Rule[], stats: ReadonlyMap<string, HitStats>, now: Date): readonly string[];
