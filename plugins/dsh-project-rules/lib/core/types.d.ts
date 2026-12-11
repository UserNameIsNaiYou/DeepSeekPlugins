/**
 * 规则库纯内核的类型与校验（零依赖，仅 node: 内置）。
 *
 * 规则六字段：标题 / tag（点号分层）/ 适用场景 / 反例 / 正例 / 检查清单。
 * @module
 */
/** 一条已落盘的项目规范规则。 */
export interface Rule {
    /** 稳定 id，形如 `r-a3f2b1c9`（文件名 = `<id>.md`，永不改名）。 */
    readonly id: string;
    /** 点号分层的 tag（已规范化：ASCII 小写、段无非法字符）。 */
    readonly tag: string;
    /** 标题（单行，同时是 tag 树上的一句话说明）。 */
    readonly title: string;
    /** 适用场景（可为空串）。 */
    readonly scenario: string;
    /** 正例条目。 */
    readonly positive: readonly string[];
    /** 反例条目。 */
    readonly negative: readonly string[];
    /** 检查清单条目（纯文本，不含勾选标记）。 */
    readonly checklist: readonly string[];
    /** 创建时间（ISO 8601）。 */
    readonly createdAt: string;
    /** 最后修改时间（ISO 8601）。 */
    readonly updatedAt: string;
}
/** .trash 中的软删规则：带上删除元数据。 */
export interface TrashedRule {
    readonly rule: Rule;
    /** .trash 内的相对路径（含文件名）。 */
    readonly relativePath: string;
    /** 删除时间（ISO 8601，存于 frontmatter `deletedAt`）。 */
    readonly deletedAt: string;
}
/** 新建/追加的字段输入（工具与管理台的公共入口）。 */
export interface RuleInput {
    readonly tag: string;
    readonly title: string;
    readonly scenario?: string;
    readonly positive?: readonly string[];
    readonly negative?: readonly string[];
    readonly checklist?: readonly string[];
}
/** 追加式合并的增量内容：只会被追加到对应字段尾部，老内容一字不动。 */
export interface RuleAdditions {
    readonly scenario?: string;
    readonly positive?: readonly string[];
    readonly negative?: readonly string[];
    readonly checklist?: readonly string[];
}
/** 命中统计（按规则 id）。 */
export interface HitStats {
    /** 累计命中次数。 */
    readonly count: number;
    /** 最近一次命中（epoch 毫秒）。 */
    readonly lastAt: number;
}
/**
 * 校验并规范化 tag。
 * @param tag - 原始输入。
 * @returns 错误列表；空数组表示合法。注意：合法时调用方应使用
 *   `normalizeTagResult` 得到的规范化形式落盘。
 */
export declare function validateTag(tag: string): string[];
/**
 * 规范化 tag：ASCII 字母转小写（Windows 路径大小写不敏感，统一小写防碰撞），
 * 去除每段首尾空格。调用前 tag 必须已通过 {@link validateTag}。
 */
export declare function normalizeTag(tag: string): string;
/**
 * 校验新建规则的输入。
 * @returns 错误列表；空数组表示合法。
 */
export declare function validateRuleInput(input: RuleInput): string[];
/**
 * 校验追加式合并的增量内容（字段可选，但给了就要合法）。
 * @returns 错误列表；空数组表示合法。
 */
export declare function validateRuleAdditions(additions: RuleAdditions): string[];
/** 生成新的规则 id：`r-` + 8 位小写十六进制。 */
export declare function newRuleId(): string;
/** 校验 id 形状（`r-` + 8 位十六进制）。 */
export declare function isValidRuleId(id: string): boolean;
/** 去除条目首尾空白后的规范形式（序列化前统一）。 */
export declare function cleanItem(item: string): string;
