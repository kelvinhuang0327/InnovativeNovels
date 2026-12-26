# Capacitor 9 遷移前置清單（僅文件）

狀態：**尚未遷移**。本清單只整理前置條件、Mac 步驟與回滾點；
實際遷移需 Kelvin 的 Mac（Xcode／Android SDK）在場批次執行，
不在雲端或 CI 進行。Dependabot 已忽略 `@capacitor/*` major
（`.github/dependabot.yml`），遷移完成前維持忽略。

上游依據：Capacitor 官方
[Updating to 9.0](https://capacitorjs.com/docs/updating/9-0)
（2026-12-16 查核）。版本數字以遷移當日官方文件為準，
本清單的目標值屆時須再核對一次。

## 現況盤點（main `6971f6d`，2026-12-16）

| 項目 | 現況 | Capacitor 9 要求 | 落差 |
| --- | --- | --- | --- |
| `@capacitor/core`／`ios`／`android`／`cli` | `^8.7.1`（lockfile 8.7.1），無其他官方／第三方 plugin | 全部同版升 9.x | 待遷移 |
| Node | CI `node-version: 22`、AGENTS.md 寫 Node 22、`@types/node ^22.20.8` | Node ≥ 24（npm 11） | CI 與 `@types/node` 需同步升（workflow 變更另行核准，不在本清單執行） |
| Xcode | 未盤點（Mac 端確認） | Xcode ≥ 27 | Mac 前置確認 |
| iOS deployment target | 16.0（`project.pbxproj` 與 `ios/App/Podfile` 一致） | ≥ 16.0 | 已符合 |
| iOS 相依管理 | CocoaPods（`Podfile`／`Podfile.lock`，含 `CapacitorCordova` pod） | CocoaPods trunk 已於 2026-12-02 唯讀；官方建議評估 SPM | 本專案無外部 pod 依賴（僅 Capacitor 本身），風險低；是否轉 SPM 遷移時另行裁定 |
| iOS 入口 | UIKit `AppDelegate`（`@UIApplicationMain`）＋ `SceneDelegate`（URL／Universal Link 轉發）＋ `Main.storyboard` | SwiftUI `App` 入口（新增 `App.swift`／`CapacitorView.swift`，`AppDelegate` 降為 adaptor，刪 `Main.storyboard`） | `cap migrate` 改寫；SceneDelegate 的 URL 轉發行為須逐項驗證 |
| iOS 自訂原生碼 | `LocalFileExport.swift`：`NovelBridgeViewController: CAPBridgeViewController`、`LocalFileExportPlugin: CAPPlugin, CAPBridgedPlugin` | 已移除的 Swift／ObjC deprecated API 需查核 | 遷移時對照官方 breaking changes 逐符號確認，特別是 bridge 註冊路徑 |
| Android Studio | 未盤點（Mac 端確認） | ≥ 2026.1.4 | Mac 前置確認 |
| Android SDK | minSdk 24、compile/target 36（`android/variables.gradle`） | minSdk 26、compile/target 37 | minSdk 24→26 會放棄 Android 7.x 裝置，屬產品決策，遷移前確認 |
| AGP／Gradle | AGP 8.9.1（2026-12-26 自 8.7.2 升，官方支援 compileSdk 36 的最小版本）、Gradle wrapper 8.11.1、google-services 4.4.2 | AGP 9.4.1、Gradle 9.8.2、google-services 4.5.0 | `cap migrate`／AGP Upgrade Assistant 處理 |
| Android 變數 | androidx activity 1.9.2、appcompat 1.7.0、core 1.15.0 等（`variables.gradle`） | activity 1.13.0、appcompat 1.8.0、core 1.19.1、fragment 1.9.1、webkit 1.17.1、espresso 3.7.0、cordovaAndroid 15.1.0 等 | 依官方表更新 |
| Cordova 相容層 | 無 Cordova plugin，但 `android/settings.gradle` 與 `android/app/build.gradle` 仍引用 `capacitor-cordova-android-plugins`、iOS Podfile 含 `CapacitorCordova` | 無 Cordova plugin 時不再內建相容層；舊引用須移除（或設 `forceCordovaInclusion`） | 本專案無直接引用 Cordova 符號，預期走移除路徑；`cap migrate` 只刪與範本完全相符的行，遷移後人工檢查兩檔 |
| Release 建置 | `minifyEnabled false`、`proguard-android.txt` | R8 預設開啟（`minifyEnabled true`）、改 `proguard-android-optimize.txt` | Release-only 失敗風險，須實測 release build；不接受可保留 `minifyEnabled false` 並記錄理由 |
| MainActivity | `class MainActivity extends BridgeActivity {}`（無自訂邏輯） | edge-to-edge 啟用（System Bars 預設 `insetsHandling: 'native'`，不再注入 `--safe-area-inset-*`） | `cap migrate` 加 `EdgeToEdge.enable(this)`；Web 端 safe-area CSS 須實機檢查 |
| Web 端 Capacitor 使用 | 僅 `registerPlugin`（`platformTextFileExportAdapter.ts`）與 `capacitor.config.ts`（appId／appName／webDir） | 無 SystemBars／push 等 plugin 設定 | 影響面小；匯出功能須在雙平台實機回歸 |

## 遷移前置（Mac 上，動手前全數確認）

- [ ] Kelvin 裁定：接受 minSdk 24→26；接受 R8 預設開啟或明示保留關閉；
      iOS 維持 CocoaPods 或轉 SPM。
- [ ] Mac 工具鏈：Node ≥ 24、Xcode ≥ 27、Android Studio ≥ 2026.1.4，
      版本輸出存證（`node --version`、`xcodebuild -version`）。
- [ ] 工作區乾淨、遷移專用 branch 自最新 main 切出；記錄回滾點
      commit SHA（遷移前 main head）。
- [ ] 簽章資產就緒且不進版控（`*.p12`、`*.jks`、
      `android/keystore.properties`），release build 可簽。
- [ ] 先在未遷移狀態跑一次基線：`npm run build`、`cap:sync`、
      `verify:wrapper`、`test:ios`、`test:android` 全綠並記錄，
      作為遷移後對照。

## Mac 遷移步驟（屆時執行，本清單不執行）

1. `npm i -D @capacitor/cli@latest` 後 `npx cap migrate`；
   保存完整終端輸出，逐條處理 migrator 印出的未完成事項。
2. 確認 `@capacitor/core`／`ios`／`android`／`cli` 四者同為 9.x，
   lockfile 更新；無其他 plugin 需跟升。
3. iOS：確認 SwiftUI 入口改寫（`App.swift`／`CapacitorView.swift`、
   `Main.storyboard` 已刪）；驗證 `SceneDelegate` 原 URL／
   Universal Link 轉發行為；查核 `LocalFileExport.swift` 的
   `CAPBridgeViewController`／`CAPPlugin` API 是否受移除清單影響；
   `cap sync ios` 後 Podfile 不再含 `CapacitorCordova`。
4. Android：檢查 `settings.gradle`／`app/build.gradle` 的 Cordova
   引用已移除（`libs` flatDir 若被一併刪且有 `.aar` 引用需加回）；
   `variables.gradle` 對照官方表；移除 `targetSdkVersion` 行；
   ProGuard 檔名改 `proguard-android-optimize.txt`；`gradle.properties`
   無 AGP 9 不相容旗標；確認 edge-to-edge 已啟用。
5. Node 24 同步：CI `node-version`、`@types/node`、AGENTS.md 指令
   說明一併更新（workflow 變更需 Kelvin 核准後才提交）。
6. 驗證（全數通過才算遷移完成）：
   - `npm run test -- --run`、lint、typecheck、`npm run build`
   - `npx cap sync` 後 `npm run verify:wrapper`，工作區無未預期變更
   - `npm run test:ios`（模擬器 reading journey）、
     `npm run test:android`（instrumented reading journey）
   - iOS／Android release build 各一次（R8 與簽章路徑），
     實機或模擬器檢查：啟動、閱讀、匯出（LocalFileExport）、
     safe-area／edge-to-edge 顯示、URL 開啟
7. Dependabot `@capacitor/*` major ignore 保留（下一個 major 仍
   手動遷移）；更新本清單狀態與 README 原生說明。

## 回滾點

- 遷移在專用 branch 進行、合併前不動 main；任何一步驗證失敗且
  當日無法修復，直接棄置 branch，main 維持 Capacitor 8.7.1，
  無需還原操作。
- 合併後若發現 release-only 問題（R8、簽章、實機行為），以
  revert 該遷移 PR 回到回滾點 SHA，並重新 `cap sync` 確認原生
  專案回到 8.x 狀態；已上架版本不受影響（未發行前不送審）。
- 回滾不涉及資料遷移：本專案無 Capacitor plugin 儲存格式變更，
  Web 端資料（localStorage／IndexedDB）與原生殼版本無關。

## 不在本清單範圍

- 實際執行 `cap migrate`、升版任何套件、改 workflow／CI Node 版本。
- iOS／Android 簽章發行驗收（C4，卡 Mac＋待裁定）；
  PWA 安裝／離線實機驗收（B4，卡 Mac／實機）。
