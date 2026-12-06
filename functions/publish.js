const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Per-document static files (app.js, data.js, images, …) may be served on the
// public URL so published pages are not limited to HTML + doc.css.
const PUBLIC_ASSET = /^[A-Za-z0-9._-]+\.(js|css|png|jpe?g|gif|svg|webp|ico|woff2?|json)$/i;
const PUBLIC_PATH = /^\/p\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/|\/index\.html|\/[A-Za-z0-9._-]+\.[A-Za-z0-9]{1,8})?$/;

export async function handlePublishRequest(context, url) {
  const path = url.pathname;
  if (path === "/api/publish") return handlePublishApi(context, url);
  if (path === "/api/published") return handlePublishedList(context);
  if (path === "/p" || path === "/p/" || path.startsWith("/p/")) return handlePublic(context, url);
  return null;
}

async function handlePublishApi(context, url) {
  if (context.request.method !== "POST") return json({ error: "不支援這個方法。" }, 405);
  if (rejectsCrossOrigin(context.request, url)) return json({ error: "已拒絕跨來源請求。" }, 403);
  if (!(await context.isAuthed())) return json({ error: "需要登入。" }, 401);
  const kv = kvBinding(context.env);
  if (!kv) return json({ error: "尚未綁定 PUBLISHED。" }, 503);

  let body;
  try {
    body = await context.request.json();
  } catch {
    return json({ error: "請以 JSON 送出 slug 與 published。" }, 400);
  }
  const slug = body && typeof body.slug === "string" ? body.slug : "";
  if (!SLUG.test(slug)) return json({ error: "slug 格式不正確。" }, 400);
  if (typeof body.published !== "boolean") return json({ error: "published 須為布林值。" }, 400);

  if (body.published) {
    const manifest = await loadManifest(context.env, url);
    if (!manifest.some((item) => item && item.slug === slug)) {
      return json({ error: "目錄裡沒有這份文件。" }, 404);
    }
    await kv.put(slug, new Date().toISOString());
  } else {
    await kv.delete(slug);
  }
  return json({ slug, published: body.published, url: publicPath(slug) });
}

async function handlePublishedList(context) {
  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    return json({ error: "不支援這個方法。" }, 405);
  }
  if (!(await context.isAuthed())) return json({ error: "需要登入。" }, 401);
  const kv = kvBinding(context.env);
  if (!kv) return json({ error: "尚未綁定 PUBLISHED。" }, 503);
  return json({ slugs: await listPublished(kv) });
}

async function handlePublic(context, url) {
  const match = url.pathname.match(PUBLIC_PATH);
  if (!match) return notFound();
  const slug = match[1];
  const suffix = match[2] || "";
  if (!SLUG.test(slug)) return notFound();
  const kv = kvBinding(context.env);
  if (!kv) return notFound();
  const published = await kv.get(slug);
  if (!published) return notFound();

  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    return text("不支援這個方法。", 405);
  }

  if (suffix === "/portal.css") return serveAsset(context.env, url, "/assets/portal.css");
  if (suffix && suffix !== "/" && suffix !== "/index.html") {
    const name = suffix.slice(1);
    if (!PUBLIC_ASSET.test(name)) return notFound();
    return serveAsset(context.env, url, `/docs/${slug}/${name}`);
  }
  return servePublicHtml(context.env, url, slug);
}

function kvBinding(env) {
  const kv = env.PUBLISHED;
  if (!kv || typeof kv.get !== "function") return null;
  return kv;
}

async function listPublished(kv) {
  const slugs = [];
  let cursor;
  do {
    const page = await kv.list({ cursor, limit: 100 });
    for (const key of page.keys) {
      if (SLUG.test(key.name)) slugs.push(key.name);
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return slugs;
}

async function loadManifest(env, url) {
  if (!env.ASSETS) return [];
  const response = await env.ASSETS.fetch(new Request(new URL("/manifest.json", url)));
  if (!response.ok) return [];
  try {
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function serveAsset(env, url, assetPath) {
  if (!env.ASSETS) return notFound();
  const response = await env.ASSETS.fetch(new Request(new URL(assetPath, url)));
  if (!response.ok) return notFound();
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, { status: 200, headers });
}

async function servePublicHtml(env, url, slug) {
  if (!env.ASSETS) return notFound();
  const response = await env.ASSETS.fetch(new Request(new URL(`/docs/${slug}/index.html`, url)));
  if (!response.ok) return notFound();
  const html = toPublicHtml(await response.text(), slug);
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function toPublicHtml(html, slug) {
  let out = html;
  out = out.replace(/<a\b[^>]*class="[^"]*\bskip\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi, "");
  out = out.replace(/<header\b[^>]*\btopbar\b[^>]*>[\s\S]*?<\/header>/gi, "");
  out = out.replace(/<div\b[^>]*\bid="publish-bar"[^>]*>[\s\S]*?<\/div>/gi, "");
  out = out.replace(/<script\b[^>]*\bsrc="\/assets\/(?:guard|publish|comments)\.js"[^>]*>\s*<\/script>/gi, "");
  out = out.replace(/<link\b[^>]*href="\/assets\/comments\.css"[^>]*>/gi, "");
  out = rewritePublicRefs(out, slug);
  if (!/name=["']robots["']/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>\n  <meta name="robots" content="noindex, nofollow">`);
  }
  return out;
}


function rewritePublicRefs(html, slug) {
  return html.replace(/\s(href|src)="([^"]*)"/gi, (full, attr, value) => {
    if (!value) return full;
    if (/^(data:|blob:|mailto:|javascript:|#|\?|\/\/)/i.test(value)) return full;
    if (/^https?:/i.test(value)) return full;
    if (value === "/assets/portal.css") return ` ${attr}="/p/${slug}/portal.css"`;
    if (value.startsWith("/")) return full;
    if (value.includes("..") || value.includes("/") || value.includes("\\")) return full;
    if (!PUBLIC_ASSET.test(value)) return full;
    return ` ${attr}="/p/${slug}/${value}"`;
  });
}

function rejectsCrossOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      if (new URL(origin).origin !== url.origin) return true;
    } catch {
      return true;
    }
  }
  const site = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  if (site === "cross-site" || site === "same-site") return true;
  return false;
}

function publicPath(slug) {
  return `/p/${slug}/`;
}

function notFound() {
  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>找不到文件</title>
  <link rel="stylesheet" href="/login.css">
</head>
<body>
  <main class="login">
    <h1>找不到這份文件</h1>
    <p class="deck">這個網址目前沒有公開的文件。</p>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function text(body, status) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
