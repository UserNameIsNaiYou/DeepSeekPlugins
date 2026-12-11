/**
 * 轻量命中记录（JSONL）：append-only 记录 + 纯函数汇总。
 *
 * 口径（已与用户拍板）：**只有 query_rules 返回的规则计命中**；同一次调用
 * 同一 id 只计 1 次（调用方去重后传入）；提炼状态激活期间的查询不计
 * （由适配层在调用前过滤，本模块不知晓状态机）。
 * 每行：`{"t":<epoch ms>,"ids":["r-…","r-…"]}`。
 * @module
 */
import type { HitStats } from './types.js';
/** 一条命中记录行。 */
export interface HitRecord {
    readonly t: number;
    readonly ids: readonly string[];
}
/** 序列化一条记录为 JSONL 行（含换行）。 */
export declare function serializeHitRecord(record: HitRecord): string;
/**
 * 解析全部 JSONL 行（坏行跳过并计数）。
 * @returns 合法记录列表与坏行数。
 */
export declare function parseHitRecords(text: string): {
    records: readonly HitRecord[];
    badLines: number;
};
/**
 * 纯汇总：按规则 id 折叠出次数与最近时间。
 * @param records - 全部记录（时间序或乱序均可）。
 */
export declare function summarizeHits(records: readonly HitRecord[]): ReadonlyMap<string, HitStats>;
/**
 * 追加一条命中记录（同目录自动建）。
 * @param file - hits.jsonl 路径。
 * @param ids - 本次命中的规则 id（调用方已去重、已过滤提炼期）。
 * @param at - 命中时刻。
 */
export declare function recordHits(file: string, ids: readonly string[], at: Date): Promise<void>;
/** 读文件并汇总（文件不存在返回空表）。 */
export declare function readHitSummary(file: string): Promise<ReadonlyMap<string, HitStats>>;
