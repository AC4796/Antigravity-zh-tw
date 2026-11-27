# 第三方開源授權與致謝聲明 (Third-Party Notices)

本專案為純粹將 Antigravity 桌面用戶端介面轉換為繁體中文（台灣慣用語）的精簡版工具，衍生並參考以下 MIT 授權開源專案：

## 1. Antigravity-Chinese-Localization

- **上游專案**：<https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization>
- **參考版本**：`v2.34.0`
- **採用內容**：介面詞庫基礎、DOM 物理隔離規則（Issue #58）與動態翻譯規則（Issue #68 等），並於本專案轉換與校訂為台灣繁體中文（`zh-TW`）用語。
- **授權條款**：MIT License

```text
MIT License

Copyright (c) 2026 aabbWei
Copyright (c) 2026 antigravity-cn-community contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. antigravity-context-viewer

- **上游專案**：`elviscjn-cjn/antigravity-context-viewer`（`v0.9.3`）
- **採用內容**：零依賴 ASAR 讀寫引擎（`asar-engine.js`）、`dist/preload.js` 成對標記注入與原位清除概念、`vm.Script` 語法檢核、SHA-256 備份還原與 macOS `ElectronAsarIntegrity` 預檢邏輯。
- **授權條款**：MIT License
