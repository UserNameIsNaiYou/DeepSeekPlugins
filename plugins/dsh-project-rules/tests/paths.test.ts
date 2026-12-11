/** paths.ts：工作区派生、目录骨架、越界判定。 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  ensureWorkspace,
  isInsideRulesRoot,
  readWorkspaceMeta,
  resolveWorkspace,
  workspaceKeyOf,
} from '../lib/core/paths.js'
import { makeTmpDir } from './helpers.ts'

const WIN = process.platform === 'win32'

test('workspaceKeyOf：同 cwd 稳定；win32 大小写/斜杠不敏感；不同 cwd 不同 key', () => {
  const key1 = workspaceKeyOf('C:\\Work\\ProjectA')
  assert.equal(key1, workspaceKeyOf('C:\\Work\\ProjectA'))
  if (WIN) {
    assert.equal(key1, workspaceKeyOf('c:\\work\\projecta'))
    assert.equal(key1, workspaceKeyOf('C:/Work/ProjectA/'))
  }
  assert.notEqual(key1, workspaceKeyOf('C:\\Work\\ProjectB'))
  assert.match(key1, /^[0-9a-f]{12}$/)
})

test('resolveWorkspace：目录结构与 cwd 保留', async () => {
  const home = await makeTmpDir()
  const paths = resolveWorkspace('C:\\Work\\ProjectA', home)
  assert.equal(paths.workspaceDir, `${home}\\project-rules\\${paths.workspaceKey}`)
  assert.equal(paths.storeDir.endsWith('\\rules'), true)
  assert.equal(paths.trashDir.endsWith('\\.trash'), true)
  assert.equal(paths.telemetryFile.endsWith('hits.jsonl'), true)
  assert.equal(paths.cwd, 'C:\\Work\\ProjectA')
})

test('ensureWorkspace：建骨架 + workspace.json 只写一次', async () => {
  const home = await makeTmpDir()
  const paths = resolveWorkspace('C:\\Work\\ProjectA', home)
  await ensureWorkspace(paths)
  assert.equal(existsSync(paths.storeDir), true)
  assert.equal(existsSync(paths.trashDir), true)
  assert.equal(existsSync(paths.workspaceMetaFile), true)
  const meta1 = await readFile(paths.workspaceMetaFile, 'utf8')
  await ensureWorkspace(paths)
  const meta2 = await readFile(paths.workspaceMetaFile, 'utf8')
  assert.equal(meta1, meta2)
  const meta = await readWorkspaceMeta(paths)
  assert.equal(meta?.cwd, 'C:\\Work\\ProjectA')
})

test('isInsideRulesRoot：绝对/相对/回溯/大小写', async () => {
  const home = await makeTmpDir()
  const paths = resolveWorkspace('C:\\Work\\ProjectA', home)
  const root = paths.projectRulesRoot
  assert.equal(isInsideRulesRoot(`${root}\\abc\\规则.md`, { root }), true)
  assert.equal(isInsideRulesRoot(`${root}\\..\\x.md`, { root }), false)
  assert.equal(isInsideRulesRoot('C:\\Elsewhere\\x.md', { root }), false)
  // 相对路径按 cwd 解析
  assert.equal(isInsideRulesRoot('project-rules\\a.md', { root, cwd: home }), true)
  assert.equal(isInsideRulesRoot('..\\..\\..\\etc.md', { root, cwd: `${root}\\deep\\dir` }), false)
  if (WIN) {
    assert.equal(isInsideRulesRoot(`${root.toUpperCase()}\\X.md`, { root }), true)
  }
  assert.equal(isInsideRulesRoot('', { root }), false)
})
