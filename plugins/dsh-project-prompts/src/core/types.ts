/**
 * 核心类型与字段归一化（零第三方依赖）。
 * 每条提示词只有两个字段：tag + content（正文）。
 * @module
 */

import { createHash } from 'node:crypto'

/** 未填 tag 时的默认分类名。 */
export const DEFAULT_TAG = '未分类'

/** tag 最大长度。 */
export const MAX_TAG_LENGTH = 120

/** 单条正文最大长度（字符）。 */
export const MAX_CONTENT_LENGTH = 10_000

/** 原始条目（不含派生 id）。 */
export interface RawPromptItem {
  readonly tag: string
  readonly content: string
}

/** 内存中的提示词条目（id 由内容与出现序号稳定派生，不落盘污染 Markdown）。 */
export interface PromptItem extends RawPromptItem {
  readonly id: string
}

/** 新增/更新输入。 */
export interface PromptInput {
  readonly tag?: string
  readonly content: string
}

/**
 * 归一化 tag：
 * - 去首尾空白与误输入的前导 `#`；
 * - 换行/制表符压成空格；
 * - 按 `.` 分段清理空段与段首尾空格；
 * - 空值回退到 `未分类`。
 */
export function normalizeTag(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return DEFAULT_TAG
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .trim()
  if (cleaned.length === 0) return DEFAULT_TAG
  const segments = cleaned
    .split('.')
    .map(segment => segment.trim())
    .filter(segment => segment.length > 0)
  if (segments.length === 0) return DEFAULT_TAG
  return segments.join('.')
}

/**
 * 归一化正文：统一 LF 换行，去掉首尾多余空白行（保留正文内部缩进与空行）。
 */
export function normalizeContent(raw: string): string {
  const lf = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = lf.split('\n')
  let start = 0
  let end = lines.length
  while (start < end && (lines[start] ?? '').trim().length === 0) start += 1
  while (end > start && (lines[end - 1] ?? '').trim().length === 0) end -= 1
  return lines.slice(start, end).join('\n').trimEnd()
}

/** 校验并归一化新增/更新输入，失败返回错误列表。 */
export function validatePromptInput(input: PromptInput): {
  readonly ok: true
  readonly value: RawPromptItem
} | {
  readonly ok: false
  readonly errors: readonly string[]
} {
  const errors: string[] = []
  const tag = normalizeTag(input.tag)
  if (tag.length > MAX_TAG_LENGTH) {
    errors.push(`tag 长度不能超过 ${MAX_TAG_LENGTH} 字符`)
  }
  const content = typeof input.content === 'string' ? normalizeContent(input.content) : ''
  if (content.length === 0) {
    errors.push('提示词正文不能为空')
  } else if (content.length > MAX_CONTENT_LENGTH) {
    errors.push(`提示词正文不能超过 ${MAX_CONTENT_LENGTH} 字符`)
  }
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, value: { tag, content } }
}

/** 为一组原始条目分配确定性 id（不写进 Markdown，重复内容按出现次序区分）。 */
export function assignPromptIds(items: readonly RawPromptItem[]): PromptItem[] {
  const seen = new Map<string, number>()
  return items.map(item => {
    const key = `${item.tag}\0${item.content}`
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    const digest = createHash('sha256')
      .update(`${item.tag}\0${occurrence}\0${item.content}`)
      .digest('hex')
      .slice(0, 10)
    return {
      id: `p-${digest}`,
      tag: item.tag,
      content: item.content,
    }
  })
}

/** 提取不重复的 tag 列表（按首次出现顺序）。 */
export function collectTags(items: readonly RawPromptItem[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!seen.has(item.tag)) {
      seen.add(item.tag)
      out.push(item.tag)
    }
  }
  return out
}
