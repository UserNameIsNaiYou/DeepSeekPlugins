/**
 * Client 半边：右侧栏「提示词」标签页。
 *
 * - 页签自动常驻：订阅 `sidebarRight.mounted`，会话切到屏幕时若缺少本页签则补一个，
 *   与「项目规范」并列。
 * - 内容跟会话走：读 `useSessions` 给出的 cwd，换项目自动切 `<cwd>/Prompts/prompts.md`。
 * - 极简高频体验：顶部一键粘贴新建（正文 + 可选 tag），列表按 tag 分组展开，
 *   单击条目直接复制到剪贴板，编辑/删除放在右侧小图标。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-project-prompts',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useMemo, useRef } = React;

    const KIND = 'project-prompts';
    const ID = '@local/dsh-project-prompts';
    const API = '/project-prompts/api';
    const STYLE_ID = 'dsh-project-prompts-ui';
    const DEFAULT_TAG = '未分类';

    let tokenCache = null;

    /** 获取当前运行期随机 token。 */
    function ensureToken() {
      if (tokenCache) return Promise.resolve(tokenCache);
      return fetch('/project-prompts/open?probe=1', { credentials: 'same-origin' }).then(function (response) {
        if (!response.ok) throw new Error('无法获取提示词库权限（HTTP ' + response.status + '）');
        return response.json();
      }).then(function (data) {
        if (!data || typeof data.token !== 'string' || data.token.length === 0) {
          throw new Error('提示词库权限响应异常');
        }
        tokenCache = data.token;
        return tokenCache;
      });
    }

    /**
     * 调本地 API。DSH webServer 资源路由只放行 GET/HEAD，写操作参数走 `?data=`。
     * 插件重载后旧 token 会 403，自动重取一次重试。
     */
    function callApi(path, body, cwd, retry) {
      const params = [];
      if (cwd) params.push('cwd=' + encodeURIComponent(cwd));
      if (body !== undefined) params.push('data=' + encodeURIComponent(JSON.stringify(body)));
      const suffix = params.length > 0 ? ('?' + params.join('&')) : '';
      return ensureToken().then(function (token) {
        return fetch(API + '/' + path + suffix, {
          credentials: 'same-origin',
          headers: { 'x-project-prompts-token': token },
        }).then(function (response) {
          if (response.status === 403 && retry !== false) {
            tokenCache = null;
            return callApi(path, body, cwd, false);
          }
          return response.json().then(function (data) {
            if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));
            return data;
          });
        });
      });
    }

    /** 写入剪贴板（Clipboard API 优先，失败自动回退 execCommand）。 */
    function copyToClipboard(text) {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).catch(function () {
          return fallbackCopy(text);
        });
      }
      return fallbackCopy(text);
    }

    function fallbackCopy(text) {
      return new Promise(function (resolve, reject) {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-9999px';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        try {
          const ok = document.execCommand('copy');
          document.body.removeChild(area);
          if (ok) resolve();
          else reject(new Error('复制失败'));
        } catch (error) {
          document.body.removeChild(area);
          reject(error);
        }
      });
    }

    function workspaceLabel(cwd) {
      if (!cwd) return '未知工作区';
      const parts = String(cwd).split(/[\\/]/).filter(function (part) { return part.length > 0; });
      return parts.length > 0 ? parts[parts.length - 1] : String(cwd);
    }

    const CSS = `
.dpp-root {
  --dpp-accent: var(--dsw-alias-state-business-primary);
  --dpp-success: #16a34a;
  --dpp-danger: #dc2626;
  --dpp-canvas: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-label-primary) 6%);
  --dpp-surface: var(--dsw-alias-bg-layer-2);
  --dpp-surface-muted: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 64%, transparent);
  --dpp-glass: color-mix(in srgb, var(--dpp-canvas) 72%, transparent);
  --dpp-hairline: var(--dsw-alias-border-l2);
  --dpp-hairline-strong: var(--dsw-alias-border-l3);
  --dpp-edge-light: inset 0 0.5px 0 rgba(255, 255, 255, 0.85);
  --dpp-shadow-soft: 0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 30px -18px rgba(15, 23, 42, 0.22);
  --dpp-shadow-accent: 0 6px 16px -6px color-mix(in srgb, var(--dpp-accent) 55%, transparent);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-family: inherit;
  -webkit-font-smoothing: antialiased;
  background:
    radial-gradient(140% 58% at 100% -8%, color-mix(in srgb, var(--dpp-accent) 9%, transparent), transparent 70%),
    var(--dpp-canvas);
}
body[data-ds-dark-theme] .dpp-root {
  --dpp-success: #4ade80;
  --dpp-danger: #f87171;
  --dpp-surface-muted: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 72%, transparent);
  --dpp-glass: color-mix(in srgb, var(--dpp-canvas) 70%, transparent);
  --dpp-edge-light: inset 0 0.5px 0 rgba(255, 255, 255, 0.07);
  --dpp-shadow-soft: 0 1px 1px rgba(0, 0, 0, 0.24), 0 16px 34px -18px rgba(0, 0, 0, 0.62);
  --dpp-shadow-accent: 0 8px 18px -8px color-mix(in srgb, var(--dpp-accent) 45%, transparent);
}
.dpp-root *,
.dpp-root *::before,
.dpp-root *::after { box-sizing: border-box; }

.dpp-view {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  overscroll-behavior: contain;
}

.dpp-topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 11px;
  background: var(--dpp-glass);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
  border-bottom: 0.5px solid var(--dpp-hairline);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .dpp-topbar { background: var(--dpp-canvas); }
}

.dpp-title-block { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dpp-title-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dpp-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--dsw-alias-label-primary);
}
.dpp-count-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  corner-shape: round;
  white-space: nowrap;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
}
.dpp-workspace {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--dsw-alias-label-tertiary);
}
.dpp-workspace-icon { flex: none; display: inline-flex; opacity: 0.75; }
.dpp-workspace-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dpp-icon-btn,
.dpp-primary-btn,
.dpp-secondary-btn,
.dpp-chip,
.dpp-mini-btn {
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease,
    transform 0.12s ease, opacity 0.16s ease;
}
.dpp-icon-btn:focus-visible,
.dpp-primary-btn:focus-visible,
.dpp-secondary-btn:focus-visible,
.dpp-chip:focus-visible,
.dpp-mini-btn:focus-visible,
.dpp-input:focus-visible,
.dpp-textarea:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dpp-accent) 28%, transparent);
}
.dpp-icon-btn {
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid var(--dpp-hairline);
  background: var(--dpp-surface-muted);
  color: var(--dsw-alias-label-secondary);
}
.dpp-icon-btn:hover {
  background: var(--dpp-surface);
  border-color: var(--dpp-hairline-strong);
  color: var(--dsw-alias-label-primary);
}
.dpp-icon-btn:active { transform: scale(0.93); }

.dpp-primary-btn {
  flex: none;
  height: 32px;
  padding: 0 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: 999px;
  corner-shape: round;
  border: none;
  background: var(--dpp-accent);
  color: #fff;
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: var(--dpp-shadow-accent);
}
.dpp-primary-btn:hover { filter: brightness(1.06); }
.dpp-primary-btn:active { transform: scale(0.96); }
.dpp-primary-btn:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }

.dpp-secondary-btn {
  flex: none;
  height: 32px;
  padding: 0 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid var(--dpp-hairline-strong);
  background: var(--dpp-surface-muted);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  font-weight: 500;
}
.dpp-secondary-btn:hover { background: var(--dpp-surface); }

.dpp-content {
  padding: 12px 12px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dpp-card {
  background: var(--dpp-surface);
  border: 0.5px solid var(--dpp-hairline);
  border-radius: 14px;
  box-shadow: var(--dpp-edge-light), var(--dpp-shadow-soft);
  overflow: hidden;
}

.dpp-error {
  padding: 9px 12px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--dpp-danger);
  background: color-mix(in srgb, var(--dpp-danger) 10%, transparent);
  border: 0.5px solid color-mix(in srgb, var(--dpp-danger) 28%, transparent);
}

.dpp-search-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  height: 34px;
  border-radius: 10px;
  border: 0.5px solid var(--dpp-hairline);
  background: var(--dpp-surface);
}
.dpp-search-bar:focus-within {
  border-color: var(--dpp-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dpp-accent) 20%, transparent);
}
.dpp-search-icon { flex: none; display: inline-flex; color: var(--dsw-alias-label-tertiary); }
.dpp-search-input {
  flex: 1 1 auto;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.dpp-search-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.dpp-clear-btn {
  flex: none;
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 999px;
  corner-shape: round;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
  color: var(--dsw-alias-label-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 12px;
  line-height: 1;
  padding: 0;
}

.dpp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dpp-chip {
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid var(--dpp-hairline);
  background: var(--dpp-surface-muted);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
}
.dpp-chip:hover {
  background: var(--dpp-surface);
  color: var(--dsw-alias-label-primary);
}
.dpp-chip.active {
  background: color-mix(in srgb, var(--dpp-accent) 14%, transparent);
  border-color: color-mix(in srgb, var(--dpp-accent) 42%, transparent);
  color: var(--dpp-accent);
  font-weight: 600;
}

.dpp-composer {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.dpp-composer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary);
}
.dpp-textarea,
.dpp-input {
  width: 100%;
  border-radius: 10px;
  border: 0.5px solid var(--dpp-hairline-strong);
  background: var(--dpp-surface-muted);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  padding: 8px 10px;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}
.dpp-textarea {
  min-height: 76px;
  resize: vertical;
  line-height: 1.5;
}
.dpp-textarea:focus,
.dpp-input:focus {
  background: var(--dpp-surface);
  border-color: var(--dpp-accent);
  outline: none;
}
.dpp-composer-hint {
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary);
}
.dpp-composer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.dpp-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 12px;
  cursor: pointer;
  user-select: none;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 2.5%, transparent);
  border-bottom: 0.5px solid var(--dpp-hairline);
}
.dpp-group-head.collapsed { border-bottom-color: transparent; }
.dpp-caret {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-label-tertiary);
  transition: transform 0.18s ease;
}
.dpp-caret-open { transform: rotate(90deg); }
.dpp-group-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary);
}
.dpp-group-count {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary);
}

.dpp-row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  cursor: pointer;
  border-bottom: 0.5px solid var(--dpp-hairline);
  transition: background-color 0.15s ease;
}
.dpp-row:last-child { border-bottom: none; }
.dpp-row:hover {
  background: color-mix(in srgb, var(--dpp-accent) 6%, transparent);
}
.dpp-row.copied {
  background: color-mix(in srgb, var(--dpp-success) 10%, transparent);
}
.dpp-row-text {
  flex: 1 1 auto;
  min-width: 0;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--dsw-alias-label-primary);
  display: -webkit-box;
  -webkit-line-clamp: 5;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dpp-row-side {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 1px;
}
.dpp-copied-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  corner-shape: round;
  font-size: 11px;
  font-weight: 600;
  color: var(--dpp-success);
  background: color-mix(in srgb, var(--dpp-success) 14%, transparent);
  white-space: nowrap;
}
.dpp-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  opacity: 0.45;
  transition: opacity 0.14s ease;
}
.dpp-row:hover .dpp-row-actions,
.dpp-row:focus-within .dpp-row-actions,
.dpp-row-actions.confirming {
  opacity: 1;
}
.dpp-mini-btn {
  height: 24px;
  min-width: 24px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  border: 0.5px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
}
.dpp-mini-btn:hover {
  background: var(--dpp-surface-muted);
  border-color: var(--dpp-hairline);
  color: var(--dsw-alias-label-primary);
}
.dpp-mini-btn.danger:hover {
  color: var(--dpp-danger);
  border-color: color-mix(in srgb, var(--dpp-danger) 35%, transparent);
  background: color-mix(in srgb, var(--dpp-danger) 10%, transparent);
}
.dpp-mini-btn.danger-confirm {
  padding: 0 8px;
  color: #fff;
  background: var(--dpp-danger);
  border-color: var(--dpp-danger);
  font-weight: 600;
}

.dpp-empty-wrap {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 16px;
}
.dpp-empty-card {
  width: 100%;
  max-width: 290px;
  padding: 22px 18px;
  text-align: center;
  border-radius: 16px;
  background: var(--dpp-surface);
  border: 0.5px solid var(--dpp-hairline);
  box-shadow: var(--dpp-edge-light), var(--dpp-shadow-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.dpp-empty-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--dpp-accent) 12%, transparent);
  color: var(--dpp-accent);
}
.dpp-empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dpp-empty-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
`;

    function mountStyle() {
      let node = document.getElementById(STYLE_ID);
      if (!node) {
        node = document.createElement('style');
        node.id = STYLE_ID;
        node.textContent = CSS;
        document.head.appendChild(node);
      }
      return function () {
        if (node && node.parentNode) node.parentNode.removeChild(node);
      };
    }

    const ICONS = {
      plus: ['M12 5v14', 'M5 12h14'],
      refresh: ['M21 12a9 9 0 1 1-2.64-6.36', 'M21 3v6h-6'],
      folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
      search: ['M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z', 'M21 21l-4.35-4.35'],
      chevron: ['M9 6l6 6-6 6'],
      check: ['M5 13l4 4L19 7'],
      edit: ['M12 20h9', 'M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4z'],
      trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'],
      sparkle: ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z'],
    };

    function icon(name, size) {
      const paths = ICONS[name] || [];
      return h('svg', {
        width: size || 14,
        height: size || 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }, paths.map(function (d, index) {
        return h('path', { key: index, d: d });
      }));
    }

    /** 右侧栏「提示词」面板主体。 */
    function ProjectPromptsPanel(props) {
      const sessionId = props.sessionId;
      const useSessions = props.useSessions;

      const cwd = useSessions(function (sessions) {
        if (!sessions || !sessions.byId) return undefined;
        const row = sessions.byId[sessionId];
        return row ? row.cwd : undefined;
      });

      const [data, setData] = useState(null);
      const [error, setError] = useState('');
      const [busy, setBusy] = useState(false);
      const [query, setQuery] = useState('');
      const [activeTag, setActiveTag] = useState('');
      const [collapsed, setCollapsed] = useState({});
      const [composer, setComposer] = useState(null); // null | { mode: 'add' | 'edit', id?: string, tag: string, content: string }
      const [copiedId, setCopiedId] = useState(null);
      const [confirmDeleteId, setConfirmDeleteId] = useState(null);

      const viewRef = useRef(null);
      const textareaRef = useRef(null);
      const copiedTimerRef = useRef(null);
      const deleteTimerRef = useRef(null);

      const load = useCallback(function (targetCwd) {
        if (!targetCwd) return;
        return callApi('state', undefined, targetCwd).then(function (next) {
          setData(next);
          setError('');
        }).catch(function (cause) {
          setError(cause.message || String(cause));
        });
      }, []);

      useEffect(function () {
        setData(null);
        setQuery('');
        setActiveTag('');
        setCollapsed({});
        setComposer(null);
        setConfirmDeleteId(null);
        load(cwd);
      }, [cwd, load]);

      useEffect(function () {
        function onVisible() {
          if (document.visibilityState === 'visible') load(cwd);
        }
        document.addEventListener('visibilitychange', onVisible);
        return function () { document.removeEventListener('visibilitychange', onVisible); };
      }, [cwd, load]);

      useEffect(function () {
        return function () {
          if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
          if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        };
      }, []);

      // 打开新建/编辑框时自动聚焦正文并滚回顶部。
      useEffect(function () {
        if (!composer) return;
        if (viewRef.current) viewRef.current.scrollTop = 0;
        if (textareaRef.current) textareaRef.current.focus();
      }, [composer && composer.mode, composer && composer.id]);

      const prompts = data && Array.isArray(data.prompts) ? data.prompts : [];
      const tags = data && Array.isArray(data.tags) ? data.tags : [];

      // 若当前选中的筛选 tag 已被删空，自动回退到「全部」。
      useEffect(function () {
        if (activeTag && tags.indexOf(activeTag) < 0) {
          setActiveTag('');
        }
      }, [activeTag, tags]);

      const tagCounts = useMemo(function () {
        const counts = {};
        prompts.forEach(function (item) {
          counts[item.tag] = (counts[item.tag] || 0) + 1;
        });
        return counts;
      }, [prompts]);

      const filteredGroups = useMemo(function () {
        const keyword = query.trim().toLowerCase();
        const groups = [];
        const byTag = new Map();
        prompts.forEach(function (item) {
          if (activeTag && item.tag !== activeTag) return;
          if (keyword.length > 0) {
            const matched = item.content.toLowerCase().indexOf(keyword) >= 0
              || item.tag.toLowerCase().indexOf(keyword) >= 0;
            if (!matched) return;
          }
          let group = byTag.get(item.tag);
          if (!group) {
            group = { tag: item.tag, items: [] };
            byTag.set(item.tag, group);
            groups.push(group);
          }
          group.items.push(item);
        });
        return groups;
      }, [prompts, activeTag, query]);

      function openAdd() {
        setError('');
        setComposer({
          mode: 'add',
          tag: activeTag || '',
          content: '',
        });
      }

      function openEdit(item) {
        setError('');
        setConfirmDeleteId(null);
        setComposer({
          mode: 'edit',
          id: item.id,
          tag: item.tag === DEFAULT_TAG ? '' : item.tag,
          content: item.content,
        });
      }

      function saveComposer() {
        if (!composer || busy) return;
        const content = String(composer.content || '').trim();
        if (content.length === 0) {
          setError('提示词正文不能为空');
          return;
        }
        const action = composer.mode === 'edit' ? 'update' : 'add';
        const payload = composer.mode === 'edit'
          ? { id: composer.id, tag: composer.tag, content: composer.content }
          : { tag: composer.tag, content: composer.content };
        setBusy(true);
        setError('');
        callApi(action, payload, cwd).then(function (result) {
          setBusy(false);
          setData(result);
          setComposer(null);
        }).catch(function (cause) {
          setBusy(false);
          setError(cause.message || String(cause));
        });
      }

      function handleCopy(item) {
        copyToClipboard(item.content).then(function () {
          setCopiedId(item.id);
          if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
          copiedTimerRef.current = setTimeout(function () {
            setCopiedId(null);
          }, 1500);
        }).catch(function (cause) {
          setError('复制失败：' + (cause.message || String(cause)));
        });
      }

      function handleDeleteClick(event, item) {
        event.stopPropagation();
        if (busy) return;
        if (confirmDeleteId !== item.id) {
          setConfirmDeleteId(item.id);
          if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
          deleteTimerRef.current = setTimeout(function () {
            setConfirmDeleteId(null);
          }, 3000);
          return;
        }
        setConfirmDeleteId(null);
        if (deleteTimerRef.current) clearTimeout(deleteTimerRef.current);
        setBusy(true);
        setError('');
        callApi('delete', { id: item.id }, cwd).then(function (result) {
          setBusy(false);
          setData(result);
          if (composer && composer.mode === 'edit' && composer.id === item.id) {
            setComposer(null);
          }
        }).catch(function (cause) {
          setBusy(false);
          setError(cause.message || String(cause));
        });
      }

      const promptsFileHint = data && data.workspace && data.workspace.promptsFile
        ? data.workspace.promptsFile
        : (cwd || '');

      const head = h('div', { className: 'dpp-topbar' },
        h('div', { className: 'dpp-title-block' },
          h('div', { className: 'dpp-title-line' },
            h('span', { className: 'dpp-title' }, '提示词'),
            h('span', { className: 'dpp-count-pill' }, '现有' + prompts.length + '条'),
          ),
          h('div', { className: 'dpp-workspace', title: promptsFileHint },
            h('span', { className: 'dpp-workspace-icon' }, icon('folder', 12)),
            h('span', { className: 'dpp-workspace-text' }, workspaceLabel(cwd) + ' · Prompts/prompts.md'),
          ),
        ),
        h('button', {
          type: 'button',
          className: 'dpp-icon-btn',
          title: '重新读取 Prompts/prompts.md',
          onClick: function () { load(cwd); },
        }, icon('refresh', 14)),
        h('button', {
          type: 'button',
          className: composer && composer.mode === 'add' ? 'dpp-secondary-btn' : 'dpp-primary-btn',
          onClick: function () {
            if (composer && composer.mode === 'add') setComposer(null);
            else openAdd();
          },
        }, composer && composer.mode === 'add' ? '收起' : [icon('plus', 13), '新建']),
      );

      const composerCard = composer ? h('div', { className: 'dpp-card dpp-composer' },
        h('div', { className: 'dpp-composer-head' },
          h('span', null, composer.mode === 'edit' ? '编辑提示词' : '粘贴新提示词'),
          h('span', { className: 'dpp-composer-hint' }, 'Ctrl+Enter 保存'),
        ),
        h('textarea', {
          ref: textareaRef,
          className: 'dpp-textarea',
          placeholder: '直接粘贴提示词正文…',
          value: composer.content,
          onChange: function (event) {
            setComposer(Object.assign({}, composer, { content: event.target.value }));
          },
          onKeyDown: function (event) {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              saveComposer();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setComposer(null);
            }
          },
        }),
        h('input', {
          type: 'text',
          className: 'dpp-input',
          placeholder: 'tag（可选，不填默认归「未分类」）',
          value: composer.tag,
          onChange: function (event) {
            setComposer(Object.assign({}, composer, { tag: event.target.value }));
          },
          onKeyDown: function (event) {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              saveComposer();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setComposer(null);
            }
          },
        }),
        tags.length > 0 ? h('div', { className: 'dpp-chips' },
          tags.map(function (tag) {
            const selected = (composer.tag.trim() || DEFAULT_TAG) === tag;
            return h('button', {
              key: tag,
              type: 'button',
              className: 'dpp-chip' + (selected ? ' active' : ''),
              onClick: function () {
                setComposer(Object.assign({}, composer, { tag: tag === DEFAULT_TAG ? '' : tag }));
              },
            }, tag);
          }),
        ) : null,
        h('div', { className: 'dpp-composer-actions' },
          h('button', {
            type: 'button',
            className: 'dpp-secondary-btn',
            onClick: function () { setComposer(null); },
          }, '取消'),
          h('button', {
            type: 'button',
            className: 'dpp-primary-btn',
            disabled: busy || String(composer.content || '').trim().length === 0,
            onClick: saveComposer,
          }, busy ? '保存中…' : '保存'),
        ),
      ) : null;

      const filterSection = prompts.length > 0 ? [
        h('div', { key: 'search', className: 'dpp-search-bar' },
          h('span', { className: 'dpp-search-icon' }, icon('search', 13)),
          h('input', {
            type: 'text',
            className: 'dpp-search-input',
            placeholder: '搜索提示词或 tag…',
            value: query,
            onChange: function (event) { setQuery(event.target.value); },
          }),
          query.length > 0 ? h('button', {
            type: 'button',
            className: 'dpp-clear-btn',
            title: '清空搜索',
            onClick: function () { setQuery(''); },
          }, '×') : null,
        ),
        tags.length > 1 ? h('div', { key: 'tags', className: 'dpp-chips' },
          h('button', {
            type: 'button',
            className: 'dpp-chip' + (activeTag === '' ? ' active' : ''),
            onClick: function () { setActiveTag(''); },
          }, '全部 ' + prompts.length),
          tags.map(function (tag) {
            return h('button', {
              key: tag,
              type: 'button',
              className: 'dpp-chip' + (activeTag === tag ? ' active' : ''),
              onClick: function () { setActiveTag(activeTag === tag ? '' : tag); },
            }, tag + ' ' + (tagCounts[tag] || 0));
          }),
        ) : null,
      ] : null;

      let listBody = null;
      if (prompts.length === 0 && !composer) {
        listBody = h('div', { className: 'dpp-empty-wrap' },
          h('div', { className: 'dpp-empty-card' },
            h('div', { className: 'dpp-empty-icon' }, icon('sparkle', 22)),
            h('div', { className: 'dpp-empty-title' }, '本工作区还没有提示词'),
            h('div', { className: 'dpp-empty-desc' }, '存在 Prompts/prompts.md，纯 Markdown 可直接编辑；单击任意条目即可复制。'),
            h('button', {
              type: 'button',
              className: 'dpp-primary-btn',
              onClick: openAdd,
            }, icon('plus', 13), '粘贴第一条'),
          ),
        );
      } else if (prompts.length > 0 && filteredGroups.length === 0) {
        listBody = h('div', { className: 'dpp-empty-wrap' },
          h('div', { className: 'dpp-empty-card' },
            h('div', { className: 'dpp-empty-title' }, '没有匹配的提示词'),
            h('div', { className: 'dpp-empty-desc' }, '换个关键词试试，或清空筛选条件。'),
            h('button', {
              type: 'button',
              className: 'dpp-secondary-btn',
              onClick: function () { setQuery(''); setActiveTag(''); },
            }, '清空筛选'),
          ),
        );
      } else if (filteredGroups.length > 0) {
        listBody = filteredGroups.map(function (group) {
          const isCollapsed = collapsed[group.tag] === true;
          return h('div', { key: 'g-' + group.tag, className: 'dpp-card' },
            h('div', {
              className: 'dpp-group-head' + (isCollapsed ? ' collapsed' : ''),
              onClick: function () {
                const next = Object.assign({}, collapsed);
                next[group.tag] = !isCollapsed;
                setCollapsed(next);
              },
            },
              h('span', { className: 'dpp-caret' + (isCollapsed ? '' : ' dpp-caret-open') }, icon('chevron', 11)),
              h('span', { className: 'dpp-group-name' }, group.tag),
              h('span', { className: 'dpp-group-count' }, String(group.items.length)),
            ),
            isCollapsed ? null : group.items.map(function (item) {
              const isCopied = copiedId === item.id;
              const isConfirming = confirmDeleteId === item.id;
              return h('div', {
                key: item.id,
                className: 'dpp-row' + (isCopied ? ' copied' : ''),
                title: '单击复制',
                onClick: function () { handleCopy(item); },
              },
                h('div', { className: 'dpp-row-text' }, item.content),
                h('div', { className: 'dpp-row-side' },
                  isCopied
                    ? h('span', { className: 'dpp-copied-badge' }, icon('check', 11), '已复制')
                    : h('div', { className: 'dpp-row-actions' + (isConfirming ? ' confirming' : '') },
                      h('button', {
                        type: 'button',
                        className: 'dpp-mini-btn',
                        title: '编辑',
                        onClick: function (event) {
                          event.stopPropagation();
                          openEdit(item);
                        },
                      }, icon('edit', 13)),
                      h('button', {
                        type: 'button',
                        className: 'dpp-mini-btn ' + (isConfirming ? 'danger-confirm' : 'danger'),
                        title: isConfirming ? '再次点击确认删除' : '删除',
                        onClick: function (event) { handleDeleteClick(event, item); },
                      }, isConfirming ? '删？' : icon('trash', 13)),
                    ),
                ),
              );
            }),
          );
        });
      }

      return h('div', { className: 'dpp-root' },
        h('div', { className: 'dpp-view', ref: viewRef },
          head,
          h('div', { className: 'dpp-content' },
            error ? h('div', { className: 'dpp-error' }, error) : null,
            composerCard,
            filterSection,
            listBody,
          ),
        ),
      );
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(function () {
          return mountStyle();
        }, 'project-prompts: styles');

        ctx.effect(function () {
          return ctx.sidebarRightTabs.register({
            id: ID,
            kind: KIND,
            title: function () { return '提示词'; },
            guide: [{
              id: 'project-prompts',
              order: 6,
              title: function () { return '提示词'; },
              description: function () { return '当前项目的常用提示词库（单击复制）'; },
            }],
          });
        }, 'project-prompts: tab type');

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.right.pane.tab', function () {
            return ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ID }, ProjectPromptsPanel);
          });
        }, 'project-prompts: tab body');

        // 页签常驻：会话切到屏幕时补一个（已有则跳过）。
        ctx.effect(function () {
          const mounted = ctx.sidebarRight && ctx.sidebarRight.mounted;
          if (!mounted || typeof mounted.subscribe !== 'function') return;
          let live = true;
          const ensure = function () {
            if (!live) return;
            const sessionId = mounted.getSnapshot();
            if (sessionId === undefined) return;
            try {
              const open = ctx.sidebarRight.openTabs.getSnapshot() || [];
              if (open.some(function (tab) { return tab.sessionId === sessionId && tab.kind === KIND; })) return;
              ctx.sidebarRight.openTabIn(sessionId, KIND);
            } catch (ignored) { /* 会话尚未就绪时静默 */ }
          };
          const unsubscribe = mounted.subscribe(ensure);
          ensure();
          return function () { live = false; unsubscribe(); };
        }, 'project-prompts: keep tab');
      },
    };
  },
});
