/**
 * 规则库的落盘路径派生与越界判定（零依赖）。
 *
 * 布局（tag 点号树即文件夹目录层级，支持中文）：
 *
 * ```text
 * <工作区 cwd>\Rules\
 *   ├── rules\               ← tag 树；一条规则一个 <id>.md
 *   ├── .trash\              ← 软删（保留原相对路径）
 *   ├── telemetry\hits.jsonl ← 命中记录（仅 query_rules 计数）
 *   └── workspace.json       ← { cwd, createdAt }（本工作区首次创建时间）
 * ```
 *
 * 规则随工作区走：打开哪个工程就读写它根目录下 `Rules/`，切工程自动切库。
 * workspaceKey（cwd 的 sha1 前 12 位）保留作展示标识，但不再参与目录名。
 * @module
 */

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'

/** 工作区内规则库根目录名（固定）。 */
export const RULES_DIR_NAME = 'Rules'

/** 一个工作区的完整路径集合。 */
export interface WorkspacePaths {
  /** 兼容字段：仍指向工作区内规则库根（不再是 DSH_HOME 下的总根）。 */
  readonly projectRulesRoot: string
  /** 工作区标识（cwd 的 sha1 前 12 位十六进制），仅作展示。 */
  readonly workspaceKey: string
  /** 工作区目录：`<cwd>\Rules`。 */
  readonly workspaceDir: string
  /** 规则存储根（tag 树）：`...\rules`。 */
  readonly storeDir: string
  /** 软删目录：`...\.trash`。 */
  readonly trashDir: string
  /** 命中记录文件：`...\telemetry\hits.jsonl`。 */
  readonly telemetryFile: string
  /** 工作区元数据文件：`...\workspace.json`。 */
  readonly workspaceMetaFile: string
  /** 派生此工作区的会话 cwd（绝对路径，原样保留大小写）。 */
  readonly cwd: string
}

/** DSH 主目录：优先 `DSH_HOME` 环境变量，兜底 `~/.dsh`。 */
export function dshHome(): string {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
    return resolve(fromEnv.trim())
  }
  return join(homedir(), '.dsh')
}

/**
 * 把 cwd 规范化为哈希输入：解析 `.`/`..`、Windows 下统一小写与正斜杠。
 * 仅用于派生工作区标识；展示时保留原 cwd。
 */
export function normalizeCwdForHash(cwd: string): string {
  const resolved = resolve(cwd)
  return process.platform === 'win32'
    ? resolved.replaceAll('\\', '/').toLowerCase()
    : resolved
}

/** 工作区标识：规范化 cwd 的 sha1 前 12 位十六进制。 */
export function workspaceKeyOf(cwd: string): string {
  return createHash('sha1').update(normalizeCwdForHash(cwd), 'utf8').digest('hex').slice(0, 12)
}

/**
 * 派生工作区路径集合（纯计算，不建目录）。
 * @param cwd - 会话工作目录（绝对路径）；规则库 = `<cwd>\Rules`。
 * @param _homeOverride - 兼容旧签名；新布局不再依赖 DSH_HOME。
 */
export function resolveWorkspace(cwd: string, _homeOverride?: string): WorkspacePaths {
  const workspaceKey = workspaceKeyOf(cwd)
  const workspaceDir = join(resolve(cwd), RULES_DIR_NAME)
  return {
    projectRulesRoot: workspaceDir,
    workspaceKey,
    workspaceDir,
    storeDir: join(workspaceDir, 'rules'),
    trashDir: join(workspaceDir, '.trash'),
    telemetryFile: join(workspaceDir, 'telemetry', 'hits.jsonl'),
    workspaceMetaFile: join(workspaceDir, 'workspace.json'),
    cwd,
  }
}

/**
 * 兼容入口：由 cwd 派生（key 仅作展示标识，不再用于定位目录）。
 * @deprecated 新代码直接用 resolveWorkspace(cwd)。
 */
export function resolveWorkspaceByKey(_home: string, key: string, cwd = key): WorkspacePaths {
  return resolveWorkspace(cwd)
}

/** 确保工作区目录骨架存在（幂等），并落 workspace.json（仅首次写入）。 */
export async function ensureWorkspace(paths: WorkspacePaths): Promise<void> {
  await mkdir(paths.storeDir, { recursive: true })
  await mkdir(paths.trashDir, { recursive: true })
  await mkdir(join(paths.workspaceDir, 'telemetry'), { recursive: true })
  if (!existsSync(paths.workspaceMetaFile)) {
    const meta = { cwd: paths.cwd, createdAt: new Date().toISOString() }
    await writeFile(paths.workspaceMetaFile, `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
  }
}

/** tag → rules/ 内的文件夹路径。tag 必须已通过校验。 */
export function tagDirPath(storeDir: string, tag: string): string {
  return join(storeDir, ...tag.split('.'))
}

/** 规则文件完整路径（文件名 = `<id>.md`，标题改动永不挪文件）。 */
export function ruleFilePath(storeDir: string, tag: string, id: string): string {
  return join(tagDirPath(storeDir, tag), `${id}.md`)
}

/**
 * 同步字符串级越界判定（写守卫第一层用，不碰文件系统）。
 * 处理相对路径（按 cwd 解析）与 `..` 回溯；Windows 下大小写不敏感。
 * @param candidate - 待判定的路径字符串（可能相对）。
 * @param opts - `root` 越界根（默认 `<cwd>\Rules`），`cwd` 相对路径基准。
 * @returns 是否落在规则库范围内。
 */
export function isInsideRulesRoot(
  candidate: string,
  opts: { root?: string; cwd?: string } = {},
): boolean {
  const baseCwd = resolve(opts.cwd ?? process.cwd())
  const root = resolve(opts.root ?? join(baseCwd, RULES_DIR_NAME))
  if (typeof candidate !== 'string' || candidate.trim().length === 0) return false
  let absolute: string
  try {
    absolute = isAbsolute(candidate) ? resolve(candidate) : resolve(opts.cwd ?? process.cwd(), candidate)
  } catch {
    return false
  }
  const relative = relativeInside(root, absolute)
  return relative !== null
}

/** 计算子路径相对父路径的相对段；不在内部或相等边界语义见返回。 */
function relativeInside(parent: string, child: string): string | null {
  const p = normalizeForCompare(parent)
  const c = normalizeForCompare(child)
  if (p === c) return ''
  if (!c.startsWith(`${p}/`)) return null
  return c.slice(p.length + 1)
}

/** 比较用规范化：正斜杠 + Windows 小写。 */
function normalizeForCompare(path: string): string {
  const withSlashes = path.replaceAll('\\', '/')
  return process.platform === 'win32' ? withSlashes.toLowerCase() : withSlashes
}

/**
 * 列出 `Rules` 根下已存在的全部工作区（兼容保留；只读）。
 */
export async function listWorkspaceKeys(projectRulesRoot: string): Promise<string[]> {
  try {
    const entries = await readdir(projectRulesRoot, { withFileTypes: true })
    return entries.filter(e => e.isDirectory() && /^[0-9a-f]{12}$/.test(e.name)).map(e => e.name)
  } catch {
    return []
  }
}

/** 读 workspace.json（不存在返回 undefined）。 */
export async function readWorkspaceMeta(
  paths: WorkspacePaths,
): Promise<{ cwd: string; createdAt: string } | undefined> {
  return await readWorkspaceMetaFile(paths.workspaceMetaFile)
}

/** 读任意 workspace.json 路径（不存在/损坏返回 undefined）。 */
export async function readWorkspaceMetaFile(
  metaFile: string,
): Promise<{ cwd: string; createdAt: string } | undefined> {
  try {
    const text = await readFile(metaFile, 'utf8')
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null
      && typeof (parsed as { cwd?: unknown }).cwd === 'string') {
      const record = parsed as { cwd: string; createdAt?: unknown }
      return { cwd: record.cwd, createdAt: typeof record.createdAt === 'string' ? record.createdAt : '' }
    }
    return undefined
  } catch {
    return undefined
  }
}

/** 平台路径分隔符（测试用）。 */
export const pathSep: string = sep
