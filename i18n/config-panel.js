/**
 * Antigravity 繁體中文（台灣）獨立 Shadow DOM 設定面板 (config-panel.js v1.0.0)
 * 特性：
 * - 隔離於 #ag-zhtw-panel-host Shadow DOM，絕不污染宿主樣式且不被翻譯引擎掃描
 * - 可拖曳懸浮膠囊（記憶位置 + 視窗縮放自動防越界 + 雙擊快速啟停）
 * - 三態主題切換（跟隨系統 / 深色 / 淺色）、微漸層頂欄與高對比毛玻璃介面
 * - 三分頁：一般與統計 / 即時翻譯預覽與詞庫搜尋 / 自訂覆寫管理（安全 JSON 匯出入）
 * - 輸入框按鍵冒泡隔離（防止誤觸 Antigravity 全域快捷鍵）與純 DOM API 零 XSS 渲染
 */
(function (root) {
  'use strict';

  if (!root) {
    root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  }
  if (!root || root.__AGY_ZHTW_PANEL_MOUNTED__) return;

  var cfgInit = root.__AGY_I18N_CONFIG__ || {};
  if (cfgInit.disablePanel === true) return;

  var doc = root.document || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createElement !== 'function') return;

  root.__AGY_ZHTW_PANEL_MOUNTED__ = true;

  var PANEL_CSS = [
    ':host{all:initial;font-family:-apple-system,BlinkMacSystemFont,"PingFang TC","Microsoft JhengHei","Noto Sans TC",sans-serif;}',
    '.ag-wrap{--bg:rgba(19,21,27,.95);--head-bg:linear-gradient(135deg,rgba(79,140,255,.14),rgba(139,92,246,.08));--card:rgba(32,35,44,.88);--card-h:rgba(44,48,60,.94);--border:rgba(255,255,255,.11);--text:#f3f4f6;--muted:#9ca3af;--accent:#4f8cff;--accent-h:#3b7bfa;--accent-soft:rgba(79,140,255,.16);--danger:#f87171;--ok:#34d399;--shadow:0 24px 60px rgba(0,0,0,.55);font-size:13px;line-height:1.5;color:var(--text);}',
    '@media(prefers-color-scheme:light){.ag-wrap[data-theme="auto"]{--bg:rgba(252,253,255,.96);--head-bg:linear-gradient(135deg,rgba(37,99,235,.09),rgba(124,58,237,.05));--card:rgba(241,245,249,.94);--card-h:rgba(226,232,240,.94);--border:rgba(15,23,42,.11);--text:#0f172a;--muted:#64748b;--accent:#2563eb;--accent-h:#1d4ed8;--accent-soft:rgba(37,99,235,.12);--danger:#dc2626;--ok:#16a34a;--shadow:0 24px 60px rgba(15,23,42,.18);}}',
    '.ag-wrap[data-theme="light"]{--bg:rgba(252,253,255,.96);--head-bg:linear-gradient(135deg,rgba(37,99,235,.09),rgba(124,58,237,.05));--card:rgba(241,245,249,.94);--card-h:rgba(226,232,240,.94);--border:rgba(15,23,42,.11);--text:#0f172a;--muted:#64748b;--accent:#2563eb;--accent-h:#1d4ed8;--accent-soft:rgba(37,99,235,.12);--danger:#dc2626;--ok:#16a34a;--shadow:0 24px 60px rgba(15,23,42,.18);}',
    '.ag-wrap button:focus-visible,.ag-wrap input:focus-visible,.ag-wrap textarea:focus-visible{outline:2px solid var(--accent);outline-offset:1px;}',
    '.ag-fab{position:fixed;right:16px;bottom:16px;z-index:2147483640;display:flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:12px;font-weight:600;letter-spacing:.02em;cursor:grab;user-select:none;box-shadow:0 6px 20px rgba(0,0,0,.24);backdrop-filter:blur(14px);transition:border-color .16s ease,opacity .16s ease,box-shadow .16s ease;opacity:.86;}',
    '.ag-fab:hover{opacity:1;border-color:var(--accent);box-shadow:0 8px 24px rgba(79,140,255,.26);}',
    '.ag-fab:active{cursor:grabbing;}',
    '.ag-fab-dot{width:7px;height:7px;border-radius:50%;background:var(--ok);box-shadow:0 0 8px var(--ok);flex-shrink:0;}',
    '.ag-fab-dot.off{background:var(--muted);box-shadow:none;}',
    '.ag-fab.hidden{display:none;}',
    '.ag-backdrop{position:fixed;inset:0;z-index:2147483641;background:rgba(0,0,0,.44);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:16px;}',
    '.ag-backdrop.open{display:flex;}',
    '.ag-modal{width:468px;max-width:100%;max-height:86vh;display:flex;flex-direction:column;border-radius:18px;border:1px solid var(--border);background:var(--bg);backdrop-filter:blur(22px);box-shadow:var(--shadow);overflow:hidden;animation:agPop .18s cubic-bezier(.16,1,.3,1);}',
    '@keyframes agPop{from{opacity:0;transform:scale(.96) translateY(8px);}to{opacity:1;transform:scale(1) translateY(0);}}',
    '.ag-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 12px;background:var(--head-bg);border-bottom:1px solid var(--border);}',
    '.ag-title-row{display:flex;align-items:center;gap:8px;}',
    '.ag-badge{font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;background:var(--accent-soft);color:var(--accent);letter-spacing:.03em;}',
    '.ag-title{font-size:14px;font-weight:700;letter-spacing:.01em;}',
    '.ag-sub{font-size:11px;color:var(--muted);margin-top:2px;}',
    '.ag-close{width:28px;height:28px;border:none;border-radius:8px;background:transparent;color:var(--muted);font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .15s,color .15s;}',
    '.ag-close:hover{background:var(--card);color:var(--text);}',
    '.ag-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding:10px 16px 0;}',
    '.ag-tab{padding:7px 8px;border:1px solid transparent;border-radius:10px;background:transparent;color:var(--muted);font-size:12px;font-weight:600;cursor:pointer;transition:all .15s;}',
    '.ag-tab:hover{color:var(--text);}',
    '.ag-tab.active{background:var(--card);border-color:var(--border);color:var(--text);box-shadow:0 2px 8px rgba(0,0,0,.1);}',
    '.ag-body{padding:14px 16px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:11px;}',
    '.ag-body::-webkit-scrollbar,.ag-list::-webkit-scrollbar{width:6px;}',
    '.ag-body::-webkit-scrollbar-thumb,.ag-list::-webkit-scrollbar-thumb{background:var(--border);border-radius:999px;}',
    '.ag-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 12px;border-radius:12px;background:var(--card);border:1px solid var(--border);}',
    '.ag-row-col{flex-direction:column;align-items:stretch;gap:8px;}',
    '.ag-label{font-weight:600;font-size:13px;}',
    '.ag-desc{font-size:11px;color:var(--muted);margin-top:2px;}',
    '.ag-switch{position:relative;width:40px;height:22px;border-radius:999px;border:none;background:rgba(148,163,184,.35);cursor:pointer;transition:background .18s;flex-shrink:0;padding:0;}',
    '.ag-switch[aria-checked="true"]{background:var(--accent);}',
    '.ag-switch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .18s cubic-bezier(.2,.8,.2,1);}',
    '.ag-switch[aria-checked="true"]::after{transform:translateX(18px);}',
    '.ag-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:3px;border-radius:9px;background:rgba(148,163,184,.12);}',
    '.ag-seg-btn{border:none;border-radius:7px;padding:6px 4px;background:transparent;color:var(--muted);font-size:12px;font-weight:600;cursor:pointer;transition:all .15s;}',
    '.ag-seg-btn:hover{color:var(--text);}',
    '.ag-seg-btn.active{background:var(--accent);color:#fff;box-shadow:0 2px 8px rgba(37,99,235,.32);}',
    '.ag-stats{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;}',
    '.ag-stat{padding:9px 11px;border-radius:11px;background:var(--card);border:1px solid var(--border);}',
    '.ag-stat-v{font-size:16px;font-weight:700;letter-spacing:-.01em;}',
    '.ag-stat-k{font-size:11px;color:var(--muted);}',
    '.ag-preview{display:none;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;border-radius:10px;background:var(--accent-soft);border:1px solid var(--accent);font-size:12px;}',
    '.ag-preview.show{display:flex;}',
    '.ag-preview-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;}',
    '.ag-btn{padding:7px 11px;border-radius:9px;border:1px solid var(--border);background:var(--card);color:var(--text);font-size:12px;font-weight:600;cursor:pointer;transition:all .15s;}',
    '.ag-btn:hover{border-color:var(--accent);color:var(--accent);}',
    '.ag-btn-primary{background:var(--accent);border-color:var(--accent);color:#fff;}',
    '.ag-btn-primary:hover{background:var(--accent-h);color:#fff;}',
    '.ag-btn-danger{color:var(--danger);}',
    '.ag-btn-danger:hover{border-color:var(--danger);color:var(--danger);}',
    '.ag-form{display:grid;grid-template-columns:1fr 1fr auto;gap:6px;}',
    '.ag-input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid var(--border);background:rgba(148,163,184,.08);color:var(--text);font-size:12px;outline:none;font-family:inherit;}',
    '.ag-input:focus{border-color:var(--accent);}',
    '.ag-list{display:flex;flex-direction:column;gap:6px;max-height:220px;overflow-y:auto;}',
    '.ag-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:9px;background:var(--card);border:1px solid var(--border);font-size:12px;transition:background .12s;}',
    '.ag-item:hover{background:var(--card-h);}',
    '.ag-item-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;}',
    '.ag-tag-ov{font-size:10px;padding:1px 5px;border-radius:5px;background:var(--accent-soft);color:var(--accent);margin-right:6px;font-weight:600;}',
    '.ag-del{border:none;background:transparent;color:var(--danger);font-size:12px;font-weight:600;cursor:pointer;padding:2px 6px;border-radius:6px;flex-shrink:0;}',
    '.ag-del:hover{background:rgba(239,68,68,.12);}',
    '.ag-edit{border:none;background:var(--accent-soft);color:var(--accent);font-size:11px;font-weight:600;cursor:pointer;padding:3px 7px;border-radius:6px;flex-shrink:0;}',
    '.ag-edit:hover{background:var(--accent);color:#fff;}',
    '.ag-actions{display:flex;gap:8px;justify-content:space-between;align-items:center;flex-wrap:wrap;}',
    '.ag-btn-grp{display:flex;gap:6px;align-items:center;}',
    '.ag-toast{font-size:11px;color:var(--ok);min-height:16px;}',
    '.ag-empty{font-size:12px;color:var(--muted);text-align:center;padding:18px 8px;}',
    '.ag-pick-bar{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483645;display:none;align-items:center;gap:10px;padding:8px 14px;border-radius:999px;border:1px solid var(--accent);background:var(--bg);color:var(--text);font-size:12px;font-weight:600;box-shadow:0 10px 30px rgba(0,0,0,.35);backdrop-filter:blur(14px);}',
    '.ag-pick-bar.show{display:flex;}',
    '.ag-pick-rect{position:fixed;z-index:2147483644;pointer-events:none;display:none;border:2px solid var(--accent);background:var(--accent-soft);border-radius:6px;transition:all .06s ease-out;}'
  ].join('');

  function el(tag, cls, text) {
    var node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function isolateInputKeys(inputEl) {
    inputEl.addEventListener('keydown', function (e) {
      if (e && e.key !== 'Escape' && typeof e.stopPropagation === 'function') {
        e.stopPropagation();
      }
    });
  }

  function clampCoords(right, bottom) {
    var vw = Math.max(80, (root.innerWidth || 1200) - 72);
    var vh = Math.max(60, (root.innerHeight || 800) - 44);
    return {
      right: Math.max(8, Math.min(vw, right)),
      bottom: Math.max(8, Math.min(vh, bottom))
    };
  }

  function mountPanel() {
    if (!doc.body) return;
    if (doc.getElementById && doc.getElementById('ag-zhtw-panel-host')) return;

    var host = doc.createElement('div');
    host.id = 'ag-zhtw-panel-host';
    var shadow = typeof host.attachShadow === 'function' ? host.attachShadow({ mode: 'open' }) : host;

    var style = doc.createElement('style');
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);

    var wrap = el('div', 'ag-wrap');
    wrap.setAttribute('data-theme', 'auto');
    shadow.appendChild(wrap);

    // 可拖曳＋雙擊快切懸浮膠囊
    var fab = el('button', 'ag-fab');
    fab.type = 'button';
    fab.setAttribute('title', '單擊開啟設定 · 雙擊快速切換中英 · 可拖曳移動 (F5 + F6)');
    var fabDot = el('span', 'ag-fab-dot');
    var fabTxt = el('span', '', '繁中');
    fab.appendChild(fabDot);
    fab.appendChild(fabTxt);
    wrap.appendChild(fab);

    var dragState = null;
    var suppressClick = false;
    fab.addEventListener('pointerdown', function (e) {
      if (!e || e.button !== 0) return;
      var curRight = parseInt(fab.style.right || '16', 10) || 16;
      var curBottom = parseInt(fab.style.bottom || '16', 10) || 16;
      dragState = { startX: e.clientX, startY: e.clientY, origRight: curRight, origBottom: curBottom, moved: false };
      if (typeof fab.setPointerCapture === 'function') {
        try { fab.setPointerCapture(e.pointerId); } catch (err) {}
      }
    });
    fab.addEventListener('pointermove', function (e) {
      if (!dragState || !e) return;
      var dx = e.clientX - dragState.startX;
      var dy = e.clientY - dragState.startY;
      if (!dragState.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) dragState.moved = true;
      if (!dragState.moved) return;
      var clamped = clampCoords(dragState.origRight - dx, dragState.origBottom - dy);
      fab.style.right = clamped.right + 'px';
      fab.style.bottom = clamped.bottom + 'px';
    });
    fab.addEventListener('pointerup', function () {
      if (!dragState) return;
      if (dragState.moved) {
        suppressClick = true;
        var ctrl = root.__AGY_ZHTW_CTRL__;
        if (ctrl) {
          ctrl.setFabPos({
            right: parseInt(fab.style.right || '16', 10) || 16,
            bottom: parseInt(fab.style.bottom || '16', 10) || 16
          });
        }
      }
      dragState = null;
    });
    var fabClickTimer = null;
    fab.addEventListener('dblclick', function (e) {
      if (fabClickTimer) { clearTimeout(fabClickTimer); fabClickTimer = null; }
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (ctrl) {
        ctrl.setEnabled(!ctrl.getConfig().enabled);
        syncUI();
      }
    });

    // 模態框
    var backdrop = el('div', 'ag-backdrop');
    var modal = el('div', 'ag-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Antigravity 繁體中文介面設定');
    backdrop.appendChild(modal);
    wrap.appendChild(backdrop);

    var head = el('div', 'ag-head');
    var titleBox = el('div');
    var titleRow = el('div', 'ag-title-row');
    titleRow.appendChild(el('div', 'ag-title', 'Antigravity 繁體中文'));
    titleRow.appendChild(el('span', 'ag-badge', 'v1.0.0'));
    titleBox.appendChild(titleRow);
    titleBox.appendChild(el('div', 'ag-sub', '純介面繁體中文化 · 快捷鍵 F5 + F6（或 Ctrl/Cmd + Shift + L）'));
    var closeBtn = el('button', 'ag-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '關閉');
    head.appendChild(titleBox);
    head.appendChild(closeBtn);
    modal.appendChild(head);

    var tabs = el('div', 'ag-tabs');
    var tabGeneral = el('button', 'ag-tab active', '一般與統計');
    var tabSearch = el('button', 'ag-tab', '搜尋與預覽');
    var tabCustom = el('button', 'ag-tab', '自訂覆寫');
    tabGeneral.type = 'button';
    tabSearch.type = 'button';
    tabCustom.type = 'button';
    tabs.appendChild(tabGeneral);
    tabs.appendChild(tabSearch);
    tabs.appendChild(tabCustom);
    modal.appendChild(tabs);

    var bodyGeneral = el('div', 'ag-body');
    var bodySearch = el('div', 'ag-body');
    var bodyCustom = el('div', 'ag-body');
    bodySearch.style.display = 'none';
    bodyCustom.style.display = 'none';
    modal.appendChild(bodyGeneral);
    modal.appendChild(bodySearch);
    modal.appendChild(bodyCustom);

    function switchTab(which) {
      tabGeneral.className = which === 'general' ? 'ag-tab active' : 'ag-tab';
      tabSearch.className = which === 'search' ? 'ag-tab active' : 'ag-tab';
      tabCustom.className = which === 'custom' ? 'ag-tab active' : 'ag-tab';
      bodyGeneral.style.display = which === 'general' ? 'flex' : 'none';
      bodySearch.style.display = which === 'search' ? 'flex' : 'none';
      bodyCustom.style.display = which === 'custom' ? 'flex' : 'none';
      syncUI();
    }

    // === Tab 1: General ===
    var rowEnable = el('div', 'ag-row');
    var lblEnable = el('div');
    lblEnable.appendChild(el('div', 'ag-label', '啟用繁體中文介面'));
    lblEnable.appendChild(el('div', 'ag-desc', '關閉時免重啟，立即原位還原為英文原文'));
    var swEnable = el('button', 'ag-switch');
    swEnable.type = 'button';
    swEnable.setAttribute('role', 'switch');
    rowEnable.appendChild(lblEnable);
    rowEnable.appendChild(swEnable);
    bodyGeneral.appendChild(rowEnable);

    var rowBrand = el('div', 'ag-row ag-row-col');
    rowBrand.appendChild(el('div', 'ag-label', '標題列品牌名稱'));
    var segBrand = el('div', 'ag-seg');
    var brandOptions = [
      { id: 'english', label: '保留原名' },
      { id: 'translated', label: '反重力' },
      { id: 'hidden', label: '隱藏' }
    ];
    var brandBtns = {};
    brandOptions.forEach(function (opt) {
      var b = el('button', 'ag-seg-btn', opt.label);
      b.type = 'button';
      b.addEventListener('click', function () {
        var ctrl = root.__AGY_ZHTW_CTRL__;
        if (ctrl) ctrl.setBrandTitle(opt.id);
        syncUI();
      });
      brandBtns[opt.id] = b;
      segBrand.appendChild(b);
    });
    rowBrand.appendChild(segBrand);
    bodyGeneral.appendChild(rowBrand);

    var rowUsageEn = el('div', 'ag-row');
    var lblUsageEn = el('div');
    lblUsageEn.appendChild(el('div', 'ag-label', '用量與配額維持英文'));
    lblUsageEn.appendChild(el('div', 'ag-desc', '開啟後，用量、配額、重設倒數與點數文案維持英文原文'));
    var swUsageEn = el('button', 'ag-switch');
    swUsageEn.type = 'button';
    swUsageEn.setAttribute('role', 'switch');
    rowUsageEn.appendChild(lblUsageEn);
    rowUsageEn.appendChild(swUsageEn);
    bodyGeneral.appendChild(rowUsageEn);

    var rowTheme = el('div', 'ag-row ag-row-col');
    rowTheme.appendChild(el('div', 'ag-label', '設定面板外觀主題'));
    var segTheme = el('div', 'ag-seg');
    var themeOptions = [
      { id: 'auto', label: '跟隨系統' },
      { id: 'dark', label: '深色' },
      { id: 'light', label: '淺色' }
    ];
    var themeBtns = {};
    themeOptions.forEach(function (opt) {
      var b = el('button', 'ag-seg-btn', opt.label);
      b.type = 'button';
      b.addEventListener('click', function () {
        var ctrl = root.__AGY_ZHTW_CTRL__;
        if (ctrl) ctrl.setTheme(opt.id);
        syncUI();
      });
      themeBtns[opt.id] = b;
      segTheme.appendChild(b);
    });
    rowTheme.appendChild(segTheme);
    bodyGeneral.appendChild(rowTheme);

    var rowFab = el('div', 'ag-row');
    var lblFab = el('div');
    lblFab.appendChild(el('div', 'ag-label', '顯示可拖曳懸浮設定鈕'));
    lblFab.appendChild(el('div', 'ag-desc', '雙擊懸浮鈕可快速切換中／英，隱藏後按 F5 + F6 開啟'));
    var swFab = el('button', 'ag-switch');
    swFab.type = 'button';
    swFab.setAttribute('role', 'switch');
    rowFab.appendChild(lblFab);
    rowFab.appendChild(swFab);
    bodyGeneral.appendChild(rowFab);

    var statsGrid = el('div', 'ag-stats');
    function makeStat(label) {
      var box = el('div', 'ag-stat');
      var val = el('div', 'ag-stat-v', '—');
      box.appendChild(val);
      box.appendChild(el('div', 'ag-stat-k', label));
      statsGrid.appendChild(box);
      return val;
    }
    var stDict = makeStat('內建詞條 / 正則');
    var stNodes = makeStat('已翻譯節點數');
    var stHit = makeStat('快取命中率');
    var stMs = makeStat('最近全量掃描耗時');
    bodyGeneral.appendChild(statsGrid);

    var footerGen = el('div', 'ag-actions');
    var toastGen = el('div', 'ag-toast', '');
    var toastGenTimer = null;
    function showGenToast(msg) {
      toastGen.textContent = msg;
      if (toastGenTimer) clearTimeout(toastGenTimer);
      toastGenTimer = setTimeout(function () { toastGen.textContent = ''; toastGenTimer = null; }, 2000);
    }
    var genBtns = el('div', 'ag-btn-grp');
    var resetArmed = false;
    var resetBtn = el('button', 'ag-btn ag-btn-danger', '重設偏好');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', function () {
      if (!resetArmed) {
        resetArmed = true;
        resetBtn.textContent = '確認重設？';
        setTimeout(function () { resetArmed = false; resetBtn.textContent = '重設偏好'; }, 3000);
        return;
      }
      resetArmed = false;
      resetBtn.textContent = '重設偏好';
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (ctrl) ctrl.resetPrefs();
      syncUI();
      showGenToast('已還原預設設定');
    });
    var rescanBtn = el('button', 'ag-btn', '重新掃描');
    rescanBtn.type = 'button';
    rescanBtn.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (ctrl) ctrl.rescan();
      syncUI();
      showGenToast('已完成重新掃描');
    });
    genBtns.appendChild(resetBtn);
    genBtns.appendChild(rescanBtn);
    footerGen.appendChild(toastGen);
    footerGen.appendChild(genBtns);
    bodyGeneral.appendChild(footerGen);

    // === Tab 2: Live Translation Preview & Dictionary Search ===
    var searchInp = el('input', 'ag-input');
    searchInp.placeholder = '輸入英文句測試即時翻譯，或搜尋詞庫（例如 Thought for 8s、分割畫面）...';
    isolateInputKeys(searchInp);
    bodySearch.appendChild(searchInp);

    var previewBox = el('div', 'ag-preview');
    var previewTxt = el('div', 'ag-preview-txt', '');
    var previewOvBtn = el('button', 'ag-edit', '覆寫此句');
    previewOvBtn.type = 'button';
    previewBox.appendChild(previewTxt);
    previewBox.appendChild(previewOvBtn);
    bodySearch.appendChild(previewBox);

    var lastPreviewEn = '';
    var lastPreviewTw = '';
    previewOvBtn.addEventListener('click', function () {
      if (!lastPreviewEn) return;
      inpEn.value = lastPreviewEn;
      inpTw.value = lastPreviewTw || '';
      switchTab('custom');
    });

    var searchList = el('div', 'ag-list');
    searchList.appendChild(el('div', 'ag-empty', '輸入任意英文句可即時預覽翻譯，或關鍵字搜尋 6,000+ 筆詞條'));
    bodySearch.appendChild(searchList);

    var searchTimer = null;
    function runDictSearch() {
      var q = String(searchInp.value || '').trim();
      while (searchList.firstChild) searchList.removeChild(searchList.firstChild);
      if (!q) {
        previewBox.className = 'ag-preview';
        searchList.appendChild(el('div', 'ag-empty', '輸入任意英文句可即時預覽翻譯，或關鍵字搜尋 6,000+ 筆詞條'));
        return;
      }
      var ctrl = root.__AGY_ZHTW_CTRL__;
      var liveRes = ctrl && typeof ctrl.translatePreview === 'function' ? ctrl.translatePreview(q) : null;
      var hasLiveTranslation = Boolean(liveRes && liveRes !== q);
      if (hasLiveTranslation) {
        lastPreviewEn = q;
        lastPreviewTw = liveRes;
        previewTxt.textContent = '即時譯文：' + liveRes;
        previewTxt.setAttribute('title', q + ' → ' + liveRes);
        previewBox.className = 'ag-preview show';
      } else {
        previewBox.className = 'ag-preview';
      }

      var hits = ctrl ? ctrl.searchDictionary(q, 30) : [];
      if (hits.length === 0) {
        searchList.appendChild(el('div', 'ag-empty', hasLiveTranslation ? '此句由動態規則／正則即時翻譯（非靜態詞條）' : '找不到符合「' + q + '」的詞條'));
        return;
      }
      hits.forEach(function (item) {
        var row = el('div', 'ag-item');
        var txt = el('div', 'ag-item-txt');
        if (item.overridden) txt.appendChild(el('span', 'ag-tag-ov', '自訂'));
        txt.appendChild(doc.createTextNode ? doc.createTextNode(item.en + ' → ' + item.tw) : el('span', '', item.en + ' → ' + item.tw));
        txt.setAttribute('title', item.en + ' → ' + item.tw);
        var ovBtn = el('button', 'ag-edit', '覆寫');
        ovBtn.type = 'button';
        ovBtn.addEventListener('click', function () {
          inpEn.value = item.en;
          inpTw.value = item.tw;
          switchTab('custom');
        });
        row.appendChild(txt);
        row.appendChild(ovBtn);
        searchList.appendChild(row);
      });
    }
    searchInp.addEventListener('input', function () {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(runDictSearch, 100);
    });

    // === Tab 3: Custom Overrides ===
    var form = el('div', 'ag-form');
    var inpEn = el('input', 'ag-input');
    inpEn.placeholder = '英文原文（如 Settings）';
    isolateInputKeys(inpEn);
    var inpTw = el('input', 'ag-input');
    inpTw.placeholder = '自訂繁體譯文';
    isolateInputKeys(inpTw);
    var addBtn = el('button', 'ag-btn ag-btn-primary', '新增');
    addBtn.type = 'button';
    form.appendChild(inpEn);
    form.appendChild(inpTw);
    form.appendChild(addBtn);
    bodyCustom.appendChild(form);

    var listBox = el('div', 'ag-list');
    bodyCustom.appendChild(listBox);

    var footerCust = el('div', 'ag-actions');
    var toastCust = el('div', 'ag-toast', '');
    var btnGroup = el('div', 'ag-btn-grp');
    var pickBtn = el('button', 'ag-btn', '畫面取詞');
    pickBtn.type = 'button';
    var importBtn = el('button', 'ag-btn', '匯入 JSON');
    importBtn.type = 'button';
    var exportBtn = el('button', 'ag-btn', '複製 JSON');
    exportBtn.type = 'button';
    var clearBtn = el('button', 'ag-btn ag-btn-danger', '清空');
    clearBtn.type = 'button';
    btnGroup.appendChild(pickBtn);
    btnGroup.appendChild(importBtn);
    btnGroup.appendChild(exportBtn);
    btnGroup.appendChild(clearBtn);
    footerCust.appendChild(toastCust);
    footerCust.appendChild(btnGroup);
    bodyCustom.appendChild(footerCust);

    var importBox = el('div', 'ag-row ag-row-col');
    importBox.style.display = 'none';
    var importArea = el('textarea', 'ag-input');
    importArea.rows = 3;
    importArea.placeholder = '貼上 JSON 物件，例如 {"Settings": "偏好設定"}';
    isolateInputKeys(importArea);
    var importConfirm = el('button', 'ag-btn ag-btn-primary', '套用匯入');
    importConfirm.type = 'button';
    importBox.appendChild(importArea);
    importBox.appendChild(importConfirm);
    bodyCustom.appendChild(importBox);

    var toastCustTimer = null;
    function showCustToast(msg) {
      toastCust.textContent = msg;
      if (toastCustTimer) clearTimeout(toastCustTimer);
      toastCustTimer = setTimeout(function () { toastCust.textContent = ''; toastCustTimer = null; }, 2200);
    }

    function submitOverride() {
      var k = String(inpEn.value || '').trim();
      var v = String(inpTw.value || '').trim();
      if (!k || !v) { showCustToast('請填寫原文與譯文'); return; }
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      var next = ctrl.getConfig().customDict;
      next[k] = v;
      ctrl.setCustomDict(next);
      inpEn.value = '';
      inpTw.value = '';
      syncUI();
      showCustToast('已套用自訂詞條');
    }

    addBtn.addEventListener('click', submitOverride);
    inpTw.addEventListener('keydown', function (e) { if (e && e.key === 'Enter') submitOverride(); });

    importBtn.addEventListener('click', function () {
      importBox.style.display = importBox.style.display === 'none' ? 'flex' : 'none';
    });
    importConfirm.addEventListener('click', function () {
      try {
        var parsed = JSON.parse(String(importArea.value || '').trim());
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          showCustToast('JSON 必須為鍵值物件');
          return;
        }
        var ctrl = root.__AGY_ZHTW_CTRL__;
        if (!ctrl) return;
        var merged = ctrl.getConfig().customDict;
        var count = 0;
        for (var pk in parsed) {
          var ptk = String(pk || '').trim();
          if (Object.prototype.hasOwnProperty.call(parsed, pk) && typeof parsed[pk] === 'string' && ptk &&
              ptk !== '__proto__' && ptk !== 'constructor' && ptk !== 'prototype') {
            merged[ptk] = parsed[pk];
            count++;
          }
        }
        ctrl.setCustomDict(merged);
        importArea.value = '';
        importBox.style.display = 'none';
        syncUI();
        showCustToast('已匯入 ' + count + ' 條自訂詞條');
      } catch (e) {
        showCustToast('JSON 格式無效');
      }
    });

    exportBtn.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      var json = JSON.stringify(ctrl ? ctrl.getConfig().customDict : {}, null, 2);
      if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
        root.navigator.clipboard.writeText(json).then(function () {
          showCustToast('已複製 JSON 到剪貼簿');
        }).catch(function () { showCustToast('無法存取剪貼簿'); });
      } else {
        showCustToast('目前環境不支援剪貼簿 API');
      }
    });

    clearBtn.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      ctrl.setCustomDict({});
      syncUI();
      showCustToast('已清空所有自訂詞條');
    });

    function renderCustomList(customDict) {
      while (listBox.firstChild) listBox.removeChild(listBox.firstChild);
      var keys = Object.keys(customDict || {});
      if (keys.length === 0) {
        listBox.appendChild(el('div', 'ag-empty', '尚未新增任何自訂覆寫詞條（優先級高於內建詞庫）'));
        return;
      }
      keys.forEach(function (k) {
        var row = el('div', 'ag-item');
        var txt = el('div', 'ag-item-txt', k + '  →  ' + customDict[k]);
        txt.setAttribute('title', k + ' → ' + customDict[k]);
        var del = el('button', 'ag-del', '移除');
        del.type = 'button';
        del.addEventListener('click', function () {
          var ctrl = root.__AGY_ZHTW_CTRL__;
          if (!ctrl) return;
          var next = ctrl.getConfig().customDict;
          delete next[k];
          ctrl.setCustomDict(next);
          syncUI();
          showCustToast('已移除覆寫');
        });
        row.appendChild(txt);
        row.appendChild(del);
        listBox.appendChild(row);
      });
    }

    swEnable.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      ctrl.setEnabled(!ctrl.getConfig().enabled);
      syncUI();
    });

    swUsageEn.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      ctrl.setUsageEnglish(!ctrl.getConfig().usageEnglish);
      syncUI();
    });

    swFab.addEventListener('click', function () {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      ctrl.setShowFab(!ctrl.getConfig().showFab);
      syncUI();
    });

    tabGeneral.addEventListener('click', function () { switchTab('general'); });
    tabSearch.addEventListener('click', function () { switchTab('search'); });
    tabCustom.addEventListener('click', function () { switchTab('custom'); });

    function applyFabPos(fabPos) {
      var pos = fabPos ? clampCoords(fabPos.right, fabPos.bottom) : { right: 16, bottom: 16 };
      fab.style.right = pos.right + 'px';
      fab.style.bottom = pos.bottom + 'px';
    }

    function syncUI() {
      var ctrl = root.__AGY_ZHTW_CTRL__;
      if (!ctrl) return;
      var c = ctrl.getConfig();
      var s = ctrl.getStats();

      wrap.setAttribute('data-theme', c.theme || 'auto');
      applyFabPos(c.fabPos);

      swEnable.setAttribute('aria-checked', c.enabled ? 'true' : 'false');
      swUsageEn.setAttribute('aria-checked', c.usageEnglish ? 'true' : 'false');
      swFab.setAttribute('aria-checked', c.showFab ? 'true' : 'false');
      fabDot.className = c.enabled ? 'ag-fab-dot' : 'ag-fab-dot off';
      fab.className = c.showFab ? 'ag-fab' : 'ag-fab hidden';

      brandOptions.forEach(function (opt) {
        brandBtns[opt.id].className = c.brandTitle === opt.id ? 'ag-seg-btn active' : 'ag-seg-btn';
      });
      themeOptions.forEach(function (opt) {
        themeBtns[opt.id].className = (c.theme || 'auto') === opt.id ? 'ag-seg-btn active' : 'ag-seg-btn';
      });

      stDict.textContent = s.exactCount + ' / ' + s.patternCount;
      stNodes.textContent = String(s.translatedNodes);
      var totalLookups = s.cacheHits + s.cacheMisses;
      stHit.textContent = totalLookups > 0 ? (Math.round((s.cacheHits / totalLookups) * 100) + '%') : '100%';
      stMs.textContent = s.lastScanMs + ' ms';

      var ovCount = Object.keys(c.customDict || {}).length;
      tabCustom.textContent = ovCount > 0 ? ('自訂覆寫 (' + ovCount + ')') : '自訂覆寫';
      renderCustomList(c.customDict);
    }

    function openModal() {
      syncUI();
      backdrop.className = 'ag-backdrop open';
    }

    function closeModal() {
      backdrop.className = 'ag-backdrop';
    }

    fab.addEventListener('click', function () {
      if (suppressClick) { suppressClick = false; return; }
      if (fabClickTimer) clearTimeout(fabClickTimer);
      fabClickTimer = setTimeout(function () {
        fabClickTimer = null;
        openModal();
      }, 220);
    });
    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) closeModal(); });

    if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', function () {
        var ctrl = root.__AGY_ZHTW_CTRL__;
        if (ctrl) applyFabPos(ctrl.getConfig().fabPos);
      });
    }

    var heldFnKeys = { f5: false, f6: false };
    var lastFnKeyTime = { f5: 0, f6: 0 };
    var FN_CHORD_MS = 400;

    function toggleModal() {
      if (backdrop.className.indexOf('open') !== -1) closeModal();
      else openModal();
    }

    doc.addEventListener('keydown', function (e) {
      if (!e) return;
      var k = String(e.key || '').toLowerCase();
      if (k === 'f5' || k === 'f6') {
        var now = Date.now();
        var other = k === 'f5' ? 'f6' : 'f5';
        heldFnKeys[k] = true;
        lastFnKeyTime[k] = now;
        if (heldFnKeys[other] || (lastFnKeyTime[other] > 0 && now - lastFnKeyTime[other] <= FN_CHORD_MS)) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof e.stopPropagation === 'function') e.stopPropagation();
          heldFnKeys.f5 = false;
          heldFnKeys.f6 = false;
          lastFnKeyTime.f5 = 0;
          lastFnKeyTime.f6 = 0;
          toggleModal();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === 'l') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        toggleModal();
      } else if (e.key === 'Escape' && backdrop.className.indexOf('open') !== -1) {
        closeModal();
      }
    });

    doc.addEventListener('keyup', function (e) {
      if (!e) return;
      var k = String(e.key || '').toLowerCase();
      if (k === 'f5' || k === 'f6') heldFnKeys[k] = false;
    });

    if (typeof root.addEventListener === 'function') {
      root.addEventListener('blur', function () {
        heldFnKeys.f5 = false;
        heldFnKeys.f6 = false;
      });
    }

    doc.body.appendChild(host);
    syncUI();

    // 畫面點選取詞覆寫模式 (Inspect & Override)
    var pickBar = el('div', 'ag-pick-bar');
    pickBar.appendChild(el('span', '', '請點擊畫面上任意 UI 標籤以擷取原文 · 按 Esc 取消'));
    var pickCancelBtn = el('button', 'ag-del', '取消');
    pickCancelBtn.type = 'button';
    pickBar.appendChild(pickCancelBtn);
    wrap.appendChild(pickBar);

    var pickRect = el('div', 'ag-pick-rect');
    wrap.appendChild(pickRect);

    var picking = false;
    function extractOriginalFromEl(target) {
      if (!target || target.nodeType !== 1) return { orig: '', curr: '' };
      var origParts = [];
      var currParts = [];
      var walk = function (n) {
        if (!n) return;
        if (n.nodeType === 3) {
          var o = n._agyOrigRaw !== undefined ? String(n._agyOrigRaw) : String(n.nodeValue || '');
          var c = String(n.nodeValue || '');
          if (o.trim()) origParts.push(o.trim());
          if (c.trim()) currParts.push(c.trim());
        } else if (n.nodeType === 1 && n.childNodes) {
          for (var i = 0; i < n.childNodes.length; i++) walk(n.childNodes[i]);
        }
      };
      walk(target);
      return { orig: origParts.join(' ').trim(), curr: currParts.join(' ').trim() };
    }

    function onPickMove(e) {
      if (!picking || !e || !e.target) return;
      var t = e.target;
      if (t === host || (t && t.id === 'ag-zhtw-panel-host') || typeof t.getBoundingClientRect !== 'function') {
        pickRect.style.display = 'none';
        return;
      }
      var r = t.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        pickRect.style.display = 'block';
        pickRect.style.left = r.left + 'px';
        pickRect.style.top = r.top + 'px';
        pickRect.style.width = r.width + 'px';
        pickRect.style.height = r.height + 'px';
      }
    }

    function stopPicker() {
      if (!picking) return;
      picking = false;
      pickBar.className = 'ag-pick-bar';
      pickRect.style.display = 'none';
      if (typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('click', onPickClick, true);
        doc.removeEventListener('pointermove', onPickMove, true);
      }
    }

    function onPickClick(e) {
      if (!picking || !e) return;
      var t = e.target;
      if (t === host || (t && t.id === 'ag-zhtw-panel-host')) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      var res = extractOriginalFromEl(t);
      stopPicker();
      if (res.orig) {
        inpEn.value = res.orig;
        inpTw.value = res.curr && res.curr !== res.orig ? res.curr : '';
      }
      openModal();
      switchTab('custom');
      if (res.orig) showCustToast('已擷取原文，可編輯譯文後按新增');
    }

    function startPicker() {
      closeModal();
      picking = true;
      pickBar.className = 'ag-pick-bar show';
      doc.addEventListener('click', onPickClick, true);
      doc.addEventListener('pointermove', onPickMove, true);
    }

    pickBtn.addEventListener('click', startPicker);
    pickCancelBtn.addEventListener('click', function () { stopPicker(); openModal(); });
    doc.addEventListener('keydown', function (e) {
      if (picking && e && e.key === 'Escape') { stopPicker(); openModal(); }
    });

    root.__AGY_ZHTW_PANEL__ = {
      open: openModal,
      close: closeModal,
      sync: syncUI,
      switchTab: switchTab,
      startPicker: startPicker,
      stopPicker: stopPicker,
      host: host
    };
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', mountPanel);
  } else {
    mountPanel();
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
