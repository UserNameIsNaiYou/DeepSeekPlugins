/** 端到端小流程：建库 → 快照 → 查询命中 → 追加合并 → 软删 → 恢复。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { resolveWorkspace, ensureWorkspace } from '../lib/core/paths.js'
import { appendMerge, buildRule, listRules, loadRuleById, restoreRule, saveRule, softDelete } from '../lib/core/store.js'
import { renderSnapshotText } from '../lib/core/tagtree.js'
import { readHitSummary, recordHits } from '../lib/core/telemetry.js'
import { makeTmpDir } from './helpers.ts'

const T0 = new Date('2026-12-10T09:00:00.000Z')
const T1 = new Date('2026-12-10T10:00:00.000Z')
const T2 = new Date('2026-12-10T11:00:00.000Z')

test('闭环：快照可见 → 命中记账 → 合并追加 → 软删恢复', async () => {
  const home = await makeTmpDir()
  const paths = resolveWorkspace('C:\\Work\\Shop', home)
  await ensureWorkspace(paths)

  const a = buildRule({ tag: '接口.错误处理', title: '接口错误统一走 errorHandler', checklist: ['禁止裸 try/catch'] }, T0)
  const b = buildRule({ tag: '接口.分页', title: '分页参数用 page/size' }, T0)
  const c = buildRule({ tag: 'git.提交', title: '提交信息用中文' }, T0)
  for (const rule of [a, b, c]) await saveRule(paths.storeDir, rule)

  // 快照（第 1 步注入的内容）可见全部 3 条
  const snapshot = renderSnapshotText((await listRules(paths.storeDir)).rules)
  assert.ok(snapshot.includes('共 3 条'))
  assert.ok(snapshot.includes('接口.错误处理 — 接口错误统一走 errorHandler'))
  assert.ok(snapshot.includes('git.提交'))

  // 模拟 query_rules 命中 a、b 并记账
  await recordHits(paths.telemetryFile, [a.id, b.id], T1)
  const stats = await readHitSummary(paths.telemetryFile)
  assert.equal(stats.get(a.id)?.count, 1)
  assert.equal(stats.get(c.id), undefined)

  // 提炼落盘：新草稿与 a 重叠 → 追加式合并
  const merged = await appendMerge(paths.storeDir, a.id, { checklist: ['调后端统一用 request() 封装'] }, T2)
  assert.ok(merged !== undefined)
  assert.deepEqual(merged.checklist, ['禁止裸 try/catch', '调后端统一用 request() 封装'])
  const afterMerge = await loadRuleById(paths.storeDir, a.id)
  assert.deepEqual(afterMerge?.checklist, merged.checklist)
  // 命中统计跟 id 走，合并不影响
  const stats2 = await readHitSummary(paths.telemetryFile)
  assert.equal(stats2.get(a.id)?.count, 1)

  // 软删 b → 快照少一条 → 恢复回来
  assert.ok(await softDelete(paths, b.id, T2) !== undefined)
  assert.ok(renderSnapshotText((await listRules(paths.storeDir)).rules).includes('共 2 条'))
  assert.ok((await restoreRule(paths, b.id, T2)).status === 'restored')
  assert.ok(renderSnapshotText((await listRules(paths.storeDir)).rules).includes('共 3 条'))
})
