/**
 * dsh 适配层共享运行时助手（零依赖：等价手写宿主纯函数helper，
 * 运行时形状见 docs/VERSION-NOTES.md §2/§4）。
 * @module
 */
import type { UserMessage, UserMessageSource } from './dsh-contracts.js';
/** 本插件的用户消息 source kind（MessageSourceMap 合并扩展约定）。 */
export declare const RULES_SOURCE_KIND = "project-rules";
/** 深冻结（等价宿主 deepFreeze：structuredClone + 递归 Object.freeze）。 */
export declare function deepFreeze<T>(value: T): T;
/**
 * 构造一条不可变 user 消息（等价宿主 createUserMessage）。
 * @param text - 纯文本正文。
 * @param source - 来源标记（本插件用 kind 'project-rules'）。
 */
export declare function createUserTextMessage(text: string, source: UserMessageSource): UserMessage;
/**
 * 递归收集参数对象里的全部字符串（守卫扫描用，深度与数量有界）。
 * @param value - 任意 JSON 值。
 * @param limit - 最多收集条数（防御超大树）。
 */
export declare function collectStrings(value: unknown, limit?: number): readonly string[];
/**
 * 递归收集**路径键**下的字符串（write/edit 等改文件工具的守卫扫描用）。
 * 内容字符串（command/old_string/new_string/content 等）不参与，宁漏勿误伤。
 */
export declare function collectPathArgs(value: unknown, limit?: number): readonly string[];
/** 工具参数断言：取字符串字段（缺失/类型不符抛带路径的 Error）。 */
export declare function requireString(args: Record<string, unknown>, key: string): string;
/** 工具参数断言：取可选字符串数组字段（缺失返回 undefined；空项抛错）。 */
export declare function optionalStringArray(args: Record<string, unknown>, key: string): readonly string[] | undefined;
/** 工具参数断言：取可选布尔字段。 */
export declare function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined;
/** 工具参数断言：取可选字符串字段。 */
export declare function optionalString(args: Record<string, unknown>, key: string): string | undefined;
