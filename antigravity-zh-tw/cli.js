#!/usr/bin/env node
'use strict';
/**
 * Antigravity 繁體中文介面補丁 CLI (v1.0.0)
 */

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const { install, restore, getStatus, verify } = require('./patcher');

function printHelp() {
  console.log(`
Antigravity 繁體中文（台灣）介面補丁 v1.0.0 (antigravity-zh-tw)

用法：
  node cli.js install [選項]     安裝或更新繁體中文介面
  node cli.js restore [選項]     還原為原始英文介面（別名：uninstall）
  node cli.js status  [選項]     檢查目前安裝狀態
  node cli.js verify  [選項]     驗證目標 app.asar 語法與補丁完整性
  node cli.js bench              執行本地翻譯引擎效能基準測試
  node cli.js doctor [選項]      一鍵健檢環境、詞庫、語法與備份完整性

選項：
  --path <路徑>                  手動指定 Antigravity 的 app.asar 或安裝目錄
  --brand <模式>                 標題列品牌顯示模式：english（預設保留 Antigravity）
                                 | translated（顯示「反重力」）| hidden（隱藏）
  --no-panel                     極簡模式：不掛載內建設定面板與懸浮按鈕
  --dry-run                      預演安裝與語法驗證，不實際寫入 app.asar
  --in-place                     還原時強制使用原位清除（不覆蓋整包備份）
  --force-mac-asar               於 macOS 略過簽章／完整性預檢（需自行重簽）
  -h, --help                     顯示此說明訊息
`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let command = null;
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '--path' && args[i + 1]) opts.path = args[++i];
    else if (a === '--brand' && args[i + 1]) opts.brandTitle = args[++i];
    else if (a === '--no-panel') opts.noPanel = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--in-place') opts.inPlace = true;
    else if (a === '--force-mac-asar') opts.forceMacAsar = true;
    else if (!a.startsWith('-') && !command) command = a.toLowerCase();
  }
  return { command: command || 'help', opts };
}

function runBench() {
  const { createI18nEngine } = require(path.join(__dirname, 'i18n', 'i18n-runtime.js'));
  const dict = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n', 'zh-TW.json'), 'utf8'));
  const engine = createI18nEngine(dict);
  const sample = [
    'Settings', 'Split Right', 'Thought for 12s', 'See all (42)',
    'Yes, allow downloads from example.com for this run',
    'Extra High · 1M context', 'Modified in Workspace',
    'Project-Specific Settings', 'Runtime permission'
  ];
  const t0 = performance.now();
  for (let i = 0; i < 10000; i++) engine.translate(sample[i % sample.length]);
  const warmMs = performance.now() - t0;

  const t1 = performance.now();
  for (let i = 0; i < 1000; i++) engine.translate(`Unmatched UI label sample ${String.fromCharCode(65 + (i % 26))} item`);
  const coldMs = performance.now() - t1;

  const st = engine.getStats();
  console.log('Antigravity 繁體中文翻譯引擎效能基準：');
  console.log(`  詞庫規模：${st.exactCount} 精準詞條 / ${st.patternCount} 動態正則`);
  console.log(`  熱快取吞吐（10,000 次）：${warmMs.toFixed(2)} ms`);
  console.log(`  冷未命中（1,000 筆非詞庫字串）：${coldMs.toFixed(2)} ms`);
}

async function main() {
  const { command, opts } = parseArgs(process.argv);
  if (opts.help || command === 'help') {
    printHelp();
    return;
  }

  if (command === 'bench') {
    runBench();
    return;
  }

  if (command === 'doctor') {
    const dictP = path.join(__dirname, 'i18n', 'zh-TW.json');
    const rtP = path.join(__dirname, 'i18n', 'i18n-runtime.js');
    const panelP = path.join(__dirname, 'i18n', 'config-panel.js');
    const dict = JSON.parse(fs.readFileSync(dictP, 'utf8'));
    console.log('Antigravity 繁體中文環境健檢 (doctor)：');
    console.log(`  Node.js 版本：${process.version} (${Number(process.versions.node.split('.')[0]) >= 18 ? 'OK' : '建議 >= 18'})`);
    console.log(`  詞庫檔案：OK (${Object.keys(dict.exact).length} 詞條 / ${dict.patterns.length} 正則)`);
    console.log(`  引擎／面板：${fs.existsSync(rtP) && fs.existsSync(panelP) ? 'OK' : '缺檔'}`);
    try {
      const v = verify(opts);
      console.log(`  目標 ASAR：${v.target} (v${v.hostVersion})`);
      console.log(`  語法／標記：${v.syntaxOk ? '語法正常' : '語法異常'} / ${v.installed ? '已安裝' : '未安裝'}`);
      console.log(`  原版備份校驗：${v.backupOk === null ? '尚未建立' : (v.backupOk ? 'SHA-256 完整' : '校驗異常')}`);
    } catch (e) {
      console.log(`  目標 ASAR：未自動偵測（${e.message}）`);
    }
    return;
  }

  if (command === 'install') {
    const res = await install(opts);
    if (res.dryRun) {
      console.log('[預演通過] 語法與結構驗證成功（未修改磁碟 app.asar）');
      console.log(`  目標檔案：${res.target} (v${res.hostVersion})`);
      console.log(`  預計 Preload 大小：${(res.preloadBytes / 1024).toFixed(1)} KB`);
      return;
    }
    console.log(`[成功] 已${res.reinstalled ? '重新套用' : '安裝'} Antigravity 繁體中文介面！`);
    console.log(`  目標檔案：${res.target}`);
    console.log(`  宿主版本：v${res.hostVersion}`);
    console.log(`  品牌標題：${res.brandTitle}`);
    console.log(`  設定面板：${res.panelEnabled ? '已啟用（快捷鍵 Ctrl/Cmd+Shift+L）' : '已停用（極簡模式）'}`);
    if (res.backup) console.log(`  原版備份：${res.backup}`);
    console.log('\n請重新啟動 Antigravity 以套用繁體中文介面。');
    return;
  }

  if (command === 'restore' || command === 'uninstall') {
    const res = await restore(opts);
    if (res.mode === 'already_clean') {
      console.log(`[提示] ${res.target} 目前已是原始未中文化狀態，無須還原。`);
    } else if (res.mode === 'backup_restore') {
      console.log('[成功] 已從原版備份無損還原 Antigravity 介面！');
      console.log(`  目標檔案：${res.target}`);
      console.log(`  備份來源：${res.fromBackup}`);
    } else {
      console.log('[成功] 已原位清除繁體中文補丁並還原 dist/preload.js！');
      console.log(`  目標檔案：${res.target}`);
    }
    console.log('\n請重新啟動 Antigravity。');
    return;
  }

  if (command === 'status') {
    const st = getStatus(opts);
    console.log('Antigravity 繁體中文介面狀態：');
    console.log(`  目標檔案：${st.target}`);
    console.log(`  宿主版本：v${st.hostVersion}`);
    console.log(`  安裝狀態：${st.installed ? '已安裝繁體中文介面' : '未安裝（原始英文）'}`);
    console.log(`  設定面板：${st.panelEnabled ? '已啟用' : '已停用'}`);
    console.log(`  品牌標題：${st.brandTitle}`);
    console.log(`  原版備份：${st.hasBackup ? st.backupPath : '無'}`);
    return;
  }

  if (command === 'verify') {
    const v = verify(opts);
    console.log('Antigravity ASAR 完整性驗證結果：');
    console.log(`  目標檔案：${v.target}`);
    console.log(`  宿主版本：v${v.hostVersion}`);
    console.log(`  語法檢核：${v.syntaxOk ? '通過' : '失敗'}`);
    console.log(`  中文化標記：${v.installed ? '正常（單一成對標記）' : (v.markerCount === 0 ? '未安裝' : `異常（偵測到 ${v.markerCount} 份標記）`)}`);
    console.log(`  Preload 大小：${(v.preloadBytes / 1024).toFixed(1)} KB`);
    if (!v.ok) process.exit(1);
    return;
  }

  console.error(`[錯誤] 未知指令：${command}`);
  printHelp();
  process.exit(1);
}

main().catch(err => {
  console.error(`\n[錯誤] ${err && err.message ? err.message : err}`);
  process.exit(1);
});
