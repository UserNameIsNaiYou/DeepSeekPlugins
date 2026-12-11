/**
 * dsh 适配层共享运行时助手（零依赖：等价手写宿主纯函数helper，
 * 运行时形状见 docs/VERSION-NOTES.md §2/§4）。
 * @module
 */
import { randomUUID } from 'node:crypto';
/** 本插件的用户消息 source kind（MessageSourceMap 合并扩展约定）。 */
export const RULES_SOURCE_KIND = 'project-rules';
/** 深冻结（等价宿主 deepFreeze：structuredClone + 递归 Object.freeze）。 */
export function deepFreeze(value) {
    const cloned = structuredClone(value);
    return freezeInPlace(cloned);
}
function freezeInPlace(value) {
    if (typeof value === 'object' && value !== null) {
        Object.freeze(value);
        for (const key of Object.keys(value)) {
            freezeInPlace(value[key]);
        }
    }
    return value;
}
/**
 * 构造一条不可变 user 消息（等价宿主 createUserMessage）。
 * @param text - 纯文本正文。
 * @param source - 来源标记（本插件用 kind 'project-rules'）。
 */
export function createUserTextMessage(text, source) {
    const content = [{ type: 'text', text }];
    return deepFreeze({
        id: randomUUID(),
        role: 'user',
        content,
        source,
    });
}
/**
 * 递归收集参数对象里的全部字符串（守卫扫描用，深度与数量有界）。
 * @param value - 任意 JSON 值。
 * @param limit - 最多收集条数（防御超大树）。
 */
export function collectStrings(value, limit = 200) {
    const found = [];
    const visit = (node, depth) => {
        if (found.length >= limit || depth > 6)
            return;
        if (typeof node === 'string') {
            if (node.length <= 4096)
                found.push(node);
            return;
        }
        if (Array.isArray(node)) {
            for (const item of node)
                visit(item, depth + 1);
            return;
        }
        if (typeof node === 'object' && node !== null) {
            for (const key of Object.keys(node)) {
                visit(node[key], depth + 1);
            }
        }
    };
    visit(value, 0);
    return found;
}
/** 常见路径参数键（只扫这些键，避免误伤"内容里恰好提到路径"的写入）。 */
const PATH_KEYS = new Set([
    'file_path', 'path', 'filePath', 'file', 'target', 'dest', 'destination', 'to',
]);
/**
 * 递归收集**路径键**下的字符串（write/edit 等改文件工具的守卫扫描用）。
 * 内容字符串（command/old_string/new_string/content 等）不参与，宁漏勿误伤。
 */
export function collectPathArgs(value, limit = 50) {
    const found = [];
    const visit = (node, depth) => {
        if (found.length >= limit || depth > 6)
            return;
        if (Array.isArray(node)) {
            for (const item of node)
                visit(item, depth + 1);
            return;
        }
        if (typeof node === 'object' && node !== null) {
            for (const key of Object.keys(node)) {
                if (PATH_KEYS.has(key)) {
                    const candidate = node[key];
                    if (typeof candidate === 'string' && candidate.length > 0 && candidate.length <= 2048) {
                        found.push(candidate);
                    }
                }
                else {
                    visit(node[key], depth + 1);
                }
            }
        }
    };
    visit(value, 0);
    return found;
}
/** 工具参数断言：取字符串字段（缺失/类型不符抛带路径的 Error）。 */
export function requireString(args, key) {
    const value = args[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(`参数 ${key} 必须是非空字符串`);
    }
    return value;
}
/** 工具参数断言：取可选字符串数组字段（缺失返回 undefined；空项抛错）。 */
export function optionalStringArray(args, key) {
    const value = args[key];
    if (value === undefined)
        return undefined;
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || item.trim().length === 0)) {
        throw new Error(`参数 ${key} 必须是非空字符串数组`);
    }
    return value;
}
/** 工具参数断言：取可选布尔字段。 */
export function optionalBoolean(args, key) {
    const value = args[key];
    if (value === undefined)
        return undefined;
    if (typeof value !== 'boolean')
        throw new Error(`参数 ${key} 必须是布尔值`);
    return value;
}
/** 工具参数断言：取可选字符串字段。 */
export function optionalString(args, key) {
    const value = args[key];
    if (value === undefined)
        return undefined;
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(`参数 ${key} 必须是非空字符串`);
    }
    return value;
}
