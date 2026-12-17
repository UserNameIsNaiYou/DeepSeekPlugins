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
import type { DshContext } from '../dsh/dsh-contracts.js';
/** 安装提示词库 HTTP 服务。返回卸载函数（无 webServer 时返回空卸载）。 */
export declare function installPromptServer(ctx: DshContext): () => void;
