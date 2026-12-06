# Document Room (文件室)

A small password-protected document room for quotes (報價單) and business proposals (企劃書), built on Cloudflare Pages + Pages Functions. The site chrome is Traditional Chinese; each document keeps the language it was written in.

This public copy ships only the document-room code plus two demo documents (`sample-proposal`, a fictional long-form proposal, and `quote-template`, a blank printable quote). All real documents from the original private deployment were removed.

## Features

- **Password gate** — every route (HTML and static assets) goes through `functions/_middleware.js`, which checks an HMAC-SHA256 signed session cookie.
- **Catalog** — `public/index.html` reads `public/manifest.json` in the browser and groups documents by date or recipient.
- **One-click publish** — a logged-in owner can publish a document to a no-password URL `/p/<slug>/`; the state lives in a KV namespace.
- **Review comments** — select text on a private document page and add threaded comments (stored in the same KV namespace).
- No build step. Static files live in `public/`.

## Architecture

```text
public/                 static site (catalog, login styles, shared assets)
  docs/<slug>/          one folder per document (index.html + optional doc.css)
  manifest.json         document list shown on the home page
functions/
  _middleware.js        password gate, login/logout, security headers
  publish.js            POST /api/publish, public /p/<slug>/ pages
  comments.js           /api/comments review threads
  login-page.js         login HTML
wrangler.toml           Pages config + KV binding (IDs are placeholders)
```

## Environment variables and bindings

| Name | Kind | Required | Description |
| --- | --- | --- | --- |
| `SITE_PASSWORD` | secret | yes | Password for the document room. Also used as the HMAC key for the session cookie. If unset, login always fails (the site never falls open). |
| `PUBLISHED` | KV binding | yes for publish/comments | Stores published slugs and review comments (`comments:<slug>`). Set its IDs in `wrangler.toml` (`YOUR_KV_NAMESPACE_ID_HERE`, `YOUR_KV_PREVIEW_NAMESPACE_ID_HERE`). |

See `.dev.vars.example`. Never put the password in `wrangler.toml`, source files, or the manifest.

## Run locally

```bash
npm install
cp .dev.vars.example .dev.vars   # then set SITE_PASSWORD in .dev.vars
npm run dev
```

Open http://127.0.0.1:43219 . `wrangler pages dev` loads `SITE_PASSWORD` from `.dev.vars` and uses Wrangler's local KV for `PUBLISHED` (under `.wrangler/state`). The session cookie lasts 7 days; log out from the header or open `/logout`.

## Adding a document

1. Copy `public/docs/quote-template` (quote) or `public/docs/sample-proposal` (long-form page).
2. Rename the copy to `public/docs/<slug>/` (lowercase letters, numbers, hyphens).
3. Edit `index.html`. Keep the header (文件室 / 全部文件 / 登出). Set `<html lang>` to match the body (`zh-Hant`, `zh-Hans`, or `en`).
4. Add an entry to `public/manifest.json`:

```json
{
  "slug": "acme-2026-11",
  "title": "Document title",
  "date": "2026-11-22",
  "recipient": "Client name",
  "type": "quote",
  "language": "繁體中文",
  "template": false,
  "summary": "Optional one-line catalog summary"
}
```

| Field | Meaning |
| --- | --- |
| `slug` | Folder name. URL is `/docs/<slug>/`. |
| `title` | Shown on the home page. |
| `date` | `YYYY-MM-DD`. Grouped by year/month, newest first. |
| `recipient` | 對象. The home page can group by this. |
| `type` | `quote` → 報價單, `proposal` → 企劃書. |
| `language` | Display label only; it does not translate the page. |
| `template` | `true` marks a reusable blank (範本). |
| `summary` | Optional catalog line. |

### Quote template

`public/docs/quote-template/` is a printable A4 blank quotation (line items, subtotal, total, notes, validity date) tagged 報價單 / 範本. Copy it, fill it in, delete the seal (`<div class="seal">`) and the on-page guide, set `template` to `false`, then print from the browser.

## One-click publish

Pressing **發佈** writes the slug into the `PUBLISHED` KV namespace; the document becomes readable without a password at `/p/<slug>/` (plus `/p/<slug>/doc.css` and `/p/<slug>/portal.css`). **取消發佈** deletes the key. `/docs/<slug>/`, `manifest.json` and `/assets/*` stay gated. Unknown or unpublished `/p/…` paths return `404`. Public pages keep `noindex, nofollow` and do not load the comment UI.

`POST /api/publish` requires the session cookie and rejects cross-site requests (`Origin` mismatch or `Sec-Fetch-Site: cross-site|same-site`).

## Review comments

On a private document page, select text and press **加註解**. The quote is stored as a W3C [TextQuoteSelector](https://www.w3.org/TR/annotation-model/#text-quote-selector) (`exact`, `prefix`, `suffix`). Threads can be replied to (**回覆**) and marked `open` (待處理) or `resolved` (已處理). If the quoted text disappears, the thread shows **原文已修改**. The author name defaults to 審閱者 and is remembered in `localStorage` (`docs-comment-author`).

| Route | Description |
| --- | --- |
| `GET /api/comments?slug=<slug>` | All threads on a document, oldest first. |
| `GET /api/comments?status=open[&slug=<slug>]` | Open threads, newest first. |
| `POST /api/comments` | Create a thread: `{ slug, exact, prefix, suffix, body, author }` → `201 { thread }`. |
| `POST /api/comments/<slug>/<threadId>/replies` | `{ body, author }` → `201 { thread }`. |
| `POST /api/comments/<slug>/<threadId>/status` | `{ status: "open" \| "resolved" }` → `200 { thread }`. |

All comment routes require the session cookie (`401` otherwise); cross-site `POST` returns `403`.

Example after logging in locally:

```bash
curl -c ./cookies.txt -X POST http://127.0.0.1:43219/login \
  --data-urlencode 'password=YOUR_PASSWORD' --data-urlencode 'next=/'

curl -b ./cookies.txt -H 'Origin: http://127.0.0.1:43219' -H 'Content-Type: application/json' \
  -d '{"slug":"sample-proposal","exact":"試營運四週","prefix":"","suffix":"","body":"週數要再確認。","author":"審閱者"}' \
  http://127.0.0.1:43219/api/comments
```

## Password gate details

- Missing/invalid cookie: browser navigations are redirected to `/login`; other requests get `401`.
- Correct password: cookie `docs_session`, HMAC-SHA256 signed with `SITE_PASSWORD`, HttpOnly, SameSite=Lax, 7 days, `Secure` over HTTPS.
- Empty or wrong password, or unset `SITE_PASSWORD`: login fails.
- `next` after login must be a same-site path.
- Public on purpose (no document text): `/login`, `/login.css`, `/robots.txt`, favicon.

## Deploy

Deploy as a Cloudflare Pages project with output directory `public`. Create a KV namespace, put its IDs into `wrangler.toml`, set `SITE_PASSWORD` as a Pages secret for both production and preview, and run `npm run deploy`. Attach your own custom domain (e.g. `docs.example.com`) in the Cloudflare dashboard if needed.

## License

MIT — see [LICENSE](LICENSE).

---

## 繁體中文說明

這是一個用 Cloudflare Pages 與 Pages Functions 做的「文件室」：有密碼保護，用來放報價單與企劃書。

- 所有網址（含樣式、`manifest.json`）都先經過 `functions/_middleware.js` 檢查登入 Cookie；密碼由環境變數 `SITE_PASSWORD` 提供，未設定時一律無法登入。
- 首頁讀 `public/manifest.json` 列出文件，可依時間或對象瀏覽。
- 登入後可按「發佈」，把單一文件開放到不需密碼的 `/p/<slug>/`；發佈狀態與審閱註解存在 KV（綁定名稱 `PUBLISHED`）。
- 這份公開版只保留文件室程式本身，以及兩份示範文件：虛構的 `sample-proposal`（示範企劃書）與空白的 `quote-template`（報價單範本）。原本私人部署裡的真實文件都已移除。
- 本機執行：`npm install` → 複製 `.dev.vars.example` 成 `.dev.vars` 並填入密碼 → `npm run dev`，開啟 http://127.0.0.1:43219 。
- 部署前請自行建立 KV，並把 `wrangler.toml` 裡的 `YOUR_KV_NAMESPACE_ID_HERE`、`YOUR_KV_PREVIEW_NAMESPACE_ID_HERE` 換成自己的 ID。
