# FR-20261206：公開版去敏感化

## 1. 這次改了什麼
- 移除文件室裡的 5 份真實文件（內部盤點、內部設計文件、快報、收款流程、融資企劃書），改放一份虛構的示範企劃書 `public/docs/sample-proposal/`。
- 保留空白的報價單範本 `public/docs/quote-template/`（本來就不含真實資料）。
- `public/manifest.json` 只列示範文件與範本。
- `wrangler.toml` 的 KV 命名空間 ID 改成佔位字 `YOUR_KV_NAMESPACE_ID_HERE`／`YOUR_KV_PREVIEW_NAMESPACE_ID_HERE`。
- 註解功能的預設作者名稱從個人暱稱改成通用的「審閱者」。
- 首頁小標從品牌縮寫改成 `DOCS`。
- README 改寫：英文為主、附繁體中文段落；移除正式網域、KV ID 與部署細節，改用 `docs.example.com` 類佔位字。
- 新增 `LICENSE`（MIT）、擴充 `.gitignore`。

## 2. 為什麼要改
準備以全新歷史公開成新 repo，必須移除真實文件內容、內部網域、主機 IP、信箱與 Cloudflare 資源 ID。

## 3. 修改前行為
文件室首頁列出 6 份文件（5 份真實文件 + 1 份範本）；KV ID 寫死在 `wrangler.toml`；註解預設作者為個人暱稱。

## 4. 修改後行為
文件室程式（密碼保護、發佈、註解）功能不變；首頁只列 2 份示範文件；部署前需自行填入 KV ID 並設定 `SITE_PASSWORD`。

## 5. 影響的檔案
- 移除：`public/docs/mobile-rack-taobao/`、`public/docs/cloudflare-domains/`、`public/docs/2026-11-24-yangmao/`、`public/docs/game-points-payment-flow/`、`public/docs/creator-subscription-plan/`
- 新增：`public/docs/sample-proposal/index.html`、`public/docs/sample-proposal/doc.css`、`LICENSE`、`Docs/FR/FR-20261206-public-sanitize.md`
- 修改：`public/manifest.json`、`wrangler.toml`、`public/assets/comments.js`、`public/index.html`、`README.md`、`.gitignore`

## 6. 是否影響交易、下單、風控或資料判斷
否。本專案是文件展示網站，沒有交易、下單或風控邏輯。
