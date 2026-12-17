import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { resolvePromptWorkspace } from '../lib/core/paths.js'
import {
  addPrompt,
  deletePrompt,
  loadPromptLibrary,
  updatePrompt,
} from '../lib/core/store.js'
import { DEFAULT_TAG } from '../lib/core/types.js'

describe('store filesystem operations', () => {
  let root = ''

  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-prompts-store-'))
  })

  after(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  it('空工作区只读时不自动创建 Prompts 目录', async () => {
    const paths = resolvePromptWorkspace(join(root, 'empty-ws'))
    const state = await loadPromptLibrary(paths)
    assert.equal(state.exists, false)
    assert.equal(state.prompts.length, 0)
    await assert.rejects(() => access(paths.promptsDir))
  })

  it('新增、改 tag、改正文、删除全流程正确落盘到 Prompts/prompts.md', async () => {
    const paths = resolvePromptWorkspace(join(root, 'project-a'))

    const added1 = await addPrompt(paths, { content: '先定位根因，再改代码。', tag: '代码' })
    assert.equal(added1.prompt.tag, '代码')
    assert.equal(added1.state.prompts.length, 1)

    const added2 = await addPrompt(paths, { content: '说人话。' })
    assert.equal(added2.prompt.tag, DEFAULT_TAG)
    assert.equal(added2.state.prompts.length, 2)

    // 检查纯本地 UTF-8 LF 文件，无 BOM、无额外元数据
    const raw = await readFile(paths.promptsFile, 'utf8')
    assert.ok(!raw.startsWith('\uFEFF'))
    assert.ok(!raw.includes('\r'))
    assert.ok(raw.includes('## 代码\n\n先定位根因，再改代码。'))
    assert.ok(raw.includes('## 未分类\n\n说人话。'))

    // 编辑并移动 tag（原空分类自动清理）
    const updated = await updatePrompt(paths, added2.prompt.id, {
      tag: '代码',
      content: '说人话，去掉套话。',
    })
    assert.equal(updated.prompt.tag, '代码')
    assert.deepEqual(updated.state.tags, ['代码'])

    // 直接删除
    const afterDel1 = await deletePrompt(paths, added1.prompt.id)
    assert.equal(afterDel1.prompts.length, 1)
    assert.equal(afterDel1.prompts[0]?.content, '说人话，去掉套话。')

    // 删完最后一条写空文件
    const afterDel2 = await deletePrompt(paths, updated.prompt.id)
    assert.equal(afterDel2.prompts.length, 0)
    const emptyRaw = await readFile(paths.promptsFile, 'utf8')
    assert.equal(emptyRaw, '')
  })

  it('外部手改导致旧 id 失效时给出清晰错误而非误删', async () => {
    const paths = resolvePromptWorkspace(join(root, 'project-b'))
    const added = await addPrompt(paths, { tag: '写作', content: '原文。' })
    await writeFile(paths.promptsFile, '## 写作\n\n记事本改过的内容。\n', 'utf8')

    await assert.rejects(
      () => deletePrompt(paths, added.prompt.id),
      /刷新后重试/,
    )
    const reloaded = await loadPromptLibrary(paths)
    assert.equal(reloaded.prompts[0]?.content, '记事本改过的内容。')
  })
})
