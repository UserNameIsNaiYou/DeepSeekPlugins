/**
 * DSH 宿主表面的最小类型契约——**手抄自本机安装的 DSH 0.2.2-rc.5 源码**，
 * 仅覆盖本插件用到的部分。纯 `import type`（tsc 擦除），运行时零依赖、零解析。
 * 逐条来源与核实记录见 `docs/VERSION-NOTES.md`；DSH 升级时先重核再更新此文件。
 * @module
 */
/** 内容块（宽松形状；本插件只产/读 text 块）。 */
export interface ContentBlock {
    readonly type: string;
    readonly text?: string;
    readonly [key: string]: unknown;
}
/** user 消息的来源标记（MessageSourceMap 可合并扩展；未知 kind 运行时被容忍）。 */
export interface UserMessageSource {
    readonly kind: string;
    readonly form?: string;
    readonly [key: string]: unknown;
}
/** user 角色消息。 */
export interface UserMessage {
    readonly id: string;
    readonly role: 'user';
    readonly content: readonly ContentBlock[];
    readonly source: UserMessageSource;
}
/** assistant 角色消息（content 可能含 tool_call 块）。 */
export interface AssistantMessage {
    readonly role: 'assistant';
    readonly content: readonly ContentBlock[];
    readonly [key: string]: unknown;
}
/** tool 角色结果消息。 */
export interface ToolResultMessage {
    readonly role: 'tool';
    readonly toolCallId: string;
    readonly isError?: boolean;
    readonly content: readonly ContentBlock[];
    readonly [key: string]: unknown;
}
/** 会话（只读表面：本插件只读 surface + eventAt）。 */
export interface Session {
    readonly id: string;
    readonly surface: {
        readonly nodes: readonly number[];
    };
    eventAt(seq: number): SessionEvent | undefined;
}
/** 事件基座。 */
export interface SessionEventBase {
    readonly type: string;
    readonly seq: number;
    readonly time: number;
}
export interface UserMessageEvent extends SessionEventBase {
    readonly type: 'user/message';
    readonly data: UserMessage;
}
export interface AssistantMessageEvent extends SessionEventBase {
    readonly type: 'assistant/message';
    readonly data: {
        readonly turn: number;
        readonly step: number;
        readonly message: AssistantMessage;
        readonly usage?: unknown;
        readonly interrupted?: boolean;
    };
}
export interface ToolCallEvent extends SessionEventBase {
    readonly type: 'tool/call';
    readonly data: {
        readonly turn: number;
        readonly step: number;
        readonly callId: string;
        readonly name: string;
        readonly arguments: string;
    };
}
export interface ToolResultEvent extends SessionEventBase {
    readonly type: 'tool/result';
    readonly data: {
        readonly turn: number;
        readonly step: number;
        readonly message: ToolResultMessage;
        readonly error?: {
            readonly name: string;
            readonly code: string;
            readonly reason?: string;
        };
        readonly meta?: unknown;
    };
}
/** 其余事件（边界/头部等）：data 形状不保证。已知的有限集合便于 switch 窄化。 */
export type OtherSessionEventType = 'turn/start' | 'turn/end' | 'step/start' | 'step/end' | 'system/message' | 'developer/message' | 'usage/update' | 'interrupted';
export interface OtherSessionEvent extends SessionEventBase {
    readonly type: OtherSessionEventType;
    readonly data?: unknown;
}
export type SessionEvent = UserMessageEvent | AssistantMessageEvent | ToolCallEvent | ToolResultEvent | OtherSessionEvent;
/** 工具执行身份（守卫与工具体共用）。 */
export interface ToolExecution {
    readonly callId: string;
    readonly rootCallId: string;
    readonly name: string;
    /** 解析后的模型参数（JSON 值）。 */
    readonly arguments: unknown;
    readonly agent?: Agent;
    readonly toolSet?: unknown;
    readonly parent?: symbol;
    readonly signal: AbortSignal;
    readonly token: symbol;
}
/** execute 的运行上下文（ToolExecution + 两个上下文方法）。 */
export interface ToolRunContext extends ToolExecution {
    deferContext(context: UserMessage): void;
    concludeTurn(): void;
}
/** 工具结构化错误身份。 */
export interface ToolErrorInfo {
    readonly name: string;
    readonly code: string;
    readonly reason?: string;
}
/** 守卫拒绝：模型可见原因 + 可选结构化身份。 */
export interface ToolGuardDenial {
    readonly reason: string;
    readonly info?: ToolErrorInfo;
}
/** tools/pre-execute 的决策。 */
export type PreToolDecision = {
    readonly kind: 'allow';
} | {
    readonly kind: 'deny';
    readonly reason: string;
    readonly info?: ToolErrorInfo;
} | {
    readonly kind: 'cancel';
} | {
    readonly kind: 'ask';
    readonly reason?: string;
    readonly displayReason?: Record<string, string>;
};
/** agent/pre-step 的决策（展开后替换 messages）。 */
export interface PreStepDecision {
    readonly kind: string;
    readonly messages: UserMessage[];
    readonly [key: string]: unknown;
}
export interface PreStepPayload {
    readonly agent: Agent;
    readonly messages: readonly UserMessage[];
    readonly turn: number;
    readonly step: number;
    readonly signal: AbortSignal;
    readonly modelSelection: unknown;
}
/** 文件系统目标（opaque；用 contains 判包含）。 */
export interface FsTarget {
    readonly targetKey: string;
    readonly displayPath: string;
}
/** ctx.fs（可选服务；守卫第二层用）。 */
export interface FileSystem {
    resolve(path: string, opts?: {
        cwd?: string;
        signal?: AbortSignal;
    }): Promise<FsTarget>;
    contains(parent: FsTarget, child: FsTarget): boolean;
    processPath(target: FsTarget): string;
}
/** ctx.workingDirectory。 */
export interface WorkingDirectory {
    ensure(agent: Agent, signal?: AbortSignal): Promise<string>;
}
/** 工具定义（零依赖手写的运行时形状，见 VERSION-NOTES §2）。 */
export interface ToolDefinitionContract {
    readonly name: string;
    readonly description: string;
    /** raw JSON Schema（object 根，受限子集）。 */
    readonly parameters: Record<string, unknown>;
    readonly output: {
        readonly schema: Record<string, unknown>;
        render(args: unknown, value: unknown): ContentBlock[];
    };
    execute(args: unknown, exec: ToolRunContext): Promise<unknown>;
    readonly timeoutMs?: number;
    readonly deferLoading?: boolean;
}
/** ctx.tools。 */
export interface ToolsService {
    register(definition: ToolDefinitionContract, options?: {
        when?: (context: {
            agent: Agent;
            signal: AbortSignal;
        }) => boolean | Promise<boolean>;
    }): () => void;
    guard(guard: (execution: Readonly<ToolExecution>) => string | ToolGuardDenial | undefined): () => void;
}
export interface Agent {
    readonly session: Session;
    readonly ctx: DshContext;
    readonly [key: string]: unknown;
}
/** 结构化 index 注入行（取自 dsh-host-webserver/src/injections.ts 的最小形状）。 */
export type IndexInjection = {
    kind: 'global';
    name: string;
    value: unknown;
} | {
    kind: 'script';
    placement: 'head' | 'body';
    text: string;
} | {
    kind: 'script-src';
    placement: 'head' | 'body';
    src: string;
} | {
    kind: 'script-preload';
    src: string;
} | {
    kind: 'style';
    text: string;
} | {
    kind: 'html';
    placement: 'head' | 'body';
    html: string;
};
/**
 * 插件 apply(ctx, config) 收到的宿主上下文（最小表面）。
 * 真实 ctx 含更多成员；这里只声明本插件触碰的字段/事件。
 */
export interface DshContext {
    effect(setup: () => void | (() => void), label?: string): () => void;
    /**
     * 注入式子 fiber：deps 中的服务全部 ACTIVE 后才执行 callback；
     * 任一服务缺失则子 fiber 静默不激活（不会抛错、也不会空跑）。
     * 用于把可选服务的安装推迟到服务就绪，避开 apply 时的同步竞态。
     */
    inject(deps: readonly string[], callback: (ctx: DshContext) => void | (() => void)): unknown;
    /** 可选服务查询（不存在返回 undefined；agent-instructions 同款用法）。 */
    get<T = unknown>(name: string): T | undefined;
    on(event: 'agent/pre-step', listener: (payload: PreStepPayload, next: () => Promise<PreStepDecision>) => Promise<PreStepDecision>): () => void;
    on(event: 'tools/pre-execute', listener: (exec: ToolExecution, next: () => Promise<PreToolDecision>) => Promise<PreToolDecision>): () => void;
    on(event: 'agent/created', listener: (payload: {
        agent: Agent;
        source: unknown;
        signal?: AbortSignal;
    }) => void | Promise<void>): () => void;
    on(event: 'webserver/index-inject', listener: (table: IndexInjection[], peer: unknown) => void): () => void;
    readonly tools: ToolsService;
    readonly fs?: FileSystem;
    readonly workingDirectory: WorkingDirectory;
    readonly agents: {
        turnBoundaryOf(session: Session): {
            openTurnStartSeq: number | null;
            lastTurn: number;
        };
    };
    readonly logger: {
        warn(message: string, ...args: unknown[]): void;
        info(message: string, ...args: unknown[]): void;
    };
}
