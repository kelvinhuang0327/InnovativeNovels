# 測試產物治理

本文件記錄測試產物的規則與現況。

## 現況（文件建立時）

- `.gitignore` 已忽略 `/test-results/`、`/playwright-report/`、
  `/playwright/.cache/`，以及 nightly dashboard 的產生資料
  （`tests/fable-nightly/dashboard-data/nightly-data.json` / `.js`）。
- `test-results/.last-run.json` 已取消追蹤（負責人決定），由 ignore 規則接管。
- CI 的 `e2e` job 失敗時上傳 `test-results/` 作為 artifact（保留 7 天）。
- `nightly-test-status.html` 是被追蹤的靜態頁面，載入
  `tests/fable-nightly/dashboard/` 的 CSS/JS 與 dashboard-data；
  依其頁面說明，它是唯讀 projection，編輯它不會改變 nightly 狀態。
  **決定（2026-12-13，負責人採用建議）：保留。** 它和
  `tests/fable-nightly/dashboard/` 是本機 nightly 結果的檢視頁，不是產物；
  會變動的資料（`dashboard-data/nightly-data.*`）已由 `.gitignore` 排除，
  由外部的 fable-nightly 工具在本機產生。不在 CI 產生，也不移出 repo。

## 未來產物規則

以下產物不應新增進 repo（已在 `.gitignore` 補齊未來規則）：

- `test-results/`、`playwright-report/`、`blob-report/`（Playwright）
- `coverage/`（Vitest coverage，若啟用）
- `*.tsbuildinfo`（TypeScript incremental build info）

若某次測試證據需要長期保存，建議保存到 CI artifact 或 issue／PR
附件，並在 `docs/feature-completion-matrix.md` 的證據欄位連結，
而不是 commit 進 repo。
