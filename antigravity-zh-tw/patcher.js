'use strict';
/**
 * Antigravity 繁體中文（台灣）純介面補丁安裝、驗證與還原引擎 (patcher.js v1.0.0)
 * 設計原則：
 * 1. 僅對 app.asar 內的 dist/preload.js 進行成對標記注入，完全不觸碰主進程 dist/utils.js；
 * 2. 寫入前後以 Node vm.Script 驗證 JavaScript 語法合法性；
 * 3. 同磁碟暫存檔原子替換 + 併發檔案鎖 + 失敗自動回滾，杜絕半寫入損毀；
 * 4. 自動建立 SHA-256 校驗原版備份，支援無損整包還原與原位精準清除；
 * 5. 支援 macOS ElectronAsarIntegrity / codesign 預檢與 --no-panel 極簡模式。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { builtinAsar, collectUnpackedPaths, getStateDir, findAsarPath } = require('./asar-engine');

const TAG_START = '// --- Antigravity Traditional Chinese (zh-TW) Localization Start ---';
const TAG_END = '// --- Antigravity Traditional Chinese (zh-TW) Localization End ---';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function normalizeBrandTitle(val) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'hidden' || s === 'hide' || s === 'off' || s === 'none') return 'hidden';
  if (s === 'translated' || s === 'zh' || s === 'tw') return 'translated';
  return 'english';
}

function validateSyntax(code, filename = 'dist/preload.js') {
  if (typeof code !== 'string') return false;
  try {
    new vm.Script(code, { filename });
    return true;
  } catch {
    return false;
  }
}

function cleanPreloadSource(source) {
  if (!source || typeof source !== 'string') return source;
  const escapedStart = TAG_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = TAG_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\r?\\n?[ \\t]*${escapedStart}[\\s\\S]*?${escapedEnd}\\r?\\n?`, 'g');
  return source.replace(re, '\n').replace(/\n+$/, '\n');
}

function generateZhTwPreloadCode(dictContent, runtimeContent, panelContent, opts = {}) {
  const safeBrand = normalizeBrandTitle(opts.brandTitle || 'english');
  const disablePanel = Boolean(opts.noPanel);
  const panelBlock = disablePanel || !panelContent ? '' : `\n${panelContent}`;
  return `\n${TAG_START}
(function() {
  try {
    var _i18nConfig = { enabled: true, language: 'zh-TW', brandTitle: ${JSON.stringify(safeBrand)}, disablePanel: ${disablePanel ? 'true' : 'false'} };
    var _dictData = ${dictContent.trim()};
    if (typeof window !== 'undefined') {
      window.__AGY_I18N_CONFIG__ = _i18nConfig;
      window.__AGY_I18N_DATA__ = _dictData;
    }
    if (typeof globalThis !== 'undefined') {
      globalThis.__AGY_I18N_CONFIG__ = _i18nConfig;
      globalThis.__AGY_I18N_DATA__ = _dictData;
    }
    ${runtimeContent}${panelBlock}
  } catch (e) {
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[Antigravity-zh-TW] Runtime injection warning:', e);
    }
  }
})();
${TAG_END}\n`;
}

function acquireLock(stateDir, targetAsar) {
  const lockKey = crypto.createHash('sha256').update(path.resolve(targetAsar)).digest('hex').slice(0, 10);
  const lockPath = path.join(stateDir, `.lock-${lockKey}`);
  const tryCreate = () => {
    const fd = fs.openSync(lockPath, 'wx');
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } finally {
      fs.closeSync(fd);
    }
  };
  try {
    tryCreate();
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      // 清除逾時（>60 秒）或已結束進程的殘留鎖
      let stale = false;
      try {
        const info = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        if (!info.at || Date.now() - info.at > 60000) stale = true;
        else if (info.pid) {
          try { process.kill(info.pid, 0); } catch { stale = true; }
        }
      } catch { stale = true; }
      if (stale) {
        try { fs.unlinkSync(lockPath); } catch {}
        tryCreate();
      } else {
        throw new Error('偵測到另一個安裝／還原程序正在執行中，請稍候再試。');
      }
    } else {
      throw err;
    }
  }
  return () => { try { fs.unlinkSync(lockPath); } catch {} };
}

function atomicReplaceFile(srcFile, destFile) {
  const dir = path.dirname(destFile);
  const siblingTmp = path.join(dir, `.${path.basename(destFile)}.zhtw.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.copyFileSync(srcFile, siblingTmp);
    try {
      fs.renameSync(siblingTmp, destFile);
    } catch (renameErr) {
      // Windows 跨權限或目標開啟時嘗試直接覆寫，失敗則回報鎖定提示
      try {
        fs.copyFileSync(siblingTmp, destFile);
      } catch (copyErr) {
        if (copyErr && (copyErr.code === 'EBUSY' || copyErr.code === 'EPERM' || copyErr.code === 'EACCES')) {
          throw new Error(`無法寫入 ${destFile}：檔案可能正被 Antigravity 鎖定或權限不足。請先完全關閉 Antigravity 後再執行！`);
        }
        throw copyErr;
      }
    }
  } finally {
    try { if (fs.existsSync(siblingTmp)) fs.unlinkSync(siblingTmp); } catch {}
  }
}

function inspectMacAsarIntegrity(asarPath, options = {}) {
  const platform = options._platform || process.platform;
  const result = {
    isMacAppBundle: false,
    hasAsarIntegrity: false,
    signatureStatus: 'not_applicable',
    patchRisk: 'safe',
    reason: ''
  };
  if (!asarPath) return result;
  const norm = path.resolve(String(asarPath)).replace(/\\/g, '/');
  const m = norm.match(/^(.*?\.app)\/Contents\/Resources\/app\.asar$/i);
  if (!m) return result;

  result.isMacAppBundle = true;
  const appBundlePath = m[1];
  const plistPath = path.join(appBundlePath, 'Contents', 'Info.plist');
  if (fs.existsSync(plistPath)) {
    try {
      const plistRaw = fs.readFileSync(plistPath, 'utf8');
      if (/<key>\s*ElectronAsarIntegrity\s*<\/key>/i.test(plistRaw)) {
        result.hasAsarIntegrity = true;
        result.patchRisk = 'blocked_integrity';
        result.reason = '偵測到 macOS Info.plist 啟用 ElectronAsarIntegrity 完整性校驗，直接修改 app.asar 可能導致應用程式啟動失敗。';
        return result;
      }
    } catch {}
  }

  if (platform === 'darwin') {
    try {
      const out = spawnSync('codesign', ['-dv', '--verbose=4', appBundlePath], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const signOut = `${out.stdout || ''}\n${out.stderr || ''}`;
      if (/not signed at all/i.test(signOut)) result.signatureStatus = 'unsigned';
      else if (/^Signature=adhoc/im.test(signOut)) result.signatureStatus = 'adhoc';
      else if (/^(?:Authority=|TeamIdentifier=(?!not set)|Signature=signed)/im.test(signOut)) {
        result.signatureStatus = 'signed';
        result.patchRisk = 'blocked_signature';
        result.reason = '偵測到 macOS 官方簽章，修改 app.asar 會破壞簽章，需於修改後自行重新簽章或確認環境允許。';
      }
    } catch {}
  }
  return result;
}

function readHostVersion(asarPath) {
  try {
    const pkg = JSON.parse(builtinAsar.extractFile(asarPath, 'package.json').toString('utf8'));
    return pkg && typeof pkg.version === 'string' ? pkg.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

function getManifestPath(stateDir) {
  return path.join(stateDir, 'installation.json');
}

function readManifestSafe(manifestPath) {
  if (!manifestPath || !fs.existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function loadResources(noPanel = false) {
  const dictPath = path.join(__dirname, 'i18n', 'zh-TW.json');
  const runtimePath = path.join(__dirname, 'i18n', 'i18n-runtime.js');
  const panelPath = path.join(__dirname, 'i18n', 'config-panel.js');
  if (!fs.existsSync(dictPath)) throw new Error(`找不到繁體中文詞庫: ${dictPath}`);
  if (!fs.existsSync(runtimePath)) throw new Error(`找不到翻譯引擎: ${runtimePath}`);
  const dictContent = fs.readFileSync(dictPath, 'utf8');
  JSON.parse(dictContent); // 驗證 JSON 合法性
  const runtimeContent = fs.readFileSync(runtimePath, 'utf8');
  const panelContent = (!noPanel && fs.existsSync(panelPath)) ? fs.readFileSync(panelPath, 'utf8') : '';
  return { dictContent, runtimeContent, panelContent };
}

function pruneOldBackups(backupDir, keepCount = 3) {
  try {
    const files = fs.readdirSync(backupDir)
      .filter(f => f.endsWith('-original.asar'))
      .map(f => ({ name: f, full: path.join(backupDir, f), mtime: fs.statSync(path.join(backupDir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (let i = keepCount; i < files.length; i++) {
      try { fs.unlinkSync(files[i].full); } catch {}
    }
  } catch {}
}

async function install(options = {}) {
  const targetAsar = findAsarPath(options.path);
  const stateDir = getStateDir(options.stateDir);
  const brandTitle = normalizeBrandTitle(options.brandTitle || 'english');
  const noPanel = Boolean(options.noPanel);
  const dryRun = Boolean(options.dryRun);
  const allowMacOverride = Boolean(options.forceMacAsar);

  const macCheck = inspectMacAsarIntegrity(targetAsar, options);
  if (
    macCheck.isMacAppBundle &&
    ((options._platform || process.platform) === 'darwin' || options.enforceMacCheck === true) &&
    macCheck.patchRisk !== 'safe' &&
    !allowMacOverride
  ) {
    throw new Error(
      `[macOS 安全性預檢] ${macCheck.reason}\n` +
      '為保護您的 Antigravity 應用程式，已中止寫入。\n' +
      '若您了解風險並計畫於修改後自行重簽，可加上 --force-mac-asar 參數強制執行。'
    );
  }

  const releaseLock = acquireLock(stateDir, targetAsar);
  try {
    const hostVersion = readHostVersion(targetAsar);
    const currentPreloadRaw = builtinAsar.extractFile(targetAsar, 'dist/preload.js').toString('utf8');
    const alreadyPatched = currentPreloadRaw.includes(TAG_START);
    const cleanPreload = cleanPreloadSource(currentPreloadRaw);

    const { dictContent, runtimeContent, panelContent } = loadResources(noPanel);
    const finalPreload = cleanPreload + generateZhTwPreloadCode(dictContent, runtimeContent, panelContent, { brandTitle, noPanel });

    if (!validateSyntax(finalPreload, 'dist/preload.js')) {
      throw new Error('注入後的 dist/preload.js 未通過 JavaScript 語法驗證，已中止寫入。');
    }

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        target: targetAsar,
        hostVersion,
        brandTitle,
        panelEnabled: !noPanel,
        reinstalled: alreadyPatched,
        preloadBytes: Buffer.byteLength(finalPreload, 'utf8')
      };
    }

    const backupDir = path.join(stateDir, 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const targetKey = crypto.createHash('sha256').update(path.resolve(targetAsar)).digest('hex').slice(0, 8);
    const baseBackupPath = path.join(backupDir, `app-${hostVersion}-${targetKey}-original.asar`);

    const manifestPath = getManifestPath(stateDir);
    const prevManifest = readManifestSafe(manifestPath);

    let originalSha256 = prevManifest && prevManifest.originalSha256 ? prevManifest.originalSha256 : null;
    if (!fs.existsSync(baseBackupPath)) {
      if (!alreadyPatched) {
        fs.copyFileSync(targetAsar, baseBackupPath);
        originalSha256 = sha256File(baseBackupPath);
      }
    } else if (!originalSha256) {
      originalSha256 = sha256File(baseBackupPath);
    }

    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const stagingDir = path.join(os.tmpdir(), `ag-zhtw-stage-${stamp}`);
    const packedAsar = path.join(os.tmpdir(), `ag-zhtw-packed-${stamp}.asar`);

    try {
      fs.mkdirSync(stagingDir, { recursive: true });
      builtinAsar.extractAll(targetAsar, stagingDir);
      fs.writeFileSync(path.join(stagingDir, 'dist', 'preload.js'), finalPreload, 'utf8');

      const unpackedPaths = collectUnpackedPaths(targetAsar);
      await builtinAsar.createPackageWithOptions(stagingDir, packedAsar, unpackedPaths.size > 0 ? { unpackedPaths } : {});

      const verifyPreload = builtinAsar.extractFile(packedAsar, 'dist/preload.js').toString('utf8');
      if (!verifyPreload.includes(TAG_START) || !verifyPreload.includes(TAG_END) || !validateSyntax(verifyPreload, 'dist/preload.js')) {
        throw new Error('重打包後的 ASAR 驗證失敗：未通過語法或標記檢查。');
      }

      atomicReplaceFile(packedAsar, targetAsar);

      const patchedSha256 = sha256File(targetAsar);
      const manifest = {
        installed: path.resolve(targetAsar),
        hostVersion,
        brandTitle,
        panelEnabled: !noPanel,
        backup: fs.existsSync(baseBackupPath) ? baseBackupPath : null,
        originalSha256,
        patchedSha256,
        updatedAt: new Date().toISOString()
      };
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      pruneOldBackups(backupDir, 3);

      return {
        ok: true,
        target: targetAsar,
        hostVersion,
        brandTitle,
        panelEnabled: !noPanel,
        backup: manifest.backup,
        reinstalled: alreadyPatched
      };
    } finally {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(packedAsar, { force: true }); } catch {}
      try { fs.rmSync(packedAsar + '.unpacked', { recursive: true, force: true }); } catch {}
    }
  } finally {
    releaseLock();
  }
}

async function restore(options = {}) {
  const stateDir = getStateDir(options.stateDir);
  const manifestPath = getManifestPath(stateDir);
  const manifest = readManifestSafe(manifestPath);
  const targetAsar = options.path
    ? findAsarPath(options.path)
    : (manifest && manifest.installed ? manifest.installed : findAsarPath());

  if (!fs.existsSync(targetAsar)) {
    throw new Error(`找不到目標檔案: ${targetAsar}`);
  }

  const releaseLock = acquireLock(stateDir, targetAsar);
  try {
    const inPlace = Boolean(options.inPlace);
    const currentPreload = builtinAsar.extractFile(targetAsar, 'dist/preload.js').toString('utf8');
    const hasPatch = currentPreload.includes(TAG_START);

    if (
      !inPlace &&
      manifest &&
      manifest.backup &&
      fs.existsSync(manifest.backup) &&
      path.resolve(manifest.installed || '') === path.resolve(targetAsar) &&
      (!manifest.originalSha256 || sha256File(manifest.backup) === manifest.originalSha256)
    ) {
      const backupVer = readHostVersion(manifest.backup);
      const currentVer = readHostVersion(targetAsar);
      if (backupVer === currentVer) {
        if (sha256File(targetAsar) === sha256File(manifest.backup)) {
          return { ok: true, target: targetAsar, mode: 'already_clean' };
        }
        atomicReplaceFile(manifest.backup, targetAsar);
        manifest.restoredAt = new Date().toISOString();
        fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
        return { ok: true, target: targetAsar, mode: 'backup_restore', fromBackup: manifest.backup };
      }
    }

    if (!hasPatch) {
      return { ok: true, target: targetAsar, mode: 'already_clean' };
    }

    const cleanedPreload = cleanPreloadSource(currentPreload);
    if (!validateSyntax(cleanedPreload, 'dist/preload.js')) {
      throw new Error('原位清除後的 dist/preload.js 未通過語法驗證，已中止還原。');
    }

    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const stagingDir = path.join(os.tmpdir(), `ag-zhtw-restore-${stamp}`);
    const packedAsar = path.join(os.tmpdir(), `ag-zhtw-restore-${stamp}.asar`);
    try {
      fs.mkdirSync(stagingDir, { recursive: true });
      builtinAsar.extractAll(targetAsar, stagingDir);
      fs.writeFileSync(path.join(stagingDir, 'dist', 'preload.js'), cleanedPreload, 'utf8');
      const unpackedPaths = collectUnpackedPaths(targetAsar);
      await builtinAsar.createPackageWithOptions(stagingDir, packedAsar, unpackedPaths.size > 0 ? { unpackedPaths } : {});
      atomicReplaceFile(packedAsar, targetAsar);
      return { ok: true, target: targetAsar, mode: 'in_place_clean' };
    } finally {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
      try { fs.rmSync(packedAsar, { force: true }); } catch {}
      try { fs.rmSync(packedAsar + '.unpacked', { recursive: true, force: true }); } catch {}
    }
  } finally {
    releaseLock();
  }
}

function getStatus(options = {}) {
  const targetAsar = findAsarPath(options.path);
  const stateDir = getStateDir(options.stateDir);
  const manifestPath = getManifestPath(stateDir);
  const manifest = readManifestSafe(manifestPath);
  const preload = builtinAsar.extractFile(targetAsar, 'dist/preload.js').toString('utf8');
  return {
    target: targetAsar,
    hostVersion: readHostVersion(targetAsar),
    installed: preload.includes(TAG_START) && preload.includes(TAG_END),
    brandTitle: manifest && manifest.brandTitle ? manifest.brandTitle : 'english',
    panelEnabled: manifest && typeof manifest.panelEnabled === 'boolean' ? manifest.panelEnabled : !preload.includes('disablePanel: true'),
    hasBackup: Boolean(manifest && manifest.backup && fs.existsSync(manifest.backup)),
    backupPath: manifest && manifest.backup ? manifest.backup : null
  };
}

function verify(options = {}) {
  const targetAsar = findAsarPath(options.path);
  const stateDir = getStateDir(options.stateDir);
  const manifestPath = getManifestPath(stateDir);
  const manifest = readManifestSafe(manifestPath);
  const preload = builtinAsar.extractFile(targetAsar, 'dist/preload.js').toString('utf8');
  const syntaxOk = validateSyntax(preload, 'dist/preload.js');
  const markerCount = preload.split(TAG_START).length - 1;
  const hasEnd = preload.includes(TAG_END);
  let backupOk = null;
  if (manifest && manifest.backup && fs.existsSync(manifest.backup)) {
    backupOk = !manifest.originalSha256 || sha256File(manifest.backup) === manifest.originalSha256;
  }
  return {
    ok: syntaxOk && (markerCount === 0 || (markerCount === 1 && hasEnd)) && backupOk !== false,
    target: targetAsar,
    hostVersion: readHostVersion(targetAsar),
    syntaxOk,
    installed: markerCount === 1 && hasEnd,
    markerCount,
    backupOk,
    preloadBytes: Buffer.byteLength(preload, 'utf8')
  };
}

module.exports = {
  TAG_START,
  TAG_END,
  validateSyntax,
  cleanPreloadSource,
  generateZhTwPreloadCode,
  inspectMacAsarIntegrity,
  install,
  restore,
  getStatus,
  verify
};
