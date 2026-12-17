/**
 * 纯本地 Markdown 提示词文件的解析与序列化。
 *
 * 格式约定：
 * - `## <tag>` 作为分类标题；
 * - 同分类下多条提示词用独立一行 `---` 分隔；
 * - 极少数正文自身含裸 `## ` 或 `---` 行时，自动用 `<!-- prompt:begin -->` / `<!-- prompt:end -->`
 *   包裹以保证无损往返；普通提示词保持 100% 纯净 Markdown，零多余标记。
 * @module
 */
import { DEFAULT_TAG, assignPromptIds, normalizeContent, normalizeTag, } from './types.js';
const BEGIN_MARKER = '<!-- prompt:begin -->';
const END_MARKER = '<!-- prompt:end -->';
const H2_RE = /^##\s+(.+?)\s*$/;
const SEP_RE = /^-{3,}\s*$/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})/;
/** 判断某行是否关闭当前代码围栏。 */
function isFenceClose(line, fence) {
    const char = fence[0];
    if (char === undefined)
        return false;
    const trimmed = line.trimEnd();
    if (trimmed.length < fence.length)
        return false;
    for (let index = 0; index < trimmed.length; index += 1) {
        if (trimmed[index] !== char)
            return false;
    }
    return true;
}
/** 解析 `Prompts/prompts.md` 全文为提示词条目数组。 */
export function parsePromptsMarkdown(markdown) {
    const lf = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = lf.split('\n');
    const rawItems = [];
    let currentTag = DEFAULT_TAG;
    let buffer = [];
    let inFence = null;
    let inExplicitBlock = false;
    const flush = () => {
        if (buffer.length === 0)
            return;
        const content = normalizeContent(buffer.join('\n'));
        buffer = [];
        if (content.length > 0) {
            rawItems.push({ tag: currentTag, content });
        }
    };
    for (const line of lines) {
        if (inExplicitBlock) {
            if (line.trim() === END_MARKER) {
                flush();
                inExplicitBlock = false;
            }
            else {
                buffer.push(line);
            }
            continue;
        }
        if (inFence !== null) {
            buffer.push(line);
            if (isFenceClose(line, inFence))
                inFence = null;
            continue;
        }
        const fenceMatch = FENCE_OPEN_RE.exec(line);
        if (fenceMatch?.[1] !== undefined) {
            inFence = fenceMatch[1];
            buffer.push(line);
            continue;
        }
        const trimmed = line.trim();
        if (trimmed === BEGIN_MARKER) {
            flush();
            inExplicitBlock = true;
            continue;
        }
        const h2Match = H2_RE.exec(line);
        if (h2Match?.[1] !== undefined) {
            flush();
            currentTag = normalizeTag(h2Match[1]);
            continue;
        }
        if (SEP_RE.test(line)) {
            flush();
            continue;
        }
        buffer.push(line);
    }
    flush();
    return assignPromptIds(rawItems);
}
/** 判断正文是否包含裸 `## ` / `---` / 边界注释（在代码围栏外），需要显式包裹。 */
function needsExplicitBlock(content) {
    const lines = content.split('\n');
    let inFence = null;
    for (const line of lines) {
        if (inFence !== null) {
            if (isFenceClose(line, inFence))
                inFence = null;
            continue;
        }
        const fenceMatch = FENCE_OPEN_RE.exec(line);
        if (fenceMatch?.[1] !== undefined) {
            inFence = fenceMatch[1];
            continue;
        }
        const trimmed = line.trim();
        if (H2_RE.test(line) || SEP_RE.test(line) || trimmed === BEGIN_MARKER || trimmed === END_MARKER) {
            return true;
        }
    }
    return false;
}
/** 把提示词列表序列化为纯净 UTF-8 LF Markdown，按 tag 首次出现顺序分组。 */
export function serializePromptsMarkdown(items) {
    if (items.length === 0)
        return '';
    const groups = new Map();
    for (const item of items) {
        const tag = normalizeTag(item.tag);
        const content = normalizeContent(item.content);
        if (content.length === 0)
            continue;
        let list = groups.get(tag);
        if (list === undefined) {
            list = [];
            groups.set(tag, list);
        }
        list.push(content);
    }
    if (groups.size === 0)
        return '';
    const sections = [];
    for (const [tag, contents] of groups) {
        const renderedItems = contents.map(content => needsExplicitBlock(content)
            ? `${BEGIN_MARKER}\n${content}\n${END_MARKER}`
            : content);
        sections.push(`## ${tag}\n\n${renderedItems.join('\n\n---\n\n')}`);
    }
    return `${sections.join('\n\n')}\n`;
}
