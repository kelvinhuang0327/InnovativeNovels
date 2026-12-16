# E2E workers: 2 觀察台帳

PR #37（`ci(e2e): run Playwright with 2 workers in CI`，2026-12-16 合併）
把 Playwright 設定改為 CI `workers: 2`、本機 `workers: 1`
（`workers: process.env.CI ? 2 : 1`，`fullyParallel: false`、`retries: 0`
維持不變）。本台帳從 #37 起連續觀察 5 支有跑 `e2e` job 的 PR，
判定 2 workers 是否穩定。首跑失敗的分類（F1–F6）與處置見
[flake 分類規則](e2e-flake-classification.md)。

## 判定規則

- 5 支 PR 首跑全綠、零 rerun-flake → 判定穩定，保留 `workers: 2`，
  本台帳結案。
- 任一支出現 flake（首跑 e2e 失敗、未改程式 rerun 後通過）→ 依 #37
  的約定退回 `workers: 1`，並在本台帳記錄失敗的 spec 與證據連結。
- rerun 若是基礎設施原因（runner 取消、網路、瀏覽器下載失敗等，
  與測試本身無關），記錄原因但不算 flake；無法區分時以 flake 計。
- 每支 PR 合併後，於下一支 PR 順帶回填該列，不為回填單獨開
  文件 PR；滿 5 支時寫入結論。本台帳引入的那支 PR 本身是第 2 個
  樣本，其結果在下一支 PR 回填。

## 紀錄

| # | PR | Head SHA | 首跑結果 | Rerun | e2e job 耗時 | PR 建立→合併 | 證據 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | [#37](https://github.com/kelvinhuang0327/InnovativeNovels/pull/37) | `0018e176ee7fae5777f6c59b5fae097e3c6e9db4` | 全綠 | 0（推斷，待 Actions 紀錄確認） | 2:09 | 2:31（2026-12-16 15:08→15:10 Asia/Taipei） | PR 已合併；建立至合併僅 2 分 31 秒，與單次 e2e 耗時相符 |
| 2 | 待填（本台帳引入的 PR） | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 |
| 3 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 |
| 4 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 |
| 5 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 | 待填 |

進度：1/5 已記錄，0 次 rerun-flake。結論待滿 5 支後填寫。

## 填寫說明

- 首跑結果：該 PR head commit 第一次 `e2e` job 的結果（全綠／失敗
  的 spec 名稱），不要用 rerun 後的結果覆蓋。
- Rerun：次數與原因；0 次寫 `0`，flake 寫明失敗 spec 與 rerun 後
  是否未改程式即通過。
- e2e job 耗時：Actions 中 `e2e` job 的實際執行時間（分:秒），
  不含排隊等待。
