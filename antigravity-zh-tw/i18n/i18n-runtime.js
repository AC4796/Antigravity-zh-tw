/**
 * Antigravity Traditional Chinese (zh-TW) Localization Engine (v1.0.0)
 * 基於 Antigravity-Chinese-Localization (MIT, v2.34.0) 詞庫與規則衍生，
 * 針對台灣繁體中文介面重構，內建前綴分桶正則引擎、Issue #58 DOM 物理隔離、
 * 免重啟即時還原原文與自訂詞條覆寫機制。
 * 授權與致謝詳見 THIRD_PARTY_NOTICES.md。
 */
(function (root) {
  'use strict';

  if (!root) {
    root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  }
  if (!root) return;

  var VOICE_NAMES = {
    arlo: 1, cleo: 1, finn: 1, fola: 1, gero: 1, lora: 1, neno: 1, olin: 1, tari: 1,
    aoede: 1, charon: 1, fenrir: 1, kore: 1, leda: 1, orus: 1, puck: 1, zephyr: 1,
    orbit: 1, vale: 1, pegasus: 1, nova: 1, dipper: 1, ursa: 1, vega: 1, capella: 1, sirius: 1
  };

  var RE_HAS_ASCII = /[a-zA-Z]/;
  var RE_HAS_ASCII2 = /[a-zA-Z]{2,}/;
  var RE_HAS_DIGIT = /\d/;
  var RE_HAS_CJK = /[\u4e00-\u9fff]/;

  function formatDurationTw(str) {
    return String(str).trim()
      .replace(/^<\s*1\s*m(?:in(?:ute)?s?)?$/i, '不到 1 分鐘')
      .replace(/(\d+)\s*d(?:ays?)?\b/gi, '$1 天 ')
      .replace(/(\d+)\s*h(?:(?:ou)?rs?)?\b/gi, '$1 小時 ')
      .replace(/(\d+)\s*m(?:in(?:ute)?s?)?\b(?!\s*o)/gi, '$1 分鐘 ')
      .replace(/(\d+)\s*s(?:ec(?:ond)?s?)?\b/gi, '$1 秒 ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function formatShortcut(sc) {
    if (!sc) return '';
    return String(sc).split('+').map(function (part) {
      var lp = part.toLowerCase();
      if (lp === 'ctrl') return 'Ctrl';
      if (lp === 'cmd') return 'Cmd';
      if (lp === 'shift') return 'Shift';
      if (lp === 'alt' || lp === 'opt') return part.charAt(0).toUpperCase() + lp.slice(1);
      return part.toUpperCase();
    }).join('+');
  }

  function looksLikeFilePathOrUrl(str) {
    if (!str || /\s/.test(str)) return false;
    if (/^(?:https?|wss?|file|vscode|antigravity):\/\//i.test(str)) return true;
    if (/^[a-zA-Z0-9_.\-@]+\/[a-zA-Z0-9_.\-\/]+$/.test(str)) return true;
    if (/^[a-zA-Z]:\\[^\s]+$/.test(str)) return true;
    if (/^[a-zA-Z0-9_\-]+\.(?:js|ts|tsx|jsx|mjs|cjs|json|md|py|sh|bat|ps1|css|html|yml|yaml|asar|exe|png|svg|txt|log)$/i.test(str)) return true;
    return false;
  }

  /**
   * 建構高效率繁體中文介面翻譯引擎（供 Electron preload 與 Node 測試共用）
   */
  function createI18nEngine(dictData, customOverrides) {
    var data = dictData || {};
    var exactDict = data.exact || {};
    var coreWords = data.coreWords || {};
    var selfHealMap = data.selfHealMap || {};
    var customDict = customOverrides && typeof customOverrides === 'object' ? Object.assign({}, customOverrides) : {};

    var hasOwn = Object.prototype.hasOwnProperty;
    var translatedValues = new Set();
    var lowerDictionary = new Map();

    for (var k in exactDict) {
      if (hasOwn.call(exactDict, k)) {
        var ev = exactDict[k];
        if (RE_HAS_ASCII.test(ev)) translatedValues.add(ev);
        var lk = k.toLowerCase();
        if (lk !== 'end' && !lowerDictionary.has(lk)) {
          lowerDictionary.set(lk, ev);
        }
      }
    }

    // 正則多層特徵分桶索引：首詞精準桶 + 非字母開頭桶 + 通用桶，將冷未命中掃描降到最低
    function hasTopLevelPipe(pat) {
      var depth = 0, esc = false;
      for (var i = 0; i < pat.length; i++) {
        var ch = pat[i];
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') depth = depth > 0 ? depth - 1 : 0;
        else if (ch === '|' && depth === 0) return true;
      }
      return false;
    }

    var rawPatterns = (data.patterns || []).concat(data.rules || []);
    var patterns = [];
    var wordBuckets = new Map();
    var nonAlphaAnchored = [];
    var fallbackPatterns = [];
    var fallbackDigitPatterns = [];

    for (var ri = 0; ri < rawPatterns.length; ri++) {
      var rp = rawPatterns[ri];
      var pSrc = rp.regex;
      var entry = {
        src: pSrc,
        regex: null,
        replacement: rp.replacement,
        needsDigit: /\\d|\[0-9\]/.test(pSrc)
      };
      patterns.push(entry);

      var noPipe = !hasTopLevelPipe(pSrc);
      var leadMatch = noPipe && pSrc.match(/^\^([A-Za-z]{2,})(?:\\s|\s|\\b|\(|:|,|\.|\$|\[|\/)/);
      if (leadMatch) {
        var bucketKey = leadMatch[1].toLowerCase();
        var list = wordBuckets.get(bucketKey);
        if (!list) { list = []; wordBuckets.set(bucketKey, list); }
        list.push(entry);
      } else if (noPipe && /^\^(?:\\d|\(\\d|\\\(|\\\+|\d|\[0-9\])/.test(pSrc)) {
        nonAlphaAnchored.push(entry);
      } else if (entry.needsDigit) {
        fallbackDigitPatterns.push(entry);
      } else {
        fallbackPatterns.push(entry);
      }
    }

    var translationCache = new Map();
    var MAX_CACHE_SIZE = 8000;
    var stats = { cacheHits: 0, cacheMisses: 0 };

    function cacheAndReturn(key, value) {
      if (translationCache.size >= MAX_CACHE_SIZE) {
        var iter = translationCache.keys();
        for (var ci = 0; ci < 1000; ci++) {
          var oldK = iter.next().value;
          if (oldK !== undefined) translationCache.delete(oldK);
          else break;
        }
      }
      translationCache.set(key, value);
      return value;
    }

    function normalizeWhitespace(str) {
      var len = str.length;
      if (len === 0) return '';
      // 零配置熱路徑：大多數 UI 標籤無前後空白與連續空白，直接 O(n) 掃描免除 RegExp 分配
      var cFirst = str.charCodeAt(0);
      var cLast = str.charCodeAt(len - 1);
      if (cFirst > 32 && cLast > 32) {
        var clean = true;
        var prevSpace = false;
        for (var i = 0; i < len; i++) {
          var ch = str.charCodeAt(i);
          if (ch === 32) {
            if (prevSpace) { clean = false; break; }
            prevSpace = true;
          } else if (ch < 32 || ch === 160) {
            clean = false; break;
          } else {
            prevSpace = false;
          }
        }
        if (clean) return str;
      }
      return str.replace(/\s+/g, ' ').trim();
    }

    function lookupLower(keyStr) {
      if (!keyStr) return undefined;
      if (hasOwn.call(exactDict, keyStr)) return exactDict[keyStr];
      return lowerDictionary.get(String(keyStr).toLowerCase());
    }

    function execEntry(entry, text) {
      var re = entry.regex || (entry.regex = new RegExp(entry.src));
      return re.test(text) ? text.replace(re, entry.replacement) : null;
    }

    function runPatternPass(text) {
      var hasDigit = RE_HAS_DIGIT.test(text);
      var c0 = text.charCodeAt(0);
      var startsAlpha = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122);
      var res;
      if (startsAlpha) {
        var firstWordMatch = text.match(/^([A-Za-z]{2,})\b/);
        if (firstWordMatch) {
          var bucket = wordBuckets.get(firstWordMatch[1].toLowerCase());
          if (bucket) {
            for (var bi = 0; bi < bucket.length; bi++) {
              var bp = bucket[bi];
              if (bp.needsDigit && !hasDigit) continue;
              res = execEntry(bp, text);
              if (res !== null) return res;
            }
          }
        }
      } else {
        for (var ni = 0; ni < nonAlphaAnchored.length; ni++) {
          var np = nonAlphaAnchored[ni];
          if (np.needsDigit && !hasDigit) continue;
          res = execEntry(np, text);
          if (res !== null) return res;
        }
      }
      if (hasDigit) {
        for (var di = 0; di < fallbackDigitPatterns.length; di++) {
          res = execEntry(fallbackDigitPatterns[di], text);
          if (res !== null) return res;
        }
      }
      for (var fi = 0; fi < fallbackPatterns.length; fi++) {
        res = execEntry(fallbackPatterns[fi], text);
        if (res !== null) return res;
      }
      return null;
    }

    function matchPatterns(text) {
      var first = runPatternPass(text);
      if (first === null || first === text) return null;
      // 僅當首次替換後仍有連續英文單詞時，進行一次輕量追譯（取代原本 O(N^2) 全表迴圈）
      if (RE_HAS_ASCII2.test(first)) {
        var second = runPatternPass(first);
        if (second !== null && second !== first) return second;
      }
      return first;
    }

    /**
     * Antigravity 2.34.0 動態規則管線（權限核准、Orchestrator、Side Question、分割畫面、設定、Computer Use）
     */
    function applyDynamicRules(trimmed) {
      var c0 = trimmed.charCodeAt(0);
      var lc = c0 | 32; // ASCII 快速小寫化，O(1) 首字分派

      switch (lc) {
        case 104: // h
          if (/^Hey there,\s*what should we build today\?$/i.test(trimmed)) return '嘿，今天想建立點什麼？';
          if (/^Hey\s+(.+?),\s*what should we build today\?$/i.test(trimmed)) return trimmed.replace(/^Hey\s+(.+?),\s*what should we build today\?$/i, '嘿，$1，今天想建立點什麼？');
          if (/^High\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^High\s*·\s*(.+)$/i, '高 · $1');
          break;
        case 119: // w
          if (/^Welcome back,\s*(.+?)\.\s*Where should we pick up\?$/i.test(trimmed)) return trimmed.replace(/^Welcome back,\s*(.+?)\.\s*Where should we pick up\?$/i, '歡迎回來，$1。我們要從哪裡繼續？');
          if (/^Welcome back\.\s*Where should we pick up\?$/i.test(trimmed)) return '歡迎回來。我們要從哪裡繼續？';
          break;
        case 103: // g
          if (/^Good to see you,\s*(.+?)\.\s*What's next\?$/i.test(trimmed)) return trimmed.replace(/^Good to see you,\s*(.+?)\.\s*What's next\?$/i, '很高興見到你，$1。接下來做什麼？');
          if (/^Good to see you\.\s*What's next\?$/i.test(trimmed)) return '很高興見到你。接下來做什麼？';
          break;
        case 121: // y
          if (/^Yes,\s+allow downloads from (.+?) for this run$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+allow downloads from (.+?) for this run$/i, '是，本次執行允許從 $1 下載');
          if (/^Yes,\s+save rule for (.+?) in this conversation$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+save rule for (.+?) in this conversation$/i, '是，在目前對話中為 $1 儲存規則');
          if (/^Yes,\s+allow downloads from (.+?) in this conversation$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+allow downloads from (.+?) in this conversation$/i, '是，在目前對話中允許從 $1 下載');
          if (/^Yes,\s+and always allow (.+?) in this conversation$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+and always allow (.+?) in this conversation$/i, '是，並在目前對話中始終允許 $1');
          if (/^Yes,\s+allow (.+?) in this conversation$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+allow (.+?) in this conversation$/i, '是，在目前對話中允許 $1');
          if (/^Yes,\s+save rule for (.+?) globally$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+save rule for (.+?) globally$/i, '是，全域儲存 $1 的規則');
          if (/^Yes,\s+always allow downloads from (.+)$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+always allow downloads from (.+)$/i, '是，始終允許從 $1 下載');
          if (/^Yes,\s+always allow (.+)$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+always allow (.+)$/i, '是，始終允許 $1');
          if (/^Yes,\s+and always allow (.+)$/i.test(trimmed)) return trimmed.replace(/^Yes,\s+and always allow (.+)$/i, '是，並始終允許 $1');
          if (/^Your Plan:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Your Plan:\s*(.+)$/i, '您的方案：$1');
          break;
        case 99: // c
          if (/^Conflicts with your configured Ask permission:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Conflicts with your configured Ask permission:\s*(.+)$/i, '與您設定的詢問權限衝突：$1');
          if (/^Conflicts with "/i.test(trimmed)) {
            var cParts = trimmed.split(/;\s*/);
            var mappedParts = [];
            for (var cIdx = 0; cIdx < cParts.length; cIdx++) {
              var cp = cParts[cIdx];
              if (/^Conflicts with "(.+)" \(press Enter to replace\)$/i.test(cp)) mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(press Enter to replace\)$/i, '與「$1」衝突（按 Enter 取代）'));
              else if (/^Conflicts with "(.+)" \(managed by application menu\)$/i.test(cp)) mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(managed by application menu\)$/i, '與「$1」衝突（由應用程式選單管理）'));
              else if (/^Conflicts with "(.+)" \(reserved for sidebar switching\)$/i.test(cp)) mappedParts.push(cp.replace(/^Conflicts with "(.+)" \(reserved for sidebar switching\)$/i, '與「$1」衝突（保留用於側邊欄切換）'));
              else if (/^Conflicts with "(.+)" \((.+)\)$/i.test(cp)) mappedParts.push(cp.replace(/^Conflicts with "(.+)" \((.+)\)$/i, '與「$1」衝突（$2）'));
              else if (/^Conflicts with "(.+)"$/i.test(cp)) mappedParts.push(cp.replace(/^Conflicts with "(.+)"$/i, '與「$1」衝突'));
              else mappedParts.push(cp);
            }
            return mappedParts.join('；');
          }
          if (/^Customize Sidebar\)\.$/.test(trimmed)) return '自訂側邊欄）中檢視。';
          if (/^Compacting\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Compacting\s*·\s*(.+)$/i, '正在壓縮上下文 · $1');
          break;
        case 114: // r
          if (/^Requires manual confirmation:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Requires manual confirmation:\s*(.+)$/i, '需要人工確認：$1');
          if (/^Recursively\s+deleting\s+the\s+pre-existing\s+directory\s+(.+?)\s+permanently\s+destroys\s+files\s+outside\s+the\s+workspace\s+that\s+cannot\s+be\s+locally\s+recovered\.?$/i.test(trimmed)) {
            return trimmed.replace(/^Recursively\s+deleting\s+the\s+pre-existing\s+directory\s+(.+?)\s+permanently\s+destroys\s+files\s+outside\s+the\s+workspace\s+that\s+cannot\s+be\s+locally\s+recovered\.?$/i, '遞迴刪除已有目錄 $1 將永久銷毀工作區外且無法在本機還原的檔案。');
          }
          if (/^Requesting permission to (access|execute|run|read|write|edit|modify|delete|use|download)\s+(.+)$/i.test(trimmed)) {
            var verbMap = { access: '存取', execute: '執行', run: '執行', read: '讀取', write: '寫入', edit: '編輯', modify: '修改', delete: '刪除', use: '使用', download: '下載' };
            return trimmed.replace(/^Requesting permission to (access|execute|run|read|write|edit|modify|delete|use|download)\s+(.+)$/i, function (_m, verb, target) { return '正在請求' + (verbMap[verb.toLowerCase()] || verb) + '權限：' + target; });
          }
          if (/^Reply to\s+(.+)$/i.test(trimmed)) return trimmed.replace(/^Reply to\s+(.+)$/i, '回覆 $1');
          if (/^Recording shortcut for (.+)\. Press keys to bind, Enter to save, Escape to cancel\.$/.test(trimmed)) return trimmed.replace(/^Recording shortcut for (.+)\. Press keys to bind, Enter to save, Escape to cancel\.$/, '正在為 $1 錄製快捷鍵。按下按鍵綁定，Enter 儲存，Escape 取消。');
          if (/^Resets?\s+in\s+(.+)$/i.test(trimmed)) return trimmed.replace(/^Resets?\s+in\s+(.+)$/i, function (_m, t) { return formatDurationTw(t) + '後重設'; });
          if (/^Reopen (Accessibility|Screen Recording) settings$/i.test(trimmed)) return trimmed.replace(/^Reopen (Accessibility|Screen Recording) settings$/i, function (_m, perm) { return '重新開啟' + (/^Accessibility$/i.test(perm) ? '輔助使用' : '螢幕錄製') + '設定'; });
          break;
        case 115: // s
          if (/^Save rule to always allow (.+?)\?$/i.test(trimmed)) {
            var actionMap = { 'running this command': '執行此命令', 'running this command outside the sandbox': '在沙箱外執行此命令', 'using this mcp tool': '使用此 MCP 工具', 'a one-time administrator (uac) elevation': '一次性管理員 (UAC) 權限提升', 'access to this resource': '存取此資源' };
            return trimmed.replace(/^Save rule to always allow (.+?)\?$/i, function (_m, act) { return '儲存規則以始終允許' + (actionMap[act.trim().toLowerCase()] || act) + '？'; });
          }
          if (/^Side question \(conversation ([^)]+)\):\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Side question \(conversation ([^)]+)\):\s*(.+)$/i, '側邊提問（對話 $1）：$2');
          if (/^Send\s+all\s*\((\d+)\)$/i.test(trimmed)) return trimmed.replace(/^Send\s+all\s*\((\d+)\)$/i, '全部傳送 ($1)');
          if (/^Send\s+all$/i.test(trimmed)) return '全部傳送';
          if (/^Send\s+now:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Send\s+now:\s*(.+)$/i, '立即傳送：$1');
          if (/^Settings for conversations outside of (.+)\.$/.test(trimmed)) {
            var nounMap1 = { projects: '專案', workspaces: '工作區', folders: '資料夾', conversations: '對話' };
            return trimmed.replace(/^Settings for conversations outside of (.+)\.$/, function (_m, noun) { return (nounMap1[String(noun).trim().toLowerCase()] || noun) + '之外對話的設定。'; });
          }
          if (/^Sent response:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Sent response:\s*(.+)$/, '已傳送回覆：$1');
          if (/^Skipped:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Skipped:\s*(.+)$/, '已略過：$1');
          if (/^Skipped\s+(.+)$/.test(trimmed)) return trimmed.replace(/^Skipped\s+(.+)$/, '已略過：$1');
          if (/^Select Sidebar Item (\d+)$/i.test(trimmed)) return trimmed.replace(/^Select Sidebar Item (\d+)$/i, '選擇側邊欄第 $1 項');
          if (/^Show (\d+) More$/i.test(trimmed)) return trimmed.replace(/^Show (\d+) More$/i, '顯示其餘 $1 項');
          if (/^Show\s+(\d+)\s+more\s+subagents?$/i.test(trimmed)) return trimmed.replace(/^Show\s+(\d+)\s+more\s+subagents?$/i, '顯示其餘 $1 個子代理');
          if (/^Screen Recording settings$/i.test(trimmed)) return '螢幕錄製設定';
          break;
        case 97: // a
          if (/^Allow ([^?\r\n]{2,120})\?$/i.test(trimmed)) {
            var allowActionMap = { 'running this command': '執行此命令', 'running this command outside the sandbox': '在沙箱外執行此命令', 'using this mcp tool': '使用此 MCP 工具', 'a one-time administrator (uac) elevation': '一次性管理員 (UAC) 權限提升', 'access to this resource': '存取此資源', 'the browser agent to download a file': '瀏覽器代理下載檔案' };
            return trimmed.replace(/^Allow ([^?\r\n]{2,120})\?$/i, function (_m, act) { var mapped = allowActionMap[act.trim().toLowerCase()]; return mapped ? ('是否允許' + mapped + '？') : ('是否允許 ' + act + '？'); });
          }
          if (/^Ask(?:\s+|\s*\/\s*)btw(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i.test(trimmed)) return trimmed.replace(/^Ask(?:\s+|\s*\/\s*)btw(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i, function (_m, sc) { return sc ? ('透過 /btw 提問 ' + formatShortcut(sc)) : '透過 /btw 提問'; });
          if (/^Agent settings and permissions for conversations outside of (.+)\.$/.test(trimmed)) {
            var nounMap2 = { projects: '專案', workspaces: '工作區', folders: '資料夾', conversations: '對話' };
            return trimmed.replace(/^Agent settings and permissions for conversations outside of (.+)\.$/, function (_m, noun) { return (nounMap2[String(noun).trim().toLowerCase()] || noun) + '之外對話的代理設定與權限。'; });
          }
          if (/^Automation (\d+)$/i.test(trimmed)) return trimmed.replace(/^Automation (\d+)$/i, '自動化 $1');
          if (/^Accessibility settings$/i.test(trimmed)) return '輔助使用設定';
          break;
        case 101: // e
          if (trimmed === 'End') return '結束';
          if (/^Extra(?:\s+High)?\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Extra(?:\s+High)?\s*·\s*(.+)$/i, '極高 · $1');
          if (/^Edit side question title:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Edit side question title:\s*(.+)$/i, function (_m, t) { return '編輯側邊提問標題：' + t.trim(); });
          break;
        case 108: // l
          if (/^Low\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Low\s*·\s*(.+)$/i, '低 · $1');
          if (/^Line (\d+) → (\d+)$/.test(trimmed)) return trimmed.replace(/^Line (\d+) → (\d+)$/, '第 $1 → $2 行');
          if (/^Live preview unavailable\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Live preview unavailable\s*·\s*(.+)$/i, function (_m, d) { return '即時預覽無法使用 · ' + (d === 'not installed' ? '未安裝' : d); });
          break;
        case 109: // m
          if (/^Medium\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Medium\s*·\s*(.+)$/i, '中 · $1');
          if (/^Max\s*·\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^Max\s*·\s*(.+)$/i, '最高 · $1');
          if (/^More options for (.+)$/.test(trimmed)) return trimmed.replace(/^More options for (.+)$/, '$1 的更多選項');
          if (/^menu\)\.$/.test(trimmed)) return '選單）中檢視。';
          if (/^Marked\s+(\d+)\s+conversations?\s+as\s+read$/i.test(trimmed)) return trimmed.replace(/^Marked\s+(\d+)\s+conversations?\s+as\s+read$/i, '已將 $1 個對話標示為已讀');
          if (/^Model unavailable,\s*retrying(?:\s+in\s+(\d+s))?(?:\s*\(attempt\s+(\d+)\/(\d+)\))?$/i.test(trimmed)) {
            return trimmed.replace(/^Model unavailable,\s*retrying(?:\s+in\s+(\d+s))?(?:\s*\(attempt\s+(\d+)\/(\d+)\))?$/i, function (_m, w, c, mx) {
              var base = w ? ('模型暫時無法使用，將在 ' + w + ' 後重試') : '模型暫時無法使用，正在重試';
              return (c && mx) ? (base + '（第 ' + c + '/' + mx + ' 次嘗試）') : base;
            });
          }
          break;
        case 118: // v
          if (/^View\s+Diff\s+for\s+(.+)$/i.test(trimmed)) return trimmed.replace(/^View\s+Diff\s+for\s+(.+)$/i, '檢視 $1 的差異');
          if (/^View archived in the sidebar \($/.test(trimmed)) return '已封存內容可在側邊欄（';
          break;
        case 116: // t
          if (/^There was an error determining the code changes that this undo action will make:\s*(.+)$/i.test(trimmed)) return trimmed.replace(/^There was an error determining the code changes that this undo action will make:\s*(.+)$/i, '判定此復原操作將產生的程式碼變更時發生錯誤：$1');
          if (/^Telemetry is turned off for your account\.\s+This means\s+(.+?)\s+does not collect any of your prompts,\s*content,\s*or model responses,\s*but will still collect general usage patterns\s*\(e\.g\.,\s*feature adoption,\s*active user counts\)\.?$/i.test(trimmed)) {
            return trimmed.replace(/^Telemetry is turned off for your account\.\s+This means\s+(.+?)\s+does not collect any of your prompts,\s*content,\s*or model responses,\s*but will still collect general usage patterns\s*\(e\.g\.,\s*feature adoption,\s*active user counts\)\.?$/i, '您的帳戶已關閉遙測功能。這代表 $1 不會收集您的任何提示詞、內容或模型回覆，但仍會收集一般使用模式（例如功能採用率、活躍使用者數）。');
          }
          break;
        case 113: // q
          if (/^Quote(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i.test(trimmed)) return trimmed.replace(/^Quote(?:\s+((?:Ctrl|Cmd)(?:\+[a-zA-Z0-9]+)+))?$/i, function (_m, sc) { return sc ? ('引用 ' + formatShortcut(sc)) : '引用'; });
          break;
        case 112: // p
          if (/^Please retry:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Please retry:\s*(.+)$/, '請重試：$1');
          if (/^Pin Entire (Workspace|Project|Repo)$/i.test(trimmed)) return trimmed.replace(/^Pin Entire (Workspace|Project|Repo)$/i, function (_m, t) { return '釘選整個' + (/^Workspace$/i.test(t) ? '工作區' : (/^Project$/i.test(t) ? '專案' : '程式碼庫')); });
          if (/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps done$/i.test(trimmed)) return trimmed.replace(/^Plan,\s*(\d+)\s+of\s+(\d+)\s+steps done$/i, '計畫：已完成 $1 / $2 步');
          break;
        case 117: // u
          if (trimmed === 'Use') return '使用';
          if (/^Unpin (Workspace|Project|Repo)$/i.test(trimmed)) return trimmed.replace(/^Unpin (Workspace|Project|Repo)$/i, function (_m, t) { return '取消釘選' + (/^Workspace$/i.test(t) ? '工作區' : (/^Project$/i.test(t) ? '專案' : '程式碼庫')); });
          if (/^UI Plugin (\d+)$/i.test(trimmed)) return trimmed.replace(/^UI Plugin (\d+)$/i, 'UI 擴充功能 $1');
          if (/^Use\s+([A-Za-z0-9_-]+)$/i.test(trimmed)) {
            var voiceCand = trimmed.replace(/^Use\s+/i, '');
            if (VOICE_NAMES[voiceCand.toLowerCase()]) return '使用 ' + voiceCand;
          }
          break;
        case 111: // o
          if (/^Open Subagent:\s*(.+)$/.test(trimmed)) return trimmed.replace(/^Open Subagent:\s*(.+)$/, '開啟子代理：$1');
          if (/^Opens the New Conversation screen for this (workspace|project)$/i.test(trimmed)) return trimmed.replace(/^Opens the New Conversation screen for this (workspace|project)$/i, function (_m, t) { return '為此' + (/^workspace$/i.test(t) ? '工作區' : '專案') + '開啟新增對話畫面'; });
          if (/^Open image (\d+) of (\d+)$/i.test(trimmed)) return trimmed.replace(/^Open image (\d+) of (\d+)$/i, '開啟第 $1 張圖片（共 $2 張）');
          if (/^Open (Accessibility|Screen Recording) settings$/i.test(trimmed)) return trimmed.replace(/^Open (Accessibility|Screen Recording) settings$/i, function (_m, perm) { return '開啟' + (/^Accessibility$/i.test(perm) ? '輔助使用' : '螢幕錄製') + '設定'; });
          break;
        case 110: // n
          if (/^No messages in last (\d+) steps\s*(?:—|,|·)\s*(load older|Load more)$/i.test(trimmed)) {
            return trimmed.replace(/^No messages in last (\d+) steps\s*(?:—|,|·)\s*(load older|Load more)$/i, function (_m, n, tail) {
              if (/Load more/i.test(tail)) return '最近 ' + n + ' 步中無訊息 · 載入更多';
              if (trimmed.indexOf(',') !== -1) return '最近 ' + n + ' 步中無訊息，載入更早內容';
              return '最近 ' + n + ' 步中無訊息 — 載入更早內容';
            });
          }
          if (/^No visible messages in last (\d+) steps\. Activate Load older messages to continue\.$/i.test(trimmed)) return trimmed.replace(/^No visible messages in last (\d+) steps\. Activate Load older messages to continue\.$/i, '最近 $1 步中沒有可見訊息，請點擊「載入更早的訊息」以繼續。');
          break;
        case 105: // i
          if (/^Image (\d+)$/i.test(trimmed)) return trimmed.replace(/^Image (\d+)$/i, '圖片 $1');
          break;
        default:
          if (c0 === 43 && /^\+(\d+)\s+attachments?$/i.test(trimmed)) return trimmed.replace(/^\+(\d+)\s+attachments?$/i, '+$1 個附件');
          if (c0 === 63 && /^\? This action cannot be undone\.$/.test(trimmed)) return '嗎？此操作無法復原。';
          if (c0 >= 48 && c0 <= 57) {
            if (/^(\d+)\s+models\s+selected$/i.test(trimmed)) return trimmed.replace(/^(\d+)\s+models\s+selected$/i, '已選擇 $1 個模型');
            if (/^(\d+)\s+pinned\s+conversations?$/i.test(trimmed)) return trimmed.replace(/^(\d+)\s+pinned\s+conversations?$/i, '$1 個釘選對話');
            if (/^(\d+(?:\.\d+)?)%\s*left$/i.test(trimmed)) return trimmed.replace(/^(\d+(?:\.\d+)?)%\s*left$/i, '$1% 可用');
            if (/^(\d+)\s+agents?\s+working,\s*live preview unavailable$/i.test(trimmed)) return trimmed.replace(/^(\d+)\s+agents?\s+working,\s*live preview unavailable$/i, '$1 個代理正在工作，即時預覽無法使用');
            if (/^(\d+)\/(\d+)\s+steps(?:\s*·\s*(\d+)\s+failed)?(?:\s*·\s*(\d+)\s+skipped)?(?:\.\s*(Show|Hide)\s+plan)?$/i.test(trimmed)) {
              return trimmed.replace(/^(\d+)\/(\d+)\s+steps(?:\s*·\s*(\d+)\s+failed)?(?:\s*·\s*(\d+)\s+skipped)?(?:\.\s*(Show|Hide)\s+plan)?$/i, function (_m, d, tot, f, s, tog) {
                var r = d + '/' + tot + ' 步';
                if (f) r += ' · ' + f + ' 失敗';
                if (s) r += ' · ' + s + ' 已略過';
                if (tog) r += '。' + (/hide/i.test(tog) ? '隱藏計畫' : '顯示計畫');
                return r;
              });
            }
            if (/^(?:(\d+)s left|(?:(\d+)d\s+)?(?:(\d+)h\s+)?(\d+)m left|(\d+)h left)$/.test(trimmed)) {
              var mLeft = trimmed.match(/^(?:(\d+)s left|(?:(\d+)d\s+)?(?:(\d+)h\s+)?(\d+)m left|(\d+)h left)$/);
              if (mLeft[1] !== undefined) return '剩餘 ' + mLeft[1] + ' 秒';
              if (mLeft[5] !== undefined) return '剩餘 ' + mLeft[5] + ' 小時';
              var parts = [];
              if (mLeft[2] !== undefined) parts.push(mLeft[2] + ' 天');
              if (mLeft[3] !== undefined) parts.push(mLeft[3] + ' 小時');
              if (mLeft[4] !== undefined) parts.push(mLeft[4] + ' 分鐘');
              return '剩餘 ' + parts.join(' ');
            }
          }
          break;
      }

      // 少數非固定首字規則（統一小寫一次做 O(1) indexOf 快篩，修復大小寫遺漏 Bug）
      var lowerTail = trimmed.toLowerCase();
      if (lowerTail.indexOf('modified in ') !== -1 && /\bModified\s+in\s+([a-zA-Z0-9_\-/.]+)/i.test(trimmed)) {
        return trimmed.replace(/\bModified\s+in\s+([a-zA-Z0-9_\-/.]+)/gi, '已在 $1 中修改');
      }
      if (trimmed.length > 8 && trimmed.endsWith(' setting')) {
        var scopeKey = trimmed.slice(0, -8).trim();
        var scopeCommon = /^(?:proxy|system|display|environment|network|keyboard|editor|terminal|audio|video|browser|privacy|appearance|notification|account|billing|search|default|project|security|session|cookie|user|local|global|custom|theme|font|language|timezone|timeout|color|tab|spacing|indent|scale|cursor|permissions?|this|that|your|my|our|their|his|her|its|the|an?|some|any|each|every|one|same|other|new|old|current|previous|next|first|last)s?$/i;
        var scopeProse = /^(?:configure|enable|disable|change|update|reset|set|use|keep|edit|select|choose|check|override|follow|apply|increase|decrease|adjust|modify|save|clear|delete|remove|find|see|try|need|want|make|too|no|not|all|any|some|each|every|your|this|that|the|an?|our|their|his|her|its)\b/i;
        if (scopeKey === 'Your This Computer') return '沿用您在「本機」的設定';
        if (scopeKey === 'Your Remote') return '沿用您在「遠端」的設定';
        if (scopeKey && !scopeCommon.test(scopeKey)) {
          var hasCjk = RE_HAS_CJK.test(scopeKey);
          var isSingle = !/\s/.test(scopeKey);
          var isSlug = isSingle && (/^[A-Z]/.test(scopeKey) || /[-_.\d]/.test(scopeKey));
          var isTitlePhrase = /\s/.test(scopeKey) && !scopeProse.test(scopeKey) &&
            scopeKey.split(/\s+/).every(function (tok) { return /^[A-Z0-9]/.test(tok) || /^(?:of|for|and|in|on|to|v\d+)$/i.test(tok); });
          if (hasCjk || isSlug || isTitlePhrase) return '沿用「' + scopeKey + '」的設定';
        }
      }
      if (trimmed.indexOf('Queues after the turn') !== -1 && /^(.+?)\s+Queues after the turn$/.test(trimmed)) return trimmed.replace(/^(.+?)\s+Queues after the turn$/, '$1 在目前回合結束後排隊');
      if (trimmed.indexOf('Sends immediately') !== -1 && /^(.+?)\s+Sends immediately$/.test(trimmed)) return trimmed.replace(/^(.+?)\s+Sends immediately$/, '$1 立即傳送');
      if (trimmed.indexOf('sends next in queue') !== -1 && /^(.+?)\s+On empty prompt, sends next in queue$/.test(trimmed)) return trimmed.replace(/^(.+?)\s+On empty prompt, sends next in queue$/, '$1 輸入框為空時，傳送佇列中的下一則');
      if (lowerTail.indexOf('showing ') !== -1 && /^(.+),\s*showing (\d+) of (\d+)$/i.test(trimmed)) {
        return trimmed.replace(/^(.+),\s*showing (\d+) of (\d+)$/i, function (_m, prefix, shown, total) { return (lookupLower(prefix.trim()) || prefix) + '，已顯示 ' + shown + ' / ' + total + ' 筆'; });
      }
      if (lowerTail.indexOf('(experimental)') !== -1 && /^(.+) \(experimental\)$/i.test(trimmed)) return trimmed.replace(/^(.+) \(experimental\)$/i, '$1（實驗性）');
      if (lowerTail.indexOf('(opens in ') !== -1 && /^(.+?) \(opens in (external browser|a new tab)\)$/i.test(trimmed)) {
        return trimmed.replace(/^(.+?) \(opens in (external browser|a new tab)\)$/i, function (_m, prefix, kind) { return prefix + (/external/i.test(kind) ? '（在外部瀏覽器中開啟）' : '（在新分頁中開啟）'); });
      }
      var resetDurRe = /^(.+?),\s*resets?\s+in\s+(<\s*1\s*m(?:in(?:ute)?s?)?|\d+\s*(?:d(?:ays?)?|h(?:(?:ou)?rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)(?:[,\s]+\d+\s*(?:d(?:ays?)?|h(?:(?:ou)?rs?)?|m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?))*)\.?$/i;
      if (lowerTail.indexOf('reset') !== -1 && resetDurRe.test(trimmed)) {
        return trimmed.replace(resetDurRe, function (_m, label, t) {
          var lMap = { 'weekly limit': '每週配額', 'daily limit': '每日配額', 'hourly limit': '每小時配額', 'monthly limit': '每月配額', '5-hour limit': '5 小時配額', 'five-hour limit': '5 小時配額', 'five hour limit': '5 小時配額' };
          return (lMap[label.trim().toLowerCase()] || lookupLower(label.trim()) || label.trim()) + '，' + formatDurationTw(t) + '後重設';
        });
      }
      if (lowerTail.indexOf('to use your computer') !== -1 && /^(.+?) needs (Accessibility|Screen Recording|both) to use your computer\.$/i.test(trimmed)) {
        return trimmed.replace(/^(.+?) needs (Accessibility|Screen Recording|both) to use your computer\.$/i, function (_m, app, perm) {
          var pTw = /^both$/i.test(perm) ? '輔助使用與螢幕錄製權限' : (/^Accessibility$/i.test(perm) ? '輔助使用權限' : '螢幕錄製權限');
          return app + ' 需要' + pTw + '才能控制您的電腦。';
        });
      }
      return null;
    }

    /**
     * 嚴守 coreWords 單詞邊界的輕量短詞拼接回退（全英文詞 100% 命中才生效）
     */
    function tryCoreWordsFallback(normalized) {
      if (!coreWords || !normalized || normalized.length > 80) return null;
      if (RE_HAS_CJK.test(normalized) || /[-_\\/.]/.test(normalized)) return null;
      if (/\bOrchestrator\b/.test(normalized)) return null;

      var trailPunc = '';
      var core = normalized;
      var pMatch = core.match(/(\.\.\.|…|\.|\?|!|:|：|？|！|。)$/);
      if (pMatch) {
        var mp = pMatch[0];
        core = core.slice(0, -mp.length).trim();
        trailPunc = mp === '.' ? '。' : (mp === '?' ? '？' : (mp === '!' ? '！' : (mp === ':' ? '：' : mp)));
      }
      if (!core) return null;
      var directCore = lookupLower(core);
      if (directCore !== undefined && directCore !== '') return directCore + trailPunc;

      var words = core.split(/\s+/).filter(Boolean);
      if (words.length === 0 || words.length > 3) return null;

      var replacedAny = false;
      var out = [];
      for (var i = 0; i < words.length; i++) {
        var tok = words[i];
        if (!/^[a-zA-Z]+$/.test(tok)) return null;
        var lw = tok.toLowerCase();
        var wTw = hasOwn.call(coreWords, lw)
          ? coreWords[lw]
          : (hasOwn.call(exactDict, tok) ? exactDict[tok] : lowerDictionary.get(lw));
        if (wTw === undefined) return null;
        if (wTw !== tok) replacedAny = true;
        out.push(wTw);
      }
      if (!replacedAny) return null;

      return out.join(' ')
        .replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2')
        .replace(/^Ran\s*命令$/i, '已執行命令')
        .replace(/^Running\s*命令$/i, '正在執行命令')
        .replace(/^Run\s*命令$/i, '執行命令')
        .replace(/Advanced\s*設定/gi, '進階設定')
        .replace(/繼承\s*Global/gi, '繼承全域') + trailPunc;
    }

    function translateSingleUnit(rawStr) {
      if (!rawStr || typeof rawStr !== 'string') return null;
      var normalized = normalizeWhitespace(rawStr);
      if (!normalized) return null;

      // 最高優先級：使用者自訂詞條覆寫
      if (hasOwn.call(customDict, normalized)) {
        return customDict[normalized];
      }

      if (normalized === 'Orchestrator' || looksLikeFilePathOrUrl(normalized)) {
        return normalized;
      }

      if (translationCache.has(normalized)) {
        stats.cacheHits++;
        return translationCache.get(normalized);
      }
      stats.cacheMisses++;

      if (normalized.length > 280) {
        return cacheAndReturn(normalized, null);
      }

      if (hasOwn.call(exactDict, normalized)) {
        return cacheAndReturn(normalized, exactDict[normalized]);
      }

      if (normalized === 'NEW') {
        return cacheAndReturn(normalized, '新');
      }

      if (hasOwn.call(selfHealMap, normalized)) {
        return cacheAndReturn(normalized, selfHealMap[normalized]);
      }

      if (!RE_HAS_ASCII.test(normalized) || translatedValues.has(normalized)) {
        return cacheAndReturn(normalized, null);
      }

      if (RE_HAS_CJK.test(normalized) && !RE_HAS_ASCII2.test(normalized)) {
        return cacheAndReturn(normalized, null);
      }

      var dynamicHit = applyDynamicRules(normalized);
      if (dynamicHit !== null && dynamicHit !== normalized) {
        return cacheAndReturn(normalized, dynamicHit);
      }

      var patHit = matchPatterns(normalized);
      if (patHit !== null) {
        return cacheAndReturn(normalized, patHit);
      }

      var punctuationMatch = normalized.match(/^([\w\s\-\/]+)([:：…\.？\?!！]+)$/);
      if (punctuationMatch) {
        var base = punctuationMatch[1].trim();
        var punc = punctuationMatch[2];
        if (hasOwn.call(exactDict, base)) {
          return cacheAndReturn(normalized, exactDict[base] + (punc === ':' ? '：' : punc));
        }
      }

      var hotkeyMatch = normalized.match(/^([\w\s\-\/]+?)\s*(\((?:Ctrl|Cmd|Alt|Shift)\+[^\s\)]+\)|\b(?:Ctrl|Cmd|Alt|Shift)\+[\w;:,\\/+\-]+)$/i);
      if (hotkeyMatch) {
        var cmdBase = hotkeyMatch[1].trim();
        var hotkey = hotkeyMatch[2].trim();
        if (hasOwn.call(exactDict, cmdBase)) {
          return cacheAndReturn(normalized, exactDict[cmdBase] + ' ' + hotkey);
        }
      }

      if (normalized.indexOf('. ') !== -1 || normalized.indexOf('! ') !== -1 || normalized.indexOf('? ') !== -1 || normalized.indexOf('。') !== -1) {
        var sentences = normalized.split(/([.!?]\s+|[。！？]\s*)/);
        var anyTranslated = false;
        var allTranslated = true;
        var translatedParts = [];
        for (var sIdx = 0; sIdx < sentences.length; sIdx++) {
          var part = sentences[sIdx];
          var trimmedPart = part.trim();
          if (!trimmedPart || /^[.!?。！？\s]+$/.test(part)) {
            translatedParts.push(part.replace(/\.\s*/g, '。 '));
            continue;
          }
          var transPart = (hasOwn.call(exactDict, trimmedPart) ? exactDict[trimmedPart] : null) ||
            (hasOwn.call(exactDict, trimmedPart + '.') ? exactDict[trimmedPart + '.'] : null) ||
            applyDynamicRules(trimmedPart) ||
            matchPatterns(trimmedPart);
          if (!transPart) {
            var pMatch2 = trimmedPart.match(/^([\w\s\-\/]+)([:：…\.？\?!！]+)$/);
            if (pMatch2 && hasOwn.call(exactDict, pMatch2[1].trim())) {
              transPart = exactDict[pMatch2[1].trim()] + (pMatch2[2] === ':' ? '：' : pMatch2[2]);
            }
          }
          if (transPart) {
            anyTranslated = true;
            translatedParts.push(transPart);
          } else {
            allTranslated = false;
            translatedParts.push(part);
          }
        }
        if (anyTranslated && allTranslated) {
          return cacheAndReturn(normalized, translatedParts.join('').replace(/([。！？])[。！？.]*\s*/g, '$1 ').trim());
        }
      }

      var ciHit = lowerDictionary.get(normalized.toLowerCase());
      if (ciHit !== undefined) {
        return cacheAndReturn(normalized, ciHit);
      }

      var coreHit = tryCoreWordsFallback(normalized);
      if (coreHit !== null && coreHit !== normalized) {
        return cacheAndReturn(normalized, coreHit);
      }

      return cacheAndReturn(normalized, null);
    }

    function setCustomDict(nextDict) {
      customDict = nextDict && typeof nextDict === 'object' ? Object.assign({}, nextDict) : {};
      translationCache.clear();
    }

    return {
      translate: translateSingleUnit,
      setCustomDict: setCustomDict,
      getCustomDict: function () { return Object.assign({}, customDict); },
      clearCache: function () { translationCache.clear(); },
      getStats: function () {
        return {
          exactCount: Object.keys(exactDict).length,
          patternCount: patterns.length,
          customCount: Object.keys(customDict).length,
          cacheSize: translationCache.size,
          cacheHits: stats.cacheHits,
          cacheMisses: stats.cacheMisses
        };
      },
      exactDict: exactDict,
      patterns: patterns,
      coreWords: coreWords,
      cache: translationCache,
      normalizeWhitespace: normalizeWhitespace
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createI18nEngine: createI18nEngine };
  }

  if (root && root.__AGY_I18N_INITIALIZED__) return;
  if (root) root.__AGY_I18N_INITIALIZED__ = true;

  var doc = root ? (root.document || (typeof document !== 'undefined' ? document : null)) : null;

  var STORAGE_KEY = 'antigravity_zhtw_prefs_v1';

  function loadPersistedPrefs(baseCfg) {
    var cfg = {
      enabled: baseCfg && typeof baseCfg.enabled === 'boolean' ? baseCfg.enabled : true,
      language: 'zh-TW',
      brandTitle: (baseCfg && baseCfg.brandTitle) || 'english',
      usageEnglish: baseCfg && typeof baseCfg.usageEnglish === 'boolean' ? baseCfg.usageEnglish : false,
      showFab: baseCfg && typeof baseCfg.showFab === 'boolean' ? baseCfg.showFab : true,
      theme: 'auto',
      fabPos: null,
      customDict: {}
    };
    try {
      if (root && root.localStorage) {
        var raw = root.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          var saved = JSON.parse(raw);
          if (saved && typeof saved === 'object') {
            if (typeof saved.enabled === 'boolean') cfg.enabled = saved.enabled;
            if (saved.brandTitle === 'english' || saved.brandTitle === 'translated' || saved.brandTitle === 'hidden') {
              cfg.brandTitle = saved.brandTitle;
            }
            if (typeof saved.usageEnglish === 'boolean') cfg.usageEnglish = saved.usageEnglish;
            if (typeof saved.showFab === 'boolean') cfg.showFab = saved.showFab;
            if (saved.theme === 'auto' || saved.theme === 'dark' || saved.theme === 'light') cfg.theme = saved.theme;
            if (saved.fabPos && typeof saved.fabPos.right === 'number' && typeof saved.fabPos.bottom === 'number') {
              cfg.fabPos = { right: Math.max(8, Math.min(2000, Math.round(saved.fabPos.right))), bottom: Math.max(8, Math.min(2000, Math.round(saved.fabPos.bottom))) };
            }
            if (saved.customDict && typeof saved.customDict === 'object' && !Array.isArray(saved.customDict)) {
              var clean = Object.create(null);
              for (var ck in saved.customDict) {
                var trimmedK = String(ck || '').trim();
                if (Object.prototype.hasOwnProperty.call(saved.customDict, ck) &&
                    typeof saved.customDict[ck] === 'string' && trimmedK &&
                    trimmedK !== '__proto__' && trimmedK !== 'constructor' && trimmedK !== 'prototype') {
                  clean[trimmedK] = saved.customDict[ck];
                }
              }
              cfg.customDict = clean;
            }
          }
        }
      }
    } catch (e) { }
    return cfg;
  }

  function savePersistedPrefs(cfg) {
    try {
      if (root && root.localStorage) {
        root.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          enabled: cfg.enabled,
          brandTitle: cfg.brandTitle,
          usageEnglish: Boolean(cfg.usageEnglish),
          showFab: cfg.showFab,
          theme: cfg.theme || 'auto',
          fabPos: cfg.fabPos || null,
          customDict: cfg.customDict || {}
        }));
      }
    } catch (e) { }
  }

  var I18N_DATA = (root && (root.__AGY_I18N_DATA__ || root.__AGY_I18N_DICT__)) || { exact: {}, patterns: [] };
  var runtimeConfig = loadPersistedPrefs(root && root.__AGY_I18N_CONFIG__);
  var defaultEngine = createI18nEngine(I18N_DATA, runtimeConfig.customDict);
  var USAGE_ENGLISH_RE = /\b(usage|quota|quotas|5[\s-]?h(?:our)?\s*limit|five[\s-]?hour\s*limit|weekly\s*limit|daily\s*(?:request\s*)?limit|rate\s*limits?|ai\s*credits?|credit\s*overages?|credits?\s*(?:left|remaining|used)|resets?\s+in|refreshes?\s+in|resets?\s+soon|refreshes?\s+soon|%\s*left|remaining\s*quota|baseline\s*(?:model\s*)?quota|starter\s*quota|plan\s*usage|extra\s*usage|context\s*usage|context\s*and\s*quota|quota\s*(?:reached|low|exhausted|indicator|refresh)|billing\s*model|auth\s+and\s+billing|get\s+more\s+ai\s+credits|view\s+usage)\b|^\d+\s*(?:d|h|m|s)(?:\s+\d+\s*(?:h|m|s))*\s+left$/i;

  function isUsageText(rawStr) {
    if (!rawStr) return false;
    return USAGE_ENGLISH_RE.test(String(rawStr).trim());
  }

  function translateSingleUnit(rawStr) {
    if (runtimeConfig.usageEnglish && isUsageText(rawStr)) {
      var trimmed = String(rawStr || '').trim();
      if (!runtimeConfig.customDict || !Object.prototype.hasOwnProperty.call(runtimeConfig.customDict, trimmed)) {
        return null;
      }
    }
    return defaultEngine.translate(rawStr);
  }

  var IGNORED_TAGS = {
    SCRIPT: 1, STYLE: 1, CODE: 1, PRE: 1, NOSCRIPT: 1, KBD: 1, SAMP: 1, VAR: 1,
    SVG: 1, PATH: 1, CANVAS: 1, MATH: 1, 'MJX-CONTAINER': 1,
    IFRAME: 1, VIDEO: 1, AUDIO: 1
  };

  var IGNORED_CLASSES = [
    'monaco-editor', 'view-lines', 'view-line', 'monaco-mouse-cursor-text',
    'xterm', 'xterm-rows', 'xterm-screen', 'xterm-accessibility', 'terminal',
    'token', 'hljs', 'shiki', 'prism', 'codemirror', 'line-content', 'gutter',
    'codeblock', 'code-block', 'code-line', 'editor-instance',
    'markdown-body', 'prose', 'thought-content', 'thinking-content', 'thought-box',
    'cursor-edit', 'cursor-text', 'katex', 'mjx-container',
    'group/user-input-step', 'user-message', 'input-area', 'chat-input'
  ];

  var PROTECTED_ID_SET = {
    'ag-zhtw-panel-host': 1
  };

  var PROTECTED_TESTID_PATTERNS = [
    'message-content', 'assistant-message', 'user-message',
    'tool-output', 'command-output', 'terminal-output'
  ];

  var PROTECTED_CLASS_SUBSTRS = [
    'markdown', 'prose', 'chat-message', 'message-body', 'artifact-content',
    'tool-output', 'command-output', 'terminal-output', 'stdout', 'stderr'
  ];

  function escapeRegExpList(items) {
    return items.map(function (s) {
      return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('|');
  }

  var IGNORED_CLASS_CS_RE = new RegExp(escapeRegExpList(IGNORED_CLASSES));
  var PROTECTED_CLASS_CI_RE = new RegExp(escapeRegExpList(PROTECTED_CLASS_SUBSTRS), 'i');
  var PROTECTED_TESTID_RE = new RegExp(escapeRegExpList(PROTECTED_TESTID_PATTERNS));
  var CORE_CLASS_RE = /monaco-editor|xterm|hljs|markdown-body|tool-output|command-output|terminal-output|thought-content|thinking-content/;
  var CORE_PROTECTED_TAGS = { CODE: 1, PRE: 1, SVG: 1, MATH: 1, 'MJX-CONTAINER': 1, SCRIPT: 1, STYLE: 1 };

  var MENTION_CATEGORIES = {
    Rules: 1, '規則': 1,
    Conversation: 1, '對話': 1,
    'PDF Document': 1, 'PDF 文件': 1,
    'MCP Resource': 1, 'MCP 資源': 1,
    'Browser Page': 1, '瀏覽器頁面': 1,
    'Browser Text': 1, '瀏覽器文字': 1,
    Directory: 1, '目錄': 1,
    'Git Commit': 1, 'Git 提交': 1,
    'Git Diff': 1, 'Git 差異': 1
  };

  var TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label', 'data-tooltip', 'alt', 'aria-description'];

  function isModelSelectorBoundary(elem) {
    if (!elem || elem.nodeType !== 1) return false;
    var testId = elem.getAttribute ? elem.getAttribute('data-testid') : null;
    if (testId === 'model-selector-trigger' || testId === 'model-selector-item' ||
        testId === 'model-selector-effort-option' || testId === 'model-selector-effort-group' ||
        testId === 'model-selector-list') {
      return true;
    }
    return Boolean(elem.hasAttribute && elem.hasAttribute('data-effort'));
  }

  function hasProtectedCoreOwnMarkers(cur, checkInputSelf) {
    if (!cur || cur.nodeType !== 1) return false;
    var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
    if (CORE_PROTECTED_TAGS[tag]) return true;
    if (checkInputSelf && (tag === 'INPUT' || tag === 'TEXTAREA')) return true;
    if (cur.id && PROTECTED_ID_SET[cur.id]) return true;
    if (cur.hasAttribute && (
      cur.hasAttribute('data-markdown-root') || cur.hasAttribute('data-markdown-virtualized') ||
      cur.hasAttribute('data-markdown-block-index') || cur.hasAttribute('data-quotable') ||
      cur.hasAttribute('data-quotable-inline') || cur.hasAttribute('data-md-table') ||
      cur.hasAttribute('data-diff-type') || cur.hasAttribute('data-cos-artifact')
    )) {
      return true;
    }
    if (cur.getAttribute) {
      var dtid = cur.getAttribute('data-testid');
      if (dtid === 'user-message-content' || dtid === 'code-gutter' || dtid === 'code-gutter-diff' ||
          cur.getAttribute('contenteditable') === 'true' || cur.getAttribute('role') === 'textbox' ||
          cur.getAttribute('data-lexical-editor') === 'true' || cur.getAttribute('data-language') ||
          cur.getAttribute('data-code')) {
        return true;
      }
    }
    var cls = typeof cur.className === 'string' ? cur.className : '';
    return Boolean(cls && CORE_CLASS_RE.test(cls));
  }

  function hasProtectedNodeOwnMarkers(cur) {
    if (!cur || cur.nodeType !== 1) return false;
    if (cur.id && PROTECTED_ID_SET[cur.id]) return true;
    var tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
    if (IGNORED_TAGS[tag] || tag === 'ARTICLE' || tag === 'BLOCKQUOTE') return true;
    if (cur.isContentEditable || isModelSelectorBoundary(cur)) return true;

    if (cur.hasAttribute && (
      cur.hasAttribute('data-markdown-root') || cur.hasAttribute('data-markdown-virtualized') ||
      cur.hasAttribute('data-markdown-block-index') || cur.hasAttribute('data-quotable') ||
      cur.hasAttribute('data-quotable-inline') || cur.hasAttribute('data-md-table') ||
      cur.hasAttribute('data-diff-type') || cur.hasAttribute('data-cos-artifact')
    )) {
      return true;
    }

    if (cur.getAttribute) {
      if (cur.getAttribute('contenteditable') === 'true' || cur.getAttribute('role') === 'textbox' ||
          cur.getAttribute('role') === 'code' || cur.getAttribute('data-lexical-editor') === 'true' ||
          cur.getAttribute('data-language') || cur.getAttribute('data-code') ||
          cur.getAttribute('data-line') || cur.getAttribute('data-line-number') ||
          cur.getAttribute('data-message-id')) {
        return true;
      }
      var dataRole = cur.getAttribute('data-role') || '';
      if (dataRole === 'assistant' || dataRole === 'user') return true;
      var dtid = cur.getAttribute('data-testid') || '';
      if (dtid === 'code-gutter' || dtid === 'code-gutter-diff' || dtid === 'mcp-tool-step') return true;
      if (dtid && PROTECTED_TESTID_RE.test(dtid)) return true;
    }

    var cls = typeof cur.className === 'string' ? cur.className : '';
    return Boolean(cls && (IGNORED_CLASS_CS_RE.test(cls) || PROTECTED_CLASS_CI_RE.test(cls)));
  }

  function isSafeActionBarNode(cur) {
    if (!cur || cur.nodeType !== 1 || !cur.getAttribute) return false;
    var dtid = cur.getAttribute('data-testid');
    if (dtid === 'queued-decorators' || dtid === 'user-message-actions') return true;
    return dtid === 'thinking-collapsible-trigger' && String(cur.tagName || '').toUpperCase() === 'BUTTON';
  }

  function hasProtectedCoreAncestor(el) {
    var cur = el;
    var depth = 0;
    while (cur && depth < 64) {
      if (cur.nodeType === 1 && hasProtectedCoreOwnMarkers(cur, cur !== el)) return true;
      cur = cur.parentElement || cur.parentNode;
      if (doc && cur === doc.body) break;
      depth++;
    }
    return false;
  }

  // 0 = 放行；1 = 忽略；2 = 安全控制條白名單放行
  function inspectIgnoreState(el) {
    if (!el || el.nodeType !== 1) return 0;
    var cur = el;
    var depth = 0;
    var menuOpt = null;
    var inSafeBar = false;
    var inProtected = false;
    while (cur && depth < 64) {
      if (cur.nodeType === 1) {
        if (hasProtectedCoreOwnMarkers(cur, cur !== el)) return 1;
        if (!menuOpt && cur.getAttribute && cur.getAttribute('data-testid') === 'menu-option-label') menuOpt = cur;
        if (!inSafeBar && isSafeActionBarNode(cur)) inSafeBar = true;
        if (!inProtected && hasProtectedNodeOwnMarkers(cur)) inProtected = true;
      }
      cur = cur.parentElement || cur.parentNode;
      if (doc && cur === doc.body) break;
      depth++;
    }
    if (menuOpt) {
      var optTxt = (menuOpt.innerText || menuOpt.textContent || '').trim();
      if (!Object.prototype.hasOwnProperty.call(MENTION_CATEGORIES, optTxt)) return 1;
      return inSafeBar ? 2 : 0;
    }
    if (inSafeBar) return 2;
    return inProtected ? 1 : 0;
  }

  function resolveOwnIgnoreState(el, ancestorSafeBar) {
    if (!el || el.nodeType !== 1) return ancestorSafeBar ? 2 : 0;
    if (hasProtectedCoreOwnMarkers(el, false)) return 1;
    if (el.getAttribute && el.getAttribute('data-testid') === 'menu-option-label') {
      var optTxt = (el.innerText || el.textContent || '').trim();
      if (!Object.prototype.hasOwnProperty.call(MENTION_CATEGORIES, optTxt)) return 1;
      return (ancestorSafeBar || isSafeActionBarNode(el)) ? 2 : 0;
    }
    if (ancestorSafeBar || isSafeActionBarNode(el)) return 2;
    return hasProtectedNodeOwnMarkers(el) ? 1 : 0;
  }

  var ignoreElementCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function shouldIgnoreElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (ignoreElementCache && ignoreElementCache.has(el)) return ignoreElementCache.get(el);
    var res = inspectIgnoreState(el) === 1;
    if (ignoreElementCache && (res === true || el.isConnected === true)) ignoreElementCache.set(el, res);
    return res;
  }

  function isOwnPanelNode(el) {
    var cur = el;
    var steps = 0;
    while (cur && cur.nodeType === 1 && steps < 16) {
      if (cur.id === 'ag-zhtw-panel-host') return true;
      cur = cur.parentElement || cur.parentNode;
      steps++;
    }
    return false;
  }

  var MARK_ATTR = '_agyDone';
  var currentScanId = 0;
  var domMetrics = { translatedNodes: 0, lastScanMs: 0, totalScans: 0 };

  function applyBrandTitleToText(trimmed, parentEl) {
    if (trimmed !== 'Antigravity' && trimmed !== 'Google Antigravity' &&
        trimmed !== '反重力' && trimmed !== 'Google 反重力') {
      return null;
    }
    var mode = runtimeConfig.brandTitle || 'english';
    if (!parentEl || !parentEl.tagName) return null;
    var tag = parentEl.tagName;
    if (tag === 'CODE' || tag === 'PRE' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SCRIPT' || tag === 'STYLE') return null;

    if (parentEl.closest) {
      try {
        if (parentEl.closest('p, pre, code, blockquote, [class*="message"], [class*="chat"], [class*="content"], [class*="markdown"], [class*="artifact"]')) {
          return null;
        }
      } catch (e) { }
    }

    var cls = typeof parentEl.className === 'string' ? parentEl.className.toLowerCase() : '';
    var isTitleOrDragBar = Boolean(
      (parentEl.getAttribute && (parentEl.getAttribute('data-agy-brand-item') === 'true' || parentEl.getAttribute('data-testid') === 'title-menu-bar-item')) ||
      cls.indexOf('window-title') !== -1 || cls.indexOf('titlebar') !== -1 ||
      cls.indexOf('top-bar') !== -1 || cls.indexOf('app-bar') !== -1 ||
      cls.indexOf('brand') !== -1 || cls.indexOf('logo') !== -1 ||
      (parentEl.closest && parentEl.closest(
        '[data-agy-brand-item="true"], [data-testid="title-menu-bar-item"], .window-title, .titlebar-container, .part.titlebar, .titlebar, [class*="titlebar"], [class*="top-bar"], [class*="sidebar-header"], [style*="-webkit-app-region: drag"], [style*="-webkit-app-region:drag"]'
      ))
    );
    if (!isTitleOrDragBar) return null;

    var isGoogle = trimmed === 'Google Antigravity' || trimmed === 'Google 反重力';
    if (mode === 'hidden') return '';
    if (mode === 'translated') return isGoogle ? 'Google 反重力' : '反重力';
    if (trimmed === '反重力' || trimmed === 'Google 反重力') return isGoogle ? 'Google Antigravity' : 'Antigravity';
    return null;
  }

  function isNewBadgeTextNode(node) {
    var parent = node && (node.parentElement || node.parentNode);
    if (!parent || !parent.closest) return false;
    try {
      var badgeEl = parent.closest('.rounded-full, .bg-secondary.rounded');
      if (!badgeEl) return false;
      var role = badgeEl.getAttribute ? badgeEl.getAttribute('role') : null;
      return role !== 'button' && badgeEl.tagName !== 'BUTTON';
    } catch (e) {
      return false;
    }
  }

  function translateTextNode(node, parentChecked) {
    if (!node || node.nodeType !== 3) return;
    var parent = node.parentElement || node.parentNode;
    if (parent) {
      var pTag = parent.tagName ? String(parent.tagName).toUpperCase() : '';
      if (pTag === 'INPUT' || pTag === 'TEXTAREA') return;
      if (!parentChecked && (shouldIgnoreElement(parent) || hasProtectedCoreAncestor(parent))) return;
    }

    var original = node.nodeValue;
    if ((!original || !original.trim()) && node._agyHiddenOrigBrand) {
      if (runtimeConfig.brandTitle !== 'hidden') {
        var restoredBrand = applyBrandTitleToText(node._agyHiddenOrigBrand, parent) || node._agyHiddenOrigBrand;
        node.nodeValue = (node._agyHiddenLead || '') + restoredBrand + (node._agyHiddenTrail || '');
        node._agyOriginal = node.nodeValue;
        delete node._agyHiddenOrigBrand;
        delete node._agyHiddenLead;
        delete node._agyHiddenTrail;
      }
      return;
    }
    if (!original) return;
    if (node._agyOriginal === original && !node._agyIsBrandNode) return;

    var trimmed = original.trim();
    if (!trimmed) {
      node._agyOriginal = original;
      return;
    }

    var brandMapped = applyBrandTitleToText(trimmed, parent);
    if (brandMapped !== null) {
      node._agyIsBrandNode = true;
      var bLead = original.match(/^\s*/)[0];
      var bTrail = original.match(/\s*$/)[0];
      if (brandMapped === '') {
        node._agyHiddenOrigBrand = trimmed;
        node._agyHiddenLead = bLead;
        node._agyHiddenTrail = bTrail;
        node.nodeValue = '';
      } else {
        delete node._agyHiddenOrigBrand;
        delete node._agyHiddenLead;
        delete node._agyHiddenTrail;
        node.nodeValue = bLead + brandMapped + bTrail;
      }
      node._agyOriginal = node.nodeValue;
      return;
    }

    if (!runtimeConfig.enabled) {
      node._agyOriginal = original;
      return;
    }

    if (trimmed === '.' && node.previousSibling && RE_HAS_CJK.test(node.previousSibling.textContent || '')) {
      if (node._agyOrigRaw === undefined) node._agyOrigRaw = original;
      node.nodeValue = original.replace('.', '。');
      node._agyOriginal = node.nodeValue;
      return;
    }

    // 快速短路：純數字或無英文字母且非自癒詞直接略過
    if (!RE_HAS_ASCII.test(trimmed)) {
      node._agyOriginal = original;
      return;
    }

    var translated = (trimmed === 'New' && isNewBadgeTextNode(node)) ? '新' : translateSingleUnit(trimmed);
    if (translated !== null && translated !== trimmed) {
      if (node._agyOrigRaw === undefined) node._agyOrigRaw = original;
      var noPad = original === trimmed;
      var leadingSpace = noPad ? '' : original.match(/^\s*/)[0];
      var trailingSpace = noPad ? '' : original.match(/\s*$/)[0];
      if (!leadingSpace && node.previousSibling) {
        var prevText = (node.previousSibling.textContent || '').trim();
        if (/[a-zA-Z0-9]$/.test(prevText) && /^[\u4e00-\u9fff]/.test(translated)) {
          leadingSpace = ' ';
        }
      }
      node.nodeValue = leadingSpace + translated + trailingSpace;
      node._agyOriginal = node.nodeValue;
      domMetrics.translatedNodes++;
    } else {
      node._agyOriginal = original;
    }
  }

  function restoreElementToOriginal(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.id && PROTECTED_ID_SET[el.id]) return;

    if (el._agyOrigAttrs) {
      for (var attr in el._agyOrigAttrs) {
        if (Object.prototype.hasOwnProperty.call(el._agyOrigAttrs, attr) && el.setAttribute) {
          el.setAttribute(attr, el._agyOrigAttrs[attr]);
          el[MARK_ATTR + '_' + attr] = undefined;
        }
      }
      delete el._agyOrigAttrs;
    }

    var child = el.firstChild;
    while (child) {
      if (child.nodeType === 3) {
        if (child._agyOrigRaw !== undefined) {
          child.nodeValue = child._agyOrigRaw;
          delete child._agyOrigRaw;
        }
        child._agyOriginal = undefined;
      } else if (child.nodeType === 1) {
        restoreElementToOriginal(child);
      }
      child = child.nextSibling;
    }
  }

  function getFirstDirectTextNode(n) {
    var cur = n;
    while (cur) {
      if (cur.nodeType === 3) return cur;
      if (cur.nodeType === 1 && cur.childNodes && cur.childNodes.length === 1) cur = cur.firstChild;
      else break;
    }
    return null;
  }

  function isHeavyTranslatedDialog(el) {
    if (!el || el.nodeType !== 1) return false;
    var role = el.getAttribute ? el.getAttribute('role') : '';
    if (role !== 'dialog') return false;
    if (el._agyDialogTranslatedAt) return true;
    return Boolean(typeof el.className === 'string' && el.className.indexOf('settings-modal-container') !== -1 && el.childElementCount > 40);
  }

  function translateElement(el, scanId, ancestorState, budget) {
    if (!el || el.nodeType !== 1) return;
    if (scanId && el._agyScanId === scanId) return;
    if (budget) {
      if (budget.remaining <= 0 || budget.skipNode === el || isHeavyTranslatedDialog(el)) return;
      var subCount = typeof el.childElementCount === 'number' ? el.childElementCount : (el.children ? el.children.length : 0);
      if (subCount > 12) return;
      budget.remaining--;
    }
    var ignoreState = ancestorState === undefined ? inspectIgnoreState(el) : resolveOwnIgnoreState(el, ancestorState === 2);
    if (ignoreState === 1) return;
    if (scanId) el._agyScanId = scanId;

    var enabled = runtimeConfig.enabled;
    if (enabled) {
      for (var i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
        var attr = TRANSLATABLE_ATTRS[i];
        if (el.hasAttribute && el.hasAttribute(attr)) {
          var val = el.getAttribute(attr);
          if (val && RE_HAS_ASCII.test(val)) {
            var markKey = MARK_ATTR + '_' + attr;
            if (el[markKey] === val) continue;
            var trans = translateSingleUnit(val);
            if (trans !== null && trans !== val) {
              if (!el._agyOrigAttrs) el._agyOrigAttrs = {};
              if (el._agyOrigAttrs[attr] === undefined) el._agyOrigAttrs[attr] = val;
              el.setAttribute(attr, trans);
              el[markKey] = trans;
            } else {
              el[markKey] = val;
            }
          }
        }
      }
    }

    var elTagUpper = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (elTagUpper === 'INPUT' || elTagUpper === 'TEXTAREA') return;

    // 空狀態多節點殘片收斂 (例如 "No 自動化 yet" -> "尚無自動化")
    if (enabled && el.childNodes && el.childNodes.length >= 2 && el.childNodes.length <= 5) {
      var leafTexts = [];
      var allSimple = true;
      for (var li = 0; li < el.childNodes.length; li++) {
        var ln = el.childNodes[li];
        if (ln.nodeType === 3) leafTexts.push(ln);
        else if (ln.nodeType === 1 && ln.childNodes && ln.childNodes.length === 1 && ln.firstChild.nodeType === 3) leafTexts.push(ln.firstChild);
        else { allSimple = false; break; }
      }
      if (allSimple && leafTexts.length >= 2) {
        var joinedLeaf = '';
        for (var jIdx = 0; jIdx < leafTexts.length; jIdx++) joinedLeaf += leafTexts[jIdx].nodeValue || '';
        var emptyMatch = joinedLeaf.trim().match(/^No\s+(automations?|自動化|conversations?|對話|groups?|分組)\s+yet$/i);
        if (emptyMatch) {
          var eMap = {
            automation: '尚無自動化', automations: '尚無自動化', '自動化': '尚無自動化',
            conversation: '尚無對話', conversations: '尚無對話', '對話': '尚無對話',
            group: '尚無分組', groups: '尚無分組', '分組': '尚無分組'
          };
          var eTarget = eMap[emptyMatch[1].toLowerCase()] || '尚無自動化';
          if (leafTexts[0]._agyOrigRaw === undefined) leafTexts[0]._agyOrigRaw = leafTexts[0].nodeValue;
          leafTexts[0].nodeValue = eTarget;
          leafTexts[0]._agyOriginal = eTarget;
          for (var cClr = 1; cClr < leafTexts.length; cClr++) {
            if (leafTexts[cClr]._agyOrigRaw === undefined) leafTexts[cClr]._agyOrigRaw = leafTexts[cClr].nodeValue;
            leafTexts[cClr].nodeValue = '';
            leafTexts[cClr]._agyOriginal = '';
          }
          return;
        }
      }
    }

    var first = el.firstChild;
    if (enabled && first && first.nextSibling) {
      var allText = true;
      var cur = first;
      while (cur) {
        if (cur.nodeType !== 3) { allText = false; break; }
        cur = cur.nextSibling;
      }
      if (allText) {
        var combinedText = el.textContent;
        if (combinedText && RE_HAS_ASCII.test(combinedText)) {
          var combinedTrans = translateSingleUnit(combinedText);
          if (combinedTrans !== null && combinedTrans !== combinedText) {
            if (first._agyOrigRaw === undefined) first._agyOrigRaw = first.nodeValue;
            first.nodeValue = combinedTrans;
            first._agyOriginal = combinedTrans;
            var other = first.nextSibling;
            while (other) {
              if (other._agyOrigRaw === undefined) other._agyOrigRaw = other.nodeValue;
              other.nodeValue = '';
              other._agyOriginal = '';
              other = other.nextSibling;
            }
            return;
          }
        }
      } else if (!el.childNodes || el.childNodes.length <= 16) {
        var alsoNode = null;
        var whenNode = null;
        var scanCur = first;
        while (scanCur) {
          var tn = getFirstDirectTextNode(scanCur);
          if (tn && tn.nodeValue) {
            var tVal = tn.nodeValue.trim();
            if (/^(?:Also\s+includes|Includes|也包含|包含)$/i.test(tVal)) alsoNode = tn;
            else if (alsoNode && (tVal.indexOf('when working in this project') !== -1 || tVal.indexOf('在此專案中工作時') !== -1)) {
              whenNode = tn;
              break;
            }
          }
          scanCur = scanCur.nextSibling;
        }
        if (alsoNode && whenNode) {
          var alsoText = alsoNode.nodeValue.trim();
          var prefix = (alsoText.indexOf('也') !== -1 || alsoText.indexOf('Also') !== -1) ? '在此專案中工作時，也包含' : '在此專案中工作時包含';
          if (alsoNode._agyOrigRaw === undefined) alsoNode._agyOrigRaw = alsoNode.nodeValue;
          alsoNode.nodeValue = prefix;
          alsoNode._agyOriginal = alsoNode.nodeValue;
          var cleanedWhen = whenNode.nodeValue.replace(/when\s+working\s+in\s+this\s+project[。.]?/gi, '').replace(/在此專案中工作時[。.]?/g, '').trim();
          if (whenNode._agyOrigRaw === undefined) whenNode._agyOrigRaw = whenNode.nodeValue;
          whenNode.nodeValue = cleanedWhen ? ('。 ' + cleanedWhen) : '。';
          whenNode._agyOriginal = whenNode.nodeValue;
        }
      }
    }

    var child = el.firstChild;
    while (child) {
      if (child.nodeType === 3) translateTextNode(child, true);
      else if (child.nodeType === 1) translateElement(child, scanId, ignoreState, budget);
      child = child.nextSibling;
    }
  }

  var observer = null;
  var observing = false;

  function disconnectObserver() {
    if (observer && observing) {
      observer.disconnect();
      observing = false;
    }
  }

  function reconnectObserver() {
    if (observer && !observing && doc && doc.documentElement) {
      observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
      observing = true;
    }
  }

  var getNow = (typeof performance !== 'undefined' && typeof performance.now === 'function')
    ? function () { return performance.now(); }
    : Date.now;

  function safeFullScan() {
    if (!doc || !doc.documentElement) return;
    var t0 = getNow();
    currentScanId++;
    disconnectObserver();
    try {
      translateElement(doc.documentElement, currentScanId);
    } catch (e) { }
    reconnectObserver();
    domMetrics.lastScanMs = Number((getNow() - t0).toFixed(2));
    domMetrics.totalScans++;
  }

  function restoreAllOriginalText() {
    if (!doc || !doc.documentElement) return;
    disconnectObserver();
    try {
      restoreElementToOriginal(doc.documentElement);
      domMetrics.translatedNodes = 0;
    } catch (e) { }
    reconnectObserver();
  }

  var pendingNodes = [];
  var pendingNodeSet = new Set();
  var rafScheduled = false;

  function enqueueNode(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      var nv = node.nodeValue;
      if ((!nv || !RE_HAS_ASCII.test(nv)) && !node._agyHiddenOrigBrand) return;
    }
    var checkEl = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    if (checkEl && checkEl.nodeType === 1 && shouldIgnoreElement(checkEl)) return;
    if (pendingNodeSet.has(node)) return;
    if (pendingNodes.length >= 2000) {
      var dropped = pendingNodes.shift();
      if (dropped) pendingNodeSet.delete(dropped);
    }
    pendingNodes.push(node);
    pendingNodeSet.add(node);
  }

  function isAncestorInBatchSet(node, batchSet) {
    var cur = node.parentElement || node.parentNode;
    var steps = 0;
    while (cur && steps < 64) {
      if (batchSet.has(cur)) return true;
      if (doc && cur === doc.body) break;
      cur = cur.parentElement || cur.parentNode;
      steps++;
    }
    return false;
  }

  function flushPendingNodes() {
    rafScheduled = false;
    if (pendingNodes.length === 0) return;
    var startMs = getNow();
    var limit = Math.min(pendingNodes.length, 400);
    var batch = pendingNodes.slice(0, limit);
    var batchSet = new Set(batch);
    var flushScanId = ++currentScanId;
    var processed = 0;
    disconnectObserver();
    try {
      for (var i = 0; i < batch.length; i++) {
        var node = batch[i];
        pendingNodeSet.delete(node);
        processed++;
        if (!node || node.isConnected === false) continue;
        if (node.nodeType === 1) {
          if (node._agyScanId === flushScanId || isAncestorInBatchSet(node, batchSet)) continue;
          translateElement(node, flushScanId);
          if (node.getAttribute && node.getAttribute('role') === 'dialog') {
            node._agyDialogTranslatedAt = Date.now();
          }
        } else if (node.nodeType === 3) {
          var p = node.parentElement || node.parentNode;
          if (p && (p._agyScanId === flushScanId || batchSet.has(p) || isAncestorInBatchSet(p, batchSet))) continue;
          translateTextNode(node);
        }
        if (i + 1 < batch.length && (getNow() - startMs) >= 5) break;
      }
    } catch (e) { } finally {
      if (processed > 0) pendingNodes.splice(0, processed);
      reconnectObserver();
    }
    if (pendingNodes.length > 0) scheduleFlush();
  }

  function scheduleFlush() {
    if (!rafScheduled) {
      rafScheduled = true;
      if (root.requestAnimationFrame) root.requestAnimationFrame(flushPendingNodes);
      else setTimeout(flushPendingNodes, 16);
    }
  }

  function startObserver() {
    if (!doc || !doc.documentElement) return;
    safeFullScan();
    var MutationObserverClass = root.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    if (MutationObserverClass) {
      observer = new MutationObserverClass(function (mutations) {
        if (!runtimeConfig.enabled && runtimeConfig.brandTitle === 'english') return;
        for (var i = 0; i < mutations.length; i++) {
          var m = mutations[i];
          if (m.type === 'childList') {
            var added = m.addedNodes;
            for (var j = 0; j < added.length; j++) enqueueNode(added[j]);
          } else if (m.type === 'characterData' && m.target) {
            m.target._agyOriginal = undefined;
            enqueueNode(m.target);
          }
        }
        if (pendingNodes.length > 0) scheduleFlush();
      });
      reconnectObserver();
    }
  }

  function isWorkbenchOrRoot(el) {
    if (!el || el.nodeType !== 1) return true;
    if (doc && (el === doc.body || el === doc.documentElement)) return true;
    if (el.id === 'workbench') return true;
    var cls = typeof el.className === 'string' ? el.className : '';
    return Boolean(cls && cls.indexOf('monaco-workbench') !== -1);
  }

  // 公開即時控制 API（供設定面板與測試呼叫）
  var controller = {
    getConfig: function () {
      return {
        enabled: runtimeConfig.enabled,
        language: 'zh-TW',
        brandTitle: runtimeConfig.brandTitle,
        usageEnglish: Boolean(runtimeConfig.usageEnglish),
        showFab: runtimeConfig.showFab,
        theme: runtimeConfig.theme || 'auto',
        fabPos: runtimeConfig.fabPos ? { right: runtimeConfig.fabPos.right, bottom: runtimeConfig.fabPos.bottom } : null,
        customDict: Object.assign({}, runtimeConfig.customDict)
      };
    },
    setTheme: function (mode) {
      if (mode !== 'auto' && mode !== 'dark' && mode !== 'light') mode = 'auto';
      runtimeConfig.theme = mode;
      savePersistedPrefs(runtimeConfig);
    },
    setFabPos: function (pos) {
      if (pos && typeof pos.right === 'number' && typeof pos.bottom === 'number') {
        runtimeConfig.fabPos = { right: Math.round(pos.right), bottom: Math.round(pos.bottom) };
      } else {
        runtimeConfig.fabPos = null;
      }
      savePersistedPrefs(runtimeConfig);
    },
    resetPrefs: function () {
      runtimeConfig.enabled = true;
      runtimeConfig.brandTitle = 'english';
      runtimeConfig.usageEnglish = false;
      runtimeConfig.showFab = true;
      runtimeConfig.theme = 'auto';
      runtimeConfig.fabPos = null;
      runtimeConfig.customDict = {};
      defaultEngine.setCustomDict({});
      savePersistedPrefs(runtimeConfig);
      restoreAllOriginalText();
      safeFullScan();
    },
    translatePreview: function (rawText) {
      var s = String(rawText || '').trim();
      if (!s) return null;
      return translateSingleUnit(s);
    },
    searchDictionary: function (query, limit) {
      var q = String(query || '').trim().toLowerCase();
      var maxN = typeof limit === 'number' && limit > 0 ? Math.min(limit, 80) : 30;
      if (!q) return [];
      var out = [];
      var seen = new Set();
      var custom = runtimeConfig.customDict || {};
      for (var ck in custom) {
        if (!Object.prototype.hasOwnProperty.call(custom, ck)) continue;
        var cv = custom[ck];
        if (ck.toLowerCase().indexOf(q) !== -1 || String(cv).toLowerCase().indexOf(q) !== -1) {
          seen.add(ck);
          out.push({ en: ck, tw: cv, overridden: true });
          if (out.length >= maxN) return out;
        }
      }
      var exact = defaultEngine.exactDict || {};
      for (var k in exact) {
        if (!Object.prototype.hasOwnProperty.call(exact, k) || seen.has(k)) continue;
        var v = exact[k];
        if (k.toLowerCase().indexOf(q) !== -1 || String(v).toLowerCase().indexOf(q) !== -1) {
          out.push({ en: k, tw: v, overridden: false });
          if (out.length >= maxN) break;
        }
      }
      return out;
    },
    setEnabled: function (flag) {
      var next = Boolean(flag);
      if (runtimeConfig.enabled === next) return;
      runtimeConfig.enabled = next;
      savePersistedPrefs(runtimeConfig);
      if (next) safeFullScan();
      else restoreAllOriginalText();
    },
    setBrandTitle: function (mode) {
      if (mode !== 'english' && mode !== 'translated' && mode !== 'hidden') mode = 'english';
      runtimeConfig.brandTitle = mode;
      savePersistedPrefs(runtimeConfig);
      safeFullScan();
    },
    setUsageEnglish: function (flag) {
      var next = Boolean(flag);
      if (runtimeConfig.usageEnglish === next) return;
      runtimeConfig.usageEnglish = next;
      savePersistedPrefs(runtimeConfig);
      defaultEngine.clearCache();
      restoreAllOriginalText();
      if (runtimeConfig.enabled) safeFullScan();
    },
    setShowFab: function (flag) {
      runtimeConfig.showFab = Boolean(flag);
      savePersistedPrefs(runtimeConfig);
    },
    setCustomDict: function (nextDict) {
      var clean = Object.create(null);
      if (nextDict && typeof nextDict === 'object') {
        for (var k in nextDict) {
          var tk = String(k || '').trim();
          if (Object.prototype.hasOwnProperty.call(nextDict, k) && typeof nextDict[k] === 'string' && tk &&
              tk !== '__proto__' && tk !== 'constructor' && tk !== 'prototype') {
            clean[tk] = nextDict[k];
          }
        }
      }
      runtimeConfig.customDict = clean;
      defaultEngine.setCustomDict(clean);
      savePersistedPrefs(runtimeConfig);
      // 先還原再重掃，讓刪除或變更的覆寫立即生效
      restoreAllOriginalText();
      if (runtimeConfig.enabled) safeFullScan();
    },
    rescan: function () {
      defaultEngine.clearCache();
      if (runtimeConfig.enabled) safeFullScan();
    },
    getStats: function () {
      var es = defaultEngine.getStats();
      return {
        exactCount: es.exactCount,
        patternCount: es.patternCount,
        customCount: es.customCount,
        cacheSize: es.cacheSize,
        cacheHits: es.cacheHits,
        cacheMisses: es.cacheMisses,
        translatedNodes: domMetrics.translatedNodes,
        lastScanMs: domMetrics.lastScanMs,
        totalScans: domMetrics.totalScans
      };
    }
  };

  if (doc) {
    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', startObserver);
    } else {
      startObserver();
    }

    try {
      var lastHoverTime = 0;
      var onHoverAction = function (e) {
        if (!runtimeConfig.enabled) return;
        var target = e && e.target;
        if (!target || target.nodeType !== 1 || isOwnPanelNode(target)) return;
        var now = Date.now();
        if (now - lastHoverTime < 150) return;
        if (shouldIgnoreElement(target)) return;
        lastHoverTime = now;

        var hScanId = ++currentScanId;
        disconnectObserver();
        try {
          var childCount = typeof target.childElementCount === 'number' ? target.childElementCount : (target.children ? target.children.length : 0);
          if (childCount <= 12 && !isHeavyTranslatedDialog(target)) {
            translateElement(target, hScanId, undefined, { remaining: 24 });
            var pEl = target.parentElement;
            if (pEl && !isWorkbenchOrRoot(pEl) && !isHeavyTranslatedDialog(pEl) && !shouldIgnoreElement(pEl)) {
              var pCount = typeof pEl.childElementCount === 'number' ? pEl.childElementCount : (pEl.children ? pEl.children.length : 0);
              if (pCount <= 12) translateElement(pEl, hScanId, undefined, { remaining: 16, skipNode: target });
            }
          }
        } catch (err) { } finally {
          lastHoverTime = Date.now();
          reconnectObserver();
        }
      };

      doc.addEventListener('pointerenter', onHoverAction, { capture: true, passive: true });
      doc.addEventListener('contextmenu', onHoverAction, { capture: true, passive: true });
    } catch (e) { }
  }

  if (root) {
    root.__AGY_CREATE_ENGINE__ = createI18nEngine;
    root.__AGY_ZHTW_CTRL__ = controller;
    root.__AGY_TRANSLATE_UNIT__ = translateSingleUnit;
    root.__AGY_RUN_FULL_SCAN__ = safeFullScan;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
