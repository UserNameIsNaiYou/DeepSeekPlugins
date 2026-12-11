/**
 * Client 半边：右侧栏「项目规范」标签页。
 *
 * - 页签自动常驻：订阅 `sidebarRight.mounted`，会话被切到屏幕时若该会话还没有
 *   这个页签就补一个，于是右栏一打开就是「开始 + 项目规范」。
 * - 内容跟会话走：正文读 `useSessions` 给出的 cwd，换对话即换库。
 * - 版面：列表 / 详情 / 编辑三态整块替换，避免展开时把列表顶跑。
 *
 * 主题只用 DSH 真实存在的 alias token，不自造浅色兜底（否则深色主题下会白底白字）。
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

    const s = {
      root: {
        display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
        fontSize: '13px', color: 'var(--dsw-alias-label-primary)', background: 'transparent',
      },
      bar: {
        display: 'flex', alignItems: 'center', gap: '8px',
        padding: '10px 12px 8px',
      },
      barText: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0, flex: 1 },
      titleLine: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 },
      title: { fontSize: '13px', fontWeight: 600, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      titleCount: { flexShrink: 0, fontSize: '11px', color: 'var(--dsw-alias-label-caption)', lineHeight: 1.2 },
      meta: {
        display: 'flex', alignItems: 'center', gap: '10px',
        fontSize: '11px', color: 'var(--dsw-alias-label-caption)', lineHeight: 1.2,
      },
      iconBtn: {
        width: '24px', height: '24px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: 'none', borderRadius: 'var(--dsw-radius-sm, 6px)', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer', fontSize: '13px', padding: 0,
      },
      addBtn: {
        display: 'inline-flex', alignItems: 'center', gap: '4px',
        height: '24px', padding: '0 10px', borderRadius: '999px', border: 'none',
        background: 'var(--dsw-alias-state-business-primary)', color: 'var(--dsw-alias-label-primary-inverted)',
        cursor: 'pointer', font: 'inherit', fontSize: '11px', fontWeight: 600,
      },
      scroll: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 6px 12px' },
      groupHead: {
        display: 'flex', alignItems: 'center', gap: '6px',
        padding: '9px 6px 5px', cursor: 'pointer', userSelect: 'none',
      },
      groupName: { flex: 1, minWidth: 0, fontSize: '11px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      caret: { width: '9px', flexShrink: 0, fontSize: '9px', lineHeight: 1, color: 'var(--dsw-alias-label-caption)' },
      rule: {
        display: 'flex', alignItems: 'center', gap: '8px', height: '34px', padding: '0 6px 0 10px',
        borderRadius: 'var(--dsw-radius-sm, 6px)', cursor: 'pointer',
        borderLeft: '2px solid transparent',
      },
      ruleHover: { background: 'var(--dsw-alias-interactive-bg-hover)' },
      ruleTitle: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '13px' },
      // 详情 / 编辑
      detailHead: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px 6px' },
      back: {
        display: 'inline-flex', alignItems: 'center', gap: '4px', height: '24px', padding: '0 8px',
        border: 'none', borderRadius: '999px', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer', font: 'inherit', fontSize: '11px',
      },
      detailBody: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 12px 16px', display: 'grid', gap: '12px', alignContent: 'start' },
      detailTitle: { fontSize: '14px', fontWeight: 600, lineHeight: 1.45, margin: 0 },
      tagPill: {
        display: 'inline-block', fontSize: '10px', padding: '2px 8px', borderRadius: '999px',
        color: 'var(--dsw-alias-label-caption)',
        background: 'color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent)',
      },
      scenario: { margin: 0, fontSize: '12px', lineHeight: 1.65, color: 'var(--dsw-alias-label-secondary)' },
      block: { display: 'grid', gap: '4px' },
      blockHead: {
        display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', userSelect: 'none',
        fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em',
        color: 'var(--dsw-alias-label-caption)', textTransform: 'uppercase',
      },
      item: { margin: 0, paddingLeft: '14px', position: 'relative', fontSize: '12px', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)' },
      dot: { position: 'absolute', left: '3px', top: '0', color: 'var(--dsw-alias-label-caption)' },
      actions: { display: 'flex', gap: '8px', alignItems: 'center', paddingTop: '2px' },
      btn: {
        height: '26px', padding: '0 12px', borderRadius: '999px', cursor: 'pointer', font: 'inherit', fontSize: '11px',
        border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'var(--dsw-alias-label-primary)',
      },
      btnPrimary: {
        height: '26px', padding: '0 14px', borderRadius: '999px', cursor: 'pointer', font: 'inherit', fontSize: '11px', fontWeight: 600,
        border: 'none', background: 'var(--dsw-alias-state-business-primary)', color: 'var(--dsw-alias-label-primary-inverted)',
      },
      btnDanger: {
        height: '26px', padding: '0 12px', borderRadius: '999px', cursor: 'pointer', font: 'inherit', fontSize: '11px',
        border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent', color: 'var(--dsw-alias-label-caption)',
      },
      form: { display: 'grid', gap: '10px' },
      field: { display: 'grid', gap: '3px' },
      label: { fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--dsw-alias-label-caption)', textTransform: 'uppercase' },
      input: {
        width: '100%', height: '28px', padding: '0 9px', boxSizing: 'border-box',
        borderRadius: 'var(--dsw-radius-sm, 6px)', font: 'inherit', fontSize: '12px',
        border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent',
        color: 'var(--dsw-alias-label-primary)', outline: 'none',
      },
      textarea: {
        width: '100%', minHeight: '56px', padding: '6px 9px', boxSizing: 'border-box', resize: 'vertical',
        borderRadius: 'var(--dsw-radius-sm, 6px)', font: 'inherit', fontSize: '12px', lineHeight: 1.5,
        border: '1px solid var(--dsw-alias-border-l3)', background: 'transparent',
        color: 'var(--dsw-alias-label-primary)', outline: 'none',
      },
      empty: { padding: '28px 16px', textAlign: 'center', display: 'grid', gap: '8px', color: 'var(--dsw-alias-label-caption)', fontSize: '12px', lineHeight: 1.7 },
      error: { margin: '8px 12px', padding: '8px 10px', borderRadius: 'var(--dsw-radius-sm, 6px)', fontSize: '11px', color: 'var(--dsw-alias-label-primary)', background: 'color-mix(in srgb, #d9534f 16%, transparent)' },
    };

    /** 一条规则的折叠段。 */
    function Section(props) {
      const [open, setOpen] = useState(true);
      const items = props.items || [];
      if (items.length === 0) return null;
      return h('div', { style: s.block },
        h('div', { style: s.blockHead, onClick: function () { setOpen(!open); } },
          h('span', null, (open ? '▾ ' : '▸ ') + props.label),
          h('span', { style: { opacity: 0.6, fontWeight: 400 } }, String(items.length)),
        ),
        open ? items.map(function (text, index) {
          return h('p', { key: index, style: s.item }, h('span', { style: s.dot }, '·'), text);
        }) : null,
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

      const head = h('div', { style: s.bar },
        h('div', { style: s.barText },
          h('span', { style: s.titleLine },
            h('span', { style: s.title }, workspaceLabel(cwd) + '项目规范'),
            h('span', { style: s.titleCount }, '现有' + rules.length + '条'),
          ),
        ),
        h('button', { type: 'button', style: s.iconBtn, title: '刷新', onClick: function () { load(cwd); } }, '⟳'),
        h('button', { type: 'button', style: s.addBtn, onClick: startNew }, '新建'),
      );

      if (!cwd) {
        return h('div', { style: s.root }, head, h('div', { style: s.empty }, '还没有取到当前会话的工作目录。'));
      }
      if (error) {
        return h('div', { style: s.root }, head, h('div', { style: s.error }, error));
      }
      if (data === null) {
        return h('div', { style: s.root }, head, h('div', { style: s.empty }, '加载中…'));
      }

      // 详情页 / 编辑页：整块替换，带返回
      if (view.mode === 'detail') {
        const rule = rules.filter(function (item) { return item.id === view.id; })[0];
        if (!rule) {
          return h('div', { style: s.root },
            h('div', { style: s.detailHead },
              h('button', { type: 'button', style: s.back, onClick: function () { setView({ mode: 'list', id: null }); } }, '← 返回'),
            ),
            h('div', { style: s.empty }, '这条规则已经不在了。'),
          );
        }
        return h('div', { style: s.root },
          h('div', { style: s.detailHead },
            h('button', { type: 'button', style: s.back, onClick: function () { setView({ mode: 'list', id: null }); } }, '← 返回'),
            h('span', { style: { flex: 1 } }),
            h('button', { type: 'button', style: s.btn, onClick: function () { startEdit(rule); } }, '编辑'),
          ),
          h('div', { style: s.detailBody },
            h('p', { style: s.detailTitle }, rule.title),
            h('div', null, h('span', { style: s.tagPill }, rule.tag)),
            rule.scenario ? h('p', { style: s.scenario }, rule.scenario) : null,
            h(Section, { label: '正例', items: rule.positive }),
            h(Section, { label: '反例', items: rule.negative }),
            h(Section, { label: '检查清单', items: rule.checklist }),
            h('div', { style: s.actions },
              h('button', { type: 'button', style: s.btnDanger, onClick: function () { remove(rule.id); }, disabled: busy }, '删除'),
              h('span', { style: Object.assign({}, s.meta, { marginLeft: 'auto' }) }, rule.id),
            ),
          ),
        );
      }

      if (view.mode === 'edit') {
        function field(name, label, multiline) {
          return h('div', { style: s.field },
            h('span', { style: s.label }, label),
            h(multiline ? 'textarea' : 'input', {
              style: multiline ? s.textarea : s.input,
              value: draft[name],
              onChange: function (event) {
                const next = Object.assign({}, draft);
                next[name] = event.target.value;
                setDraft(next);
              },
            }),
          );
        }
        return h('div', { style: s.root },
          h('div', { style: s.detailHead },
            h('button', {
              type: 'button', style: s.back, disabled: busy,
              onClick: function () { setView(view.id === 'new' ? { mode: 'list', id: null } : { mode: 'detail', id: view.id }); },
            }, '← 返回'),
            h('span', { style: { flex: 1 } }),
            h('button', { type: 'button', style: s.btnPrimary, onClick: save, disabled: busy }, '保存'),
          ),
          h('div', { style: s.detailBody },
            h('div', { style: s.form },
              field('tag', 'tag（点号分层）', false),
              field('title', '标题', false),
              field('scenario', '适用场景', true),
              field('positive', '正例（每行一条）', true),
              field('negative', '反例（每行一条）', true),
              field('checklist', '检查清单（每行一条）', true),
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

      /** 行上的指示线：按解析出的落点画上沿或下沿。 */
      function dropShadow(id) {
        if (!dropHint || dropHint.dropId !== id) return 'none';
        return dropHint.side === 'before'
          ? 'inset 0 2px 0 0 var(--dsw-alias-state-business-primary)'
          : 'inset 0 -2px 0 0 var(--dsw-alias-state-business-primary)';
      }

      /** 一条规则对应的行（树里最深的那层）。 */
      function ruleRow(rule, depth, parentPath, keys, index) {
        return h('div', Object.assign({
          key: 'r-' + rule.id,
          style: Object.assign({}, s.rule, {
            paddingLeft: (20 + depth * 16) + 'px',
            boxShadow: dropShadow('r-' + rule.id),
          }),
          onMouseEnter: function (event) {
            event.currentTarget.style.background = 'var(--dsw-alias-interactive-bg-hover)';
          },
          onMouseLeave: function (event) {
            event.currentTarget.style.background = 'transparent';
          },
          onClick: function () { setView({ mode: 'detail', id: rule.id }); },
        }, dragProps('rule', parentPath, rule.id, parentPath, 'r-' + rule.id)),
          h('span', { style: s.ruleTitle }, rule.title),
        );
      }

      /** 递归渲染子树：分组行开合，深度决定缩进。 */
      function renderNodes(node, depth) {
        const names = arrange(Array.from(node.children.keys()), order.nodes[node.path]);
        const rows = [];
        names.forEach(function (name) {
          const child = node.children.get(name);
          const open = expanded[child.path] === true;
          rows.push(h('div', Object.assign({
            key: 'n-' + child.path,
            style: Object.assign({}, s.groupHead, {
              padding: '6px 6px',
              paddingLeft: (8 + depth * 16) + 'px',
              boxShadow: dropShadow('n-' + child.path),
            }),
            onClick: function () {
              const next = Object.assign({}, expanded);
              next[child.path] = !open;
              setExpanded(next);
            },
          }, dragProps('node', node.path, name, child.path, 'n-' + child.path)),
            h('span', { style: s.caret }, open ? '▾' : '▸'),
            h('span', { style: s.groupName }, name),
          ));
          if (!open) return;
          const ruleKeys = child.rules.map(function (rule) { return rule.id; });
          const orderedRuleKeys = arrange(ruleKeys, order.rules[child.path]);
          const byId = new Map();
          child.rules.forEach(function (rule) { byId.set(rule.id, rule); });
          orderedRuleKeys.forEach(function (id, index) {
            const rule = byId.get(id);
            if (rule) rows.push(ruleRow(rule, depth + 1, child.path, orderedRuleKeys, index));
          });
          rows.push.apply(rows, renderNodes(child, depth + 1));
        });
        return rows;
      }

      /** 放置回调（在 dragProps 里引用，声明提前到调用点之前）。 */
      function onDropInto(kind, parentPath, targetKey, side) {
        const keys = kind === 'node'
          ? arrange(Array.from(nodeKeysOf(parentPath)), order.nodes[parentPath])
          : arrange(ruleKeysOf(parentPath), order.rules[parentPath]);
        dropAt(kind, parentPath, keys, targetKey, side);
      }

      const body = tree.children.size === 0
        ? h('div', { style: s.empty },
          h('div', null, '本工作区还没有规则。'),
          h('div', { style: { fontSize: '11px' } }, '可以让 AI 用 add_rule 落盘，或点上面的「新建」。'))
        : renderNodes(tree, 0);

      return h('div', { style: s.root },
        head,
        h('div', { style: s.scroll }, body),
      );
    }

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight'],
      apply(ctx) {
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
