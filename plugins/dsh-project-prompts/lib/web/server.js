/**
 * 本地提示词库 HTTP 接口层：挂在 DSH 自有 webServer 的 `/project-prompts` 前缀下
 * （该服务仅监听 127.0.0.1），外加一次性随机 token 校验。
 *
 * 路由：
 * - `GET /project-prompts/open?probe=1` → 返回本次会话 token 并种 cookie
 * - `GET /project-prompts/api/state`    → 当前工作区提示词列表与 tag 列表
 * - `GET /project-prompts/api/add`      → 新增提示词（正文 + 可选 tag）
 * - `GET /project-prompts/api/update`   → 编辑提示词（按 id 定位）
 * - `GET /project-prompts/api/delete`   → 直接删除提示词（按 id 定位）
 *
 * 注意：DSH webServer 的资源路由只放行 GET/HEAD，写操作参数走 `?data=<urlencoded json>`；
 * POST 请求体保留兼容，便于单测直接调用。
 * @module
 */
import { randomBytes } from 'node:crypto';
import { resolvePromptWorkspace } from '../core/paths.js';
import { addPrompt, deletePrompt, loadPromptLibrary, updatePrompt, } from '../core/store.js';
const ROUTE_PREFIX = '/project-prompts';
const TOKEN_HEADER = 'x-project-prompts-token';
const TOKEN_COOKIE = 'pp_token';
const MAX_QUERY_DATA_LENGTH = 16_384;
const MAX_BODY_LENGTH = 1_048_576;
/** 同一 `prompts.md` 串行写锁，避免并发请求互相覆盖。 */
const writeQueues = new Map();
async function withFileLock(key, task) {
    const previous = writeQueues.get(key) ?? Promise.resolve();
    let release;
    const current = new Promise(resolve => { release = resolve; });
    const tail = previous.then(() => current);
    writeQueues.set(key, tail);
    await previous;
    try {
        return await task();
    }
    finally {
        release();
        if (writeQueues.get(key) === tail) {
            writeQueues.delete(key);
        }
    }
}
function jsonResponse(value, status = 200) {
    return new Response(JSON.stringify(value), {
        status,
        headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
        },
    });
}
function formatStatePayload(paths, state) {
    return {
        workspace: {
            cwd: paths.cwd,
            promptsFile: paths.promptsFile,
            exists: state.exists,
        },
        prompts: state.prompts,
        tags: state.tags,
    };
}
function resolveRequestWorkspace(cwd) {
    if (cwd !== null && cwd.trim().length > 0) {
        return resolvePromptWorkspace(cwd.trim());
    }
    return resolvePromptWorkspace(process.cwd());
}
async function readJsonBody(request) {
    const text = await request.text();
    if (text.length > MAX_BODY_LENGTH)
        throw new Error('请求体过大');
    if (text.trim().length === 0)
        return {};
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('请求体必须是 JSON 对象');
    }
    return parsed;
}
function readQueryData(url) {
    const raw = url.searchParams.get('data');
    if (raw === null || raw.trim().length === 0)
        return {};
    if (raw.length > MAX_QUERY_DATA_LENGTH) {
        throw new Error(`单条请求数据过长（上限 ${MAX_QUERY_DATA_LENGTH} 字符），长文本请直接编辑 Prompts/prompts.md`);
    }
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('请求数据必须是 JSON 对象');
    }
    return parsed;
}
async function handleApi(request, action, url) {
    const paths = resolveRequestWorkspace(url.searchParams.get('cwd'));
    if (action === 'state' && request.method === 'GET') {
        const state = await loadPromptLibrary(paths);
        return jsonResponse(formatStatePayload(paths, state));
    }
    const body = request.method === 'POST' ? await readJsonBody(request) : readQueryData(url);
    if (action === 'add') {
        const result = await withFileLock(paths.promptsFile, () => addPrompt(paths, {
            tag: typeof body.tag === 'string' ? body.tag : undefined,
            content: typeof body.content === 'string' ? body.content : '',
        }));
        return jsonResponse({
            ok: true,
            prompt: result.prompt,
            ...formatStatePayload(paths, result.state),
        });
    }
    if (action === 'update') {
        const id = typeof body.id === 'string' ? body.id : '';
        const result = await withFileLock(paths.promptsFile, () => updatePrompt(paths, id, {
            tag: typeof body.tag === 'string' ? body.tag : undefined,
            content: typeof body.content === 'string' ? body.content : '',
        }));
        return jsonResponse({
            ok: true,
            prompt: result.prompt,
            ...formatStatePayload(paths, result.state),
        });
    }
    if (action === 'delete') {
        const id = typeof body.id === 'string' ? body.id : '';
        const state = await withFileLock(paths.promptsFile, () => deletePrompt(paths, id));
        return jsonResponse({
            ok: true,
            ...formatStatePayload(paths, state),
        });
    }
    return jsonResponse({ error: `未知操作 ${action}` }, 404);
}
/** 安装提示词库 HTTP 服务。返回卸载函数（无 webServer 时返回空卸载）。 */
export function installPromptServer(ctx) {
    const webServer = ctx.get('webServer');
    if (webServer === undefined || typeof webServer.register !== 'function') {
        ctx.logger.info('project-prompts: 当前 profile 无 webServer，提示词库面板不可用');
        return () => undefined;
    }
    const token = randomBytes(16).toString('hex');
    const isAuthorized = (request, url) => {
        if (url.searchParams.get('token') === token)
            return true;
        if (request.headers.get(TOKEN_HEADER) === token)
            return true;
        const cookie = request.headers.get('cookie') ?? '';
        return cookie.split(';').some(part => part.trim() === `${TOKEN_COOKIE}=${token}`);
    };
    const dispose = webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        resource: async (request) => {
            const url = new URL(request.url);
            const { pathname } = url;
            if (pathname === `${ROUTE_PREFIX}/open`) {
                return new Response(JSON.stringify({ token }), {
                    status: 200,
                    headers: {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'no-store',
                        'set-cookie': `${TOKEN_COOKIE}=${token}; Path=${ROUTE_PREFIX}; HttpOnly; SameSite=Strict`,
                    },
                });
            }
            if (!pathname.startsWith(`${ROUTE_PREFIX}/api/`)) {
                return new Response('not found', { status: 404 });
            }
            if (!isAuthorized(request, url)) {
                return jsonResponse({ error: '未授权' }, 403);
            }
            try {
                return await handleApi(request, pathname.slice(`${ROUTE_PREFIX}/api/`.length), url);
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return jsonResponse({ error: message }, 400);
            }
        },
    });
    return () => { dispose(); };
}
