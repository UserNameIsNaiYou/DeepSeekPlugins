/**
 * DSH 宿主最小类型契约（仅覆盖本插件用到的 `webServer` 子 fiber 与 logger）。
 * 纯 `import type`（tsc 擦除），运行时零依赖。
 * @module
 */
/** webServer 资源路由（Fetch API 语义）。 */
export interface WebResourceRoute {
    readonly kind: 'exact' | 'prefix';
    readonly path: string;
    readonly resource: (request: Request) => Promise<Response>;
}
/** webServer 服务契约（仅用到的部分）。 */
export interface WebServerService {
    register(route: WebResourceRoute): () => void;
    getOrigin(): string;
}
/** 插件 apply(ctx, config) 收到的宿主上下文最小表面。 */
export interface DshContext {
    inject(deps: readonly string[], callback: (ctx: DshContext) => void | (() => void)): unknown;
    get<T = unknown>(name: string): T | undefined;
    readonly logger: {
        warn(message: string, ...args: unknown[]): void;
        info(message: string, ...args: unknown[]): void;
    };
}
