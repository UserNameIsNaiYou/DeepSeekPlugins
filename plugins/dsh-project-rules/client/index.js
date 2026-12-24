/**
 * Client 半边：右侧栏「项目规范」标签页。
 *
 * - 页签自动常驻：订阅 `sidebarRight.mounted`，会话被切到屏幕时若该会话还没有
 *   这个页签就补一个，于是右栏一打开就是「开始 + 项目规范」。
 * - 内容跟会话走：正文读 `useSessions` 给出的 cwd，换对话即换库。
 * - 版面：列表 / 详情 / 编辑三态整块替换，避免展开时把列表顶跑。
 * - 视觉：Apple HIG / iOS 原生风格——毛玻璃置顶栏、分组卡片、宽留白、柔阴影；
 *   颜色只取 DSH 真实存在的 alias / static token，深浅色在 `.dpr-root` 上分别调参。
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-project-rules',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useMemo } = React;

    const KIND = 'project-rules';
    const ID = '@local/dsh-project-rules';
    const API = '/project-rules/api';
    const STYLE_ID = 'dsh-project-rules-ui';

    let tokenCache = null;

    /** 取访问口令：探测接口直接回 token。 */
    function ensureToken() {
      if (tokenCache) return Promise.resolve(tokenCache);
      return fetch('/project-rules/open?probe=1', { credentials: 'same-origin' }).then(function (response) {
        if (!response.ok) throw new Error('无法获取规则库权限（HTTP ' + response.status + '）');
        return response.json();
      }).then(function (data) {
        if (!data || typeof data.token !== 'string' || data.token.length === 0) {
          throw new Error('规则库权限响应异常');
        }
        tokenCache = data.token;
        return tokenCache;
      });
    }

    /**
     * 调管理接口。webServer 的资源路由只放行 GET/HEAD，所以写操作也走 GET，
     * 参数塞进 `data=`（已 encode）。
     * 插件重挂会换 token，页面里的旧 token 会 403——遇到就重取一次再试。
     */
    function callApi(path, body, cwd, retry) {
      const params = [];
      if (cwd) params.push('cwd=' + encodeURIComponent(cwd));
      if (body !== undefined) params.push('data=' + encodeURIComponent(JSON.stringify(body)));
      const suffix = params.length > 0 ? ('?' + params.join('&')) : '';
      return ensureToken().then(function (token) {
        return fetch(API + '/' + path + suffix, {
          credentials: 'same-origin',
          headers: { 'x-project-rules-token': token },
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

    function linesOf(value) {
      return String(value || '').split('\n').map(function (line) { return line.trim(); })
        .filter(function (line) { return line.length > 0; });
    }

    function workspaceLabel(cwd) {
      if (!cwd) return '未知工作区';
      const parts = String(cwd).split(/[\\/]/).filter(function (part) { return part.length > 0; });
      return parts.length > 0 ? parts[parts.length - 1] : String(cwd);
    }

    /**
     * 把 tag 按点号切成树：几个点就几层，每层节点挂自己的规则。
     * 层级完全由数据决定，不做任何层数假设。
     */
    function buildTree(rules) {
      const root = { name: '', path: '', children: new Map(), rules: [], index: new Map() };
      root.index.set('', root);
      rules.forEach(function (rule) {
        const parts = String(rule.tag).split('.');
        let node = root;
        parts.forEach(function (part, index) {
          if (!node.children.has(part)) {
            const child = {
              name: part,
              path: parts.slice(0, index + 1).join('.'),
              children: new Map(),
              rules: [],
            };
            node.children.set(part, child);
            root.index.set(child.path, child);
          }
          node = node.children.get(part);
        });
        node.rules.push(rule);
      });
      return root;
    }

    const EMPTY_DRAFT = { tag: '', title: '', scenario: '', positive: '', negative: '', checklist: '' };

    // 样式用 dpr- 前缀隔离，全部挂在 .dpr-root 下；药丸/圆形控件显式
    // `corner-shape: round` 抵消宿主全局的 superellipse，卡片保留 squircle 圆角。
    const CSS = `
.dpr-root {
  --dpr-accent: var(--dsw-alias-state-business-primary);
  --dpr-canvas: color-mix(in srgb, var(--dsw-alias-bg-base) 94%, var(--dsw-alias-label-primary) 6%);
  --dpr-surface: var(--dsw-alias-bg-layer-2);
  --dpr-surface-muted: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 64%, transparent);
  --dpr-glass: color-mix(in srgb, var(--dpr-canvas) 72%, transparent);
  --dpr-hairline: var(--dsw-alias-border-l2);
  --dpr-hairline-strong: var(--dsw-alias-border-l3);
  --dpr-edge-light: inset 0 0.5px 0 rgba(255, 255, 255, 0.85);
  --dpr-shadow-soft: 0 1px 2px rgba(15, 23, 42, 0.04), 0 12px 30px -18px rgba(15, 23, 42, 0.22);
  --dpr-shadow-accent: 0 6px 16px -6px color-mix(in srgb, var(--dpr-accent) 55%, transparent);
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
    radial-gradient(140% 58% at 100% -8%, color-mix(in srgb, var(--dpr-accent) 9%, transparent), transparent 70%),
    var(--dpr-canvas);
}
body[data-ds-dark-theme] .dpr-root {
  --dpr-surface-muted: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 72%, transparent);
  --dpr-glass: color-mix(in srgb, var(--dpr-canvas) 70%, transparent);
  --dpr-edge-light: inset 0 0.5px 0 rgba(255, 255, 255, 0.07);
  --dpr-shadow-soft: 0 1px 1px rgba(0, 0, 0, 0.24), 0 16px 34px -18px rgba(0, 0, 0, 0.62);
  --dpr-shadow-accent: 0 8px 18px -8px color-mix(in srgb, var(--dpr-accent) 45%, transparent);
}
.dpr-root *,
.dpr-root *::before,
.dpr-root *::after { box-sizing: border-box; }

.dpr-view {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  overscroll-behavior: contain;
}

.dpr-topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 11px;
  background: var(--dpr-glass);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
  border-bottom: 0.5px solid var(--dpr-hairline);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .dpr-topbar { background: var(--dpr-canvas); }
}

.dpr-title-block { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dpr-title-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dpr-title {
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
.dpr-count-pill {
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
  letter-spacing: 0.01em;
  color: var(--dsw-alias-label-secondary);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
}
.dpr-workspace {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--dsw-alias-label-tertiary);
}
.dpr-workspace-icon { flex: none; display: inline-flex; opacity: 0.75; }
.dpr-workspace-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dpr-icon-btn,
.dpr-primary-btn,
.dpr-secondary-btn,
.dpr-back-btn,
.dpr-danger-btn {
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease,
    transform 0.12s ease, filter 0.18s ease, opacity 0.18s ease;
}
.dpr-icon-btn:focus-visible,
.dpr-primary-btn:focus-visible,
.dpr-secondary-btn:focus-visible,
.dpr-back-btn:focus-visible,
.dpr-danger-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dpr-accent) 32%, transparent);
}
.dpr-icon-btn {
  flex: none;
  width: 32px;
  height: 32px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid var(--dpr-hairline);
  background: var(--dpr-surface-muted);
  color: var(--dsw-alias-label-secondary);
}
.dpr-icon-btn svg { transition: transform 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
@media (hover: hover) {
  .dpr-icon-btn:hover {
    background: var(--dpr-surface);
    border-color: var(--dpr-hairline-strong);
    color: var(--dsw-alias-label-primary);
  }
  .dpr-icon-btn:hover svg { transform: rotate(45deg); }
}
.dpr-icon-btn:active { transform: scale(0.93); }
.dpr-primary-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 13px 0 10px;
  border: none;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dpr-accent);
  color: var(--dsw-alias-label-primary-inverted);
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: var(--dpr-shadow-accent);
}
@media (hover: hover) {
  .dpr-primary-btn:hover { filter: brightness(1.07); transform: translateY(-0.5px); }
}
.dpr-primary-btn:active { transform: scale(0.96); filter: brightness(0.97); }
.dpr-primary-btn:disabled { opacity: 0.5; cursor: default; box-shadow: none; transform: none; filter: none; }
.dpr-secondary-btn,
.dpr-back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid var(--dpr-hairline);
  background: var(--dpr-surface-muted);
  color: var(--dpr-accent);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
}
.dpr-back-btn { padding: 0 12px 0 7px; gap: 2px; }
.dpr-back-btn svg { transform: rotate(180deg); }
@media (hover: hover) {
  .dpr-secondary-btn:hover,
  .dpr-back-btn:hover { background: var(--dpr-surface); border-color: var(--dpr-hairline-strong); }
}
.dpr-secondary-btn:active,
.dpr-back-btn:active { transform: scale(0.96); }
.dpr-secondary-btn:disabled,
.dpr-back-btn:disabled { opacity: 0.5; cursor: default; transform: none; }
.dpr-danger-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 13px 0 10px;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-secondary) 28%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 10%, transparent);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  font-weight: 600;
}
@media (hover: hover) {
  .dpr-danger-btn:hover { background: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 16%, transparent); }
}
.dpr-danger-btn:active { transform: scale(0.96); }
.dpr-danger-btn:disabled { opacity: 0.5; cursor: default; transform: none; }
.dpr-spacer { flex: 1 1 auto; }

.dpr-content { padding: 12px 14px 30px; display: flex; flex-direction: column; gap: 12px; }
.dpr-card {
  background: color-mix(in srgb, var(--dpr-surface) 88%, transparent);
  border: 0.5px solid var(--dpr-hairline);
  border-radius: 20px;
  box-shadow: var(--dpr-edge-light), var(--dpr-shadow-soft);
}

.dpr-group-card { padding: 6px; display: flex; flex-direction: column; gap: 1px; }
.dpr-group-head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 6px 10px;
  border-radius: 14px;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.16s ease, opacity 0.16s ease;
}
@media (hover: hover) {
  .dpr-group-head:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dpr-caret {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-caption);
  transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
.dpr-caret-open { transform: rotate(90deg); }
.dpr-group-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  line-height: 1.35;
  color: var(--dsw-alias-label-secondary);
}
.dpr-group-count { flex: none; font-size: 10.5px; line-height: 1; color: var(--dsw-alias-label-caption); }

.dpr-rule {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 8px 10px 8px 24px;
  border-radius: 12px;
  cursor: pointer;
  color: var(--dsw-alias-label-primary);
  transition: background-color 0.16s ease, transform 0.12s ease, opacity 0.16s ease;
}
@media (hover: hover) {
  .dpr-rule:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dpr-rule:active { background: var(--dsw-alias-interactive-bg-active); transform: scale(0.994); }
.dpr-rule:hover .dpr-disclosure { opacity: 0.9; transform: translateX(1px); }
.dpr-rule-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  line-height: 1.4;
  letter-spacing: -0.005em;
}
.dpr-disclosure {
  flex: none;
  display: inline-flex;
  color: var(--dsw-alias-label-caption);
  opacity: 0.55;
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.dpr-dragging { opacity: 0.42; }
.dpr-drop-before::before,
.dpr-drop-after::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  height: 2px;
  border-radius: 2px;
  corner-shape: round;
  background: var(--dpr-accent);
  box-shadow: 0 0 8px color-mix(in srgb, var(--dpr-accent) 65%, transparent);
  pointer-events: none;
  z-index: 3;
}
.dpr-drop-before::before { top: -1px; }
.dpr-drop-after::after { bottom: -1px; }

.dpr-detail { padding: 14px 16px 30px; display: flex; flex-direction: column; gap: 14px; }
.dpr-detail-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.018em;
  line-height: 1.34;
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
}
.dpr-tag-row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: -4px; }
.dpr-tag-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  corner-shape: round;
  border: 0.5px solid color-mix(in srgb, var(--dpr-accent) 18%, transparent);
  background: color-mix(in srgb, var(--dpr-accent) 12%, transparent);
  color: var(--dpr-accent);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dpr-scenario-card { padding: 14px 16px; }
.dpr-card-eyebrow {
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--dsw-alias-label-tertiary);
}
.dpr-scenario { margin: 0; font-size: 13px; line-height: 1.7; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dpr-section { overflow: hidden; }
.dpr-section-head { display: flex; align-items: center; gap: 8px; padding: 13px 14px 11px; cursor: pointer; user-select: none; }
.dpr-section-dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dpr-tone, var(--dpr-accent));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dpr-tone, var(--dpr-accent)) 16%, transparent);
}
.dpr-section-label {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--dsw-alias-label-primary);
}
.dpr-section-count {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  corner-shape: round;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  color: var(--dsw-alias-label-tertiary);
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
}
.dpr-section-head .dpr-caret { opacity: 0.8; }
.dpr-items { margin: 0; padding: 0 14px 14px; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.dpr-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.dpr-item-dot {
  flex: none;
  width: 5px;
  height: 5px;
  margin-top: 0.72em;
  border-radius: 999px;
  corner-shape: round;
  background: var(--dpr-tone, var(--dpr-accent));
  opacity: 0.9;
}
.dpr-tone-good { --dpr-tone: var(--dsw-alias-state-success-primary); }
.dpr-tone-bad { --dpr-tone: var(--dsw-alias-state-error-primary); }
.dpr-tone-check { --dpr-tone: var(--dpr-accent); }
.dpr-actions { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 2px 2px 0; }
.dpr-detail-id {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--dsw-alias-label-caption);
}

.dpr-form-card { padding: 2px 16px; display: flex; flex-direction: column; }
.dpr-field { display: flex; flex-direction: column; gap: 5px; padding: 12px 0; }
.dpr-field + .dpr-field { border-top: 0.5px solid var(--dpr-hairline); }
.dpr-field-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  line-height: 1.3;
  color: var(--dsw-alias-label-tertiary);
  transition: color 0.18s ease;
}
.dpr-field:focus-within .dpr-field-label { color: var(--dpr-accent); }
.dpr-input,
.dpr-textarea {
  display: block;
  width: 100%;
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 13.5px;
  color: var(--dsw-alias-label-primary);
  caret-color: var(--dpr-accent);
}
.dpr-input { height: 24px; line-height: 24px; }
.dpr-textarea {
  min-height: 58px;
  max-height: 220px;
  line-height: 1.65;
  resize: none;
  field-sizing: content;
  overflow-y: auto;
}
.dpr-input::placeholder,
.dpr-textarea::placeholder { color: var(--dsw-alias-label-caption); opacity: 0.7; }

.dpr-empty-wrap { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; padding: 18px 14px 30px; }
.dpr-empty-card {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 34px 22px;
  border-radius: 24px;
  text-align: center;
  background: color-mix(in srgb, var(--dpr-surface) 72%, transparent);
  border: 0.5px solid var(--dpr-hairline);
  box-shadow: var(--dpr-edge-light), var(--dpr-shadow-soft);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  backdrop-filter: blur(20px) saturate(150%);
}
.dpr-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  margin-bottom: 2px;
  border-radius: 17px;
  color: var(--dpr-accent);
  background: linear-gradient(160deg, color-mix(in srgb, var(--dpr-accent) 18%, transparent), color-mix(in srgb, var(--dpr-accent) 8%, transparent));
  border: 0.5px solid color-mix(in srgb, var(--dpr-accent) 16%, transparent);
}
.dpr-empty-title { font-size: 14.5px; font-weight: 600; letter-spacing: -0.005em; color: var(--dsw-alias-label-primary); }
.dpr-empty-desc { max-width: 230px; font-size: 11.5px; line-height: 1.65; color: var(--dsw-alias-label-tertiary); }
.dpr-empty-action { margin-top: 6px; }

.dpr-state {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 40px 24px;
  text-align: center;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-tertiary);
}
.dpr-spinner {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  corner-shape: round;
  border: 2px solid color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent);
  border-top-color: var(--dpr-accent);
  animation: dpr-spin 0.8s linear infinite;
}
@keyframes dpr-spin { to { transform: rotate(360deg); } }
.dpr-error-card {
  margin: 16px 14px 0;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 18px;
  border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-secondary) 26%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-secondary) 10%, transparent);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12.5px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.dpr-error-card svg { flex: none; margin-top: 2px; }

@media (prefers-reduced-motion: reduce) {
  .dpr-root *,
  .dpr-root *::before,
  .dpr-root *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
`;

    /** 把界面样式挂进 document.head；插件卸载时移除自己创建的那一份。 */
    function mountStyle() {
      if (typeof document === 'undefined') return function () {};
      let style = document.getElementById(STYLE_ID);
      const created = !style;
      if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      style.textContent = CSS;
      return function () {
        if (created && style.parentNode) style.parentNode.removeChild(style);
      };
    }

    const ICONS = {
      chevron: ['M9.5 6 15.5 12 9.5 18'],
      refresh: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
      plus: ['M12 5v14', 'M5 12h14'],
      folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
      trash: ['M3 6h18', 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2', 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6', 'M10 11v6', 'M14 11v6'],
      alert: ['M12 3.5 2.8 19.5h18.4L12 3.5z', 'M12 9.5v4.5', 'M12 16.8h.01'],
      doc: ['M7 3.5h7.5L18.5 8v11a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z', 'M14 3.5V8h4.5', 'M8.5 12.5h7', 'M8.5 16h4.5'],
    };

    /** 24 网格线性图标。 */
    function icon(name, size) {
      const paths = ICONS[name] || [];
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: name === 'plus' ? 2 : 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
      }, paths.map(function (d, index) {
        return h('path', { key: index, d: d });
      }));
    }

    /** 一条规则的折叠段。 */
    function Section(props) {
      const [open, setOpen] = useState(true);
      const items = props.items || [];
      if (items.length === 0) return null;
      const tone = props.tone || 'check';
      return h('div', { className: 'dpr-card dpr-section' },
        h('div', {
          className: 'dpr-section-head',
          onClick: function () { setOpen(!open); },
          'aria-expanded': open,
        },
          h('span', { className: 'dpr-section-dot dpr-tone-' + tone }),
          h('span', { className: 'dpr-section-label' }, props.label),
          h('span', { className: 'dpr-section-count' }, String(items.length)),
          h('span', { className: 'dpr-caret' + (open ? ' dpr-caret-open' : '') }, icon('chevron', 11)),
        ),
        open ? h('ul', { className: 'dpr-items' },
          items.map(function (text, index) {
            return h('li', { key: index, className: 'dpr-item dpr-tone-' + tone },
              h('span', { className: 'dpr-item-dot' }),
              h('span', null, text),
            );
          })) : null,
      );
    }

    /** 右栏标签页正文。 */
    function ProjectRulesPanel(props) {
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
      const [view, setView] = useState({ mode: 'list', id: null });
      const [draft, setDraft] = useState(EMPTY_DRAFT);
      const [expanded, setExpanded] = useState({});
      const [seededCwd, setSeededCwd] = useState(null);
      const [order, setOrder] = useState({ nodes: {}, rules: {} });
      const [drag, setDrag] = useState(null);
      const [dropHint, setDropHint] = useState(null);

      const load = useCallback(function (targetCwd) {
        if (!targetCwd) return;
        return callApi('state', undefined, targetCwd).then(function (next) {
          setData(next);
          setOrder(next.order && next.order.nodes ? next.order : { nodes: {}, rules: {} });
          setError('');
        }).catch(function (cause) {
          setError(cause.message || String(cause));
        });
      }, []);

      useEffect(function () {
        setData(null);
        setView({ mode: 'list', id: null });
        setExpanded({});
        setSeededCwd(null);
        load(cwd);
      }, [cwd, load]);

      useEffect(function () {
        function onVisible() {
          if (document.visibilityState === 'visible') load(cwd);
        }
        document.addEventListener('visibilitychange', onVisible);
        return function () { document.removeEventListener('visibilitychange', onVisible); };
      }, [cwd, load]);

      const rules = data ? data.rules : [];

      const tree = useMemo(function () { return buildTree(rules); }, [rules]);

      // 数据首次到达时把第一层展开，之后保留用户的手动开合。
      useEffect(function () {
        if (!data || seededCwd === cwd) return;
        const next = {};
        tree.children.forEach(function (_child, name) { next[name] = true; });
        setExpanded(next);
        setSeededCwd(cwd);
      }, [data, tree, cwd, seededCwd]);

      /** 某个父路径下的直接子节点名。 */
      function nodeKeysOf(parentPath) {
        const node = tree.index.get(parentPath);
        return node ? Array.from(node.children.keys()) : [];
      }

      /** 某个 tag 路径下挂的规则 id。 */
      function ruleKeysOf(parentPath) {
        const node = tree.index.get(parentPath);
        return node ? node.rules.map(function (rule) { return rule.id; }) : [];
      }

      /** 子树里的规则总数（分组行右侧的小计数）。 */
      function subtreeCount(node) {
        let total = node.rules.length;
        node.children.forEach(function (child) { total += subtreeCount(child); });
        return total;
      }

      function startNew() {
        setDraft(Object.assign({}, EMPTY_DRAFT));
        setView({ mode: 'edit', id: 'new' });
      }

      function startEdit(rule) {
        setDraft({
          tag: rule.tag,
          title: rule.title,
          scenario: rule.scenario,
          positive: (rule.positive || []).join('\n'),
          negative: (rule.negative || []).join('\n'),
          checklist: (rule.checklist || []).join('\n'),
        });
        setView({ mode: 'edit', id: rule.id });
      }

      function save() {
        const payload = {
          tag: draft.tag,
          title: draft.title,
          scenario: draft.scenario,
          positive: linesOf(draft.positive),
          negative: linesOf(draft.negative),
          checklist: linesOf(draft.checklist),
        };
        if (view.id !== 'new') payload.id = view.id;
        setBusy(true);
        callApi('rule', payload, cwd).then(function (result) {
          setBusy(false);
          setView({ mode: result.rule ? 'detail' : 'list', id: result.rule ? result.rule.id : null });
          return load(cwd);
        }).catch(function (cause) {
          setBusy(false);
          setError(cause.message || String(cause));
        });
      }

      function remove(id) {
        if (!window.confirm('删除这条规则？删除后不可恢复。')) return;
        setBusy(true);
        callApi('delete', { id: id }, cwd).then(function () {
          setBusy(false);
          setView({ mode: 'list', id: null });
          return load(cwd);
        }).catch(function (cause) {
          setBusy(false);
          setError(cause.message || String(cause));
        });
      }

      const head = h('div', { className: 'dpr-topbar' },
        h('div', { className: 'dpr-title-block' },
          h('div', { className: 'dpr-title-line' },
            h('span', { className: 'dpr-title' }, '项目规范'),
            h('span', { className: 'dpr-count-pill' }, '现有' + rules.length + '条'),
          ),
          h('div', { className: 'dpr-workspace' },
            h('span', { className: 'dpr-workspace-icon' }, icon('folder', 12)),
            h('span', { className: 'dpr-workspace-text' }, workspaceLabel(cwd)),
          ),
        ),
        h('button', {
          type: 'button', className: 'dpr-icon-btn', title: '刷新', 'aria-label': '刷新',
          onClick: function () { load(cwd); },
        }, icon('refresh', 15)),
        h('button', { type: 'button', className: 'dpr-primary-btn', onClick: startNew },
          icon('plus', 13), '新建'),
      );

      if (!cwd) {
        return h('div', { className: 'dpr-root' },
          h('div', { className: 'dpr-view' },
            head,
            h('div', { className: 'dpr-state' }, '还没有取到当前会话的工作目录。'),
          ),
        );
      }
      if (error) {
        return h('div', { className: 'dpr-root' },
          h('div', { className: 'dpr-view' },
            head,
            h('div', { className: 'dpr-error-card' }, icon('alert', 15), h('span', null, error)),
          ),
        );
      }
      if (data === null) {
        return h('div', { className: 'dpr-root' },
          h('div', { className: 'dpr-view' },
            head,
            h('div', { className: 'dpr-state' },
              h('span', { className: 'dpr-spinner' }),
              h('span', null, '加载中…'),
            ),
          ),
        );
      }

      function backToList() { setView({ mode: 'list', id: null }); }

      // 详情页 / 编辑页：整块替换，带返回
      if (view.mode === 'detail') {
        const rule = rules.filter(function (item) { return item.id === view.id; })[0];
        if (!rule) {
          return h('div', { className: 'dpr-root' },
            h('div', { className: 'dpr-view' },
              h('div', { className: 'dpr-topbar' },
                h('button', { type: 'button', className: 'dpr-back-btn', onClick: backToList },
                  icon('chevron', 12), '返回'),
              ),
              h('div', { className: 'dpr-state' }, '这条规则已经不在了。'),
            ),
          );
        }
        return h('div', { className: 'dpr-root' },
          h('div', { className: 'dpr-view' },
            h('div', { className: 'dpr-topbar' },
              h('button', { type: 'button', className: 'dpr-back-btn', onClick: backToList },
                icon('chevron', 12), '返回'),
              h('span', { className: 'dpr-spacer' }),
              h('button', { type: 'button', className: 'dpr-secondary-btn', onClick: function () { startEdit(rule); } }, '编辑'),
            ),
            h('div', { className: 'dpr-detail' },
              h('h2', { className: 'dpr-detail-title' }, rule.title),
              h('div', { className: 'dpr-tag-row' }, h('span', { className: 'dpr-tag-pill' }, rule.tag)),
              rule.scenario ? h('div', { className: 'dpr-card dpr-scenario-card' },
                h('div', { className: 'dpr-card-eyebrow' }, '适用场景'),
                h('p', { className: 'dpr-scenario' }, rule.scenario),
              ) : null,
              h(Section, { label: '正例', tone: 'good', items: rule.positive }),
              h(Section, { label: '反例', tone: 'bad', items: rule.negative }),
              h(Section, { label: '检查清单', tone: 'check', items: rule.checklist }),
              h('div', { className: 'dpr-actions' },
                h('button', {
                  type: 'button', className: 'dpr-danger-btn', onClick: function () { remove(rule.id); }, disabled: busy,
                }, icon('trash', 13), '删除'),
                h('span', { className: 'dpr-detail-id' }, rule.id),
              ),
            ),
          ),
        );
      }

      if (view.mode === 'edit') {
        function field(name, label, multiline, placeholder) {
          return h('div', { className: 'dpr-field' },
            h('span', { className: 'dpr-field-label' }, label),
            h(multiline ? 'textarea' : 'input', {
              className: multiline ? 'dpr-textarea' : 'dpr-input',
              value: draft[name],
              placeholder: placeholder,
              onChange: function (event) {
                const next = Object.assign({}, draft);
                next[name] = event.target.value;
                setDraft(next);
              },
            }),
          );
        }
        return h('div', { className: 'dpr-root' },
          h('div', { className: 'dpr-view' },
            h('div', { className: 'dpr-topbar' },
              h('button', {
                type: 'button', className: 'dpr-back-btn', disabled: busy,
                onClick: function () {
                  setView(view.id === 'new' ? { mode: 'list', id: null } : { mode: 'detail', id: view.id });
                },
              }, icon('chevron', 12), '返回'),
              h('span', { className: 'dpr-spacer' }),
              h('button', { type: 'button', className: 'dpr-primary-btn', onClick: save, disabled: busy }, '保存'),
            ),
            h('div', { className: 'dpr-detail' },
              h('div', { className: 'dpr-card dpr-form-card' },
                field('tag', 'tag（点号分层）', false, '接口.错误处理'),
                field('title', '标题', false, '接口错误统一走 errorHandler'),
                field('scenario', '适用场景', true, '什么时候该用这条规则'),
                field('positive', '正例（每行一条）', true, '统一走 errorHandler 后 toast'),
                field('negative', '反例（每行一条）', true, '裸 try/catch 吞掉错误'),
                field('checklist', '检查清单（每行一条）', true, '禁止裸 try/catch'),
              ),
            ),
          ),
        );
      }

      // 列表页
      /** 按保存的顺序排；没排过的按拼音排在后面。 */
      function arrange(keys, saved) {
        const list = keys.slice();
        if (!Array.isArray(saved) || saved.length === 0) {
          return list.sort(function (a, b) { return a.localeCompare(b, 'zh'); });
        }
        const rank = new Map();
        saved.forEach(function (key, index) { rank.set(key, index); });
        return list.sort(function (a, b) {
          const ra = rank.has(a) ? rank.get(a) : Number.MAX_SAFE_INTEGER;
          const rb = rank.has(b) ? rank.get(b) : Number.MAX_SAFE_INTEGER;
          return ra === rb ? a.localeCompare(b, 'zh') : ra - rb;
        });
      }

      /** 落盘一次新顺序（本地先变，失败再回滚提示）。 */
      function commitOrder(kind, parentPath, keys) {
        const next = {
          nodes: Object.assign({}, order.nodes),
          rules: Object.assign({}, order.rules),
        };
        if (kind === 'node') next.nodes[parentPath] = keys;
        else next.rules[parentPath] = keys;
        setOrder(next);
        callApi('order', { order: next }, cwd).catch(function (cause) {
          setError('顺序没存上：' + (cause.message || String(cause)));
          load(cwd);
        });
      }

      /**
       * 松手：把 drag.key 插到 targetKey 的上方或下方。
       * @param side - 'before' 插在 target 前面；'after' 插在后面。
       */
      function dropAt(kind, parentPath, keys, targetKey, side) {
        const moving = drag;
        setDrag(null);
        setDropHint(null);
        if (!moving || moving.kind !== kind || moving.parent !== parentPath) return;
        if (moving.key === targetKey) return;
        const from = keys.indexOf(moving.key);
        const to = keys.indexOf(targetKey);
        if (from < 0 || to < 0) return;
        let insert = to + (side === 'after' ? 1 : 0);
        if (from < insert) insert -= 1;
        if (from === insert) return;
        const next = keys.slice();
        next.splice(from, 1);
        next.splice(insert, 0, moving.key);
        commitOrder(kind, parentPath, next);
      }

      /** 路径的父路径（顶层为 ''）。 */
      function parentOfPath(path) {
        const dot = path.lastIndexOf('.');
        return dot < 0 ? '' : path.slice(0, dot);
      }

      /** 路径最后一段。 */
      function lastSegment(path) {
        const dot = path.lastIndexOf('.');
        return dot < 0 ? path : path.slice(dot + 1);
      }

      /**
       * 一棵子树里最后一行可见的 dropId（按当前折叠状态算）。
       * 顶层节点往后拖，线要画在它整棵子树的下沿，而不是它和第一个子节点之间。
       */
      function lastVisibleId(path) {
        const node = tree.index.get(path);
        if (!node || expanded[path] !== true) return 'n-' + path;
        const names = arrange(Array.from(node.children.keys()), order.nodes[path]);
        if (names.length > 0) {
          const lastChild = node.children.get(names[names.length - 1]);
          return lastVisibleId(lastChild.path);
        }
        const ruleIds = arrange(node.rules.map(function (rule) { return rule.id; }), order.rules[path]);
        return ruleIds.length > 0 ? 'r-' + ruleIds[ruleIds.length - 1] : 'n-' + path;
      }

      /**
       * 把「光标所在行」解析成一次合法的同级落点。
       * 拖节点时，光标落在别的分支的子孙行上，等价于落在那个祖先的子树之后。
       * @returns 命中时有 dropId（画线的行）、key（排序键）、side；否则 undefined。
       */
      function resolveDrop(event, kind, levelPath, dropId) {
        if (!drag) return undefined;
        const rect = event.currentTarget.getBoundingClientRect();
        const half = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';

        // 同级：直接按上下半判断
        if (drag.kind === kind && drag.parent === parentOfPath(levelPath)) {
          const key = kind === 'node' ? lastSegment(levelPath) : dropId.slice(2);
          if (key === drag.key) return undefined;
          // 节点往后插 = 整棵子树之后，线跟着挪到子树末尾
          if (kind === 'node' && half === 'after') {
            return { dropId: lastVisibleId(levelPath), key: key, side: 'after' };
          }
          return { dropId: dropId, key: key, side: half };
        }

        // 拖节点落在子孙行上：归到最近的同级祖先之后
        if (drag.kind === 'node') {
          let path = levelPath;
          while (path !== '') {
            if (parentOfPath(path) === drag.parent) {
              const key = lastSegment(path);
              if (key === drag.key) return undefined;
              return { dropId: lastVisibleId(path), key: key, side: 'after' };
            }
            path = parentOfPath(path);
          }
        }
        return undefined;
      }

      /**
       * @param kind - 'node' | 'rule'
       * @param parentPath - 同级比较用的父级路径
       * @param key - 排序键（节点名 / 规则 id）
       * @param levelPath - 这一行代表的节点路径（规则行用其 tag 路径）
       * @param dropId - 这一行自己的标识
       */
      function dragProps(kind, parentPath, key, levelPath, dropId) {
        return {
          draggable: true,
          onDragStart: function (event) {
            setDrag({ kind: kind, parent: parentPath, key: key });
            try {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', key);
            } catch (ignored) { /* Firefox 需要 setData，失败不影响 */ }
          },
          onDragEnd: function () { setDrag(null); setDropHint(null); },
          onDragOver: function (event) {
            const target = resolveDrop(event, kind, levelPath, dropId);
            if (!target) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            if (!dropHint || dropHint.dropId !== target.dropId
              || dropHint.side !== target.side || dropHint.anchor !== dropId) {
              setDropHint({ dropId: target.dropId, side: target.side, anchor: dropId });
            }
          },
          onDragLeave: function () {
            if (dropHint && dropHint.anchor === dropId) setDropHint(null);
          },
          onDrop: function (event) {
            const target = resolveDrop(event, kind, levelPath, dropId);
            if (!target) return;
            event.preventDefault();
            onDropInto(kind, parentPath, target.key, target.side);
          },
        };
      }

      /** 行上的落点指示：按解析出的落点画上沿或下沿。 */
      function dropClass(id) {
        if (!dropHint || dropHint.dropId !== id) return '';
        return dropHint.side === 'before' ? ' dpr-drop-before' : ' dpr-drop-after';
      }

      /** 一条规则对应的行（树里最深的那层）。 */
      function ruleRow(rule, depth, parentPath, keys, index) {
        const dragging = drag && drag.kind === 'rule' && drag.parent === parentPath && drag.key === rule.id;
        return h('div', Object.assign({
          key: 'r-' + rule.id,
          className: 'dpr-rule' + (dragging ? ' dpr-dragging' : '') + dropClass('r-' + rule.id),
          style: { paddingLeft: (20 + depth * 16) + 'px' },
          onClick: function () { setView({ mode: 'detail', id: rule.id }); },
        }, dragProps('rule', parentPath, rule.id, parentPath, 'r-' + rule.id)),
          h('span', { className: 'dpr-rule-title' }, rule.title),
          h('span', { className: 'dpr-disclosure' }, icon('chevron', 11)),
        );
      }

      /** 递归渲染子树：分组行开合，深度决定缩进；顶层分组各包成一张卡片。 */
      function renderNodes(node, depth) {
        const names = arrange(Array.from(node.children.keys()), order.nodes[node.path]);
        const out = [];
        names.forEach(function (name) {
          const child = node.children.get(name);
          const open = expanded[child.path] === true;
          const dragging = drag && drag.kind === 'node' && drag.parent === node.path && drag.key === name;
          const total = subtreeCount(child);
          const rows = [h('div', Object.assign({
            key: 'n-' + child.path,
            className: 'dpr-group-head' + (dragging ? ' dpr-dragging' : '') + dropClass('n-' + child.path),
            style: { paddingLeft: (10 + depth * 16) + 'px' },
            onClick: function () {
              const next = Object.assign({}, expanded);
              next[child.path] = !open;
              setExpanded(next);
            },
          }, dragProps('node', node.path, name, child.path, 'n-' + child.path)),
            h('span', { className: 'dpr-caret' + (open ? ' dpr-caret-open' : '') }, icon('chevron', 11)),
            h('span', { className: 'dpr-group-name' }, name),
            total > 0 ? h('span', { className: 'dpr-group-count' }, String(total)) : null,
          )];
          if (open) {
            const ruleKeys = child.rules.map(function (rule) { return rule.id; });
            const orderedRuleKeys = arrange(ruleKeys, order.rules[child.path]);
            const byId = new Map();
            child.rules.forEach(function (rule) { byId.set(rule.id, rule); });
            orderedRuleKeys.forEach(function (id, index) {
              const rule = byId.get(id);
              if (rule) rows.push(ruleRow(rule, depth + 1, child.path, orderedRuleKeys, index));
            });
            rows.push.apply(rows, renderNodes(child, depth + 1));
          }
          if (depth === 0) {
            out.push(h('div', { key: 'card-' + child.path, className: 'dpr-card dpr-group-card' }, rows));
          } else {
            out.push.apply(out, rows);
          }
        });
        return out;
      }

      /** 放置回调（在 dragProps 里引用，声明提前到调用点之前）。 */
      function onDropInto(kind, parentPath, targetKey, side) {
        const keys = kind === 'node'
          ? arrange(Array.from(nodeKeysOf(parentPath)), order.nodes[parentPath])
          : arrange(ruleKeysOf(parentPath), order.rules[parentPath]);
        dropAt(kind, parentPath, keys, targetKey, side);
      }

      const body = tree.children.size === 0
        ? h('div', { className: 'dpr-empty-wrap' },
          h('div', { className: 'dpr-empty-card' },
            h('div', { className: 'dpr-empty-icon' }, icon('doc', 24)),
            h('div', { className: 'dpr-empty-title' }, '本工作区还没有规则'),
            h('div', { className: 'dpr-empty-desc' }, '可以让 AI 用 add_rule 落盘，或点上面的「新建」。'),
            h('button', {
              type: 'button', className: 'dpr-primary-btn dpr-empty-action', onClick: startNew,
            }, icon('plus', 13), '新建规则'),
          ))
        : h('div', { className: 'dpr-content' }, renderNodes(tree, 0));

      return h('div', { className: 'dpr-root' },
        h('div', { className: 'dpr-view' },
          head,
          body,
        ),
      );
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(function () {
          return mountStyle();
        }, 'project-rules: styles');

        ctx.effect(function () {
          return ctx.sidebarRightTabs.register({
            id: ID,
            kind: KIND,
            title: function () { return '项目规范'; },
            // 兜底入口：万一自动补页签没生效，还能从「开始」页的卡片点开。
            guide: [{
              id: 'project-rules',
              order: 5,
              title: function () { return '项目规范'; },
              description: function () { return '当前项目的规范规则库'; },
            }],
          });
        }, 'project-rules: tab type');

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.right.pane.tab', function () {
            return ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ID }, ProjectRulesPanel);
          });
        }, 'project-rules: tab body');

        // 页签常驻：会话被切到屏幕时补一个（已有则跳过）。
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
        }, 'project-rules: keep tab');
      },
    };
  },
});
