/**
 * 工作区提示词库路径派生：`<cwd>/Prompts/prompts.md`。
 * 随项目走，不引入盘符硬编码或全局配置。
 * @module
 */

import { join, resolve } from 'node:path'

/** 提示词库目录名（与 Rules/ 并列）。 */
export const PROMPTS_DIR_NAME = 'Prompts'

/** 提示词库单文件名。 */
export const PROMPTS_FILE_NAME = 'prompts.md'

export interface PromptWorkspacePaths {
  readonly cwd: string
  readonly promptsDir: string
  readonly promptsFile: string
}

/** 由工作区目录派生提示词库路径。 */
export function resolvePromptWorkspace(cwd: string): PromptWorkspacePaths {
  const normalizedCwd = resolve(cwd)
  const promptsDir = join(normalizedCwd, PROMPTS_DIR_NAME)
  const promptsFile = join(promptsDir, PROMPTS_FILE_NAME)
  return {
    cwd: normalizedCwd,
    promptsDir,
    promptsFile,
  }
}
