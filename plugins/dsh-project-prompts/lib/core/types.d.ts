/**
 * 核心类型与字段归一化（零第三方依赖）。
 * 每条提示词只有两个字段：tag + content（正文）。
 * @module
 */
/** 未填 tag 时的默认分类名。 */
export declare const DEFAULT_TAG = "\u672A\u5206\u7C7B";
/** tag 最大长度。 */
export declare const MAX_TAG_LENGTH = 120;
/** 单条正文最大长度（字符）。 */
export declare const MAX_CONTENT_LENGTH = 10000;
/** 原始条目（不含派生 id）。 */
export interface RawPromptItem {
    readonly tag: string;
    readonly content: string;
}
/** 内存中的提示词条目（id 由内容与出现序号稳定派生，不落盘污染 Markdown）。 */
export interface PromptItem extends RawPromptItem {
    readonly id: string;
}
/** 新增/更新输入。 */
export interface PromptInput {
    readonly tag?: string;
    readonly content: string;
}
/**
 * 归一化 tag：
 * - 去首尾空白与误输入的前导 `#`；
 * - 换行/制表符压成空格；
 * - 按 `.` 分段清理空段与段首尾空格；
 * - 空值回退到 `未分类`。
 */
export declare function normalizeTag(raw: string | undefined | null): string;
/**
 * 归一化正文：统一 LF 换行，去掉首尾多余空白行（保留正文内部缩进与空行）。
 */
export declare function normalizeContent(raw: string): string;
/** 校验并归一化新增/更新输入，失败返回错误列表。 */
export declare function validatePromptInput(input: PromptInput): {
    readonly ok: true;
    readonly value: RawPromptItem;
} | {
    readonly ok: false;
    readonly errors: readonly string[];
};
/** 为一组原始条目分配确定性 id（不写进 Markdown，重复内容按出现次序区分）。 */
export declare function assignPromptIds(items: readonly RawPromptItem[]): PromptItem[];
/** 提取不重复的 tag 列表（按首次出现顺序）。 */
export declare function collectTags(items: readonly RawPromptItem[]): string[];
