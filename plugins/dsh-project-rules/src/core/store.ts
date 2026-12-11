/**
 * 规则的 Markdown 存取：解析/序列化、CRUD、追加式合并、.trash 软删与恢复、tag 改名。
 *
 * 文件格式（一条规则一个 `<id>.md`，frontmatter 自描述，store 以 frontmatter 为准）：
 *
 * ```markdown
 * ---
 * id: r-a3f2b1c9
 * tag: 接口.错误处理
 * title: 接口错误统一走 errorHandler
 * createdAt: 2026-12-10T12:00:00.000Z
 * updatedAt: 2026-12-10T12:00:00.000Z
 * ---
 *
 * ## 适用场景
 * 调后端接口报错时。
 *
 * ## 正例
 * - 统一走 errorHandler 后 toast
 *
 * ## 反例
 * - 裸 try/catch 吞掉错误
 *
 * ## 检查清单
 * - 禁止裸 try/catch
 * - 统一 toast 提示
 * ```
 *
 * 追加式合并铁律：**老内容一字不动，新内容只加在各字段尾部**。
 * @module
 */

import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import { isValidRuleId, newRuleId, type Rule, type RuleAdditions, type RuleInput, type TrashedRule } from './types.js'
import { ruleFilePath } from './paths.js'

/** 解析结果：一条规则，或带错误说明的失败。 */
export type ParseResult = { rule: Rule } | { errors: string[] }

const SECTION_SCENARIO = '## 适用场景'
const SECTION_POSITIVE = '## 正例'
const SECTION_NEGATIVE = '## 反例'
const SECTION_CHECKLIST = '## 检查清单'

/**
 * 序列化一条规则为 Markdown 文本（LF 行尾）。
 * @param rule - 规则。
 * @param extra - 额外 frontmatter 字段（如 .trash 的 `deletedAt`）。
 */
export function serializeRule(rule: Rule, extra: Readonly<Record<string, string>> = {}): string {
  const frontmatter: string[] = [
    `id: ${rule.id}`,
    `tag: ${rule.tag}`,
    `title: ${escapeFrontmatterValue(rule.title)}`,
    `createdAt: ${rule.createdAt}`,
    `updatedAt: ${rule.updatedAt}`,
    ...Object.entries(extra).map(([key, value]) => `${key}: ${escapeFrontmatterValue(value)}`),
  ]
  const sections: string[] = []
  sections.push(SECTION_SCENARIO)
  sections.push(rule.scenario.length > 0 ? rule.scenario : '（暂无）')
  sections.push('')
  sections.push(SECTION_POSITIVE)
  sections.push(...(rule.positive.length > 0 ? rule.positive.map(item => `- ${item}`) : ['（暂无）']))
  sections.push('')
  sections.push(SECTION_NEGATIVE)
  sections.push(...(rule.negative.length > 0 ? rule.negative.map(item => `- ${item}`) : ['（暂无）']))
  sections.push('')
  sections.push(SECTION_CHECKLIST)
  sections.push(...(rule.checklist.length > 0 ? rule.checklist.map(item => `- ${item}`) : ['（暂无）']))
  return `---\n${frontmatter.join('\n')}\n---\n\n${sections.join('\n')}\n`
}

/** frontmatter 值是单行文本；此处只做防御（换行不该出现，已在上游校验）。 */
function escapeFrontmatterValue(value: string): string {
  return value.replaceAll('\r', ' ').replaceAll('\n', ' ')
}

/**
 * 解析规则文件文本。
 * @param text - 文件内容。
 * @param fileName - 诊断用文件名。
 */
export function parseRuleFile(text: string, fileName: string): ParseResult {
  const errors: string[] = []
  const normalized = stripBom(text).replaceAll('\r\n', '\n')
  if (!normalized.startsWith('---\n')) {
    return { errors: [`${fileName}: 缺少 frontmatter（应以 --- 开头）`] }
  }
  const frontmatterEnd = normalized.indexOf('\n---\n', 4)
  if (frontmatterEnd < 0) {
    return { errors: [`${fileName}: frontmatter 未闭合（缺第二个 ---）`] }
  }
  const frontmatterText = normalized.slice(4, frontmatterEnd)
  const body = normalized.slice(frontmatterEnd + '\n---\n'.length)
  const fields = new Map<string, string>()
  for (const line of frontmatterText.split('\n')) {
    if (line.trim().length === 0) continue
    const colon = line.indexOf(':')
    if (colon < 0) {
      errors.push(`${fileName}: frontmatter 行无冒号：${line.slice(0, 60)}`)
      continue
    }
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim()
    fields.set(key, value)
  }
  const id = fields.get('id') ?? ''
  const tag = fields.get('tag') ?? ''
  const title = fields.get('title') ?? ''
  const createdAt = fields.get('createdAt') ?? ''
  const updatedAt = fields.get('updatedAt') ?? ''
  if (!isValidRuleId(id)) errors.push(`${fileName}: frontmatter id 非法：${id || '(缺失)'}`)
  if (tag.length === 0) errors.push(`${fileName}: frontmatter tag 缺失`)
  if (title.length === 0) errors.push(`${fileName}: frontmatter title 缺失`)
  if (!ISO_RE.test(createdAt) || !ISO_RE.test(updatedAt)) {
    errors.push(`${fileName}: frontmatter createdAt/updatedAt 非法`)
  }
  if (errors.length > 0) return { errors }

  const { scenario, positive, negative, checklist } = parseBody(body)
  return {
    rule: { id, tag, title, scenario, positive, negative, checklist, createdAt, updatedAt },
  }
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

/** 去除 UTF-8 BOM。 */
function stripBom(text: string): string {
  return text.startsWith('\ufeff') ? text.slice(1) : text
}

interface BodySections {
  scenario: string
  positive: string[]
  negative: string[]
  checklist: string[]
}

/** 解析正文四个小节；未知小节忽略，缺失小节置空。 */
function parseBody(body: string): BodySections {
  const sections: Record<string, string[]> = {
    [SECTION_SCENARIO]: [],
    [SECTION_POSITIVE]: [],
    [SECTION_NEGATIVE]: [],
    [SECTION_CHECKLIST]: [],
  }
  let current: string[] | undefined
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trimEnd()
    if (Object.hasOwn(sections, line)) {
      current = sections[line]
      continue
    }
    if (current === undefined) continue
    if (line.trim().length === 0) {
      if (current.length > 0 && current[current.length - 1] !== '') current.push('')
      continue
    }
    if (line.trimStart().startsWith('- ')) current.push(line.trimStart().slice(2).trim())
    else current.push(line)
  }
  const trimTrailing = (lines: string[]): string[] => {
    while (lines.length > 0 && lines.at(-1) === '') lines.pop()
    return lines
  }
  const scenarioLines = trimTrailing([...sections[SECTION_SCENARIO] ?? []]).filter(l => l !== '（暂无）')
  const stripPlaceholder = (lines: string[]): string[] =>
    lines.filter(l => l !== '（暂无）')
  return {
    scenario: scenarioLines.join('\n'),
    positive: stripPlaceholder(trimTrailing([...sections[SECTION_POSITIVE] ?? []])),
    negative: stripPlaceholder(trimTrailing([...sections[SECTION_NEGATIVE] ?? []])),
    checklist: stripPlaceholder(trimTrailing([...sections[SECTION_CHECKLIST] ?? []])),
  }
}

/** 递归遍历目录下的全部规则文件（隐藏目录/文件跳过）。 */
async function walkRuleFiles(dir: string, baseDir: string, found: { path: string; relativePath: string }[]): Promise<void> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walkRuleFiles(fullPath, baseDir, found)
      continue
    }
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    found.push({ path: fullPath, relativePath: relative(baseDir, fullPath) })
  }
}

/** 列出结果的形状：合法规则 + 解析失败的文件说明。 */
export interface ListResult {
  readonly rules: readonly Rule[]
  readonly errors: readonly string[]
}

/**
 * 列出 store 目录下全部规则（frontmatter 为准；目录层级仅供浏览）。
 */
export async function listRules(storeDir: string): Promise<ListResult> {
  const found: { path: string; relativePath: string }[] = []
  await walkRuleFiles(storeDir, storeDir, found)
  const rules: Rule[] = []
  const errors: string[] = []
  for (const file of found) {
    const text = await readFile(file.path, 'utf8')
    const parsed = parseRuleFile(text, file.relativePath)
    if ('rule' in parsed) rules.push(parsed.rule)
    else errors.push(...parsed.errors)
  }
  rules.sort(compareRules)
  return { rules, errors }
}

/** 稳定排序：先 tag（码点序），再 createdAt，最后 id。 */
export function compareRules(a: Rule, b: Rule): number {
  if (a.tag !== b.tag) return a.tag < b.tag ? -1 : 1
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * 按 id 加载一条规则（直接按文件名查找，找不到再全量扫）。
 */
export async function loadRuleById(storeDir: string, id: string): Promise<Rule | undefined> {
  if (!isValidRuleId(id)) return undefined
  const direct = await loadRuleAt(join(storeDir, `${id}.md`))
  if (direct !== undefined) return direct
  const { rules } = await listRules(storeDir)
  return rules.find(rule => rule.id === id)
}

async function loadRuleAt(path: string): Promise<Rule | undefined> {
  if (!existsSync(path)) return undefined
  const text = await readFile(path, 'utf8')
  const parsed = parseRuleFile(text, path)
  return 'rule' in parsed ? parsed.rule : undefined
}

/**
 * 按 id 找到规则及其**实际文件位置**（frontmatter tag 可能与实际目录不一致时以此为准）。
 */
export async function findRuleFile(
  storeDir: string,
  id: string,
): Promise<{ rule: Rule; path: string } | undefined> {
  if (!isValidRuleId(id)) return undefined
  const found: { path: string; relativePath: string }[] = []
  await walkRuleFiles(storeDir, storeDir, found)
  for (const file of found) {
    if (file.relativePath.replaceAll('\\', '/').endsWith(`/${id}.md`) || file.relativePath === `${id}.md`) {
      const text = await readFile(file.path, 'utf8')
      const parsed = parseRuleFile(text, file.relativePath)
      if ('rule' in parsed && parsed.rule.id === id) return { rule: parsed.rule, path: file.path }
    }
  }
  return undefined
}

/** 原子写：先写同目录临时文件，再删目标、改名。 */
async function atomicWrite(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = join(dirname(path), `.${Math.random().toString(36).slice(2)}-${randomBytes(2).toString('hex')}.tmp`)
  await writeFile(tmp, content, 'utf8')
  try {
    await rm(path, { force: true })
    await rename(tmp, path)
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined)
    throw error
  }
}

/**
 * 由输入构造一条新规则（不落盘；id 已生成）。
 */
export function buildRule(input: RuleInput, now: Date): Rule {
  const iso = now.toISOString()
  const clean = (items: readonly string[] | undefined): string[] =>
    (items ?? []).map(item => item.trim()).filter(item => item.length > 0)
  return {
    id: newRuleId(),
    tag: input.tag,
    title: input.title.trim(),
    scenario: (input.scenario ?? '').trim(),
    positive: clean(input.positive),
    negative: clean(input.negative),
    checklist: clean(input.checklist),
    createdAt: iso,
    updatedAt: iso,
  }
}

/**
 * 落盘一条规则（新建或整体替换更新）。
 * @param storeDir - 存储根。
 * @param rule - 完整规则（id 决定文件名，tag 决定目录）。
 * @returns 落盘后的路径。
 */
export async function saveRule(storeDir: string, rule: Rule): Promise<string> {
  const path = ruleFilePath(storeDir, rule.tag, rule.id)
  await atomicWrite(path, serializeRule(rule))
  return path
}

/**
 * 追加式合并：**老内容一字不动**，additions 各字段追加到对应字段尾部；
 * id / tag / 标题 / createdAt 不变，仅 updatedAt 前移。
 * @returns 合并后的规则；id 不存在返回 undefined。
 */
export async function appendMerge(
  storeDir: string,
  id: string,
  additions: RuleAdditions,
  now: Date,
): Promise<Rule | undefined> {
  const existing = await loadRuleById(storeDir, id)
  if (existing === undefined) return undefined
  const merged: Rule = {
    ...existing,
    scenario: existing.scenario.length > 0 && (additions.scenario ?? '').trim().length > 0
      ? `${existing.scenario}\n${additions.scenario!.trim()}`
      : existing.scenario.length > 0 ? existing.scenario : (additions.scenario ?? '').trim(),
    positive: [...existing.positive, ...(additions.positive ?? []).map(s => s.trim()).filter(s => s.length > 0)],
    negative: [...existing.negative, ...(additions.negative ?? []).map(s => s.trim()).filter(s => s.length > 0)],
    checklist: [...existing.checklist, ...(additions.checklist ?? []).map(s => s.trim()).filter(s => s.length > 0)],
    updatedAt: now.toISOString(),
  }
  await saveRule(storeDir, merged)
  return merged
}

/**
 * 软删：把规则文件移入 .trash 并保留原相对路径（冲突加序号），
 * frontmatter 附加 deletedAt。
 * @param paths - 工作区路径集合。
 * @param id - 规则 id。
 * @param now - 删除时刻。
 * @returns .trash 内的相对路径；id 不存在返回 undefined。
 */
export async function softDelete(
  paths: { storeDir: string; trashDir: string },
  id: string,
  now: Date,
): Promise<string | undefined> {
  const found = await findRuleFile(paths.storeDir, id)
  if (found === undefined) return undefined
  const { rule, path: source } = found
  if (!existsSync(source)) return undefined
  const target = await uniqueTrashPath(paths.trashDir, relative(paths.storeDir, source))
  await mkdir(dirname(target), { recursive: true })
  const trashed = serializeRule(rule, { deletedAt: now.toISOString() })
  await writeFile(target, trashed, 'utf8')
  await rm(source)
  await pruneEmptyDirs(dirname(source), paths.storeDir)
  return relative(paths.trashDir, target)
}

/**
 * 硬删：直接从规则目录删除文件并清理空目录，不进 .trash、不可恢复。
 * @param paths - 工作区路径集合（只用 storeDir）。
 * @param id - 规则 id。
 * @returns 被删规则的 tag；id 不存在返回 undefined。
 */
export async function deleteRulePermanently(
  paths: { storeDir: string },
  id: string,
): Promise<string | undefined> {
  const found = await findRuleFile(paths.storeDir, id)
  if (found === undefined) return undefined
  const { rule, path: source } = found
  if (!existsSync(source)) return undefined
  await rm(source)
  await pruneEmptyDirs(dirname(source), paths.storeDir)
  return rule.tag
}

/** 目标已存在时追加 `-2`、`-3` 序号（同名 id 不该发生，防御性处理）。 */
async function uniqueTrashPath(trashDir: string, relativePath: string): Promise<string> {
  let candidate = join(trashDir, relativePath)
  if (!existsSync(candidate)) return candidate
  const ext = '.md'
  const stem = relativePath.slice(0, relativePath.length - ext.length)
  for (let index = 2; index < 100; index += 1) {
    candidate = join(trashDir, `${stem}-${index}${ext}`)
    if (!existsSync(candidate)) return candidate
  }
  throw new Error(`.trash 中 ${relativePath} 冲突过多`)
}

/** 从 tag 目录向上清理空目录（不越过 storeDir）。 */
async function pruneEmptyDirs(dir: string, stopAt: string): Promise<void> {
  let current = dir
  while (current.startsWith(stopAt) && current !== stopAt) {
    try {
      const entries = await readdir(current)
      if (entries.length > 0) return
      // Windows 下 rm 目录必须带 recursive（空目录也抛 EISDIR）
      await rm(current, { recursive: true, maxRetries: 3, retryDelay: 50 })
    } catch {
      return
    }
    current = dirname(current)
  }
}

/**
 * 列出 .trash 内容（按删除时间倒序展示用）。
 */
export async function listTrash(trashDir: string): Promise<readonly TrashedRule[]> {
  const found: { path: string; relativePath: string }[] = []
  await walkRuleFiles(trashDir, trashDir, found)
  const trashed: TrashedRule[] = []
  for (const file of found) {
    const text = await readFile(file.path, 'utf8')
    const parsed = parseRuleFile(text, file.relativePath)
    if (!('rule' in parsed)) continue
    const deletedAt = deletedAtOf(text)
    trashed.push({ rule: parsed.rule, relativePath: file.relativePath, deletedAt })
  }
  trashed.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : 0))
  return trashed
}

function deletedAtOf(text: string): string {
  const match = /^deletedAt: (.+)$/m.exec(stripBom(text))
  return match?.[1]?.trim() ?? ''
}

/**
 * 从 .trash 恢复一条规则：按 frontmatter 的 tag 放回原位，去掉 deletedAt。
 * @returns 恢复结果；`missing` = .trash 中无此 id；`conflict` = 原位已有同名文件。
 */
export async function restoreRule(
  paths: { storeDir: string; trashDir: string },
  id: string,
  now: Date,
): Promise<{ status: 'restored'; rule: Rule } | { status: 'missing' } | { status: 'conflict' }> {
  const trashed = await listTrash(paths.trashDir)
  const entry = trashed.find(item => item.rule.id === id)
  if (entry === undefined) return { status: 'missing' }
  const target = ruleFilePath(paths.storeDir, entry.rule.tag, entry.rule.id)
  if (existsSync(target)) return { status: 'conflict' }
  const restored: Rule = { ...entry.rule, updatedAt: now.toISOString() }
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, serializeRule(restored), 'utf8')
  await rm(join(paths.trashDir, entry.relativePath))
  await pruneEmptyDirs(dirname(join(paths.trashDir, entry.relativePath)), paths.trashDir)
  return { status: 'restored', rule: restored }
}

/**
 * 改 tag（移动文件；统计跟 id 走不受影响）。title 等其余字段不变。
 * @returns 改后的规则；id 不存在返回 undefined。
 */
export async function renameTag(
  storeDir: string,
  id: string,
  newTag: string,
  now: Date,
): Promise<Rule | undefined> {
  const found = await findRuleFile(storeDir, id)
  if (found === undefined) return undefined
  const { rule, path: source } = found
  if (rule.tag === newTag) return rule
  const target = ruleFilePath(storeDir, newTag, rule.id)
  if (existsSync(target)) throw new Error(`目标位置已存在同名文件：${target}`)
  const renamed: Rule = { ...rule, tag: newTag, updatedAt: now.toISOString() }
  await mkdir(dirname(target), { recursive: true })
  await atomicWrite(target, serializeRule(renamed))
  await rm(source)
  await pruneEmptyDirs(dirname(source), storeDir)
  return renamed
}

/** 计算规则在 store 内的相对路径（诊断/展示用）。 */
export function relativeRulePath(storeDir: string, rule: Rule): string {
  return relative(storeDir, ruleFilePath(storeDir, rule.tag, rule.id))
}
