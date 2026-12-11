/**
 * 规则库纯内核的类型与校验（零依赖，仅 node: 内置）。
 *
 * 规则六字段：标题 / tag（点号分层）/ 适用场景 / 反例 / 正例 / 检查清单。
 * @module
 */

import { randomBytes } from 'node:crypto'

/** 一条已落盘的项目规范规则。 */
export interface Rule {
  /** 稳定 id，形如 `r-a3f2b1c9`（文件名 = `<id>.md`，永不改名）。 */
  readonly id: string
  /** 点号分层的 tag（已规范化：ASCII 小写、段无非法字符）。 */
  readonly tag: string
  /** 标题（单行，同时是 tag 树上的一句话说明）。 */
  readonly title: string
  /** 适用场景（可为空串）。 */
  readonly scenario: string
  /** 正例条目。 */
  readonly positive: readonly string[]
  /** 反例条目。 */
  readonly negative: readonly string[]
  /** 检查清单条目（纯文本，不含勾选标记）。 */
  readonly checklist: readonly string[]
  /** 创建时间（ISO 8601）。 */
  readonly createdAt: string
  /** 最后修改时间（ISO 8601）。 */
  readonly updatedAt: string
}

/** .trash 中的软删规则：带上删除元数据。 */
export interface TrashedRule {
  readonly rule: Rule
  /** .trash 内的相对路径（含文件名）。 */
  readonly relativePath: string
  /** 删除时间（ISO 8601，存于 frontmatter `deletedAt`）。 */
  readonly deletedAt: string
}

/** 新建/追加的字段输入（工具与管理台的公共入口）。 */
export interface RuleInput {
  readonly tag: string
  readonly title: string
  readonly scenario?: string
  readonly positive?: readonly string[]
  readonly negative?: readonly string[]
  readonly checklist?: readonly string[]
}

/** 追加式合并的增量内容：只会被追加到对应字段尾部，老内容一字不动。 */
export interface RuleAdditions {
  readonly scenario?: string
  readonly positive?: readonly string[]
  readonly negative?: readonly string[]
  readonly checklist?: readonly string[]
}

/** 命中统计（按规则 id）。 */
export interface HitStats {
  /** 累计命中次数。 */
  readonly count: number
  /** 最近一次命中（epoch 毫秒）。 */
  readonly lastAt: number
}

/** Windows 文件名非法字符（tag 段要当文件夹名）。 */
const TAG_FORBIDDEN = /[\u0000-\u001f<>:"/\\|?*]/
/** tag 段长度上限（字符数，中文按 1 计）。 */
const TAG_SEGMENT_MAX = 60
/** 整个 tag 的长度上限。 */
const TAG_TOTAL_MAX = 200
/** 标题长度上限。 */
const TITLE_MAX = 120
/** 单条正例/反例/清单条目长度上限。 */
const ITEM_MAX = 300
/** 场景文本长度上限。 */
const SCENARIO_MAX = 2000

/**
 * 校验并规范化 tag。
 * @param tag - 原始输入。
 * @returns 错误列表；空数组表示合法。注意：合法时调用方应使用
 *   `normalizeTagResult` 得到的规范化形式落盘。
 */
export function validateTag(tag: string): string[] {
  const errors: string[] = []
  if (typeof tag !== 'string' || tag.trim().length === 0) {
    return ['tag 不能为空']
  }
  if (tag.length > TAG_TOTAL_MAX) {
    errors.push(`tag 总长度不能超过 ${TAG_TOTAL_MAX} 字符`)
  }
  const segments = tag.split('.')
  for (const [index, raw] of segments.entries()) {
    const segment = raw.trim()
    if (segment.length === 0) {
      errors.push(`tag 第 ${index + 1} 段为空（点号两侧不能有空段）`)
      continue
    }
    if (segment !== raw) {
      errors.push(`tag 第 ${index + 1} 段首尾不能有空格`)
    }
    if (TAG_FORBIDDEN.test(segment)) {
      errors.push(`tag 第 ${index + 1} 段含文件名非法字符（\\ / : * ? " < > | 及控制字符）`)
    }
    if (segment === '.' || segment === '..') {
      errors.push(`tag 第 ${index + 1} 段不能是 . 或 ..`)
    }
    if (segment.length > TAG_SEGMENT_MAX) {
      errors.push(`tag 第 ${index + 1} 段超过 ${TAG_SEGMENT_MAX} 字符`)
    }
  }
  return errors
}

/**
 * 规范化 tag：ASCII 字母转小写（Windows 路径大小写不敏感，统一小写防碰撞），
 * 去除每段首尾空格。调用前 tag 必须已通过 {@link validateTag}。
 */
export function normalizeTag(tag: string): string {
  return tag.split('.').map(s => s.trim().toLowerCase()).join('.')
}

/**
 * 校验新建规则的输入。
 * @returns 错误列表；空数组表示合法。
 */
export function validateRuleInput(input: RuleInput): string[] {
  const errors: string[] = [...validateTag(input.tag)]
  if (typeof input.title !== 'string' || input.title.trim().length === 0) {
    errors.push('标题不能为空')
  } else {
    const title = input.title.trim()
    if (title.includes('\n') || title.includes('\r')) {
      errors.push('标题必须单行')
    }
    if (title.length > TITLE_MAX) {
      errors.push(`标题不能超过 ${TITLE_MAX} 字符`)
    }
    if (title.startsWith('-')) {
      errors.push('标题不能以 - 开头（会与列表语法混淆）')
    }
  }
  if (input.scenario !== undefined) {
    if (typeof input.scenario !== 'string') errors.push('适用场景必须是文本')
    else if (input.scenario.length > SCENARIO_MAX) errors.push(`适用场景不能超过 ${SCENARIO_MAX} 字符`)
  }
  const listFields: ReadonlyArray<readonly [string, readonly string[] | undefined]> = [
    ['正例', input.positive],
    ['反例', input.negative],
    ['检查清单', input.checklist],
  ]
  for (const [name, items] of listFields) {
    if (items === undefined) continue
    if (!Array.isArray(items)) {
      errors.push(`${name}必须是字符串数组`)
      continue
    }
    for (const item of items) {
      if (typeof item !== 'string' || item.trim().length === 0) {
        errors.push(`${name}条目不能为空`)
        break
      }
      if (item.includes('\n') || item.includes('\r')) {
        errors.push(`${name}条目必须单行`)
        break
      }
      if (item.length > ITEM_MAX) {
        errors.push(`${name}条目不能超过 ${ITEM_MAX} 字符`)
        break
      }
    }
  }
  return errors
}

/**
 * 校验追加式合并的增量内容（字段可选，但给了就要合法）。
 * @returns 错误列表；空数组表示合法。
 */
export function validateRuleAdditions(additions: RuleAdditions): string[] {
  const errors: string[] = []
  if (additions.scenario !== undefined) {
    if (typeof additions.scenario !== 'string' || additions.scenario.trim().length === 0) {
      errors.push('追加的适用场景不能为空')
    } else if (additions.scenario.length > SCENARIO_MAX) {
      errors.push(`追加的适用场景不能超过 ${SCENARIO_MAX} 字符`)
    }
  }
  const listFields: ReadonlyArray<readonly [string, readonly string[] | undefined]> = [
    ['正例', additions.positive],
    ['反例', additions.negative],
    ['检查清单', additions.checklist],
  ]
  for (const [name, items] of listFields) {
    if (items === undefined) continue
    if (!Array.isArray(items)) {
      errors.push(`追加的${name}必须是字符串数组`)
      continue
    }
    for (const item of items) {
      if (typeof item !== 'string' || item.trim().length === 0) {
        errors.push(`追加的${name}条目不能为空`)
      } else if (item.includes('\n') || item.includes('\r')) {
        errors.push(`追加的${name}条目必须单行`)
      } else if (item.length > ITEM_MAX) {
        errors.push(`追加的${name}条目不能超过 ${ITEM_MAX} 字符`)
      }
    }
  }
  return errors
}

/** 生成新的规则 id：`r-` + 8 位小写十六进制。 */
export function newRuleId(): string {
  return `r-${randomBytes(4).toString('hex')}`
}

/** 校验 id 形状（`r-` + 8 位十六进制）。 */
export function isValidRuleId(id: string): boolean {
  return /^r-[0-9a-f]{8}$/.test(id)
}

/** 去除条目首尾空白后的规范形式（序列化前统一）。 */
export function cleanItem(item: string): string {
  return item.trim()
}
