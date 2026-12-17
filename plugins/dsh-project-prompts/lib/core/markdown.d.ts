/**
 * 纯本地 Markdown 提示词文件的解析与序列化。
 *
 * 格式约定：
 * - `## <tag>` 作为分类标题；
 * - 同分类下多条提示词用独立一行 `---` 分隔；
 * - 极少数正文自身含裸 `## ` 或 `---` 行时，自动用 `<!-- prompt:begin -->` / `<!-- prompt:end -->`
 *   包裹以保证无损往返；普通提示词保持 100% 纯净 Markdown，零多余标记。
 * @module
 */
import { type PromptItem, type RawPromptItem } from './types.js';
/** 解析 `Prompts/prompts.md` 全文为提示词条目数组。 */
export declare function parsePromptsMarkdown(markdown: string): PromptItem[];
/** 把提示词列表序列化为纯净 UTF-8 LF Markdown，按 tag 首次出现顺序分组。 */
export declare function serializePromptsMarkdown(items: readonly RawPromptItem[]): string;
