/**
 * 双层写守卫：拦截对规则库目录（`<DSH_HOME>\project-rules\`）的直接写入。
 *
 * - 第一层 `ctx.tools.guard()`：同步、与注册顺序无关、覆盖**每一次**工具派发。
 *   对 write/edit/apply_patch 做字符串级路径越界判定；对 shell 类工具
 *   （bash/pwsh/run_code）做"命令文本含规则库路径 + 写入指示词"启发式
 *   （宁漏勿误伤：读取类命令放行）。
 * - 第二层 `ctx.on('tools/pre-execute')`：可 async，对 write/edit/apply_patch
 *   用 `ctx.fs.resolve` + `ctx.fs.contains` 精确判定（防相对路径与别名）。
 *   不拥有决策时一律 `return await next()`。
 *
 * 插件自身经 node:fs 直写（store 内核）、管理台 HTTP 服务、以及一切不经
 * 工具派发的写均不经过本守卫（设计如此）。终端里直写是 OS 层行为，接受边界。
 * @module
 */
import { collectPathArgs, collectStrings } from './helpers.js';
import { isInsideRulesRoot } from '../core/paths.js';
/** 直接改文件的工具名（apply_patch 为跨 harness 防御性保留）。 */
const MUTATING_TOOLS = new Set(['write', 'edit', 'apply_patch']);
/** 承载命令/代码文本的工具名（启发式扫描）。 */
const SHELL_TOOLS = new Set(['bash', 'pwsh', 'sh', 'run_code']);
/** 写入指示词（命令文本同时含规则库路径才判写；读取类放行）。 */
const WRITE_INDICATORS = [
    '>', '>>', 'set-content', 'out-file', 'add-content', 'move-item', 'copy-item',
    'remove-item', 'new-item', 'mkdir', ' tee-', 'rm ', 'mv ', 'cp ', ' del ', 'rd ',
    'touch ', 'truncate', 'sed -i', 'im-', 'redirectstandardoutput',
];
/** 拒绝文案（给模型的指引）。 */
function denialReason(detail) {
    return `该操作目标位于项目规范规则库（插件管理目录）：${detail}。`
        + '规则的新增/修改/删除请走 project-rules 插件工具'
        + '（query_rules / extract_rules / add_rule / update_rule / remove_rule），'
        + '或由用户在本地管理台人工编辑。';
}
/** 安装双层写守卫。返回卸载函数（由调用方放进 ctx.effect）。 */
export function installWriteGuard(ctx, projectRulesRoot) {
    // 相对路径判定需要的会话 cwd 缓存（agent/created 与 pre-execute 处回填）
    const cwdOfAgent = new WeakMap();
    const disposers = [];
    disposers.push(ctx.on('agent/created', ({ agent }) => {
        void ctx.workingDirectory.ensure(agent)
            .then(cwd => { cwdOfAgent.set(agent, cwd); })
            .catch(() => undefined);
    }));
    // ── 第一层：同步守卫（顺序无关，任何后续监听都无法翻回允许） ──
    const rootLower = projectRulesRoot.toLowerCase();
    const rootForward = projectRulesRoot.replaceAll('\\', '/').toLowerCase();
    disposers.push(ctx.tools.guard((exec) => {
        if (MUTATING_TOOLS.has(exec.name)) {
            const cwd = exec.agent === undefined ? undefined : cwdOfAgent.get(exec.agent);
            for (const candidate of collectPathArgs(exec.arguments)) {
                if (isInsideRulesRoot(candidate, { root: projectRulesRoot, cwd })) {
                    return { reason: denialReason(`write/edit 目标 ${candidate}`) };
                }
            }
            return undefined;
        }
        if (SHELL_TOOLS.has(exec.name)) {
            for (const text of collectStrings(exec.arguments)) {
                // 命令/代码字符串里路径常被转义（如 JSON 中的双反斜杠），归一后再匹配。
                const lower = text.replaceAll('\\\\', '\\').toLowerCase();
                if (!lower.includes(rootLower) && !lower.includes(rootForward))
                    continue;
                if (WRITE_INDICATORS.some(indicator => lower.includes(indicator))) {
                    return { reason: denialReason('命令试图写入规则库路径') };
                }
            }
            return undefined;
        }
        return undefined;
    }));
    // ── 第二层：精确路径判定（可 async；fs 缺失则静默跳过） ──
    let rootTarget;
    let rootTargetResolved = false;
    disposers.push(ctx.on('tools/pre-execute', async (exec, next) => {
        const fs = ctx.get('fs');
        if (fs === undefined || exec.agent === undefined || !MUTATING_TOOLS.has(exec.name)) {
            return await next();
        }
        try {
            if (!rootTargetResolved) {
                rootTarget = await fs.resolve(projectRulesRoot);
                rootTargetResolved = true;
            }
            const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal);
            cwdOfAgent.set(exec.agent, cwd);
            for (const candidate of collectPathArgs(exec.arguments)) {
                if (!looksPathLike(candidate))
                    continue;
                const target = await fs.resolve(candidate, { cwd });
                if (rootTarget !== undefined && fs.contains(rootTarget, target)) {
                    return { kind: 'deny', reason: denialReason(`目标 ${candidate}`) };
                }
            }
        }
        catch {
            // 守卫自身故障不阻断工具调用（fail-open；第一层仍在）
        }
        return await next();
    }));
    return () => { for (const dispose of disposers)
        dispose(); };
}
/** 粗筛：像路径的字符串才值得花一次 fs.resolve。 */
function looksPathLike(candidate) {
    if (candidate.includes('\\') || candidate.includes('/'))
        return true;
    if (/^[.~]/.test(candidate))
        return true;
    return false;
}
