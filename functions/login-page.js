const ERRORS = {
  bad: "密碼不正確，請再試一次。",
  config: "尚未設定通行密碼（環境變數 SITE_PASSWORD），目前無法進入。",
  empty: "請輸入密碼。",
};

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

export function renderLoginPage({ error, next }) {
  const message = ERRORS[error] ? `<p class="alert" role="alert">${esc(ERRORS[error])}</p>` : "";
  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#172421">
  <title>登入 · 文件室</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%23172421'/%3E%3Ctext x='16' y='22' text-anchor='middle' font-size='15' font-family='sans-serif' fill='%23f4efe6'%3E文%3C/text%3E%3C/svg%3E">
  <link rel="stylesheet" href="/login.css">
</head>
<body>
  <header class="topbar">
    <span class="brand">文件室</span>
  </header>
  <main class="login">
    <h1>文件室</h1>
    <p class="deck">報價單與企劃書只供受邀對象閱覽。請輸入通行密碼。</p>
    ${message}
    <form method="post" action="/login" autocomplete="current-password">
      <input type="hidden" name="next" value="${esc(next)}">
      <label for="password">通行密碼</label>
      <input id="password" name="password" type="password" required maxlength="256" autofocus autocomplete="current-password">
      <button type="submit">進入文件室</button>
    </form>
    <p class="hint">登入後會記住這個瀏覽器約 7 天。通行密碼由站台的 SITE_PASSWORD 決定，不寫在網頁裡。</p>
  </main>
</body>
</html>`;
}
