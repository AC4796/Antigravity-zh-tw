# Antigravity 繁體中文（台灣）介面精簡版 v0.9.1 (`antigravity-zh-tw`)

本專案參考 `elviscjn-cjn/antigravity-context-viewer` 與 `Antigravity-Chinese-Localization` 並深度重構精簡，**完全移除** Token 監控、上下文看板、免 TUN 代理、CLI 監控與帳號切換等附加功能，專注於提供高效、純淨、可即時微調的 **Antigravity 桌面用戶端繁體中文（台灣慣用語）介面**。

## 核心特色

- **純淨最小侵入**：僅於 `app.asar` 內的 `dist/preload.js` 附加成對標記的繁體中文化引擎，**完全不修改**主進程 `dist/utils.js`、後端語言伺服器或提示詞。
- **高效多層正則分桶引擎**：內建 6,049 條精煉台灣用語詞條（已自動去重並保持 100% 翻譯等價）與 337 條正則，透過首詞前綴分桶與非 ASCII 快速短路，大幅降低冷未命中掃描與 DOM 監聽開銷。
- **獨立 Shadow DOM 美化設定面板**：
  - 快捷鍵 `Ctrl + Shift + L`（macOS 為 `Cmd + Shift + L`）或點擊右下角精緻懸浮鈕「繁中」開啟。
  - 可拖曳記憶位置懸浮膠囊、跟隨系統／深色／淺色三態主題切換與毛玻璃質感介面，完全隔離於 `#ag-zhtw-panel-host` Shadow DOM，不影響宿主樣式也不被翻譯引擎掃描。
  - 支援**免重啟即時開關（原位還原英文原文）**、標題列品牌三態切換、即時翻譯效能儀表，以及**詞庫即時搜尋與一鍵覆寫、自訂詞條管理（新增／移除／JSON 匯入匯出）與兩段式安全重設**，設定自動保存於 `localStorage`。
- **DOM 物理隔離保護**：完整保留 Issue #58 祖先鏈隔離機制，確保 AI 對話正文、Markdown、程式碼區塊、輸入框、思考過程正文與終端機輸出絕不被誤翻。
- **原子寫入與安全備份**：零外部相依，採用同磁碟暫存檔原子替換、併發檔案鎖、`vm.Script` 語法驗證與 SHA-256 原版備份，支援一鍵無損還原與 `--in-place` 原位清除。

## 快速使用

安裝或還原前，請先**完全關閉 Antigravity**。

### Windows
- **安裝繁體中文介面**：解壓縮後雙擊執行 `install.bat`（未安裝 Node.js 亦會自動偵測並使用 Antigravity 內建執行環境）
- **還原英文介面**：雙擊執行 `uninstall.bat`

### macOS / Linux
```bash
# 安裝繁體中文介面
bash install.sh

# 檢查狀態與驗證完整性
node cli.js status
node cli.js verify

# 執行翻譯引擎效能測試
node cli.js bench
node cli.js doctor

# 還原為原始英文介面
bash uninstall.sh
```

### 進階 CLI 參數
```bash
# 手動指定 app.asar 或安裝資料夾路徑
node cli.js install --path "/path/to/app.asar"

# 調整標題列品牌名稱（english: 保留 Antigravity [預設] / translated: 顯示「反重力」 / hidden: 隱藏）
node cli.js install --brand translated

# 極簡模式：不打包設定面板與懸浮按鈕
node cli.js install --no-panel

# 預演安裝與語法驗證（不修改磁碟）
node cli.js install --dry-run

# 還原時強制使用原位清除（保留其他外部變更）
node cli.js restore --in-place
```

> **macOS 提醒**：若 `Antigravity.app` 已啟用 `ElectronAsarIntegrity` 或官方簽章，安裝器預設會主動攔截以防閃退；若您計畫於修改後自行重新簽章，可追加 `--force-mac-asar` 參數。

## 執行自動化測試

```bash
npm test
```
