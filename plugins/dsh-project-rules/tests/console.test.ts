/** web/server.ts：路由注册、token 校验、state/rule/merge/delete/restore 闭环。 */
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { installConsole } from '../lib/web/server.js'
import { listRules } from '../lib/core/store.js'
import { apply } from '../lib/index.js'

const ORIGINAL_HOME = process.env.DSH_HOME
let home: string
let route: { kind: string; path: string; resource: (request: Request) => Promise<Response> } | undefined
let token: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dpr-console-'))
  process.env.DSH_HOME = home
  route = undefined
  token = undefined
})

afterEach(async () => {
  if (ORIGINAL_HOME === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = ORIGINAL_HOME
  await rm(home, { recursive: true, force: true })
})

function setup() {
  // 加固：单进程内多个测试文件共享 env，这里强制对齐本文件的工作区
  process.env.DSH_HOME = home
  const disposes: (() => void)[] = []
  const ctx = {
    get: (name: string) => name === 'webServer'
      ? {
        register(r: typeof route) { route = r; return () => undefined },
        getOrigin: () => 'http://127.0.0.1:57869',
      }
      : undefined,
    logger: { info: () => undefined, warn: () => undefined },
  }
  disposes.push(installConsole(ctx as never))
  assert.ok(route !== undefined, '应注册 /project-rules 路由')
  assert.equal(route!.kind, 'prefix')
  assert.equal(route!.path, '/project-rules')
  // 规则随工作区走：所有 API 请求带上当前 tmp 工作区的 cwd。
  return {
    call: (path: string, init?: RequestInit) => {
      const url = new URL(`http://127.0.0.1:57869${path}`)
      if (url.pathname.startsWith('/project-rules/api/') && !url.searchParams.has('cwd')) {
        url.searchParams.set('cwd', home)
      }
      return route!.resource(new Request(url, init))
    },
  }
}

async function grabToken(call: (path: string, init?: RequestInit) => Promise<Response>): Promise<string> {
  const response = await call('/project-rules/open', { redirect: 'manual' })
  assert.equal(response.status, 302)
  const location = response.headers.get('location') ?? ''
  const match = /token=([0-9a-f]{32})/.exec(location)
  assert.ok(match, `重定向应带 token：${location}`)
  return match![1]!
}

test('未授权访问被拒：console 与 api 均需 token', async () => {
  const { call } = setup()
  const consoleResponse = await call('/project-rules/console')
  assert.equal(consoleResponse.status, 403)
  const apiResponse = await call('/project-rules/api/state')
  assert.equal(apiResponse.status, 403)
})

test('/open 302 到带 token 的管理台，并种 cookie', async () => {
  const { call } = setup()
  const response = await call('/project-rules/open', { redirect: 'manual' })
  assert.equal(response.status, 302)
  assert.match(response.headers.get('location') ?? '', /\/project-rules\/console\?token=[0-9a-f]{32}/)
  assert.match(response.headers.get('set-cookie') ?? '', /pr_token=[0-9a-f]{32}; Path=\/project-rules; HttpOnly/)
  token = await grabToken(call)
})

test('console 页：token 正确时返回 HTML；header 也接受', async () => {
  const { call } = setup()
  const ok = await call(`/project-rules/console?token=${await grabToken(call)}`)
  assert.equal(ok.status, 200)
  assert.match(ok.headers.get('content-type') ?? '', /text\/html/)
  const html = await ok.text()
  assert.ok(html.includes('项目规范规则库'))
  assert.ok(html.includes('/project-rules/api/'))
  // header 方式
  const viaHeader = await call('/project-rules/console', { headers: { 'x-project-rules-token': await grabToken(call) } })
  assert.equal(viaHeader.status, 200)
})

test('state → 新建 → 更新 → 软删 → 恢复 闭环', async () => {
  const { call } = setup()
  const t = await grabToken(call)
  const q = `?token=${t}`

  const empty = await (await call(`/project-rules/api/state${q}`)).json() as { rules: unknown[] }
  assert.equal(empty.rules.length, 0)

  const created = await (await call(`/project-rules/api/rule${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tag: 'API.错误处理', title: '统一走 errorHandler', checklist: ['禁止裸 catch'] }),
  })).json() as { ok: boolean; rule: { id: string; tag: string } }
  assert.equal(created.ok, true)
  assert.equal(created.rule.tag, 'api.错误处理') // 已规范化小写

  const state = await (await call(`/project-rules/api/state${q}`)).json() as { rules: { id: string; tag: string; checklist: string[] }[] }
  assert.equal(state.rules.length, 1)
  assert.deepEqual(state.rules[0]!.checklist, ['禁止裸 catch'])

  // 更新：覆盖标题与清单
  await call(`/project-rules/api/rule${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: state.rules[0]!.id, title: '新标题', checklist: ['新清单'] }),
  })
  const updated = await (await call(`/project-rules/api/state${q}`)).json() as { rules: { title: string; checklist: string[] }[] }
  assert.equal(updated.rules[0]!.title, '新标题')
  assert.deepEqual(updated.rules[0]!.checklist, ['新清单'])

  // 追加合并
  await call(`/project-rules/api/merge${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: state.rules[0]!.id, checklist: ['追加条目'] }),
  })
  const merged = await (await call(`/project-rules/api/state${q}`)).json() as { rules: { checklist: string[] }[] }
  assert.deepEqual(merged.rules[0]!.checklist, ['新清单', '追加条目'])

  // 软删 → 回收站有记录 → 恢复
  await call(`/project-rules/api/delete${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: state.rules[0]!.id }),
  })
  const afterDelete = await (await call(`/project-rules/api/state${q}`)).json() as { rules: unknown[]; trash: { id: string }[] }
  assert.equal(afterDelete.rules.length, 0)
  assert.equal(afterDelete.trash.length, 1)

  await call(`/project-rules/api/restore${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: afterDelete.trash[0]!.id }),
  })
  const afterRestore = await (await call(`/project-rules/api/state${q}`)).json() as { rules: unknown[]; trash: unknown[] }
  assert.equal(afterRestore.rules.length, 1)
  assert.equal(afterRestore.trash.length, 0)
})

test('校验失败给出中文错误；未知 id 返回 404', async () => {
  const { call } = setup()
  const t = await grabToken(call)
  const q = `?token=${t}`
  const bad = await call(`/project-rules/api/rule${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tag: 'bad/tag', title: '' }),
  })
  assert.equal(bad.status, 400)
  const payload = await bad.json() as { error: string }
  assert.ok(payload.error.length > 0)

  const missing = await call(`/project-rules/api/rule${q}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'r-00000000', title: 'x' }),
  })
  assert.equal(missing.status, 404)
})

test('无 webServer 的 profile：静默缺席且不抛错', async () => {
  const ctx = {
    get: () => undefined,
    logger: { info: () => undefined, warn: () => undefined },
  }
  const dispose = installConsole(ctx as never)
  assert.equal(typeof dispose, 'function')
  dispose()
})

test('apply 用 inject 等 webServer 就绪后才注册路由（修复 /open 404）', async () => {
  process.env.DSH_HOME = home

  // 记录 inject 声明与回调；模拟宿主：webServer 一开始不存在，稍后才出现。
  let injectedDeps: readonly string[] | undefined
  let injectedCallback: ((child: never) => void | (() => void)) | undefined
  let webServerReady = false
  const ctx = {
    // effect 只收集 disposer、不执行 setup：隔离写守卫/工具/快照的全局副作用。
    effect(_setup: () => void | (() => void)) { return () => undefined },
    inject(deps: readonly string[], callback: (child: never) => void | (() => void)) {
      injectedDeps = deps
      injectedCallback = callback
      return () => undefined
    },
    get(name: string) {
      if (name !== 'webServer' || !webServerReady) return undefined
      return {
        register(r: { kind: string; path: string; resource: (request: Request) => Promise<Response> }) {
          route = r
          return () => undefined
        },
        getOrigin: () => 'http://127.0.0.1:63474',
      }
    },
  } as never

  apply(ctx, {})
  assert.deepEqual(injectedDeps, ['webServer'], '必须用 inject 声明 webServer 依赖')
  assert.equal(typeof injectedCallback, 'function')
  assert.equal(route, undefined, 'webServer 未就绪时 apply 不应注册任何路由')

  // 模拟服务就绪：宿主激活子 fiber，回调拿到能 get 到 webServer 的 ctx。
  webServerReady = true
  injectedCallback!(ctx)
  const registered = route as unknown as { resource: (request: Request) => Promise<Response> } | undefined
  assert.ok(registered !== undefined, 'webServer 就绪后应注册 /project-rules 路由')

  const probe = await registered.resource(new Request('http://127.0.0.1:63474/project-rules/open?probe=1'))
  assert.equal(probe.status, 200)
  const payload = await probe.json() as { token: string }
  assert.match(payload.token, /^[0-9a-f]{32}$/)
  token = payload.token
})

test('无 webServer 时 apply 不抛错、不注册路由', async () => {
  process.env.DSH_HOME = home
  const ctx = {
    effect(_setup: () => void | (() => void)) { return () => undefined },
    inject(_callback: (child: never) => void) {
      // 宿主在依赖缺失时不激活子 fiber：回调永不执行。
      return () => undefined
    },
    get() { return undefined },
  } as never

  assert.doesNotThrow(() => apply(ctx, {}))
  assert.equal(route, undefined)
})

test('落盘的规则文件与列表一致（管理台直落盘）', async () => {
  const { call } = setup()
  const t = await grabToken(call)
  await call(`/project-rules/api/rule?token=${t}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tag: '中.文', title: 'T', positive: ['p'] }),
  })
  const rules = await listRules(join(home, 'Rules', 'rules'))
  assert.equal(rules.rules.length, 1)
  assert.equal(rules.rules[0]!.tag, '中.文')
})
