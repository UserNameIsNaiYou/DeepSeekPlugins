/**
 * 工作区 `Prompts/prompts.md` 读写操作。
 * 只读时不自动建目录，首次写入时才创建 `Prompts/`。
 * @module
 */
import type { PromptWorkspacePaths } from './paths.js';
import { type PromptInput, type PromptItem, type RawPromptItem } from './types.js';
export interface PromptLibraryState {
    readonly exists: boolean;
    readonly prompts: readonly PromptItem[];
    readonly tags: readonly string[];
}
/** 读取当前工作区的提示词库（文件不存在时返回空列表，不创建目录）。 */
export declare function loadPromptLibrary(paths: PromptWorkspacePaths): Promise<PromptLibraryState>;
/** 原子写回 `Prompts/prompts.md`（UTF-8 无 BOM、LF 换行）。 */
export declare function savePromptLibrary(paths: PromptWorkspacePaths, items: readonly RawPromptItem[]): Promise<PromptLibraryState>;
/** 新增一条提示词并落盘。 */
export declare function addPrompt(paths: PromptWorkspacePaths, input: PromptInput): Promise<{
    readonly prompt: PromptItem;
    readonly state: PromptLibraryState;
}>;
/** 更新指定 id 的提示词并落盘。 */
export declare function updatePrompt(paths: PromptWorkspacePaths, id: string, input: PromptInput): Promise<{
    readonly prompt: PromptItem;
    readonly state: PromptLibraryState;
}>;
/** 直接删除指定 id 的提示词并落盘（不做回收站，Git 兜底）。 */
export declare function deletePrompt(paths: PromptWorkspacePaths, id: string): Promise<PromptLibraryState>;
