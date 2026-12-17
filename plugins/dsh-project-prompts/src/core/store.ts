/**
 * 工作区 `Prompts/prompts.md` 读写操作。
 * 只读时不自动建目录，首次写入时才创建 `Prompts/`。
 * @module
 */

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

import { parsePromptsMarkdown, serializePromptsMarkdown } from './markdown.js'
import type { PromptWorkspacePaths } from './paths.js'
import {
  assignPromptIds,
  collectTags,
  validatePromptInput,
  type PromptInput,
  type PromptItem,
  type RawPromptItem,
} from './types.js'

export interface PromptLibraryState {
  readonly exists: boolean
  readonly prompts: readonly PromptItem[]
  readonly tags: readonly string[]
}

/** 判断是否为文件不存在错误。 */
function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT'
}

/** 读取当前工作区的提示词库（文件不存在时返回空列表，不创建目录）。 */
export async function loadPromptLibrary(paths: PromptWorkspacePaths): Promise<PromptLibraryState> {
  try {
    const text = await readFile(paths.promptsFile, 'utf8')
    const prompts = parsePromptsMarkdown(text)
    return { exists: true, prompts, tags: collectTags(prompts) }
  } catch (error) {
    if (isNotFound(error)) {
      return { exists: false, prompts: [], tags: [] }
    }
    throw error
  }
}

/** 原子写回 `Prompts/prompts.md`（UTF-8 无 BOM、LF 换行）。 */
export async function savePromptLibrary(
  paths: PromptWorkspacePaths,
  items: readonly RawPromptItem[],
): Promise<PromptLibraryState> {
  await mkdir(paths.promptsDir, { recursive: true })
  const markdown = serializePromptsMarkdown(items)
  const tmpFile = join(paths.promptsDir, `.prompts.${randomBytes(6).toString('hex')}.tmp`)
  try {
    await writeFile(tmpFile, markdown, 'utf8')
    await rename(tmpFile, paths.promptsFile)
  } catch (error) {
    await unlink(tmpFile).catch(() => undefined)
    throw error
  }
  const prompts = parsePromptsMarkdown(markdown)
  return { exists: true, prompts, tags: collectTags(prompts) }
}

/** 新增一条提示词并落盘。 */
export async function addPrompt(
  paths: PromptWorkspacePaths,
  input: PromptInput,
): Promise<{ readonly prompt: PromptItem; readonly state: PromptLibraryState }> {
  const validated = validatePromptInput(input)
  if (!validated.ok) throw new Error(validated.errors.join('；'))

  const current = await loadPromptLibrary(paths)
  const nextRaw: RawPromptItem[] = [
    ...current.prompts.map(item => ({ tag: item.tag, content: item.content })),
    validated.value,
  ]
  const state = await savePromptLibrary(paths, nextRaw)

  // 找到刚追加的那一条（同 tag + content 的最后一次出现）
  const matched = [...state.prompts]
    .reverse()
    .find(item => item.tag === validated.value.tag && item.content === validated.value.content)
  const prompt = matched ?? assignPromptIds([validated.value])[0]!
  return { prompt, state }
}

/** 更新指定 id 的提示词并落盘。 */
export async function updatePrompt(
  paths: PromptWorkspacePaths,
  id: string,
  input: PromptInput,
): Promise<{ readonly prompt: PromptItem; readonly state: PromptLibraryState }> {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('缺少提示词 id')
  }
  const validated = validatePromptInput(input)
  if (!validated.ok) throw new Error(validated.errors.join('；'))

  const current = await loadPromptLibrary(paths)
  const targetIndex = current.prompts.findIndex(item => item.id === id)
  if (targetIndex < 0) {
    throw new Error('未找到该提示词（可能已在外部编辑，请刷新后重试）')
  }

  const nextRaw: RawPromptItem[] = current.prompts.map((item, index) =>
    index === targetIndex ? validated.value : { tag: item.tag, content: item.content },
  )
  const state = await savePromptLibrary(paths, nextRaw)

  const matched = state.prompts.find(
    item => item.tag === validated.value.tag && item.content === validated.value.content,
  )
  const prompt = matched ?? assignPromptIds([validated.value])[0]!
  return { prompt, state }
}

/** 直接删除指定 id 的提示词并落盘（不做回收站，Git 兜底）。 */
export async function deletePrompt(
  paths: PromptWorkspacePaths,
  id: string,
): Promise<PromptLibraryState> {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('缺少提示词 id')
  }
  const current = await loadPromptLibrary(paths)
  const targetIndex = current.prompts.findIndex(item => item.id === id)
  if (targetIndex < 0) {
    throw new Error('未找到该提示词（可能已在外部编辑，请刷新后重试）')
  }
  const nextRaw: RawPromptItem[] = current.prompts
    .filter((_, index) => index !== targetIndex)
    .map(item => ({ tag: item.tag, content: item.content }))
  return savePromptLibrary(paths, nextRaw)
}
