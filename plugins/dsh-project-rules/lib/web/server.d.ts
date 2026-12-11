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
import type { DshContext } from '../dsh/dsh-contracts.js';
/** 安装管理台。返回卸载函数（未挂载 webServer 时返回空卸载）。 */
export declare function installConsole(ctx: DshContext): () => void;
