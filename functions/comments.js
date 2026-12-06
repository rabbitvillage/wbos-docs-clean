const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COMMENT_PATH = /^\/api\/comments\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([0-9a-f-]{36})\/(replies|status)$/;
const PREFIX = "comments:";

export async function handleCommentRequest(context, url) {
  const path = url.pathname;
  if (path !== "/api/comments" && !path.startsWith("/api/comments/")) return null;
  if (context.request.method === "POST" && rejectsCrossOrigin(context.request, url)) {
    return json({ error: "已拒絕跨來源請求。" }, 403);
  }
  if (!(await context.isAuthed())) return json({ error: "需要登入。" }, 401);

  const kv = kvBinding(context.env);
  if (!kv) return json({ error: "尚未綁定 PUBLISHED。" }, 503);

  if (path === "/api/comments") {
    if (context.request.method === "GET" || context.request.method === "HEAD") {
      return listComments(context, url, kv);
    }
    if (context.request.method === "POST") return createThread(context, url, kv);
    return json({ error: "不支援這個方法。" }, 405);
  }

  const match = path.match(COMMENT_PATH);
  if (!match) return json({ error: "找不到這個註解路徑。" }, 404);
  const slug = match[1];
  const id = match[2];
  const action = match[3];
  if (context.request.method !== "POST") return json({ error: "不支援這個方法。" }, 405);
  if (action === "replies") return replyToThread(context, url, kv, slug, id);
  return setThreadStatus(context, url, kv, slug, id);
}

async function listComments(context, url, kv) {
  const slug = url.searchParams.get("slug");
  const status = url.searchParams.get("status");
  if (slug) {
    if (!SLUG.test(slug)) return json({ error: "slug 格式不正確。" }, 400);
    let threads = await readThreads(kv, slug);
    if (status === "open" || status === "resolved") {
      threads = threads.filter((thread) => thread.status === status);
    } else if (status) {
      return json({ error: "status 須為 open 或 resolved。" }, 400);
    }
    return json({ threads });
  }
  if (status === "open") return json({ threads: await listOpen(kv) });
  if (status) return json({ error: "status 須為 open 或 resolved。" }, 400);
  return json({ error: "請帶 slug，或使用 status=open 列出全部待處理。" }, 400);
}

async function createThread(context, url, kv) {
  const body = await readJson(context.request);
  if (!body) return json({ error: "請以 JSON 送出註解。" }, 400);
  const slug = typeof body.slug === "string" ? body.slug : "";
  if (!SLUG.test(slug)) return json({ error: "slug 格式不正確。" }, 400);
  const manifest = await loadManifest(context.env, url);
  if (!manifest.some((item) => item && item.slug === slug)) {
    return json({ error: "目錄裡沒有這份文件。" }, 404);
  }
  const exact = clip(body.exact, 2000);
  const text = clip(body.body, 4000);
  const author = clip(body.author, 40);
  if (!exact) return json({ error: "exact 不能是空的。" }, 400);
  if (!text) return json({ error: "body 不能是空的。" }, 400);
  if (!author) return json({ error: "author 不能是空的。" }, 400);
  const threads = await readThreads(kv, slug);
  if (threads.length >= 200) return json({ error: "這份文件的註解已滿。" }, 400);
  const thread = {
    id: crypto.randomUUID(),
    slug,
    exact,
    prefix: clip(body.prefix, 80),
    suffix: clip(body.suffix, 80),
    body: text,
    author,
    status: "open",
    createdAt: new Date().toISOString(),
    replies: [],
  };
  threads.push(thread);
  await writeThreads(kv, slug, threads);
  return json({ thread }, 201);
}

async function replyToThread(context, url, kv, slug, id) {
  const body = await readJson(context.request);
  if (!body) return json({ error: "請以 JSON 送出回覆。" }, 400);
  const text = clip(body.body, 4000);
  const author = clip(body.author, 40);
  if (!text) return json({ error: "body 不能是空的。" }, 400);
  if (!author) return json({ error: "author 不能是空的。" }, 400);
  const threads = await readThreads(kv, slug);
  const thread = threads.find((item) => item.id === id);
  if (!thread) return json({ error: "找不到這則註解。" }, 404);
  const reply = {
    id: crypto.randomUUID(),
    body: text,
    author,
    createdAt: new Date().toISOString(),
  };
  thread.replies.push(reply);
  await writeThreads(kv, slug, threads);
  return json({ thread }, 201);
}

async function setThreadStatus(context, url, kv, slug, id) {
  const body = await readJson(context.request);
  if (!body) return json({ error: "請以 JSON 送出狀態。" }, 400);
  const status = body.status === "open" || body.status === "resolved" ? body.status : "";
  if (!status) return json({ error: "status 須為 open 或 resolved。" }, 400);
  const threads = await readThreads(kv, slug);
  const thread = threads.find((item) => item.id === id);
  if (!thread) return json({ error: "找不到這則註解。" }, 404);
  thread.status = status;
  await writeThreads(kv, slug, threads);
  return json({ thread });
}

async function listOpen(kv) {
  const threads = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: PREFIX, cursor, limit: 100 });
    for (const key of page.keys) {
      const slug = key.name.slice(PREFIX.length);
      const list = parseThreads(await kv.get(key.name), slug);
      for (const thread of list) {
        if (thread.status === "open") threads.push(thread);
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  threads.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return threads;
}

async function readThreads(kv, slug) {
  return parseThreads(await kv.get(PREFIX + slug), slug);
}

function parseThreads(raw, slug) {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((item) => item && typeof item.id === "string").map((item) => ({
      id: item.id,
      slug,
      exact: typeof item.exact === "string" ? item.exact : "",
      prefix: typeof item.prefix === "string" ? item.prefix : "",
      suffix: typeof item.suffix === "string" ? item.suffix : "",
      body: typeof item.body === "string" ? item.body : "",
      author: typeof item.author === "string" ? item.author : "",
      status: item.status === "resolved" ? "resolved" : "open",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
      replies: Array.isArray(item.replies) ? item.replies.filter((reply) => reply && typeof reply.id === "string").map((reply) => ({
        id: reply.id,
        body: typeof reply.body === "string" ? reply.body : "",
        author: typeof reply.author === "string" ? reply.author : "",
        createdAt: typeof reply.createdAt === "string" ? reply.createdAt : "",
      })) : [],
    }));
  } catch {
    return [];
  }
}

async function writeThreads(kv, slug, threads) {
  await kv.put(PREFIX + slug, JSON.stringify(threads));
}

function clip(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function kvBinding(env) {
  const kv = env.PUBLISHED;
  if (!kv || typeof kv.get !== "function") return null;
  return kv;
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

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
