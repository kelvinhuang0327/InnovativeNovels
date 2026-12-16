# 功能完成度矩陣（模板）

用途：逐項記錄功能在各平台的完成度與**證據**，避免僅憑目錄／檔案存在
就宣稱完成。填寫前所有項目預設為「待確認」。

## 狀態定義

| 狀態 | 意義 |
| --- | --- |
| 待確認 | 尚未驗收，或證據不足 |
| 開發中 | 有程式碼，但未通過下方驗收條件 |
| 已驗證 | 有可重現證據（指令輸出、CI run、實機紀錄）且註明日期／commit |
| 不適用 | 該平台刻意不支援，註明理由 |
| 已知缺陷 | 已驗證但有未修問題，連結 issue／說明 |

## 填寫規則

1. 「已驗證」必須附證據：指令、CI 連結或紀錄位置、日期、commit hash。
2. 平台分開判定：Web 通過不代表 PWA 安裝／離線、Android、iOS 通過。
3. 涉及 reading progress／chapter access policy 的項目，證據須包含
   `src/domain/` 對應測試結果。
4. 狀態變更時同步更新 README 的平台表，避免文件再次落後於現況。

## 矩陣（Web 證據彙整中，B1）

2026-12-16 於 commit `577f0bf`（本機 main，落後遠端已合併 #37）完成靜態證據彙整；
尚未在最新 main 跑 CI，故 Web 欄維持「待確認」，不得宣稱「已驗證」。
翻「已驗證」的條件：在最新 main 跑 `npm ci && npm run test -- --run && npm run lint && npm run typecheck && npm run build`，
e2e 跑 `npm run build && npm run test:e2e`，全綠後把日期／commit／CI 連結填入驗收紀錄並同步 README 平台表。

| 功能 | Web | PWA（安裝／離線） | Android | iOS | 證據（指令／連結／日期／commit） | 備註 |
| --- | --- | --- | --- | --- | --- | --- |
| Catalog 瀏覽／搜尋 | 待確認 | 待確認 | 待確認 | 待確認 | `src/features/catalog/CatalogScreen.test.tsx`、`src/application/catalog/catalogUseCases.test.ts`、`tests/e2e/catalog.spec.ts`；指令見驗收紀錄 |  |
| Book detail | 待確認 | 待確認 | 待確認 | 待確認 | `src/features/book-detail/BookDetailScreen.test.tsx`；指令見驗收紀錄 |  |
| Reader（章節閱讀） | 待確認 | 待確認 | 待確認 | 待確認 | `src/features/reader/ReaderScreen.test.tsx`、`tests/e2e/reader.spec.ts`、`e2e/reader-journey.spec.ts`；指令見驗收紀錄 |  |
| Reading progress 保存／續讀 | 待確認 | 待確認 | 待確認 | 待確認 | 見下方 B2 章；指令見驗收紀錄 | domain policy，勿在 UI 重寫 |
| Chapter access policy | 待確認 | 待確認 | 待確認 | 待確認 | 見下方 B2 章；指令見驗收紀錄 | domain policy，勿在 UI 重寫 |
| Library／書架／最近閱讀 | 待確認 | 待確認 | 待確認 | 待確認 | `src/features/library/LibraryScreen.test.tsx`、`ContinueReadingShelf.test.tsx`、`src/application/library/libraryUseCases.test.ts`；指令見驗收紀錄 |  |
| 書籤／章節筆記 | 待確認 | 待確認 | 待確認 | 待確認 | `src/features/reader/ChapterBookmarksModal.test.tsx`、`ChapterReadingNoteModal.test.tsx`、persistence 對應測試；指令見驗收紀錄 |  |
| Authoring（草稿／匯出／還原） | 待確認 | 待確認 | 待確認 | 待確認 | 見下方 B3 章；指令見驗收紀錄 |  |
| 本機 authoring 服務（Ollama 等） | 待確認 | 不適用？待確認 | 待確認 | 待確認 | `src/infrastructure/authoring/authoringGateway.test.ts`、`npm run start:local-authoring`（需本機服務，未跑）；指令見驗收紀錄 |  |
| 資料匯出／匯入 | 待確認 | 待確認 | 待確認 | 待確認 | `src/application/reading/readingDataExport.test.ts`、`src/infrastructure/export/platformTextFileExportAdapter.test.ts`；authoring 部分見 B3；指令見驗收紀錄 |  |
| 認證／付款／entitlement | 待確認 | 待確認 | 待確認 | 待確認 | 2026-12-16 靜態盤點 `src/features/` 無 auth／payment 模組（僅 authoring 命中關鍵字）；是否存在待產品確認；指令見驗收紀錄 | 是否存在亦待確認 |
| 原生簽章／發行建置 | 不適用 | 不適用 | 待確認 | 待確認 |  | 需專用環境與憑證 |

## 驗收紀錄

| 日期 | Commit | 驗收者 | 範圍 | 結果／證據連結 |
| --- | --- | --- | --- | --- |
| 2026-12-16 | `577f0bf` | B1–B3 彙整（靜態） | Web 矩陣＋B2／B3 證據章 | 待 CI：GitHub API 429 限流，未能核對遠端 main／A1+A3 PR，未推送；指令如上 |

## B2：Reading progress／Chapter access policy 證據

Domain policy 為單一來源（勿在 UI 重寫），對應測試：

| Policy | 實作 | 測試案例（靜態盤點，2026-12-16，`577f0bf`） |
| --- | --- | --- |
| Reading progress | `src/domain/reading/readingProgressPolicy.ts` | `readingProgressPolicy.test.ts`：由章節順序＋本機進度推導全書進度；起點／完成邊界 |
| Chapter access | `src/domain/access/chapterAccessPolicy.ts` | `chapterAccessPolicy.test.ts`：locked 章節拒絕且不載入 prose；unavailable／unsupported 狀態 fail-closed |

周邊證據：`src/application/reading/readingUseCases.test.ts`、
`src/infrastructure/persistence/localStorageReadingStateRepository.test.ts`、
`localStorageRecentReadingRepository.test.ts`、`tests/e2e/persistence.spec.ts`。
驗收指令：`npm run test -- --run src/domain/reading/readingProgressPolicy.test.ts src/domain/access/chapterAccessPolicy.test.ts`
（全套指令見驗收紀錄）；結果待 CI 全綠後填入。

## B3：草稿隔離／匯出／還原證據彙整

| 面向 | 證據（測試檔／案例，靜態盤點，2026-12-16，`577f0bf`） |
| --- | --- |
| 隔離（quarantine） | `localStorageAuthoringProjectRepository.test.ts`：malformed project 旁仍可回復 valid draft 且保存 malformed entry；重複 ID 後者隔離不拖垮 library；quarantined 匯出逐字且不改 storage；re-import 可回復者給新 ID、malformed 續隔離；未辨識 backup 拒絕且不改 storage；preview 唯讀不消耗 ID；preview 與 import 同決策 |
| 匯出 | `draftExport.test.ts`：僅匯出 provider-neutral exchange 欄位且 sequence 連續；round-trip 經 strict parser 與 Draft mapper；`e2e/authoring-export-feedback.spec.ts`：late response 與新 active project 隔離 |
| 還原 | `draftFileRestore.test.ts`：接受既有匯出格式並保留段落／章節觀察；mixed envelope 不 coercion、保留 strict portable-project 路徑；byte limit 非字串長度。`e2e/authoring-draft-restore.spec.ts`：真實 Web JSON 下載經 preview／取消／確認／reload 還原；bad JSON 與 quota 拒絕保留既有工作、明確 retry 只建一個新 project |
| 周邊 | `portableAuthoringProject.test.ts`、`browserPortableProjectFileAdapter.test.ts`、`AuthoringDraftFileRestore.test.tsx`、`AuthoringProjectLibrary.test.tsx` |

驗收指令：`npm run test -- --run src/application/authoring/draftExport.test.ts src/application/authoring/draftFileRestore.test.ts src/infrastructure/persistence/localStorageAuthoringProjectRepository.test.ts`，
e2e 含 `e2e/authoring-draft-restore.spec.ts`、`e2e/authoring-export-feedback.spec.ts`；結果待 CI 全綠後填入驗收紀錄。
