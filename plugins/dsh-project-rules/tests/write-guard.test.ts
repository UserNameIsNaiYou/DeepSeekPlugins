/** write-guard.ts：双层守卫的 mock 集成测试（零宿主依赖）。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve as resolvePath } from 'node:path'

import { installWriteGuard } from '../lib/dsh/write-guard.js'
import { makeTmpDir } from './helpers.ts'

interface ExecSpec {
  name: string
  arguments: unknown
  withAgent?: boolean
}

async function makeHarness() {
  const home = await makeTmpDir('dpr-guard-')
  const root = `${home}\\project-rules`
  const cwd = home
  const guards: Array<(exec: { name: string; arguments: unknown; agent?: object }) => unknown> = []
  const preExecuteListeners: Array<(exec: { name: string; arguments: unknown; agent?: object }, next: () => Promise<unknown>) => Promise<unknown>> = []
  const createdListeners: Array<(payload: { agent: object }) => void> = []
  const mockFs = {
    resolve: async (path: string, opts?: { cwd?: string }) => ({
      targetKey: resolvePath(opts?.cwd ?? process.cwd(), path),
      displayPath: path,
    }),
    contains: (parent: { targetKey: string }, child: { targetKey: string }) =>
      child.targetKey === parent.targetKey || child.targetKey.startsWith(`${parent.targetKey}\\`),
    processPath: (t: { targetKey: string }) => t.targetKey,
  }
  const ctx = {
    get: (name: string) => (name === 'fs' ? mockFs : undefined),
    on: (event: string, listener: (...args: never[]) => unknown) => {
      if (event === 'tools/pre-execute') preExecuteListeners.push(listener as never as typeof preExecuteListeners[number])
      if (event === 'agent/created') createdListeners.push(listener as never as typeof createdListeners[number])
      return () => undefined
    },
    tools: { guard: (guard: (exec: { name: string; arguments: unknown; agent?: object }) => unknown) => { guards.push(guard); return () => undefined } },
    workingDirectory: { ensure: async () => cwd },
  }
  installWriteGuard(ctx as never, root)
  const agent = { session: { id: 's1' } }
  // 触发 agent/created 回填 cwd 缓存
  for (const listener of createdListeners) listener({ agent })
  const runGuard = (spec: ExecSpec) => {
    const guard = guards[guards.length - 1]
    assert.ok(guard !== undefined)
    return guard({ name: spec.name, arguments: spec.arguments, ...(spec.withAgent === false ? {} : { agent }) })
  }
  const runPreExecute = async (spec: ExecSpec) => {
    assert.equal(preExecuteListeners.length, 1)
    return preExecuteListeners[0]!(
      { name: spec.name, arguments: spec.arguments, ...(spec.withAgent === false ? {} : { agent }) },
      async () => ({ kind: 'allow' }),
    )
  }
  return { root, cwd, agent, runGuard, runPreExecute }
}

test('第一层：write/edit 直写规则库 → 拒绝；写别处 → 放行', async () => {
  const { root, runGuard } = await makeHarness()
  const denied = runGuard({ name: 'write', arguments: { file_path: `${root}\\abc\\规则.md`, content: 'x' } })
  assert.ok(typeof denied === 'object' && denied !== null && 'reason' in (denied as object))
  assert.match((denied as { reason: string }).reason, /project-rules 插件工具/)
  assert.equal(runGuard({ name: 'write', arguments: { file_path: 'C:\\Elsewhere\\x.md' } }), undefined)
  assert.equal(runGuard({ name: 'edit', arguments: { file_path: `${root}\\a.md`, old_string: 'a', new_string: 'b' } }) !== undefined, true)
})

test('第一层：内容里提到规则库路径、目标在别处 → 放行（防误伤）', async () => {
  const { root, runGuard } = await makeHarness()
  const result = runGuard({
    name: 'write',
    arguments: { file_path: 'C:\\Docs\\README.md', content: `规则库位于 ${root} 下。` },
  })
  assert.equal(result, undefined)
})

test('第一层：read 等非改写工具指向规则库 → 放行（只拦修改）', async () => {
  const { root, runGuard } = await makeHarness()
  assert.equal(runGuard({ name: 'read', arguments: { file_path: `${root}\\a.md` } }), undefined)
})

test('第一层：相对路径按会话 cwd 解析（agent/created 已回填）', async () => {
  const { runGuard } = await makeHarness()
  const denied = runGuard({ name: 'write', arguments: { file_path: 'project-rules\\x\\r-aaaaaaaa.md' } })
  assert.ok(denied !== undefined)
  // 向上回溯出根 → 放行
  assert.equal(runGuard({ name: 'write', arguments: { file_path: '..\\outside.md' } }), undefined)
})

test('第一层：shell 命令含规则库路径 + 写入指示词 → 拒绝；纯读取 → 放行', async () => {
  const { root, runGuard } = await makeHarness()
  const denied = runGuard({ name: 'pwsh', arguments: { command: `Set-Content ${root}\\a.md 'x'` } })
  assert.ok(denied !== undefined)
  const denied2 = runGuard({ name: 'bash', arguments: { command: `echo x > ${root.replaceAll('\\', '\\\\')}\\/b.md` } })
  assert.ok(denied2 !== undefined)
  assert.equal(runGuard({ name: 'pwsh', arguments: { command: `Get-Content ${root}\\a.md` } }), undefined)
  assert.equal(runGuard({ name: 'pwsh', arguments: { command: 'Set-Content C:\\Elsewhere\\a.md x' } }), undefined)
})

test('第二层（pre-execute）：resolve 后 contains → deny；否则透传 next', async () => {
  const { root, runPreExecute } = await makeHarness()
  const denied = await runPreExecute({ name: 'write', arguments: { file_path: `${root}/nested/r-bbbbbbbb.md` } })
  assert.ok(typeof denied === 'object' && denied !== null && (denied as { kind: string }).kind === 'deny')
  const allowed = await runPreExecute({ name: 'write', arguments: { file_path: 'C:\\Elsewhere\\x.md' } })
  assert.deepEqual(allowed, { kind: 'allow' })
  // 非改写工具：直接透传
  const passthrough = await runPreExecute({ name: 'read', arguments: { file_path: `${root}\\a.md` } })
  assert.deepEqual(passthrough, { kind: 'allow' })
})
