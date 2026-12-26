# AGENTS.md

給 Codex／Claude Code 等 coding agent 的規則。提示詞寫「須使用 /fable-method」時，指的就是下面這一節。

## /fable-method

1. 一個 PR 修掉整類問題，不只修單一案例。
2. 用表格驅動測試涵蓋整類案例。
3. CI 綠燈是唯一的驗收標準。
4. 不開只有文件、只有釘選雜湊或只有逐項 verifier 的 PR。

最小文件治理、最大實作，不新增沒有意義的檢核。

## 指令（與 `.github/workflows/ci.yml` 相同；Node 22）

- 安裝：`npm ci`
- 單元測試：`npm run test -- --run`（只打 `npm test` 會進 Vitest watch 模式）
- Lint：`npm run lint`；型別檢查：`npm run typecheck`
- Build：`npm run build`（`tsc -b` + `validate:content` + `vite build` + `check:bundle` bundle 預算）
- Capacitor：`npx --no-install cap copy ios && npx --no-install cap copy android`，再 `npm run verify:wrapper`
- Android（JDK 21＋Android SDK）：`npx --no-install cap sync android` 後，`cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug`
- E2E：`npx playwright install --with-deps chromium webkit`，`npm run build` 後 `npm run test:e2e`（dev :4173 + preview :4174）；Ubuntu 24.04 需先 `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` 才能開 Chromium sandbox（CI 有這步）
- 沒有測試資料庫。

## 必知事項

- CI 在單元測試後與 e2e 後都檢查 `git status --porcelain` 必須為空：測試不可修改或新增任何追蹤中的檔案。
- `test-results/`、`playwright-report/`、`coverage/`、nightly dashboard 資料不進版控（見 `docs/test-artifacts-governance.md`）。
- 簽章憑證（`*.p12`、`*.jks`、`android/keystore.properties` 等）絕不 commit。
- `test:ios`、`test:android`、`cap:sync`、`build:*:release` 需要本機 Xcode／Android SDK，CI 不跑。
