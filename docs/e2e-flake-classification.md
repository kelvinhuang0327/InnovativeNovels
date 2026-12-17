# E2E flake 分類規則

適用範圍：CI `e2e` job 的 Playwright 測試（`e2e/` 與 `tests/e2e/`，
`playwright.config.ts`：CI `workers: 2`、本機 `workers: 1`、
`fullyParallel: false`、`retries: 0`、test timeout 60 秒、expect
timeout 8 秒）。本文件定義首跑失敗時如何分類、處置與記錄；workers:2
的穩定性判定仍以 [觀察台帳](e2e-workers2-observation.md) 為準，
本文件不改變其 5 支 PR／零 rerun-flake 規則。

## 定義

- **首跑**：該 PR head commit 第一次 `e2e` job 的結果。rerun 結果
  不覆蓋首跑紀錄。
- **flake**：首跑失敗、未改任何程式（同一 head SHA）rerun 後通過，
  且失敗原因落在下表 F 類。無法區分原因時以 flake 計（沿台帳規則）。
- **真失敗**：rerun 仍失敗，或失敗可由本次 diff 直接解釋。不是
  flake，照一般紅燈處理，不得靠 rerun 洗綠。
- `retries: 0` 維持不變：不以自動重試掩蓋 flake；分類靠首跑證據
  （失敗 spec、錯誤訊息、`test-results/` artifact，CI 保留 7 天）。

## 分類表與處置

| 類別 | 判別訊號（首跑證據） | 計入 flake？ | 處置 |
| --- | --- | --- | --- |
| F1 時序／等待不足 | `expect` timeout（8 秒）、元素未出現／未穩定、動畫或非同步渲染未完成；rerun 通過 | 是 | 修 spec 的等待條件（web-first assertion、`waitForURL`／狀態等待），禁止加固定 `waitForTimeout` 睡眠；同 spec 第二次 F1 視為必修，不得只 rerun |
| F2 並行資源競爭 | 只在 CI workers:2 出現、本機 workers:1 無法重現；dev :4173／preview :4174 埠衝突、共用 storage／檔案互相污染 | 是 | 先查 spec 間共用狀態（localStorage、service worker、共用 fixture）；觀察期內出現即依台帳約定退回 `workers: 1`，修好隔離後再重新提案 workers:2 |
| F3 瀏覽器／引擎差異 | 只在單一 project 失敗（chromium／webkit、desktop／mobile 其一），其他 project 同 spec 通過 | 是（若 rerun 通過）；rerun 仍失敗則為真失敗 | 記錄 project 名稱；真失敗修相容性或在 spec 註明引擎限制，不得整支 skip 掩蓋；偶發單引擎失敗比照 F1 修等待 |
| F4 基礎設施 | runner 取消／逾時（job 30 分鐘上限）、`playwright install` 下載失敗、網路錯誤、sandbox user-namespace 步驟失敗；失敗發生在測試開始前或整 job 中斷 | 否 | 記錄原因於台帳 Rerun 欄，rerun 一次；連續兩支 PR 同類基礎設施失敗，另開任務查 runner／workflow，不算 workers:2 不穩定 |
| F5 測試資料／環境漂移 | 內容目錄、fixture 或 seed 與 spec 預期不一致；`validate:content` 或 build 階段先失敗 | 否（屬真失敗） | 修資料或 spec 預期並在 PR 說明漂移來源；不得 rerun 洗綠 |
| F6 真迴歸 | 失敗斷言對應本次 diff 的行為變更，rerun 仍失敗 | 否（屬真失敗） | 修程式或修正 PR 預期；合併閘門不變：全綠才合併 |

## 處置流程（首跑 e2e 失敗時）

1. 先保存證據：失敗 spec 與 project、錯誤訊息首行、head SHA、
   Actions run 連結；需要時下載 `playwright-test-results` artifact
   （trace／screenshot，`trace: retain-on-failure`）。
2. 對照上表分類；訊號不足以區分 F 類與 F4 時，以 flake 計。
3. 只允許一次未改程式的 rerun 用於分類（確認是否 flake）；
   rerun 通過不代表結案，仍須完成第 4 步記錄與處置。
4. 在 [觀察台帳](e2e-workers2-observation.md) 該 PR 列記錄：
   首跑失敗 spec、分類（F1–F6）、rerun 次數與結果；觀察期滿後
   一般 PR 亦沿用此記錄方式於 PR 說明。
5. 依類別處置：F1／F3 偶發 → 同 PR 或緊接的修復 PR 修等待／
   相容性；F2 → 觀察期內退回 `workers: 1`；F4 → 記錄後放行；
   F5／F6 → 修到首跑全綠才合併。
6. 同一 spec 累計兩次 flake（任何 F1–F3）→ 列為必修，在修好前
   該 spec 的失敗一律以真失敗看待，不再以 rerun 放行。

## 禁止事項

- 不調高 `retries`、不加固定睡眠、不整支 skip 來消 flake；
  需要暫時 quarantine 時，須在 spec 註明原因、分類與移除條件，
  並在台帳或 PR 說明登記，移除條件達成即恢復。
- 不用 rerun 後的全綠覆寫首跑紀錄或台帳欄位。
- 不因單次 F4 基礎設施失敗退回 workers:1；不因「rerun 過了」
  跳過分類與記錄。

## 現況（2026-12-16）

- workers:2 觀察台帳進度 1/5（PR #37 首跑全綠、0 rerun-flake），
  本文件供後續 4 支樣本與觀察期後續用同一套分類。
- 目前無已登記的 flake spec；首次出現時依上表填入台帳。
