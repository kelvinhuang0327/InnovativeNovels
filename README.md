# InnovativeNovels

Vite + React + TypeScript 小說閱讀／創作應用，並以 Capacitor 包裝
Android／iOS。程式碼中已包含 catalog、book detail、reader、library、
authoring、PWA 與原生 wrapper 等模組；各功能在各平台的完成度與驗收狀態
**待確認**，請以 [功能完成度矩陣](docs/feature-completion-matrix.md)
逐項填寫證據後再對外宣稱，不要僅憑目錄或檔案存在判定完成。

> 本 README 依 repo 現況（`package.json`、`src/`、Playwright 設定、CI）
> 對齊，取代先前僅描述 Wave 0 shell 的版本。未在本次變更中實際驗證的
> 平台行為（實機、商店簽章、離線／PWA 安裝等）均標示為待確認。

## 支援平台（依 repo 設定，驗收狀態待確認）

| 平台 | Repo 中的依據 | 狀態 |
| --- | --- | --- |
| Web（開發／預覽） | Vite `dev`／`preview` scripts | 待確認（見矩陣） |
| PWA | `vite-plugin-pwa` 設定於 `vite.config.ts`、`public/` 圖示 | 待確認 |
| Android | `android/`、`@capacitor/android` | 待確認（需 Android SDK／實機或模擬器） |
| iOS | `ios/`、`@capacitor/ios` | 待確認（需 macOS／Xcode） |

## 快速開始

需求：Node.js（CI 使用 Node 22；部分本機 script 寫死了特定 macOS
路徑，見「已知限制」）。

```bash
npm ci
npm run dev        # Vite 開發伺服器
npm run build      # tsc -b && validate:content && vite build && check:bundle
npm run preview    # 預覽 production build
```

## 常用指令（以 `package.json` scripts 為準）

| 指令 | 用途 |
| --- | --- |
| `npm test -- --run` | Vitest 非 watch 測試（jsdom，排除 e2e 目錄） |
| `npm run typecheck` | `tsc -b` 型別檢查 |
| `npm run lint` | ESLint |
| `npm run build` | 型別檢查 + 內容驗證 + Vite build |
| `npm run validate:content` | 僅跑 catalog 內容載入測試 |
| `npm run test:e2e` | 全部 Playwright 測試（`e2e/` + `tests/e2e/`，dev :4173 + preview :4174，需先 `npm run build`；本機 workers 1、CI workers 2） |
| `npm run cap:sync` / `cap:ios` / `cap:android` | Capacitor 同步／開啟原生專案（本機路徑限制見下） |
| `npm run verify:wrapper` | 驗證 Capacitor wrapper 產物 |
| `npm run test:ios` / `test:android` | 原生 UI／instrumented 測試（需 Xcode／Android SDK） |
| `npm run start:local-authoring` | 本機 authoring 服務（見 `scripts/serve-local-authoring.mjs`） |

CI（`.github/workflows/ci.yml`，push 到 `main` 與 PR 時；PR 有新
commit 時會取消同分支進行中的舊 run）有三個 job：

- `verify`（timeout 20 分鐘）：`npm ci` → `npm run test -- --run`
  → 工作區乾淨檢查（`git status --porcelain` 必須為空，測試不可
  修改或新增追蹤中的檔案）→ `npm run lint` → `npm run build`
  → `npx --no-install cap copy ios && npx --no-install cap copy android`
  → `npm run verify:wrapper`。
- `e2e`（timeout 30 分鐘）：`npm ci`
  → `npx playwright install --with-deps chromium webkit`
  → `npm run build` → 全部 Playwright 測試
  （`npm run test:e2e`，Chromium + WebKit，CI workers 2、
  `fullyParallel: false`、`retries: 0`）→ 工作區乾淨檢查；
  失敗時上傳 `test-results/` artifact，保留 7 天。Ubuntu 24.04
  runner 另有一步放寬 Chromium sandbox 需要的 user namespace 限制。

- `android`（timeout 20 分鐘）：`npm ci` → `npm run build`
  → `npx --no-install cap sync android` → JVM 單元測試與 debug 版編譯
  （`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`，
  JDK 21，不需要簽章金鑰）→ 檢查 APK 的版本、applicationId、minSdk
  與每本書的檔案（`scripts/check-android-apk.mjs`）→ 工作區乾淨檢查
  → 上傳測試版 APK，保留 7 天（安裝方式見下一節）。

CI 不跑模擬器或實機上的原生測試。workers 2 的穩定性觀察見
[e2e workers: 2 觀察台帳](docs/e2e-workers2-observation.md)，
首跑失敗的分類與處置見 [e2e flake 分類規則](docs/e2e-flake-classification.md)。
Capacitor 9 尚未遷移，前置條件與 Mac 步驟見
[Capacitor 9 遷移前置清單](docs/capacitor-9-migration-checklist.md)。

## 在 Android 手機安裝測試版

1. **下載**：登入 GitHub，在 repo 的 Actions → CI 打開一次通過的執行，
   從頁面下方的 Artifacts 下載
   `innovative-novels-<版本>-<commit>-debug.apk`（保留 7 天，過期就
   選較新的執行）。
2. **安裝**：在手機上（Android 7.0 以上）打開這個 APK，依提示允許
   瀏覽器或檔案管理員「安裝未知應用程式」。手機上已有另一個測試版而
   裝不上時，先在書架按「備份閱讀資料」，移除舊的 App 再安裝，然後
   按「還原閱讀資料」。移除 App 會刪掉手機裡的所有資料，作者頁的
   草稿不在這份備份裡，要另外匯出。
3. **和正式版的差別**：測試版用 debug 簽章，每次 CI 的簽章也可能不同，
   所以不能直接升級成正式版，要先備份並移除。它只供自己測試，
   不要拿去上架或公開散布。

## 目錄結構

```text
src/
  app/             應用組裝（App.tsx）與架構／PWA 設定測試
  features/        畫面功能：catalog、book-detail、reader、library、
                   navigation、authoring、pwa
  application/     use cases 與 ports（catalog、reading、library、
                   authoring、export、pwa）
  domain/          framework-independent contracts 與 policy：
                   catalog、reading（reading progress）、
                   access（chapter access）、authoring
  infrastructure/  content、persistence、export、authoring、pwa adapters
  shared/          共用 UI 與 accessibility
  test/            Vitest setup
e2e/               Playwright specs（reader journey、authoring 還原／匯出回饋）
tests/e2e/         Playwright journeys（catalog、reader、mobile、offline、persistence、smoke）
tests/fable-nightly/  nightly dashboard 靜態資產（治理見 docs/test-artifacts-governance.md）
scripts/           本機 authoring、內容匯入、原生建置／簽章驗證等工具
android/ ios/      Capacitor 原生專案
public/            PWA 圖示等靜態資產
docs/              功能完成度矩陣、測試產物治理、e2e workers 觀察台帳、
                  flake 分類規則、Capacitor 9 遷移前置清單
```

## 架構邊界

Dependency flow 是 `app → features/application/infrastructure`，接著
`features → application/domain/shared`、`application → domain`、
`infrastructure → application ports/domain contracts`。

Domain layer 不得 import React、browser APIs、storage、Service Worker
或 legacy repository。UI 不得重新實作 reading-progress 或
chapter-access policy；這類規則只放在 `src/domain/reading/` 與
`src/domain/access/`，變更前需有對應測試覆蓋。

## 測試方式

1. 單元／元件：`npm test -- --run`（Vitest + Testing Library + jsdom）。
2. 型別與 lint：`npm run typecheck`、`npm run lint`。
3. E2E：先 `npx playwright install chromium webkit` 安裝瀏覽器
   （Linux 另加 `--with-deps`，與 CI 相同），`npm run build` 後跑
   `npm run test:e2e`（本機 workers 1，CI workers 2）。
4. 原生：`npm run test:ios`（Xcode 模擬器）／`npm run test:android`
   （Android SDK + 模擬器或實機），環境未備齊時不要宣稱通過。

測試產物（`test-results/`、`playwright-report/` 等）的保留與清理規則見
[測試產物治理](docs/test-artifacts-governance.md)。

## 已知限制

- 功能完成度未逐項驗收：請用
  [功能完成度矩陣](docs/feature-completion-matrix.md) 記錄證據後再更新本表。
- `test:ios` 指向特定 Xcode 與 iPhone 模擬器名稱；在其他機器上需先調整。
- CI 只編譯 Android debug 版、檢查 APK 內容並跑 JVM 單元測試，不涵蓋 iOS 編譯、
  iOS／Android 模擬器或實機測試與簽章／發行流程；這些仍需本機或
  專用環境驗證（待確認）。
- `nightly-test-status.html` 是本機 nightly 結果的檢視頁，資料檔不進版控，見治理文件。
- 認證、付款、entitlement 等行為是否存在／完成，未在本次文件對齊中
  驗證，標示為待確認，不要據此對外宣稱。
