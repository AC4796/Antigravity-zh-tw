'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { performance } = require('perf_hooks');

const ROOT = path.resolve(__dirname, '..');
const { createI18nEngine } = require(path.join(ROOT, 'i18n', 'i18n-runtime.js'));
const { builtinAsar } = require(path.join(ROOT, 'asar-engine.js'));
const { TAG_START, TAG_END, install, restore, getStatus, verify } = require(path.join(ROOT, 'patcher.js'));

function makeMockDom() {
  const listeners = new Map();
  const mkNode = (nodeType, tagName, opts = {}) => {
    const attrs = new Map(Object.entries(opts.attrs || {}));
    const elListeners = new Map();
    const el = {
      nodeType,
      tagName: tagName ? tagName.toUpperCase() : null,
      id: opts.id || '',
      className: opts.className || '',
      nodeValue: opts.nodeValue ?? '',
      value: '',
      type: '',
      placeholder: '',
      rows: 0,
      children: [],
      childNodes: [],
      firstChild: null,
      lastChild: null,
      nextSibling: null,
      previousSibling: null,
      parentElement: null,
      parentNode: null,
      isContentEditable: Boolean(opts.isContentEditable),
      isConnected: true,
      style: {},
      get childElementCount() { return this.children.length; },
      get textContent() {
        if (this.nodeType === 3) return this.nodeValue;
        return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
      },
      set textContent(v) {
        this.childNodes = [];
        this.children = [];
        this.firstChild = null;
        this.lastChild = null;
        if (v !== '' && v !== null && v !== undefined) {
          this.appendChild(mkNode(3, null, { nodeValue: String(v) }));
        }
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      addEventListener(ev, fn) {
        if (!elListeners.has(ev)) elListeners.set(ev, []);
        elListeners.get(ev).push(fn);
      },
      dispatchEvent(evObj) {
        const list = elListeners.get(evObj.type) || [];
        for (const fn of list) fn(evObj);
      },
      attachShadow() {
        const sr = mkNode(1, 'SHADOW-ROOT');
        this.shadowRoot = sr;
        return sr;
      },
      closest(selList) {
        const sels = String(selList || '').split(',').map(s => s.trim()).filter(Boolean);
        let cur = this.nodeType === 1 ? this : this.parentElement;
        while (cur && cur.nodeType === 1) {
          for (const s of sels) {
            if (s.startsWith('#') && cur.id === s.slice(1)) return cur;
            if (s.startsWith('.') && cur.className.split(/\s+/).includes(s.slice(1))) return cur;
            if (/^[a-z]+$/i.test(s) && cur.tagName === s.toUpperCase()) return cur;
            const am = s.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
            if (am) {
              const [, tg, at, vl] = am;
              if ((!tg || cur.tagName === tg.toUpperCase()) && cur.hasAttribute(at)) {
                if (vl === undefined || cur.getAttribute(at) === vl) return cur;
              }
            }
          }
          cur = cur.parentElement;
        }
        return null;
      },
      appendChild(c) {
        c.parentElement = this;
        c.parentNode = this;
        c.previousSibling = this.lastChild;
        c.nextSibling = null;
        if (this.lastChild) this.lastChild.nextSibling = c;
        else this.firstChild = c;
        this.lastChild = c;
        this.childNodes.push(c);
        if (c.nodeType === 1) this.children.push(c);
        return c;
      },
      removeChild(c) {
        const idx = this.childNodes.indexOf(c);
        if (idx !== -1) this.childNodes.splice(idx, 1);
        const cidx = this.children.indexOf(c);
        if (cidx !== -1) this.children.splice(cidx, 1);
        if (c.previousSibling) c.previousSibling.nextSibling = c.nextSibling;
        if (c.nextSibling) c.nextSibling.previousSibling = c.previousSibling;
        if (this.firstChild === c) this.firstChild = c.nextSibling;
        if (this.lastChild === c) this.lastChild = c.previousSibling;
        c.parentElement = null;
        c.parentNode = null;
        return c;
      }
    };
    return el;
  };
  const body = mkNode(1, 'BODY');
  const doc = {
    documentElement: body,
    body,
    readyState: 'complete',
    title: 'Antigravity',
    createElement: (tag) => mkNode(1, tag),
    getElementById(id) {
      const walk = (n) => {
        if (n.id === id) return n;
        for (const ch of n.children || []) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(body);
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent(evObj) {
      const list = listeners.get(evObj.type) || [];
      for (const fn of list) fn(evObj);
    }
  };
  return {
    doc,
    body,
    el: (tag, opts = {}) => mkNode(1, tag, opts),
    text: (val) => mkNode(3, null, { nodeValue: val })
  };
}

function makeMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    _dump: () => Object.fromEntries(store.entries())
  };
}

test('1. 詞庫完整性、台灣用語校訂、正則有效性與零殘留驗證', () => {
  const dictRaw = fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8');
  const dict = JSON.parse(dictRaw);
  assert.equal(dict.meta.locale, 'zh-TW');
  assert.ok(Object.keys(dict.exact).length >= 6000);
  assert.ok(dict.patterns.length >= 300);
  assert.ok(Object.keys(dict.coreWords).length >= 100);

  for (const p of dict.patterns) {
    assert.doesNotThrow(() => new RegExp(p.regex));
  }

  // 確認常見陸式資訊用語、批次取代誤傷與簡繁錯字已清零
  for (const forbidden of [
    '智能体', '文件夹', '默认', '插件', '沙盒', '屏幕录制', '辅助功能', '訪問', '回調', '提權',
    '螢幕障', '域限性', '隱私權權政策', '預設值值', '客製化化', '執行階段間',
    '修複', '批準', '昵稱', '外泄', '泄漏', '泄露', '標志',
    '內置', '集成', '實例', '域名', '集群', '儀表盤', '字段', '對象', '大語言模型',
    '網關', '分辨率', '回滾'
  ]) {
    assert.equal(dictRaw.includes(forbidden), false, `詞庫不應殘留陸式用語或錯字: ${forbidden}`);
  }
  assert.equal(/工作流(?!程)/.test(dictRaw), false, '詞庫不應殘留未改為「工作流程」的「工作流」');
  assert.equal(/(?<!演)算法/.test(dictRaw), false, '詞庫不應殘留未改為「演算法」的「算法」');
  assert.equal(/用戶(?!端)/.test(dictRaw), false, '詞庫不應殘留單獨的陸式「用戶」（「用戶端」為台灣標準譯名除外）');

  const engine = createI18nEngine(dict);
  assert.equal(engine.translate('Settings'), '設定');
  assert.equal(engine.translate('Project-Specific Settings'), '專案專屬設定');
  assert.equal(engine.translate('Runtime permission'), '執行階段權限');
  assert.equal(engine.translate('Yes, allow this time'), '是，僅本次允許');
  assert.equal(engine.translate("Yes, and always allow 'npm test' in this conversation"), "是，並在目前對話中始終允許 'npm test'");
  assert.equal(engine.translate('Allow running this command outside the sandbox?'), '是否允許在沙箱外執行此命令？');
  assert.equal(engine.translate('Split Right'), '向右分割畫面');
  assert.equal(engine.translate('Split Down'), '向下分割畫面');
  assert.equal(engine.translate('Remove from Split'), '從分割畫面中移除');
  assert.equal(engine.translate('Side Question'), '側邊提問');
  assert.equal(engine.translate('Customizations'), '自訂擴充功能');
  assert.equal(engine.translate('Marketplace'), '擴充功能市集');
  assert.equal(engine.translate('Terminal Commands'), '終端機命令權限');
  assert.equal(engine.translate('Extra High'), '極高');
  assert.equal(engine.translate('Extra High · 1M context'), '極高 · 1M context');
  assert.ok([null, 'Orchestrator'].includes(engine.translate('Orchestrator')));
  assert.ok([null, 'Gemini 4 Neon Extra High'].includes(engine.translate('Gemini 4 Neon Extra High')));
  assert.equal(engine.translate('Thought for 4s'), '已思考 4 秒');
});

test('2. DOM 物理隔離 (Issue #58)：UI 控件翻譯，正文/Markdown/程式碼/終端機維持原文', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();

  const btnSettings = d.el('button', { attrs: { title: 'Settings' } });
  const txtSettings = d.text('Settings');
  btnSettings.appendChild(txtSettings);
  d.body.appendChild(btnSettings);

  const btnTrigger = d.el('button', { attrs: { 'data-testid': 'thinking-collapsible-trigger' } });
  const txtTrigger = d.text('Thought for 4s');
  btnTrigger.appendChild(txtTrigger);
  d.body.appendChild(btnTrigger);

  const wrapProtected = (tag, opts, innerText) => {
    const box = d.el(tag, opts);
    const span = d.el('span');
    const tn = d.text(innerText);
    span.appendChild(tn);
    box.appendChild(span);
    d.body.appendChild(box);
    return tn;
  };

  const tAssistant = wrapProtected('div', { attrs: { 'data-testid': 'assistant-message' } }, 'Settings');
  const tMarkdown = wrapProtected('div', { className: 'markdown-body' }, 'Split Right');
  const tCode = wrapProtected('pre', {}, 'Runtime permission');
  const tTerminal = wrapProtected('div', { className: 'terminal-output' }, 'Settings');

  const sandbox = {
    window: {},
    document: d.doc,
    localStorage: makeMockStorage(),
    console,
    setTimeout,
    clearTimeout,
    performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc, sandbox);

  assert.equal(txtSettings.nodeValue, '設定');
  assert.equal(btnSettings.getAttribute('title'), '設定');
  assert.equal(txtTrigger.nodeValue, '已思考 4 秒');
  assert.equal(tAssistant.nodeValue, 'Settings');
  assert.equal(tMarkdown.nodeValue, 'Split Right');
  assert.equal(tCode.nodeValue, 'Runtime permission');
  assert.equal(tTerminal.nodeValue, 'Settings');
});

test('3. 免重啟即時開關：關閉時原位還原所有文字與屬性為英文，重開即恢復繁體中文', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();

  const btn = d.el('button', { attrs: { 'aria-label': 'Split Right' } });
  const tn = d.text('Settings');
  btn.appendChild(tn);
  d.body.appendChild(btn);

  const storage = makeMockStorage();
  const sandbox = {
    window: {}, document: d.doc, localStorage: storage, console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc, sandbox);
  assert.equal(tn.nodeValue, '設定');
  assert.equal(btn.getAttribute('aria-label'), '向右分割畫面');

  // 關閉繁體中文：立即還原為英文
  sandbox.__AGY_ZHTW_CTRL__.setEnabled(false);
  assert.equal(tn.nodeValue, 'Settings');
  assert.equal(btn.getAttribute('aria-label'), 'Split Right');

  // 重新開啟：立即恢復繁體中文
  sandbox.__AGY_ZHTW_CTRL__.setEnabled(true);
  assert.equal(tn.nodeValue, '設定');
  assert.equal(btn.getAttribute('aria-label'), '向右分割畫面');
});

test('4. 自訂詞條覆寫優先權、原型污染防護與毀損 localStorage 容錯', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();

  const btn = d.el('button');
  const tn = d.text('Settings');
  btn.appendChild(tn);
  d.body.appendChild(btn);

  // 模擬毀損的 localStorage JSON，不應拋出異常
  const storage = makeMockStorage({ antigravity_zhtw_prefs_v1: '{BROKEN_JSON!!!' });
  const sandbox = {
    window: {}, document: d.doc, localStorage: storage, console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc, sandbox);
  assert.equal(tn.nodeValue, '設定');

  // 套用自訂覆寫（含 __proto__ 攻擊鍵測試）
  const malicious = JSON.parse('{"Settings":"偏好設定","__proto__":"hacked","constructor":"bad"}');
  sandbox.__AGY_ZHTW_CTRL__.setCustomDict(malicious);
  assert.equal(tn.nodeValue, '偏好設定');
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.keys(sandbox.__AGY_ZHTW_CTRL__.getConfig().customDict).length, 1);

  // 移除覆寫後立即恢復內建譯文
  sandbox.__AGY_ZHTW_CTRL__.setCustomDict({});
  assert.equal(tn.nodeValue, '設定');
});

test('5. Shadow DOM 設定面板掛載、快捷鍵喚出、自我隔離與 disablePanel 模式', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');

  // 5a. 正常模式掛載與快捷鍵切換
  const d = makeMockDom();
  const sandbox = {
    window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english', disablePanel: false };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);
  const host = d.doc.getElementById('ag-zhtw-panel-host');
  assert.ok(host, '應成功掛載 #ag-zhtw-panel-host');
  assert.ok(host.shadowRoot, '應使用 Shadow DOM 隔離樣式');
  assert.ok(sandbox.__AGY_ZHTW_PANEL__, '應公開面板控制介面');

  // 模擬 Ctrl+Shift+L 開啟與關閉
  let prevented = false;
  d.doc.dispatchEvent({ type: 'keydown', ctrlKey: true, shiftKey: true, key: 'L', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);

  // 5b. disablePanel: true（--no-panel）不掛載任何節點
  const d2 = makeMockDom();
  const sb2 = {
    window: {}, document: d2.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance
  };
  sb2.window = sb2;
  sb2.globalThis = sb2;
  sb2.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english', disablePanel: true };
  sb2.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sb2);
  assert.equal(d2.doc.getElementById('ag-zhtw-panel-host'), null);
});

test('6. 2,000 節點 DOM 掃描效能測試（低開銷驗證）', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();

  const labels = ['Settings', 'Split Right', 'Cancel', 'Save', 'Thought for 3s', 'Unmatched Label Alpha'];
  for (let i = 0; i < 1000; i++) {
    const row = d.el('div');
    const span = d.el('span');
    span.appendChild(d.text(labels[i % labels.length]));
    row.appendChild(span);
    d.body.appendChild(row);
  }

  const sandbox = {
    window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc, sandbox);
  const st = sandbox.__AGY_ZHTW_CTRL__.getStats();
  assert.ok(st.translatedNodes >= 800, `應翻譯至少 800 個 UI 節點，實際 ${st.translatedNodes}`);
  assert.ok(st.lastScanMs < 150, `2,000 節點掃描應在 150ms 內完成，實際 ${st.lastScanMs}ms`);
});

test('7. ASAR 端對端測試：原子安裝、冪等重裝、--no-panel、verify、utils.js 零修改與雙模式還原', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-e2e-'));
  const srcDir = path.join(tmpRoot, 'app-src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(tmpRoot, 'app.asar');

  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    const origUtils = '"use strict";\nfunction createWindow() { return true; }\nmodule.exports = { createWindow };\n';
    const origPreload = '"use strict";\nconst electron_1 = require("electron");\n';
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), origUtils, 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), origPreload, 'utf8');

    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, {});

    // 1. 初次安裝（含設定面板）
    const res1 = await install({ path: fakeAsar, stateDir });
    assert.equal(res1.ok, true);
    assert.equal(res1.reinstalled, false);
    assert.equal(res1.panelEnabled, true);

    const v1 = verify({ path: fakeAsar });
    assert.equal(v1.ok, true);
    assert.equal(v1.installed, true);
    assert.equal(v1.syntaxOk, true);
    assert.equal(v1.markerCount, 1);

    // 確認 dist/utils.js 零修改
    assert.equal(builtinAsar.extractFile(fakeAsar, 'dist/utils.js').toString('utf8'), origUtils);

    // 2. 冪等重裝為極簡 --no-panel 模式
    const res2 = await install({ path: fakeAsar, stateDir, noPanel: true, brandTitle: 'translated' });
    assert.equal(res2.ok, true);
    assert.equal(res2.reinstalled, true);
    assert.equal(res2.panelEnabled, false);
    const preload2 = builtinAsar.extractFile(fakeAsar, 'dist/preload.js').toString('utf8');
    assert.equal(preload2.split(TAG_START).length - 1, 1);
    assert.equal(preload2.includes('__AGY_ZHTW_PANEL_MOUNTED__'), false, '--no-panel 模式不應打包設定面板程式碼');

    // 3. 原位清除測試
    const resInPlace = await restore({ path: fakeAsar, stateDir, inPlace: true });
    assert.equal(resInPlace.ok, true);
    assert.equal(resInPlace.mode, 'in_place_clean');
    assert.equal(getStatus({ path: fakeAsar, stateDir }).installed, false);
    assert.equal(builtinAsar.extractFile(fakeAsar, 'dist/preload.js').toString('utf8'), origPreload);

    // 4. 再裝並測試原版備份無損還原
    await install({ path: fakeAsar, stateDir });
    const resBkp = await restore({ path: fakeAsar, stateDir });
    assert.equal(resBkp.ok, true);
    assert.equal(resBkp.mode, 'backup_restore');
    assert.equal(getStatus({ path: fakeAsar, stateDir }).installed, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('8. macOS ElectronAsarIntegrity 預檢攔截與 --force-mac-asar 覆寫測試', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-mac-'));
  const appBundle = path.join(tmpRoot, 'Antigravity.app');
  const resDir = path.join(appBundle, 'Contents', 'Resources');
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(resDir, 'app.asar');

  try {
    fs.mkdirSync(resDir, { recursive: true });
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(
      path.join(appBundle, 'Contents', 'Info.plist'),
      '<plist><dict><key>ElectronAsarIntegrity</key><dict></dict></dict></plist>',
      'utf8'
    );
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, {});

    // 預設應被安全預檢攔截
    await assert.rejects(
      () => install({ path: fakeAsar, stateDir, _platform: 'darwin', enforceMacCheck: true }),
      /macOS 安全性預檢/
    );

    // 明確傳入 forceMacAsar 才放行
    const okRes = await install({ path: fakeAsar, stateDir, _platform: 'darwin', enforceMacCheck: true, forceMacAsar: true });
    assert.equal(okRes.ok, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('9. v3 設定面板功能：詞庫即時搜尋、三態主題切換、懸浮鈕位置持久化與偏好重設', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  const storage = makeMockStorage();

  const sandbox = {
    window: {}, document: d.doc, localStorage: storage, console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);
  const ctrl = sandbox.__AGY_ZHTW_CTRL__;

  // 詞庫即時搜尋（中英文皆可查）
  const enHits = ctrl.searchDictionary('Split Right', 10);
  assert.ok(enHits.some(x => x.en === 'Split Right' && x.tw === '向右分割畫面'));
  const twHits = ctrl.searchDictionary('分割畫面', 10);
  assert.ok(twHits.length > 0);

  // 主題切換與懸浮鈕位置持久化
  ctrl.setTheme('light');
  ctrl.setFabPos({ right: 42, bottom: 88 });
  const cfg = ctrl.getConfig();
  assert.equal(cfg.theme, 'light');
  assert.equal(cfg.fabPos.right, 42); assert.equal(cfg.fabPos.bottom, 88);

  // 重設所有偏好
  ctrl.resetPrefs();
  const after = ctrl.getConfig();
  assert.equal(after.theme, 'auto');
  assert.equal(after.fabPos, null);
  assert.equal(after.enabled, true);
});

test('10. --dry-run 預演模式：驗證語法並回傳預估大小，且不修改磁碟 app.asar', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-dry-'));
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(tmpRoot, 'app.asar');
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, {});

    const beforeBytes = fs.readFileSync(fakeAsar);
    const res = await install({ path: fakeAsar, stateDir, dryRun: true });
    assert.equal(res.ok, true);
    assert.equal(res.dryRun, true);
    assert.ok(res.preloadBytes > 400000);
    assert.equal(Buffer.compare(beforeBytes, fs.readFileSync(fakeAsar)), 0, 'dryRun 絕不可修改目標 app.asar');
    assert.equal(fs.existsSync(path.join(stateDir, 'backups')), false, 'dryRun 絕不可建立備份資料夾或備份檔');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('11. O(1) 首字分派動態規則完整覆蓋測試', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const engine = createI18nEngine(dict);
  assert.equal(engine.translate('Hey there, what should we build today?'), '嘿，今天想建立點什麼？');
  assert.equal(engine.translate('Welcome back, Alice. Where should we pick up?'), '歡迎回來，Alice。我們要從哪裡繼續？');
  assert.equal(engine.translate('Weekly limit, resets in 2h 15m'), '每週配額，2 小時 15 分鐘後重設');
  assert.equal(engine.translate('Plan, 3 of 5 steps done'), '計畫：已完成 3 / 5 步');
  assert.equal(engine.translate('3/5 steps · 1 failed · 1 skipped. Hide plan'), '3/5 步 · 1 失敗 · 1 已略過。隱藏計畫');
  assert.equal(engine.translate('Antigravity needs both to use your computer.'), 'Antigravity 需要輔助使用與螢幕錄製權限才能控制您的電腦。');
  assert.equal(engine.translate('Show 3 more subagents'), '顯示其餘 3 個子代理');
  assert.equal(engine.translate('2h 10m left'), '剩餘 2 小時 10 分鐘');
  assert.equal(engine.translate('+4 attachments'), '+4 個附件');
});

test('12. 回歸測試：大小寫不敏感動態規則 (Bug #2) 與純自訂詞條搜尋 (Bug #1)', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();
  const sandbox = { window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc, sandbox);

  const ctrl = sandbox.__AGY_ZHTW_CTRL__;
  assert.equal(ctrl.translatePreview('Weekly limit, Resets in 2h 15m'), '每週配額，2 小時 15 分鐘後重設');
  assert.equal(ctrl.translatePreview('MODIFIED IN Workspace'), '已在 Workspace 中修改');
  assert.equal(ctrl.translatePreview('FeatureX (Experimental)'), 'FeatureX（實驗性）');

  // 新增不在內建詞庫中的自訂詞條，searchDictionary 必須能查到並排在最前
  ctrl.setCustomDict({ 'My Custom Widget': '我的自訂小工具' });
  const hits = ctrl.searchDictionary('Custom Widget', 10);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].en, 'My Custom Widget');
  assert.equal(hits[0].tw, '我的自訂小工具');
  assert.equal(hits[0].overridden, true);
});

test('13. 面板視窗縮放自動防越界 (Bug #4) 與輸入框按鍵隔離 (Bug #5)', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  const winListeners = new Map();
  const sandbox = {
    window: {},
    document: d.doc,
    localStorage: makeMockStorage({ antigravity_zhtw_prefs_v1: JSON.stringify({ fabPos: { right: 1800, bottom: 1400 } }) }),
    innerWidth: 800,
    innerHeight: 600,
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);
  const host = d.doc.getElementById('ag-zhtw-panel-host');
  const wrap = host.shadowRoot.children[1];
  const fab = wrap.children[0];
  // 應自動夾限在 800x600 視窗內
  assert.ok(parseInt(fab.style.right, 10) <= 800 - 72);
  assert.ok(parseInt(fab.style.bottom, 10) <= 600 - 44);

  // 模擬視窗再縮小至 400x300 並觸發 resize
  sandbox.innerWidth = 400;
  sandbox.innerHeight = 300;
  for (const fn of (winListeners.get('resize') || [])) fn();
  assert.ok(parseInt(fab.style.right, 10) <= 400 - 72);
  assert.ok(parseInt(fab.style.bottom, 10) <= 300 - 44);
});

test('14. ASAR 決定性打包雜湊一致與 verify() 原版備份 SHA-256 竄改偵測', async () => {
  const crypto = require('crypto');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-det-'));
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const asarA = path.join(tmpRoot, 'a.asar');
  const asarB = path.join(tmpRoot, 'b.asar');
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'a.txt'), 'alpha', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'z.txt'), 'omega', 'utf8');

    await builtinAsar.createPackageWithOptions(srcDir, asarA, {});
    await builtinAsar.createPackageWithOptions(srcDir, asarB, {});
    const hA = crypto.createHash('sha256').update(fs.readFileSync(asarA)).digest('hex');
    const hB = crypto.createHash('sha256').update(fs.readFileSync(asarB)).digest('hex');
    assert.equal(hA, hB, '相同目錄打包應產生完全一致的決定性 SHA-256');

    const res = await install({ path: asarA, stateDir });
    const vOk = verify({ path: asarA, stateDir });
    assert.equal(vOk.ok, true);
    assert.equal(vOk.backupOk, true);

    // 竄改備份檔，verify 必須偵測出 backupOk === false
    fs.appendFileSync(res.backup, 'CORRUPTED');
    const vBad = verify({ path: asarA, stateDir });
    assert.equal(vBad.backupOk, false);
    assert.equal(vBad.ok, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('15. 高頻串流背壓保護：MutationObserver 湧入 3,000 節點不當機且平滑處理', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();
  let obsCb = null;
  class MockObserver {
    constructor(cb) { obsCb = cb; }
    observe() {}
    disconnect() {}
  }
  const rafQueue = [];
  const sandbox = {
    window: {}, document: d.doc, localStorage: makeMockStorage(),
    MutationObserver: MockObserver,
    requestAnimationFrame: (fn) => rafQueue.push(fn),
    console, setTimeout, clearTimeout, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;

  vm.runInNewContext(rtSrc, sandbox);
  assert.ok(obsCb);

  const addedNodes = [];
  for (let i = 0; i < 3000; i++) {
    const sp = d.el('span');
    sp.appendChild(d.text(i % 2 === 0 ? 'Settings' : '12345'));
    d.body.appendChild(sp);
    addedNodes.push(sp);
  }
  obsCb([{ type: 'childList', addedNodes }]);
  // 跑完排程幀
  let guard = 0;
  while (rafQueue.length > 0 && guard++ < 50) {
    rafQueue.shift()();
  }
  assert.ok(sandbox.__AGY_ZHTW_CTRL__.getStats().translatedNodes > 0);
});

test('16. 引擎延遲編譯與零配置熱路徑：10,000 次熱查詢 < 30ms 且還原後統計歸零', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();
  const btn = d.el('button');
  btn.appendChild(d.text('Settings'));
  d.body.appendChild(btn);

  const sandbox = { window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc, sandbox);

  const ctrl = sandbox.__AGY_ZHTW_CTRL__;
  assert.ok(ctrl.getStats().translatedNodes >= 1);
  ctrl.setEnabled(false);
  assert.equal(ctrl.getStats().translatedNodes, 0, '停用還原後已翻譯節點統計應歸零');

  const eng = createI18nEngine(dict);
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) eng.translate('Settings');
  assert.ok(performance.now() - t0 < 30, '10,000 次熱查詢應低於 30ms');
});

test('17. 畫面點選取詞覆寫 (Inspect & Override)：自動擷取已翻譯節點之原始英文並帶入面板', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  // 補上 removeEventListener 供 picker 清理
  d.doc.removeEventListener = () => {};
  const btn = d.el('button');
  const tn = d.text('Split Right');
  btn.appendChild(tn);
  d.body.appendChild(btn);

  const sandbox = { window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);

  assert.equal(tn.nodeValue, '向右分割畫面');
  sandbox.__AGY_ZHTW_PANEL__.startPicker();
  let stopped = false;
  d.doc.dispatchEvent({ type: 'click', target: btn, preventDefault: () => {}, stopPropagation: () => { stopped = true; } });
  assert.equal(stopped, true, '取詞點擊應攔截冒泡避免誤觸按鈕本身動作');
});

test('18. installation.json 毀損容錯：檔案截斷或格式錯誤時 install / status / verify 不拋出 SyntaxError', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-corrupt-'));
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(tmpRoot, 'app.asar');
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, {});

    // 刻意寫入毀損的 installation.json
    fs.writeFileSync(path.join(stateDir, 'installation.json'), '{CORRUPT_JSON', 'utf8');
    assert.doesNotThrow(() => getStatus({ path: fakeAsar, stateDir }));
    assert.doesNotThrow(() => verify({ path: fakeAsar, stateDir }));
    const res = await install({ path: fakeAsar, stateDir });
    assert.equal(res.ok, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('19. 懸浮鈕單／雙擊防抖競態修復：雙擊僅切換中英，不誤開設定視窗', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  const timers = new Map();
  let nextId = 1;
  const sandbox = {
    window: {}, document: d.doc, localStorage: makeMockStorage(),
    setTimeout: (fn) => { const id = nextId++; timers.set(id, fn); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    console, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);

  const host = d.doc.getElementById('ag-zhtw-panel-host');
  const wrap = host.shadowRoot.children[1];
  const fab = wrap.children[0];
  const backdrop = wrap.children[1];

  // 模擬雙擊事件序列：click -> click -> dblclick
  fab.dispatchEvent({ type: 'click' });
  fab.dispatchEvent({ type: 'click' });
  fab.dispatchEvent({ type: 'dblclick', preventDefault: () => {} });
  // 執行所有殘留計時器
  for (const fn of timers.values()) fn();

  assert.equal(sandbox.__AGY_ZHTW_CTRL__.getConfig().enabled, false, '雙擊應立即切換停用');
  assert.equal(backdrop.className.includes('open'), false, '雙擊不應誤開設定視窗');
});

test('20. 畫面取詞懸停高亮框：pointermove 追蹤目標邊界，結束取詞自動隱藏', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  d.doc.removeEventListener = () => {};
  const targetBtn = d.el('button');
  targetBtn.getBoundingClientRect = () => ({ left: 120, top: 80, width: 96, height: 32 });
  d.body.appendChild(targetBtn);

  const sandbox = { window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);

  const host = d.doc.getElementById('ag-zhtw-panel-host');
  const wrap = host.shadowRoot.children[1];
  const pickRect = wrap.children[wrap.children.length - 1];

  sandbox.__AGY_ZHTW_PANEL__.startPicker();
  d.doc.dispatchEvent({ type: 'pointermove', target: targetBtn });
  assert.equal(pickRect.style.display, 'block');
  assert.equal(pickRect.style.left, '120px');
  assert.equal(pickRect.style.width, '96px');

  sandbox.__AGY_ZHTW_PANEL__.stopPicker();
  assert.equal(pickRect.style.display, 'none');
});

test('21. 備份檔遭手動刪除時 restore() 自動安全回退至原位清除', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-nobkp-'));
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(tmpRoot, 'app.asar');
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    const origPreload = '"use strict";\nconst ok = 1;\n';
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.34.0' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), origPreload, 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, {});

    const ins = await install({ path: fakeAsar, stateDir });
    assert.ok(ins.backup && fs.existsSync(ins.backup));
    fs.unlinkSync(ins.backup); // 模擬使用者手動刪除了備份檔

    const res = await restore({ path: fakeAsar, stateDir });
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'in_place_clean');
    assert.equal(builtinAsar.extractFile(fakeAsar, 'dist/preload.js').toString('utf8'), origPreload);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('22. v1.0.0 版本一致性與引擎冷啟動耗時 (< 25ms) 驗證', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const cliSrc = fs.readFileSync(path.join(ROOT, 'cli.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '1.0.0');
  assert.ok(cliSrc.includes('v1.0.0'));
  assert.ok(panelSrc.includes('v1.0.0'));
  assert.ok(readme.includes('v1.0.0'));

  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const t0 = performance.now();
  const eng = createI18nEngine(dict);
  const initMs = performance.now() - t0;
  assert.equal(eng.translate('Settings'), '設定');
  assert.ok(initMs < 25, `引擎初始化應 < 25ms，實際 ${initMs.toFixed(2)}ms`);
});

test('23. 含 unpacked 項目之 ASAR 安裝與原位還原後，不遺留暫存 .asar.unpacked 資料夾', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-zhtw-unp-'));
  const srcDir = path.join(tmpRoot, 'src');
  const stateDir = path.join(tmpRoot, 'state');
  const fakeAsar = path.join(tmpRoot, 'app.asar');
  const listTempUnpacked = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('ag-zhtw-') && n.endsWith('.asar.unpacked'));
  const beforeUnpacked = new Set(listTempUnpacked());

  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.mkdirSync(path.join(srcDir, 'native'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.35.2' }), 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'native', 'addon.node'), 'binary-stub', 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, fakeAsar, { unpackedPaths: new Set(['native/addon.node']) });

    const resIns = await install({ path: fakeAsar, stateDir });
    assert.equal(resIns.ok, true);
    assert.deepEqual(
      listTempUnpacked().filter(n => !beforeUnpacked.has(n)),
      [],
      'install() 結束後不應在暫存目錄遺留 .asar.unpacked'
    );

    const resRest = await restore({ path: fakeAsar, stateDir, inPlace: true });
    assert.equal(resRest.ok, true);
    assert.deepEqual(
      listTempUnpacked().filter(n => !beforeUnpacked.has(n)),
      [],
      'restore({ inPlace: true }) 結束後不應在暫存目錄遺留 .asar.unpacked'
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('24. 搜尋面板原樣回傳字串（如 Orchestrator / URL）不誤顯示動態翻譯提示', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  const timers = [];
  const sandbox = {
    window: {}, document: d.doc, localStorage: makeMockStorage(),
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    console, performance
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);

  const host = d.doc.getElementById('ag-zhtw-panel-host');
  const wrap = host.shadowRoot.children[1];
  const backdrop = wrap.children[1];
  const modal = backdrop.children[0];
  const bodySearch = modal.children[3];
  const searchInp = bodySearch.children[0];
  const previewBox = bodySearch.children[1];
  const searchList = bodySearch.children[2];

  // 模擬搜尋原樣回傳字串：URL
  searchInp.value = 'https://example.com/no-match';
  searchInp.dispatchEvent({ type: 'input' });
  while (timers.length) timers.shift()();

  assert.equal(previewBox.className, 'ag-preview', '原樣回傳字串應隱藏預覽框');
  assert.ok(searchList.textContent.includes('找不到符合'), `應顯示找不到符合提示，實際為: ${searchList.textContent}`);
  assert.equal(searchList.textContent.includes('動態規則'), false, '不應誤顯示動態規則即時翻譯');

  // 模擬搜尋真正由動態規則翻譯的句子
  searchInp.value = 'Thought for 9s';
  searchInp.dispatchEvent({ type: 'input' });
  while (timers.length) timers.shift()();

  assert.equal(previewBox.className, 'ag-preview show', '動態翻譯句子應顯示預覽框');
  assert.ok(searchList.textContent.includes('動態規則'), `應顯示動態規則提示，實際為: ${searchList.textContent}`);
});

test('25. Windows 批次檔 (.bat) 嚴格使用 CRLF 換行符，Shell 腳本 (.sh) 嚴格使用 LF', () => {
  for (const bat of ['install.bat', 'uninstall.bat']) {
    const raw = fs.readFileSync(path.join(ROOT, bat), 'utf8');
    assert.ok(raw.includes('\r\n'), `${bat} 必須使用 Windows CRLF 換行符`);
    assert.equal(raw.replace(/\r\n/g, '').includes('\n'), false, `${bat} 不得包含裸 LF（會導致 cmd.exe goto 標籤報錯）`);
  }
  for (const sh of ['install.sh', 'uninstall.sh']) {
    const raw = fs.readFileSync(path.join(ROOT, sh), 'utf8');
    assert.equal(raw.includes('\r'), false, `${sh} 必須使用 Unix LF 換行符`);
  }
});

test('26. 用量與配額維持英文選項 (usageEnglish)：即時切換不影響一般 UI 翻譯且持久化', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const d = makeMockDom();
  const storage = makeMockStorage();

  const btnSet = d.el('button');
  const tSet = d.text('Settings');
  btnSet.appendChild(tSet);
  d.body.appendChild(btnSet);

  const mkItem = (txt) => {
    const sp = d.el('span');
    const tn = d.text(txt);
    sp.appendChild(tn);
    d.body.appendChild(sp);
    return tn;
  };
  const tWeekly = mkItem('Weekly limit, resets in 2h 15m');
  const t5h = mkItem('5-Hour Limit');
  const tLeft = mkItem('2h 10m left');
  const tCredits = mkItem('AI Credits');

  const sandbox = { window: {}, document: d.doc, localStorage: storage, console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc, sandbox);

  const ctrl = sandbox.__AGY_ZHTW_CTRL__;
  assert.equal(ctrl.getConfig().usageEnglish, false);
  assert.equal(tSet.nodeValue, '設定');
  assert.equal(tWeekly.nodeValue, '每週配額，2 小時 15 分鐘後重設');
  assert.equal(t5h.nodeValue, '5 小時配額');
  assert.equal(tLeft.nodeValue, '剩餘 2 小時 10 分鐘');

  // 開啟「用量與配額維持英文」：用量立即還原英文，一般 UI 維持繁體中文
  ctrl.setUsageEnglish(true);
  assert.equal(ctrl.getConfig().usageEnglish, true);
  assert.equal(tSet.nodeValue, '設定');
  assert.equal(tWeekly.nodeValue, 'Weekly limit, resets in 2h 15m');
  assert.equal(t5h.nodeValue, '5-Hour Limit');
  assert.equal(tLeft.nodeValue, '2h 10m left');
  assert.equal(tCredits.nodeValue, 'AI Credits');

  // 關閉後立即恢復繁體中文
  ctrl.setUsageEnglish(false);
  assert.equal(tWeekly.nodeValue, '每週配額，2 小時 15 分鐘後重設');
  assert.equal(t5h.nodeValue, '5 小時配額');

  // 嚴格時間群組驗證：非純時間尾綴不應被 resets in 正則誤吞
  assert.equal(ctrl.translatePreview('Weekly limit, resets in unknown text'), null);
  assert.equal(ctrl.translatePreview('Weekly limit, resets in 2h 15m5-Hour Limit'), null);
});

test('27. 懸浮球設定面板支援 F5 + F6 組合鍵喚出與關閉（單按 F5 不誤觸）', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-TW.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'config-panel.js'), 'utf8');
  const d = makeMockDom();
  const sandbox = { window: {}, document: d.doc, localStorage: makeMockStorage(), console, setTimeout, clearTimeout, performance };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-TW', brandTitle: 'english' };
  sandbox.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc + '\n' + panelSrc, sandbox);

  const host = d.doc.getElementById('ag-zhtw-panel-host');
  const wrap = host.shadowRoot.children[1];
  const backdrop = wrap.children[1];

  // 單按 F5 不應開啟面板
  d.doc.dispatchEvent({ type: 'keydown', key: 'F5', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(backdrop.className.includes('open'), false);

  // 接著按 F6（F5 + F6 組合鍵）應開啟面板
  let prevented = false;
  d.doc.dispatchEvent({ type: 'keydown', key: 'F6', preventDefault: () => { prevented = true; }, stopPropagation: () => {} });
  assert.equal(prevented, true);
  assert.equal(backdrop.className.includes('open'), true);

  // 再按一次 F6 + F5 應關閉面板
  d.doc.dispatchEvent({ type: 'keyup', key: 'F5' });
  d.doc.dispatchEvent({ type: 'keyup', key: 'F6' });
  d.doc.dispatchEvent({ type: 'keydown', key: 'F6', preventDefault: () => {}, stopPropagation: () => {} });
  d.doc.dispatchEvent({ type: 'keydown', key: 'F5', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(backdrop.className.includes('open'), false);
});
