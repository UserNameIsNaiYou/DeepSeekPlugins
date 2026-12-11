/** tagtree.ts：树构建、快照渲染、管理台行渲染。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildTagTree, renderConsoleLines, renderSnapshotText } from '../lib/core/tagtree.js'
import { buildRule } from '../lib/core/store.js'
import type { Rule } from '../lib/core/types.js'

const NOW = new Date('2026-12-10T12:00:00.000Z')

function rule(tag: string, title: string, scenario = ''): Rule {
  return buildRule({ tag, title, scenario, checklist: ['条目'] }, NOW)
}

test('buildTagTree：嵌套结构 + 子节点按码点序', () => {
  const rules = [rule('a.b.c', 'T3'), rule('a.b', 'T2'), rule('a', 'T1'), rule('中.文', 'T4')]
  const tree = buildTagTree(rules)
  assert.deepEqual(tree.children.map(c => c.segment), ['a', '中'])
  const a = tree.children[0]
  assert.equal(a?.rules.length, 1)
  assert.deepEqual(a?.children.map(c => c.segment), ['b'])
  assert.equal(a?.children[0]?.children[0]?.segment, 'c')
})

test('renderSnapshotText：指南 + 计数 + 每条一行（tag — 场景摘要 ｜ 标题 [id]）+ 缩进', () => {
  const rules = [
    rule('api.错误处理', '接口错误统一走 errorHandler', '调用接口出错时。'),
    rule('git.提交', '提交信息用中文', '准备提交改动时。'),
  ]
  const text = renderSnapshotText(rules)
  assert.ok(text.startsWith('<project-rules>\n'))
  assert.ok(text.endsWith('\n</project-rules>'))
  assert.ok(text.includes('共 2 条'))
  assert.ok(text.includes('query_rules'))
  const lines = text.split('\n')
  assert.ok(lines.some(l => l === '- api'))
  assert.ok(lines.some(l => l === '  - 错误处理'))
  assert.ok(lines.some(l => l.startsWith('    - api.错误处理 — 调用接口出错时。 ｜ 接口错误统一走 errorHandler [r-')))
  assert.ok(lines.some(l => l === '  - 提交'))
  assert.ok(lines.some(l => l.startsWith('    - git.提交 — 准备提交改动时。 ｜ 提交信息用中文 [r-')))
  const withId = lines.find(l => l.includes('接口错误统一走 errorHandler'))
  assert.match(withId ?? '', /\[r-[0-9a-f]{8}\]$/)
})

test('renderSnapshotText：场景摘要只取首行、超长截断，空场景退化为标题', () => {
  const longScenario = `${'一'.repeat(80)}\n第二行不该出现在快照里`
  const rules = [rule('长.场景', '标题', longScenario), rule('空.场景', '仅标题')]
  const lines = renderSnapshotText(rules).split('\n')
  const longLine = lines.find(l => l.includes('长.场景 — '))
  assert.ok(longLine?.includes('… ｜ 标题 [r-'))
  assert.ok(!longLine?.includes('第二行'))
  assert.ok(lines.some(l => l.startsWith('    - 空.场景 — 仅标题 [r-')))
})

test('renderSnapshotText：空库给低噪说明', () => {
  const text = renderSnapshotText([])
  assert.ok(text.includes('暂无项目规范规则'))
})

test('renderConsoleLines：命中次数与 0 命中', () => {
  const r1 = rule('a', 'T1')
  const r2 = rule('b', 'T2')
  const stats = new Map([[r1.id, { count: 3, lastAt: NOW.getTime() }]])
  const lines = renderConsoleLines([r1, r2], stats, NOW)
  assert.ok(lines[0]?.includes('· 3 次命中 · 最近 今天'))
  assert.ok(lines[1]?.includes('· 0 次命中'))
})
