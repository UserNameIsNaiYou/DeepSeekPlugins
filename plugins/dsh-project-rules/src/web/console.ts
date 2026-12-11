/**
 * 管理台单页（自包含 HTML + CSS + 原生 JS，零外部依赖）。
 * 左：tag 树（命中热力、0 命中标灰）+ 回收站；右：六字段表单直落盘。
 * @module
 */

/** 渲染管理台 HTML。 */
export function renderConsoleHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>项目规范规则库 · 管理台</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; font: 14px/1.55 -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
    background: #f6f7f9; color: #1c1e21;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #1a1b1e; color: #e6e6e6; }
    .panel { background: #24262b !important; border-color: #34363c !important; }
    input, textarea, button, select { background: #1f2126 !important; color: #e6e6e6 !important; border-color: #3a3d44 !important; }
    .node:hover { background: #2e3138 !important; }
    .node.active { background: #33415c !important; }
  }
  header {
    display: flex; align-items: center; gap: 12px; padding: 10px 16px;
    border-bottom: 1px solid #e3e5e8; background: #fff; position: sticky; top: 0; z-index: 5;
  }
  main { display: grid; grid-template-columns: 340px 1fr; gap: 14px; padding: 14px; align-items: start; }
  .panel { background: #fff; border: 1px solid #e3e5e8; border-radius: 10px; }
  .tree { max-height: calc(100vh - 120px); overflow: auto; padding: 8px; }
  .node { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; cursor: pointer; }
  .node:hover { background: #f0f2f5; }
  .node.active { background: #e8f0fe; }
  .node .tag { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .badge { font-size: 11px; padding: 0 6px; border-radius: 9px; background: #eef1f4; color: #57606a; }
  .badge.hot { background: #ffe8cc; color: #a5560f; }
  .badge.cold { background: #f0f0f0; color: #999; }
  .dim { opacity: .45; }
  form { padding: 14px 16px; display: grid; gap: 10px; }
  label { font-size: 12px; color: #57606a; display: block; margin-bottom: 4px; }
  input, textarea {
    width: 100%; padding: 7px 9px; border: 1px solid #d6d9de; border-radius: 7px; font: inherit; background: #fff;
  }
  textarea { resize: vertical; min-height: 62px; font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 13px; }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  button {
    padding: 7px 13px; border-radius: 7px; border: 1px solid #d6d9de; background: #fff; cursor: pointer; font: inherit;
  }
  button.primary { background: #1f6feb; border-color: #1f6feb; color: #fff; }
  button.danger { color: #b3261e; border-color: #f0c8c4; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .muted { color: #6a737d; font-size: 12px; }
  .trash-item { display: flex; gap: 8px; align-items: center; padding: 5px 8px; border-radius: 6px; }
  .trash-item:hover { background: #f0f2f5; }
  .empty { padding: 16px; color: #6a737d; }
  .err { color: #b3261e; font-size: 12px; }
  h3 { margin: 0; padding: 10px 12px 0; font-size: 13px; color: #57606a; font-weight: 600; }
</style>
</head>
<body>
<header>
  <strong>项目规范规则库</strong>
  <span class="muted" id="ws">加载中…</span>
  <span style="flex:1"></span>
  <button id="new">+ 新建规则</button>
  <button id="refresh">刷新</button>
</header>
<main>
  <div>
    <div class="panel tree" id="tree"></div>
    <div class="panel" style="margin-top:12px">
      <h3>回收站</h3>
      <div id="trash" class="tree" style="max-height:220px"></div>
    </div>
  </div>
  <div class="panel">
    <form id="form">
      <div class="row">
        <div><label>tag（点号分层，支持中文）</label><input id="f-tag" placeholder="接口.错误处理"></div>
        <div><label>标题（tag 树上的一句话说明）</label><input id="f-title" placeholder="接口错误统一走 errorHandler"></div>
      </div>
      <div><label>适用场景</label><textarea id="f-scenario"></textarea></div>
      <div class="row">
        <div><label>正例（每行一条）</label><textarea id="f-positive"></textarea></div>
        <div><label>反例（每行一条）</label><textarea id="f-negative"></textarea></div>
      </div>
      <div><label>检查清单（每行一条）</label><textarea id="f-checklist" style="min-height:96px"></textarea></div>
      <div class="actions">
        <button class="primary" id="save" type="button">保存</button>
        <button class="danger" id="del" type="button">软删到回收站</button>
        <span class="muted" id="meta"></span>
      </div>
      <div class="err" id="error"></div>
    </form>
  </div>
</main>
<script>
(function () {
  var TOKEN = new URLSearchParams(location.search).get('token') || '';
  var state = { rules: [], stats: {}, trash: [], workspace: null, current: null };

  function api(path, body) {
    var url = '/project-rules/api/' + path + '?token=' + encodeURIComponent(TOKEN);
    var init = body === undefined ? {} : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    };
    return fetch(url, init).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));
        return data;
      });
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function heatClass(count) {
    if (count === 0) return 'badge cold';
    if (count >= 5) return 'badge hot';
    return 'badge';
  }

  function renderTree() {
    var container = document.getElementById('tree');
    container.textContent = '';
    if (state.rules.length === 0) {
      container.appendChild(el('div', 'empty', '规则库为空。点右上角「新建规则」开始，或在对话里用「提炼规则」沉淀。'));
      return;
    }
    var byTag = {};
    state.rules.forEach(function (rule) {
      (byTag[rule.tag] = byTag[rule.tag] || []).push(rule);
    });
    var tags = Object.keys(byTag).sort();
    tags.forEach(function (tag) {
      var group = el('div');
      group.appendChild(el('div', 'node dim', '- ' + tag));
      byTag[tag].forEach(function (rule) {
        var stat = state.stats[rule.id];
        var count = stat ? stat.count : 0;
        var node = el('div', 'node' + (state.current === rule.id ? ' active' : ''));
        node.appendChild(el('span', 'tag', (count === 0 ? '' : '') + rule.title));
        node.appendChild(el('span', heatClass(count), count === 0 ? '0 次' : count + ' 次'));
        node.title = tag + ' · ' + rule.id;
        node.onclick = function () { selectRule(rule.id); };
        group.appendChild(node);
      });
      container.appendChild(group);
    });
  }

  function renderTrash() {
    var container = document.getElementById('trash');
    container.textContent = '';
    if (state.trash.length === 0) {
      container.appendChild(el('div', 'empty', '空。'));
      return;
    }
    state.trash.forEach(function (item) {
      var node = el('div', 'trash-item');
      node.appendChild(el('span', 'tag', '[' + item.tag + '] ' + item.title));
      var button = el('button', '', '恢复');
      button.onclick = function () {
        api('restore', { id: item.id }).then(load).catch(showError);
      };
      node.appendChild(button);
      container.appendChild(node);
    });
  }

  function fillForm(rule) {
    document.getElementById('f-tag').value = rule ? rule.tag : '';
    document.getElementById('f-title').value = rule ? rule.title : '';
    document.getElementById('f-scenario').value = rule ? rule.scenario : '';
    document.getElementById('f-positive').value = rule ? rule.positive.join('\\n') : '';
    document.getElementById('f-negative').value = rule ? rule.negative.join('\\n') : '';
    document.getElementById('f-checklist').value = rule ? rule.checklist.join('\\n') : '';
    document.getElementById('meta').textContent = rule
      ? rule.id + ' · 更新于 ' + rule.updatedAt
      : '新规则（保存后生成 id）';
    document.getElementById('error').textContent = '';
  }

  function selectRule(id) {
    state.current = id;
    var rule = state.rules.filter(function (item) { return item.id === id; })[0] || null;
    fillForm(rule);
    renderTree();
  }

  function lines(value) {
    return value.split('\\n').map(function (line) { return line.trim(); }).filter(function (line) { return line.length > 0; });
  }

  function showError(error) {
    document.getElementById('error').textContent = error && error.message ? error.message : String(error);
  }

  function load() {
    return api('state').then(function (data) {
      state.rules = data.rules || [];
      state.stats = data.stats || {};
      state.trash = data.trash || [];
      state.workspace = data.workspace;
      document.getElementById('ws').textContent =
        (data.workspace ? data.workspace.cwd : '未知工作区') + ' · ' + state.rules.length + ' 条规则';
      if (state.current !== null && !state.rules.some(function (r) { return r.id === state.current; })) {
        state.current = null;
        fillForm(null);
      } else if (state.current !== null) {
        selectRule(state.current);
      }
      renderTree();
      renderTrash();
      if ((data.parseErrors || []).length > 0) {
        document.getElementById('error').textContent = '有文件解析失败：' + data.parseErrors.join('；');
      }
    }).catch(showError);
  }

  document.getElementById('save').onclick = function () {
    var payload = {
      tag: document.getElementById('f-tag').value,
      title: document.getElementById('f-title').value,
      scenario: document.getElementById('f-scenario').value,
      positive: lines(document.getElementById('f-positive').value),
      negative: lines(document.getElementById('f-negative').value),
      checklist: lines(document.getElementById('f-checklist').value)
    };
    if (state.current !== null) payload.id = state.current;
    api('rule', payload).then(function (data) {
      state.current = data.rule.id;
      return load();
    }).catch(showError);
  };

  document.getElementById('del').onclick = function () {
    if (state.current === null) { showError('先选中一条规则'); return; }
    var id = state.current;
    if (!window.confirm('软删这条规则？它会进回收站，可随时恢复。')) return;
    api('delete', { id: id }).then(function () {
      state.current = null;
      fillForm(null);
      return load();
    }).catch(showError);
  };

  document.getElementById('new').onclick = function () {
    state.current = null;
    fillForm(null);
    renderTree();
    document.getElementById('f-tag').focus();
  };
  document.getElementById('refresh').onclick = function () { load(); };

  load();
})();
</script>
</body>
</html>`
}
