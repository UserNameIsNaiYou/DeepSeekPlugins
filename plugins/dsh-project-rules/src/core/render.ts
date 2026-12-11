/**
 * 规则的模型可见全文渲染（工具返回值正文）。
 * @module
 */

import type { Rule } from './types.js'

/**
 * 渲染一条规则的完整六字段文本。
 * @param rule - 规则。
 * @returns Markdown 文本（不含 frontmatter，方便模型直接阅读）。
 */
export function renderRuleMarkdown(rule: Rule): string {
  const lines: string[] = [
    `## [${rule.tag}] ${rule.title}`,
    `规则 id：${rule.id}`,
    '',
    '**适用场景**',
    rule.scenario.length > 0 ? rule.scenario : '（未填写）',
    '',
    '**反例**',
    ...(rule.negative.length > 0 ? rule.negative.map(item => `- ${item}`) : ['（未填写）']),
    '',
    '**正例**',
    ...(rule.positive.length > 0 ? rule.positive.map(item => `- ${item}`) : ['（未填写）']),
    '',
    '**检查清单**',
    ...(rule.checklist.length > 0 ? rule.checklist.map(item => `- ${item}`) : ['（未填写）']),
  ]
  return lines.join('\n')
}
