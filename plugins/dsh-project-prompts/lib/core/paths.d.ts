/**
 * 工作区提示词库路径派生：`<cwd>/Prompts/prompts.md`。
 * 随项目走，不引入盘符硬编码或全局配置。
 * @module
 */
/** 提示词库目录名（与 Rules/ 并列）。 */
export declare const PROMPTS_DIR_NAME = "Prompts";
/** 提示词库单文件名。 */
export declare const PROMPTS_FILE_NAME = "prompts.md";
export interface PromptWorkspacePaths {
    readonly cwd: string;
    readonly promptsDir: string;
    readonly promptsFile: string;
}
/** 由工作区目录派生提示词库路径。 */
export declare function resolvePromptWorkspace(cwd: string): PromptWorkspacePaths;
