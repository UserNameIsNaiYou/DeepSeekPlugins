/**
 * tag 点号树的构建与快照渲染（纯函数，零 IO）。
 *
 * 快照 = 会话第 1 步注入的 user 消息正文：整棵 tag 树，每条一行
 * 「缩进 tag 段 — 适用场景摘要 ｜ 标题 [id]」（场景判是否相关，标题说明约束）。
 * @module
 */

import type { HitStats, Rule } from './types.js'

/** tag 树节点（根节点 segment 为空串）。 */
export interface TagNode {
  /** 本段名（根为 ''）。 */
  readonly segment: string
  /** 子节点（按段名码点序）。 */
  readonly children: readonly TagNode[]
  /** 本段直接挂载的规则（按 tag/createdAt/id 稳定序）。 */
  readonly rules: readonly Rule[]
}

/** 构建整棵 tag 树。 */
export function buildTagTree(rules: readonly Rule[]): TagNode {
  const root: MutableNode = { segment: '', children: new Map(), rules: [] }
  for (const rule of rules) {
    const segments = rule.tag.split('.')
    let node = root
    for (const segment of segments) {
      let child = node.children.get(segment)
      if (child === undefined) {
        child = { segment, children: new Map(), rules: [] }
        node.children.set(segment, child)
      }
      node = child
    }
    node.rules.push(rule)
  }
  return freeze(root)
}

interface MutableNode {
  readonly segment: string
  readonly children: Map<string, MutableNode>
  readonly rules: Rule[]
}

function freeze(node: MutableNode): TagNode {
  const children = [...node.children.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, child]) => freeze(child))
  const rules = [...node.rules].sort((a, b) => {
    if (a.tag !== b.tag) return a.tag < b.tag ? -1 : 1
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return { segment: node.segment, children, rules }
}

/** 快照索引行上适用场景摘要的最大字数。 */
const SCENARIO_HINT_MAX = 60

/**
 * 取适用场景首行作为摘要：保持单行、超长截断，避免撑爆首步快照。
 * 场景为空时返回空串，索引行退化为「tag — 标题 [id]」。
 */
function scenarioHint(scenario: string): string {
  const firstLine = scenario.split(/\r?\n/, 1)[0]?.trim() ?? ''
  if (firstLine.length <= SCENARIO_HINT_MAX) return firstLine
  const head = firstLine.slice(0, SCENARIO_HINT_MAX - 1)
  const boundary = Math.max(head.lastIndexOf('，'), head.lastIndexOf('。'), head.lastIndexOf('；'))
  return `${boundary >= SCENARIO_HINT_MAX / 2 ? head.slice(0, boundary) : head}…`
}

/** 快照头部的使用指引（模型可见，低噪）。 */
const SNAPSHOT_GUIDE = [
  '当前工作区的项目规范规则库如下（每条一行：tag 路径 — 适用场景摘要 ｜ 标题 [id]）。',
  '使用方式：',
  '- 对照适用场景判断与当前任务是否相关，相关时调用 query_rules（传 tags 或关键词）取规则全文，按检查清单落实；',
  '- 清单全部落实则不必提及规则；有遗漏才提醒用户；拿不准某条是否适用时先问用户；',
  '- 规则的新增/修改只对新开对话生效，本对话内不会变化。',
].join('\n')

/**
 * 渲染首步快照正文（模型可见的完整文本）。
 * @param rules - 全量规则。
 * @returns `<project-rules>…</project-rules>` 文本块；空库时返回说明块。
 */
export function renderSnapshotText(rules: readonly Rule[]): string {
  if (rules.length === 0) {
    return '<project-rules>\n当前工作区暂无项目规范规则。\n</project-rules>'
  }
  const tree = buildTagTree(rules)
  const lines: string[] = []
  renderNode(tree, 0, lines)
  return `<project-rules>\n${SNAPSHOT_GUIDE}\n共 ${rules.length} 条：\n${lines.join('\n')}\n</project-rules>`
}

function renderNode(node: TagNode, depth: number, lines: string[]): void {
  for (const child of node.children) {
    const indent = '  '.repeat(depth)
    lines.push(`${indent}- ${child.segment}`)
    renderNode(child, depth + 1, lines)
  }
  for (const rule of node.rules) {
    const indent = '  '.repeat(depth)
    const hint = scenarioHint(rule.scenario)
    const summary = hint.length > 0 ? `${hint} ｜ ${rule.title}` : rule.title
    lines.push(`${indent}- ${rule.tag} — ${summary} [${rule.id}]`)
  }
}

/**
 * 管理台用的"树 + 命中统计"渲染数据（阶段 6 web 用；先给纯结构）。
 * @param rules - 全量规则。
 * @param stats - 命中统计表（id → 次数/最近时间）。
 * @returns 每条规则一行：`tag — 标题 [id] · N 次 · 最近 X`（0 命中标 0 次）。
 */
export function renderConsoleLines(
  rules: readonly Rule[],
  stats: ReadonlyMap<string, HitStats>,
  now: Date,
): readonly string[] {
  return rules.map(rule => {
    const stat = stats.get(rule.id)
    if (stat === undefined) return `${rule.tag} — ${rule.title} [${rule.id}] · 0 次命中`
    const days = Math.max(0, Math.floor((now.getTime() - stat.lastAt) / 86_400_000))
    const recent = days === 0 ? '今天' : `${days} 天前`
    return `${rule.tag} — ${rule.title} [${rule.id}] · ${stat.count} 次命中 · 最近 ${recent}`
  })
}
