/**
 * 规则的 Markdown 存取：解析/序列化、CRUD、追加式合并、.trash 软删与恢复、tag 改名。
 *
 * 文件格式（一条规则一个 `<id>.md`，frontmatter 自描述，store 以 frontmatter 为准）：
 *
 * ```markdown
 * ---
 * id: r-a3f2b1c9
 * tag: 接口.错误处理
 * title: 接口错误统一走 errorHandler
 * createdAt: 2026-12-10T12:00:00.000Z
 * updatedAt: 2026-12-10T12:00:00.000Z
 * ---
 *
 * ## 适用场景
 * 调后端接口报错时。
 *
 * ## 正例
 * - 统一走 errorHandler 后 toast
 *
 * ## 反例
 * - 裸 try/catch 吞掉错误
 *
 * ## 检查清单
 * - 禁止裸 try/catch
 * - 统一 toast 提示
 * ```
 *
 * 追加式合并铁律：**老内容一字不动，新内容只加在各字段尾部**。
 * @module
 */
import { type Rule, type RuleAdditions, type RuleInput, type TrashedRule } from './types.js';
/** 解析结果：一条规则，或带错误说明的失败。 */
export type ParseResult = {
    rule: Rule;
} | {
    errors: string[];
};
/**
 * 序列化一条规则为 Markdown 文本（LF 行尾）。
 * @param rule - 规则。
 * @param extra - 额外 frontmatter 字段（如 .trash 的 `deletedAt`）。
 */
export declare function serializeRule(rule: Rule, extra?: Readonly<Record<string, string>>): string;
/**
 * 解析规则文件文本。
 * @param text - 文件内容。
 * @param fileName - 诊断用文件名。
 */
export declare function parseRuleFile(text: string, fileName: string): ParseResult;
/** 列出结果的形状：合法规则 + 解析失败的文件说明。 */
export interface ListResult {
    readonly rules: readonly Rule[];
    readonly errors: readonly string[];
}
/**
 * 列出 store 目录下全部规则（frontmatter 为准；目录层级仅供浏览）。
 */
export declare function listRules(storeDir: string): Promise<ListResult>;
/** 稳定排序：先 tag（码点序），再 createdAt，最后 id。 */
export declare function compareRules(a: Rule, b: Rule): number;
/**
 * 按 id 加载一条规则（直接按文件名查找，找不到再全量扫）。
 */
export declare function loadRuleById(storeDir: string, id: string): Promise<Rule | undefined>;
/**
 * 按 id 找到规则及其**实际文件位置**（frontmatter tag 可能与实际目录不一致时以此为准）。
 */
export declare function findRuleFile(storeDir: string, id: string): Promise<{
    rule: Rule;
    path: string;
} | undefined>;
/**
 * 由输入构造一条新规则（不落盘；id 已生成）。
 */
export declare function buildRule(input: RuleInput, now: Date): Rule;
/**
 * 落盘一条规则（新建或整体替换更新）。
 * @param storeDir - 存储根。
 * @param rule - 完整规则（id 决定文件名，tag 决定目录）。
 * @returns 落盘后的路径。
 */
export declare function saveRule(storeDir: string, rule: Rule): Promise<string>;
/**
 * 追加式合并：**老内容一字不动**，additions 各字段追加到对应字段尾部；
 * id / tag / 标题 / createdAt 不变，仅 updatedAt 前移。
 * @returns 合并后的规则；id 不存在返回 undefined。
 */
export declare function appendMerge(storeDir: string, id: string, additions: RuleAdditions, now: Date): Promise<Rule | undefined>;
/**
 * 软删：把规则文件移入 .trash 并保留原相对路径（冲突加序号），
 * frontmatter 附加 deletedAt。
 * @param paths - 工作区路径集合。
 * @param id - 规则 id。
 * @param now - 删除时刻。
 * @returns .trash 内的相对路径；id 不存在返回 undefined。
 */
export declare function softDelete(paths: {
    storeDir: string;
    trashDir: string;
}, id: string, now: Date): Promise<string | undefined>;
/**
 * 硬删：直接从规则目录删除文件并清理空目录，不进 .trash、不可恢复。
 * @param paths - 工作区路径集合（只用 storeDir）。
 * @param id - 规则 id。
 * @returns 被删规则的 tag；id 不存在返回 undefined。
 */
export declare function deleteRulePermanently(paths: {
    storeDir: string;
}, id: string): Promise<string | undefined>;
/**
 * 列出 .trash 内容（按删除时间倒序展示用）。
 */
export declare function listTrash(trashDir: string): Promise<readonly TrashedRule[]>;
/**
 * 从 .trash 恢复一条规则：按 frontmatter 的 tag 放回原位，去掉 deletedAt。
 * @returns 恢复结果；`missing` = .trash 中无此 id；`conflict` = 原位已有同名文件。
 */
export declare function restoreRule(paths: {
    storeDir: string;
    trashDir: string;
}, id: string, now: Date): Promise<{
    status: 'restored';
    rule: Rule;
} | {
    status: 'missing';
} | {
    status: 'conflict';
}>;
/**
 * 改 tag（移动文件；统计跟 id 走不受影响）。title 等其余字段不变。
 * @returns 改后的规则；id 不存在返回 undefined。
 */
export declare function renameTag(storeDir: string, id: string, newTag: string, now: Date): Promise<Rule | undefined>;
/** 计算规则在 store 内的相对路径（诊断/展示用）。 */
export declare function relativeRulePath(storeDir: string, rule: Rule): string;
