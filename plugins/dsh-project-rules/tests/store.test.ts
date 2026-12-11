/** store.ts：序列化/解析、CRUD、追加式合并、软删/恢复、tag 改名。 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  appendMerge,
  buildRule,
  findRuleFile,
  listRules,
  listTrash,
  loadRuleById,
  parseRuleFile,
  renameTag,
  restoreRule,
  saveRule,
  serializeRule,
  softDelete,
} from '../lib/core/store.js'
import { resolveWorkspace, ruleFilePath } from '../lib/core/paths.js'
import type { Rule, RuleInput } from '../lib/core/types.js'
import { makeTmpDir } from './helpers.ts'

const NOW = new Date('2026-12-10T12:00:00.000Z')
const LATER = new Date('2026-12-11T08:30:00.000Z')

async function makeStore(): Promise<{ storeDir: string; trashDir: string }> {
  const home = await makeTmpDir()
  const paths = resolveWorkspace('C:\\Work\\Demo', home)
  return { storeDir: paths.storeDir, trashDir: paths.trashDir }
}

const INPUT: RuleInput = {
  tag: '接口.错误处理',
  title: '接口错误统一走 errorHandler',
  scenario: '调后端接口报错时。',
  positive: ['统一走 errorHandler 后 toast'],
  negative: ['裸 try/catch 吞掉错误'],
  checklist: ['禁止裸 try/catch', '统一 toast 提示'],
}

test('serialize → parse 往返一致', () => {
  const rule = buildRule(INPUT, NOW)
  const text = serializeRule(rule)
  const parsed = parseRuleFile(text, 'x.md')
  assert.ok('rule' in parsed)
  assert.equal(parsed.rule.tag, rule.tag)
  assert.equal(parsed.rule.title, rule.title)
  assert.equal(parsed.rule.scenario, rule.scenario)
  assert.deepEqual(parsed.rule.positive, rule.positive)
  assert.deepEqual(parsed.rule.negative, rule.negative)
  assert.deepEqual(parsed.rule.checklist, rule.checklist)
  assert.equal(parsed.rule.id, rule.id)
  assert.equal(parsed.rule.createdAt, NOW.toISOString())
})

test('parse：缺 frontmatter / 坏 id / 缺字段报错；BOM 与 CRLF 容忍', () => {
  assert.ok('errors' in parseRuleFile('正文而已', 'a.md'))
  assert.ok('errors' in parseRuleFile('---\nid: bad\n---\n', 'a.md'))
  const rule = buildRule(INPUT, NOW)
  const bad = serializeRule(rule).replace(`id: ${rule.id}`, 'id: r-zzzzzzzz')
  assert.ok('errors' in parseRuleFile(bad, 'a.md'))
  const bommed = `\ufeff${serializeRule(rule).replaceAll('\n', '\r\n')}`
  const parsed = parseRuleFile(bommed, 'a.md')
  assert.ok('rule' in parsed)
  assert.equal(parsed.rule.id, rule.id)
})

test('save / load / list：落盘、嵌套目录、稳定排序', async () => {
  const { storeDir } = await makeStore()
  const a = buildRule({ ...INPUT, tag: 'a.b' }, NOW)
  const b = buildRule({ ...INPUT, tag: 'a.b', title: 'T2' }, NOW)
  const c = buildRule({ ...INPUT, tag: 'a' }, NOW)
  await saveRule(storeDir, a)
  await saveRule(storeDir, b)
  await saveRule(storeDir, c)
  assert.equal(existsSync(join(storeDir, 'a', 'b', `${b.id}.md`)), true)
  const loaded = await loadRuleById(storeDir, a.id)
  assert.equal(loaded?.id, a.id)
  assert.equal(await loadRuleById(storeDir, 'r-00000000'), undefined)
  const { rules, errors } = await listRules(storeDir)
  assert.deepEqual(errors, [])
  assert.equal(rules.length, 3)
  assert.deepEqual(rules.map(r => r.tag), ['a', 'a.b', 'a.b'])
})

test('appendMerge：老内容一字不动，新内容只追加', async () => {
  const { storeDir } = await makeStore()
  const rule = buildRule(INPUT, NOW)
  await saveRule(storeDir, rule)
  const before = await readFile(ruleFilePath(storeDir, rule.tag, rule.id), 'utf8')

  const merged = await appendMerge(storeDir, rule.id, {
    scenario: '追加的场景说明。',
    positive: ['新增正例'],
    checklist: ['调后端统一用 request() 封装'],
  }, LATER)

  assert.ok(merged !== undefined)
  assert.equal(merged.id, rule.id)
  assert.equal(merged.tag, rule.tag)
  assert.equal(merged.title, rule.title)
  assert.equal(merged.createdAt, rule.createdAt)
  assert.equal(merged.updatedAt, LATER.toISOString())
  assert.equal(merged.scenario, '调后端接口报错时。\n追加的场景说明。')
  assert.deepEqual(merged.positive, [...INPUT.positive ?? [], '新增正例'])
  assert.deepEqual(merged.checklist, ['禁止裸 try/catch', '统一 toast 提示', '调后端统一用 request() 封装'])

  const after = await readFile(ruleFilePath(storeDir, rule.tag, rule.id), 'utf8')
  // 追加式铁律：六个内容字段的每一行原样保留（updatedAt 元数据除外，本就应前移）
  const bodyOf = (text: string): string => text.slice(text.indexOf('\n---\n') + '\n---\n'.length)
  const beforeBody = bodyOf(before)
  const afterBody = bodyOf(after)
  for (const oldLine of beforeBody.split('\n')) {
    assert.equal(afterBody.includes(oldLine), true, `老内容行被改动：${oldLine}`)
  }
  assert.notEqual(after, before, '追加后文件应有差异')
  // 落盘往返一致
  const reloaded = await loadRuleById(storeDir, rule.id)
  assert.deepEqual(reloaded?.checklist, merged.checklist)
  // 不存在的 id
  assert.equal(await appendMerge(storeDir, 'r-00000000', { checklist: ['x'] }, LATER), undefined)
})

test('softDelete / listTrash / restore：软删保路径、恢复原位', async () => {
  const { storeDir, trashDir } = await makeStore()
  const a = buildRule({ ...INPUT, tag: 'x.y' }, NOW)
  await saveRule(storeDir, a)
  const rel = await softDelete({ storeDir, trashDir }, a.id, LATER)
  assert.ok(rel !== undefined)
  assert.equal(rel.replaceAll('\\', '/'), `x/y/${a.id}.md`)
  assert.equal(existsSync(join(storeDir, 'x', 'y', `${a.id}.md`)), false)
  assert.equal(existsSync(join(trashDir, 'x', 'y', `${a.id}.md`)), true)
  const trashText = await readFile(join(trashDir, 'x', 'y', `${a.id}.md`), 'utf8')
  assert.match(trashText, /^deletedAt: /m)
  assert.equal((await listRules(storeDir)).rules.length, 0)
  const trashed = await listTrash(trashDir)
  assert.equal(trashed.length, 1)
  assert.equal(trashed[0]?.rule.id, a.id)
  assert.equal(trashed[0]?.deletedAt, LATER.toISOString())

  const result = await restoreRule({ storeDir, trashDir }, a.id, LATER)
  assert.ok(result?.status === 'restored')
  assert.equal((await listRules(storeDir)).rules.length, 1)
  assert.equal((await listTrash(trashDir)).length, 0)
  assert.equal(existsSync(join(storeDir, 'x', 'y', `${a.id}.md`)), true)
  const restoredText = await readFile(join(storeDir, 'x', 'y', `${a.id}.md`), 'utf8')
  assert.doesNotMatch(restoredText, /^deletedAt: /m)

  // 恢复不存在的 id → missing
  assert.equal((await restoreRule({ storeDir, trashDir }, a.id, LATER)).status, 'missing')
  // 原位已有同名文件 → conflict
  await softDelete({ storeDir, trashDir }, a.id, LATER)
  await mkdir(join(storeDir, 'x', 'y'), { recursive: true })
  await writeFile(join(storeDir, 'x', 'y', `${a.id}.md`), 'occupied', 'utf8')
  assert.equal((await restoreRule({ storeDir, trashDir }, a.id, LATER)).status, 'conflict')
})

test('renameTag：移动文件并清理空目录；findRuleFile 按实际位置定位', async () => {
  const { storeDir } = await makeStore()
  const a = buildRule({ ...INPUT, tag: 'old.tag' }, NOW)
  await saveRule(storeDir, a)
  const renamed = await renameTag(storeDir, a.id, '新.层级', LATER)
  assert.ok(renamed !== undefined)
  assert.equal(renamed.tag, '新.层级')
  assert.equal(existsSync(join(storeDir, 'old')), false)
  assert.equal(existsSync(join(storeDir, '新', '层级', `${a.id}.md`)), true)
  assert.equal((await listRules(storeDir)).rules[0]?.tag, '新.层级')
  // 同 tag 改名 = 幂等
  const again = await renameTag(storeDir, a.id, '新.层级', LATER)
  assert.ok(again !== undefined)
  assert.equal(again.tag, '新.层级')

  // 人为把文件挪到与 frontmatter 不一致的位置，findRuleFile 仍按实际位置工作
  await mkdir(join(storeDir, 'drift'), { recursive: true })
  const actual = join(storeDir, '新', '层级', `${a.id}.md`)
  await writeFile(join(storeDir, 'drift', `${a.id}.md`), await readFile(actual, 'utf8'), 'utf8')
  const rule: Rule | undefined = (await listRules(storeDir)).rules.find(r => r.id === a.id)
  assert.ok(rule !== undefined)
  await rm(actual)
  const found = await findRuleFile(storeDir, a.id)
  assert.ok(found !== undefined)
  assert.equal(found.path.endsWith(join('drift', `${a.id}.md`)), true)
})
