/** dsh 适配层集成测试：快照注入、口令状态机、五工具、命中记账。 */
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ExtractMachine } from '../lib/dsh/extract.js'
import { installSnapshotInjection } from '../lib/dsh/snapshot.js'
import { installTools } from '../lib/dsh/tools.js'
import { resolveWorkspace } from '../lib/core/paths.js'
import { makeMockHarness, userMessage } from './mocks.ts'
import type { UserMessage } from '../lib/dsh/dsh-contracts.js'

const ORIGINAL_HOME = process.env.DSH_HOME
let home: string
let cwd: string

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dpr-adapters-'))
  process.env.DSH_HOME = home
  // 规则库随工作区走：<cwd>\Rules。用一次性 tmp 目录保证测试间隔离。
  cwd = home
})

afterEach(async () => {
  if (ORIGINAL_HOME === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = ORIGINAL_HOME
  await rm(home, { recursive: true, force: true })
})

function setup() {
  process.env.DSH_HOME = home
  const machine = new ExtractMachine()
  const harness = makeMockHarness({ cwd })
  installSnapshotInjection(harness.ctx, machine)
  installTools(harness.ctx, machine)
  return { machine, harness, paths: resolveWorkspace(cwd) }
}

/** 快照消息判定。 */
function isSnapshot(message: unknown): boolean {
  const record = message as { source?: { kind?: string } }
  return record.source?.kind === 'project-rules'
}

test('首步注入：turn 1 / step 1 在最后一条用户消息之后插入快照', async () => {
  const { harness } = setup()
  const claimed = [userMessage('帮我改个 bug', 0)] as unknown as UserMessage[]
  const decision = await harness.runPreStep(claimed, 1, 1)
  assert.equal(decision.messages.length, 2)
  assert.equal(isSnapshot(decision.messages[1]), true)
  assert.equal(isSnapshot(decision.messages[0]), false)
  const text = (decision.messages[1] as unknown as { content: { text: string }[] }).content[0]!.text
  assert.ok(text.includes('<project-rules>'))
})

test('快照幂等：已存在快照消息时不重复注入', async () => {
  const { harness } = setup()
  const first = await harness.runPreStep([userMessage('hi', 0)], 1, 1)
  const second = await harness.runPreStep(first.messages, 1, 1)
  assert.equal(second.messages.filter(isSnapshot).length, 1)
})

test('非首步不注入：turn 2 / step 1', async () => {
  const { harness } = setup()
  const decision = await harness.runPreStep([userMessage('继续', 0)], 2, 1)
  assert.equal(decision.messages.filter(isSnapshot).length, 0)
})

test('口令：说「提炼规则」→ collecting；说「可以落盘」→ committing', async () => {
  const { machine, harness } = setup()
  await harness.runPreStep([userMessage('提炼规则', 0)], 3, 1)
  assert.equal(machine.stateOf(harness.agent.session).mode, 'collecting')
  await harness.runPreStep([userMessage('可以落盘', 1)], 3, 2)
  assert.equal(machine.stateOf(harness.agent.session).mode, 'committing')
  assert.equal(machine.canCommit(harness.agent.session, 3), true)
  // 新 turn 未命中口令 → 授权失效
  await harness.runPreStep([userMessage('别的活', 2)], 4, 1)
  assert.equal(machine.canCommit(harness.agent.session, 4), false)
})

test('add_rule 未授权 → 拒绝并给出引导（磁盘零写入）', async () => {
  const { harness, paths } = setup()
  await assert.rejects(
    () => harness.execTool('add_rule', { tag: 'a.b', title: 'T' }),
    /可以落盘/,
  )
  // 未授权时连目录都不该被创建（requireCommit 在触碰文件系统之前抛出）
  assert.equal(existsSync(paths.workspaceDir), false)
})

test('add_rule 授权后落盘；tag 树即文件夹', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  const result = await harness.execTool('add_rule', {
    tag: '接口.错误处理', title: '错误统一走 errorHandler', checklist: ['禁止裸 try/catch'],
  }) as { text: string }
  assert.match(result.text, /已新建规则 r-[0-9a-f]{8}/)
  const dir = join(paths.storeDir, '接口', '错误处理')
  assert.equal(existsSync(dir), true)
})

test('add_rule + mergeInto：追加式合并（老内容不动）', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  await harness.execTool('add_rule', { tag: 'a.b', title: '老标题', checklist: ['老条目'] })
  const list = await import('../lib/core/store.js')
  const all = await list.listRules(paths.storeDir)
  const id = all.rules[0]!.id
  const result = await harness.execTool('add_rule', {
    tag: 'a.b', title: '忽略', checklist: ['新条目'], mergeInto: id,
  }) as { text: string }
  assert.match(result.text, /已追加合并/)
  const merged = await list.loadRuleById(paths.storeDir, id)
  assert.deepEqual(merged?.checklist, ['老条目', '新条目'])
  assert.equal(merged?.title, '老标题')
})

test('query_rules：命中回执 + 全文 + 记账（非提炼期）', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  await harness.execTool('add_rule', { tag: 'api.错误', title: '错误处理', checklist: ['x'] })
  // 换到新 turn（无口令），脱离提炼流程后才计命中
  await harness.runPreStep([userMessage('开始干活', 1)], 2, 1)
  const result = await harness.execTool('query_rules', { tags: ['api'] }) as { text: string }
  assert.match(result.text, /已加载 1 条/)
  assert.ok(result.text.includes('**检查清单**'))
  const hitsFile = paths.telemetryFile
  assert.equal(existsSync(hitsFile), true)
  const content = await readFile(hitsFile, 'utf8')
  assert.match(content, /"ids":\["r-[0-9a-f]{8}"\]/)
})

test('query_rules：提炼复盘期间不计命中', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  await harness.execTool('add_rule', { tag: 'a', title: 'T' })
  // 进入提炼（collecting）
  await harness.runPreStep([userMessage('提炼规则', 1)], 2, 1)
  await harness.execTool('query_rules', {})
  assert.equal(existsSync(paths.telemetryFile), false)
})

test('query_rules：无匹配时回执说明筛选与库容量', async () => {
  const { harness } = setup()
  const result = await harness.execTool('query_rules', { keyword: '不存在的词' }) as { text: string }
  assert.match(result.text, /未匹配到规则/)
})

test('extract_rules：idle 拒绝；collecting 返回 readonly-history', async () => {
  const { harness } = setup()
  await assert.rejects(() => harness.execTool('extract_rules', {}), /提炼规则/)
  await harness.runPreStep([userMessage('提炼规则', 0)], 1, 1)
  const result = await harness.execTool('extract_rules', {}) as { text: string }
  assert.ok(result.text.includes('<readonly-history>'))
  assert.ok(result.text.includes('不得续写'))
  assert.ok(result.text.includes('</readonly-history>'))
})

test('extract_rules：历史跳过插件快照消息', async () => {
  const { harness } = setup()
  // 先在 turn1 step1 注入快照（写入 session surface 需要事件；此处仅验证 messages 层跳过）
  await harness.runPreStep([userMessage('提炼规则', 0)], 1, 1)
  const result = await harness.execTool('extract_rules', {}) as { text: string }
  assert.equal(result.text.includes('<project-rules>'), false)
})

test('update_rule：append 模式追加；replace 模式覆盖并与 renameTag 协同', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  await harness.execTool('add_rule', { tag: 'a.b', title: 'T', checklist: ['旧'] })
  const store = await import('../lib/core/store.js')
  const id = (await store.listRules(paths.storeDir)).rules[0]!.id

  await harness.execTool('update_rule', { id, checklist: ['追加'] })
  assert.deepEqual((await store.loadRuleById(paths.storeDir, id))?.checklist, ['旧', '追加'])

  await harness.execTool('update_rule', { id, mode: 'replace', tag: '新.t', title: '新标题', checklist: ['仅此'] })
  const replaced = await store.loadRuleById(paths.storeDir, id)
  assert.equal(replaced?.tag, '新.t')
  assert.equal(replaced?.title, '新标题')
  assert.deepEqual(replaced?.checklist, ['仅此'])
  assert.equal(existsSync(join(paths.storeDir, '新', 't', `${id}.md`)), true)
})

test('remove_rule：软删进 .trash；restore=true 恢复', async () => {
  const { harness, paths } = setup()
  await harness.runPreStep([userMessage('可以落盘', 0)], 1, 1)
  await harness.execTool('add_rule', { tag: 'x.y', title: 'T' })
  const store = await import('../lib/core/store.js')
  const id = (await store.listRules(paths.storeDir)).rules[0]!.id
  const removed = await harness.execTool('remove_rule', { id }) as { text: string }
  assert.match(removed.text, /已软删/)
  assert.equal((await store.listRules(paths.storeDir)).rules.length, 0)
  assert.equal((await store.listTrash(paths.trashDir)).length, 1)
  const restored = await harness.execTool('remove_rule', { id, restore: true }) as { text: string }
  assert.match(restored.text, /已从回收站恢复/)
  assert.equal((await store.listRules(paths.storeDir)).rules.length, 1)
})
