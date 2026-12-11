/**
 * 规则的模型可见全文渲染（工具返回值正文）。
 * @module
 */
import type { Rule } from './types.js';
/**
 * 渲染一条规则的完整六字段文本。
 * @param rule - 规则。
 * @returns Markdown 文本（不含 frontmatter，方便模型直接阅读）。
 */
export declare function renderRuleMarkdown(rule: Rule): string;
