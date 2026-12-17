import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { apply, inject } from '../lib/index.js'
import type { DshContext, WebResourceRoute, WebServerService } from '../lib/dsh/dsh-contracts.js'

function createMockHost() {
  const routes: WebResourceRoute[] = []
  const webServer: WebServerService = {
    register(route) {
      routes.push(route)
      return () => {
        const index = routes.indexOf(route)
        if (index >= 0) routes.splice(index, 1)
      }
    },
    getOrigin() {
      return 'http://127.0.0.1:18080'
    },
  }

  const ctx: DshContext = {
    inject(deps, callback) {
      if (deps.includes('webServer')) {
        return callback(ctx)
      }
      return undefined
    },
    get<T = unknown>(name: string): T | undefined {
      if (name === 'webServer') return webServer as unknown as T
      return undefined
    },
    logger: {
      info() {},
      warn() {},
    },
  }

  async function request(pathAndQuery: string, init?: RequestInit): Promise<Response> {
    const url = `http://127.0.0.1:18080${pathAndQuery}`
    const parsed = new URL(url)
    const route = routes.find(item =>
      item.kind === 'exact' ? parsed.pathname === item.path : parsed.pathname.startsWith(item.path),
    )
    if (route === undefined) return new Response('not found', { status: 404 })
    return route.resource(new Request(url, init))
  }

  return { ctx, request }
}

describe('DSH host plugin & HTTP API', () => {
  let root = ''

  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-prompts-server-'))
  })

  after(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  it('零 AI 依赖、未授权拦截、按 GET ?cwd&data 完成增删改查且跨项目隔离', async () => {
    assert.deepEqual(inject, [])
    const host = createMockHost()
    apply(host.ctx, {})

    // 1. 未授权被拦
    const unauth = await host.request('/project-prompts/api/state')
    assert.equal(unauth.status, 403)

    // 2. probe 拿 token
    const probe = await host.request('/project-prompts/open?probe=1')
    assert.equal(probe.status, 200)
    const { token } = (await probe.json()) as { token: string }
    assert.ok(token.length >= 16)
    const headers = { 'x-project-prompts-token': token }

    const wsA = join(root, 'ws-a')
    const wsB = join(root, 'ws-b')

    const call = async (action: string, cwd: string, body?: Record<string, unknown>) => {
      const params = new URLSearchParams({ cwd })
      if (body !== undefined) params.set('data', JSON.stringify(body))
      const res = await host.request(`/project-prompts/api/${action}?${params.toString()}`, { headers })
      return { status: res.status, data: (await res.json()) as Record<string, unknown> }
    }

    // 3. 初始空库
    const initA = await call('state', wsA)
    assert.equal(initA.status, 200)
    assert.deepEqual(initA.data.prompts, [])

    // 4. 并发新增两条（验证写锁不互相覆盖）
    const [r1, r2] = await Promise.all([
      call('add', wsA, { tag: '代码', content: '先看根因。' }),
      call('add', wsA, { content: '短答即可。' }),
    ])
    assert.equal(r1.status, 200)
    assert.equal(r2.status, 200)

    const stateA = await call('state', wsA)
    const promptsA = stateA.data.prompts as Array<{ id: string; tag: string; content: string }>
    assert.equal(promptsA.length, 2)

    // 5. 切工作区 wsB 不串库
    const stateB = await call('state', wsB)
    assert.deepEqual(stateB.data.prompts, [])

    // 6. 编辑 + 删除
    const first = promptsA[0]!
    const upd = await call('update', wsA, { id: first.id, tag: '评审', content: '只指真问题。' })
    assert.equal(upd.status, 200)
    const updatedPrompt = upd.data.prompt as { id: string; tag: string; content: string }
    assert.equal(updatedPrompt.tag, '评审')
    assert.equal(updatedPrompt.content, '只指真问题。')

    const del = await call('delete', wsA, { id: updatedPrompt.id })
    assert.equal(del.status, 200)
    const remaining = del.data.prompts as Array<{ id: string }>
    assert.equal(remaining.length, 1)
  })
})
