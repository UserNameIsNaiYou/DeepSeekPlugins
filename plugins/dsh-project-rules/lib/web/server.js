/**
 * 本地管理台 HTTP 层：挂在 DSH 自有 webServer 上（该服务只监听 127.0.0.1），
 * 另加一次性随机 token 校验。若 profile 未挂载 webServer，则管理台静默缺席
 * （工具与快照注入不受影响）。
 *
 * 路由：
 * - `GET /project-rules/open`    → 302 到带 token 的管理台（设置页按钮入口）
 * - `GET /project-rules/console` → 管理台单页
 * - `GET /project-rules/api/state` → 规则 + 命中统计 + 回收站 + 当前工作区 + 顺序
 * - `GET /project-rules/api/*`   → 增/改/删/恢复/排序（写操作也走 GET，见下）
 *
 * 注意：webServer 的资源路由只接受 GET/HEAD，其它方法一律 405，请求体也不会被读。
 * 因此写操作的参数放在 `?data=<urlencoded json>` 里，而不是 POST body。
 * @module
 */
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureWorkspace, resolveWorkspace, } from '../core/paths.js';
import { appendMerge, buildRule, listRules, listTrash, loadRuleById, renameTag, restoreRule, saveRule, softDelete, } from '../core/store.js';
import { readHitSummary } from '../core/telemetry.js';
import { normalizeTag, validateRuleAdditions, validateRuleInput } from '../core/types.js';
import { renderConsoleHtml } from './console.js';
const ROUTE_PREFIX = '/project-rules';
/** 安装管理台。返回卸载函数（未挂载 webServer 时返回空卸载）。 */
export function installConsole(ctx) {
    const webServer = ctx.get('webServer');
    if (webServer === undefined || typeof webServer.register !== 'function') {
        ctx.logger.info('project-rules: 当前 profile 无 webServer，管理台不可用（工具与快照不受影响）');
        return () => undefined;
    }
    const token = randomBytes(16).toString('hex');
    const disposers = [];
    /** 校验 token：query、cookie 或 header 任一命中。 */
    const authorized = (request, url) => {
        const query = url.searchParams.get('token');
        if (query === token)
            return true;
        const header = request.headers.get('x-project-rules-token');
        if (header === token)
            return true;
        const cookie = request.headers.get('cookie') ?? '';
        return cookie.split(';').some(part => part.trim() === `pr_token=${token}`);
    };
    const json = (value, status = 200) => new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
    disposers.push(webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        resource: async (request) => {
            const url = new URL(request.url);
            const pathname = url.pathname;
            // 入口：设置页按钮指向这里，重定向并种下 token cookie
            if (pathname === `${ROUTE_PREFIX}/open`) {
                // probe=1：返回 token 供面板带 header 调用，并顺带种 cookie（供浏览器直接开管理台）
                if (url.searchParams.get('probe') === '1') {
                    return new Response(JSON.stringify({ token }), {
                        status: 200,
                        headers: {
                            'content-type': 'application/json; charset=utf-8',
                            'cache-control': 'no-store',
                            'set-cookie': `pr_token=${token}; Path=${ROUTE_PREFIX}; HttpOnly; SameSite=Strict`,
                        },
                    });
                }
                return new Response(null, {
                    status: 302,
                    headers: {
                        location: `${ROUTE_PREFIX}/console?token=${token}`,
                        'set-cookie': `pr_token=${token}; Path=${ROUTE_PREFIX}; HttpOnly; SameSite=Strict`,
                    },
                });
            }
            if (pathname === `${ROUTE_PREFIX}/console`) {
                if (!authorized(request, url))
                    return new Response('未授权：请从 DSH 设置页的入口打开管理台。', { status: 403 });
                return new Response(renderConsoleHtml(), {
                    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
                });
            }
            if (!pathname.startsWith(`${ROUTE_PREFIX}/api/`)) {
                return new Response('not found', { status: 404 });
            }
            if (!authorized(request, url))
                return json({ error: '未授权' }, 403);
            try {
                return await handleApi(ctx, request, pathname.slice(`${ROUTE_PREFIX}/api/`.length), url);
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                return json({ error: message }, 400);
            }
        },
    }));
    return () => { for (const dispose of disposers)
        dispose(); };
}
/** 处理一个 API 调用。 */
async function handleApi(ctx, request, action, url) {
    const json = (value, status = 200) => new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
    // 工作区：一律取 ?cwd=<当前会话工作目录>（侧栏标签页/manage 入口都会带）。
    // 规则随工程走，打开哪个工作区就读写它的 Rules/，不再有跨工作区列表。
    const cwdParam = url.searchParams.get('cwd');
    const paths = await resolveConsoleWorkspace(cwdParam);
    if (paths === undefined)
        return json({ error: '尚未取到工作区目录' }, 404);
    await ensureWorkspace(paths);
    if (action === 'state' && request.method === 'GET') {
        const [{ rules, errors }, trash, stats, order] = await Promise.all([
            listRules(paths.storeDir),
            listTrash(paths.trashDir),
            readHitSummary(paths.telemetryFile),
            readOrder(paths.workspaceDir),
        ]);
        return json({
            workspace: { key: paths.workspaceKey, cwd: paths.cwd },
            order,
            rules,
            parseErrors: errors,
            trash: trash.map(item => ({ id: item.rule.id, tag: item.rule.tag, title: item.rule.title, deletedAt: item.deletedAt, relativePath: item.relativePath })),
            stats: Object.fromEntries([...stats.entries()].map(([id, value]) => [id, value])),
        });
    }
    // 写操作参数：GET 走 ?data=<json>；POST 保留兼容（当前 webServer 不会送达）
    const body = request.method === 'POST' ? await readJson(request) : readQueryJson(url);
    if (action === 'order') {
        const order = sanitizeOrder(body.order);
        if (order === undefined)
            return json({ error: '顺序数据格式不对' }, 400);
        await writeFile(join(paths.workspaceDir, ORDER_FILE), `${JSON.stringify(order, null, 2)}\n`, 'utf8');
        return json({ ok: true, order });
    }
    if (action === 'rule') {
        const id = typeof body.id === 'string' ? body.id : undefined;
        if (id !== undefined && id.length > 0) {
            // 更新：显式给出字段则覆盖（管理台是人工编辑，允许改写）
            const existing = await loadRuleById(paths.storeDir, id);
            if (existing === undefined)
                return json({ error: `未找到规则 ${id}` }, 404);
            const nextTag = typeof body.tag === 'string' && body.tag.trim().length > 0 ? normalizeTag(body.tag) : existing.tag;
            const next = {
                ...existing,
                tag: nextTag,
                title: typeof body.title === 'string' && body.title.trim().length > 0 ? body.title.trim() : existing.title,
                scenario: typeof body.scenario === 'string' ? body.scenario : existing.scenario,
                positive: stringArray(body.positive) ?? existing.positive,
                negative: stringArray(body.negative) ?? existing.negative,
                checklist: stringArray(body.checklist) ?? existing.checklist,
                updatedAt: new Date().toISOString(),
            };
            const errors = validateRuleInput(next);
            if (errors.length > 0)
                return json({ error: errors.join('；') }, 400);
            if (next.tag !== existing.tag)
                await renameTag(paths.storeDir, id, next.tag, new Date());
            await saveRule(paths.storeDir, next);
            return json({ ok: true, rule: next });
        }
        const input = {
            tag: normalizeTag(String(body.tag ?? '')),
            title: String(body.title ?? '').trim(),
            scenario: typeof body.scenario === 'string' ? body.scenario : undefined,
            positive: stringArray(body.positive),
            negative: stringArray(body.negative),
            checklist: stringArray(body.checklist),
        };
        const errors = validateRuleInput(input);
        if (errors.length > 0)
            return json({ error: errors.join('；') }, 400);
        const rule = buildRule(input, new Date());
        await saveRule(paths.storeDir, rule);
        return json({ ok: true, rule });
    }
    if (action === 'merge') {
        const id = String(body.id ?? '');
        const additions = {
            scenario: typeof body.scenario === 'string' && body.scenario.trim().length > 0 ? body.scenario : undefined,
            positive: stringArray(body.positive),
            negative: stringArray(body.negative),
            checklist: stringArray(body.checklist),
        };
        const errors = validateRuleAdditions(additions);
        if (errors.length > 0)
            return json({ error: errors.join('；') }, 400);
        const merged = await appendMerge(paths.storeDir, id, additions, new Date());
        if (merged === undefined)
            return json({ error: `未找到规则 ${id}` }, 404);
        return json({ ok: true, rule: merged });
    }
    if (action === 'delete') {
        // 管理台按钮写的是「软删到回收站」：移入 .trash，可在回收站恢复。
        const id = String(body.id ?? '');
        const relativePath = await softDelete(paths, id, new Date());
        if (relativePath === undefined)
            return json({ error: `未找到规则 ${id}` }, 404);
        return json({ ok: true, relativePath });
    }
    if (action === 'restore') {
        const id = String(body.id ?? '');
        const result = await restoreRule(paths, id, new Date());
        if (result.status === 'missing')
            return json({ error: `回收站中未找到规则 ${id}` }, 404);
        if (result.status === 'conflict')
            return json({ error: `原位已存在同名规则，无法恢复 ${id}` }, 409);
        return json({ ok: true, rule: result.rule });
    }
    return json({ error: `未知操作 ${action}` }, 404);
}
/** 拖拽排序文件（与 rules/ 同级）。 */
const ORDER_FILE = 'order.json';
/** 归一化顺序表：只留「字符串 → 非空字符串数组」，过滤超限项。 */
function sanitizeOrder(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return undefined;
    const source = raw;
    const nodes = sanitizeOrderMap(source.nodes);
    const rules = sanitizeOrderMap(source.rules);
    if (nodes === undefined || rules === undefined)
        return undefined;
    return { version: 1, nodes, rules };
}
function sanitizeOrderMap(raw) {
    if (raw === undefined)
        return {};
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        return undefined;
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (key.length > 300 || !Array.isArray(value))
            return undefined;
        if (value.length > 500)
            return undefined;
        const list = value.filter((item) => typeof item === 'string' && item.length > 0 && item.length <= 200);
        out[key] = list;
    }
    return out;
}
/** 读顺序文件（不存在或损坏时给空表）。 */
async function readOrder(workspaceDir) {
    try {
        const text = await readFile(join(workspaceDir, ORDER_FILE), 'utf8');
        return sanitizeOrder(JSON.parse(text)) ?? { version: 1, nodes: {}, rules: {} };
    }
    catch {
        return { version: 1, nodes: {}, rules: {} };
    }
}
/** 读取 JSON 请求体（上限 1 MiB）。 */
async function readJson(request) {
    const text = await request.text();
    if (text.length > 1_048_576)
        throw new Error('请求体过大');
    if (text.trim().length === 0)
        return {};
    const parsed = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        throw new Error('请求体必须是 JSON 对象');
    return parsed;
}
/**
 * 从 `?data=<urlencoded json>` 读请求体。
 * webServer 的资源路由只放行 GET/HEAD，写操作只能走查询串。
 */
function readQueryJson(url) {
    const raw = url.searchParams.get('data');
    if (raw === null || raw.trim().length === 0)
        return {};
    if (raw.length > 8192)
        throw new Error('请求数据过大（上限 8 KB）');
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
        throw new Error('请求数据必须是 JSON 对象');
    return parsed;
}
/** 取字符串数组（非字符串项丢弃）。 */
function stringArray(value) {
    if (!Array.isArray(value))
        return undefined;
    return value.filter((item) => typeof item === 'string');
}
/**
 * 解析管理台要操作的工作区：规则随工程走，一律由会话 cwd 派生 `<cwd>\Rules`。
 * @param cwd - 当前会话工作目录；未给出时回退到进程 cwd。
 */
function resolveConsoleWorkspace(cwd) {
    if (cwd !== null && cwd.trim().length > 0)
        return resolveWorkspace(cwd.trim());
    return resolveWorkspace(process.cwd());
}
