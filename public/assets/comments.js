const AUTHOR_KEY = "docs-comment-author";
const CONTEXT = 32;

const slug = document.querySelector("#publish-bar")?.dataset.slug;
if (slug) initComments(slug);

function initComments(docSlug) {
  const state = { threads: [], activeId: null, quote: null, freeze: false };
  const toggle = button("註解", "comment-toggle");
  toggle.setAttribute("aria-expanded", "false");
  const panel = document.createElement("aside");
  panel.className = "comment-panel";
  panel.setAttribute("aria-label", "註解");
  const floatBtn = button("加註解", "comment-float");
  floatBtn.hidden = true;
  const composer = document.createElement("form");
  composer.className = "comment-composer";
  composer.hidden = true;
  document.body.append(toggle, panel, floatBtn, composer);

  toggle.addEventListener("click", () => setPanel(!panel.classList.contains("is-open")));
  floatBtn.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    state.freeze = true;
  });
  floatBtn.addEventListener("click", () => {
    state.freeze = false;
    if (!state.quote) return;
    openComposer(state.quote);
    floatBtn.hidden = true;
  });
  document.addEventListener("selectionchange", () => {
    if (state.freeze || !composer.hidden) return;
    const quote = readSelection();
    state.quote = quote;
    if (!quote) {
      floatBtn.hidden = true;
      return;
    }
    placeFloat(quote.rect);
  });
  document.addEventListener("pointerup", () => {
    window.setTimeout(() => {
      if (!composer.hidden) return;
      const quote = readSelection();
      state.quote = quote;
      if (!quote) return;
      placeFloat(quote.rect);
    }, 0);
  });

  function setPanel(open) {
    panel.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  }

  function placeFloat(rect) {
    floatBtn.hidden = false;
    const preferred = rect.top > 64 ? rect.top - 52 : rect.bottom + 8;
    const top = Math.max(8, Math.min(preferred, window.innerHeight - 52));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 104));
    floatBtn.style.top = `${top}px`;
    floatBtn.style.left = `${left}px`;
  }

  async function refresh(activeId) {
    const response = await fetch(`/api/comments?slug=${encodeURIComponent(docSlug)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      credentials: "same-origin",
    });
    if (response.status === 401) {
      location.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (!response.ok) throw new Error("無法讀取註解。");
    const data = await response.json();
    state.threads = Array.isArray(data.threads) ? data.threads : [];
    if (activeId) state.activeId = activeId;
    paint();
  }

  function paint() {
    unwrapMarks();
    const located = state.threads.map((thread) => ({ thread, place: locate(thread) }));
    for (const root of commentRoots()) {
      const jobs = located
        .filter((item) => item.place && item.place.root === root)
        .map((item) => ({
          start: item.place.start,
          end: item.place.end,
          id: item.thread.id,
          resolved: item.thread.status === "resolved",
        }));
      applyHighlights(root, jobs);
    }
    document.querySelectorAll(".comment-mark").forEach((mark) => {
      mark.classList.toggle("is-active", mark.dataset.thread === state.activeId);
    });
    const openCount = state.threads.filter((thread) => thread.status === "open").length;
    toggle.textContent = openCount ? `註解 ${openCount}` : "註解";
    renderPanel(located);
  }

  function renderPanel(located) {
    panel.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = "註解";
    const nameField = document.createElement("label");
    nameField.className = "comment-author-field";
    nameField.append(document.createTextNode("名稱"));
    const nameInput = document.createElement("input");
    nameInput.id = "comment-author";
    nameInput.maxLength = 40;
    nameInput.value = savedAuthor();
    nameInput.addEventListener("change", () => localStorage.setItem(AUTHOR_KEY, nameInput.value.trim() || "審閱者"));
    nameField.append(nameInput);
    panel.append(title, nameField);
    if (!located.length) {
      const empty = document.createElement("p");
      empty.className = "comment-empty";
      empty.textContent = "這份文件還沒有註解。";
      panel.append(empty);
      return;
    }
    for (const item of located) panel.append(renderThread(item.thread, Boolean(item.place)));
  }

  function renderThread(thread, anchored) {
    const block = document.createElement("article");
    block.className = "comment-thread" + (thread.id === state.activeId ? " is-active" : "");
    block.dataset.thread = thread.id;
    const opener = document.createElement("button");
    opener.type = "button";
    opener.className = "thread-open";
    const quote = document.createElement("p");
    quote.className = "comment-quote";
    quote.textContent = thread.exact;
    const meta = document.createElement("span");
    meta.className = "comment-meta";
    meta.textContent = `${thread.author} · ${formatTime(thread.createdAt)}`;
    const status = document.createElement("span");
    status.className = "comment-status";
    status.textContent = thread.status === "resolved" ? "已處理" : "待處理";
    opener.append(quote, meta, status);
    if (!anchored) {
      const orphan = document.createElement("span");
      orphan.className = "comment-orphan";
      orphan.textContent = "原文已修改";
      opener.append(orphan);
    }
    opener.addEventListener("click", () => focusThread(thread.id, true));
    block.append(opener);
    if (thread.id === state.activeId) block.append(renderDetail(thread));
    return block;
  }

  function renderDetail(thread) {
    const detail = document.createElement("div");
    detail.className = "thread-body";
    const body = document.createElement("p");
    body.textContent = thread.body;
    detail.append(body);
    for (const reply of thread.replies || []) {
      const item = document.createElement("div");
      item.className = "reply";
      const who = document.createElement("p");
      who.className = "comment-meta";
      who.textContent = `${reply.author} · ${formatTime(reply.createdAt)}`;
      const text = document.createElement("p");
      text.textContent = reply.body;
      item.append(who, text);
      detail.append(item);
    }
    const form = document.createElement("form");
    form.className = "reply-form";
    const area = document.createElement("textarea");
    area.required = true;
    area.maxLength = 4000;
    area.placeholder = "回覆";
    const actions = document.createElement("div");
    actions.className = "comment-actions";
    const send = button("回覆", "");
    send.type = "submit";
    const statusBtn = button(thread.status === "resolved" ? "標為待處理" : "標為已處理", "");
    statusBtn.type = "button";
    statusBtn.addEventListener("click", () => changeStatus(thread, thread.status === "resolved" ? "open" : "resolved"));
    actions.append(send, statusBtn);
    form.append(area, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      sendReply(thread, area.value, send);
    });
    detail.append(form);
    return detail;
  }

  function openComposer(quote) {
    composer.replaceChildren();
    const label = document.createElement("p");
    label.textContent = `「${quote.exact.slice(0, 80)}」`;
    const area = document.createElement("textarea");
    area.required = true;
    area.maxLength = 4000;
    area.placeholder = "寫下註解";
    const actions = document.createElement("div");
    actions.className = "composer-actions";
    const save = button("儲存", "primary");
    save.type = "submit";
    const cancel = button("取消", "");
    cancel.type = "button";
    cancel.addEventListener("click", () => {
      composer.hidden = true;
    });
    actions.append(save, cancel);
    composer.append(label, area, actions);
    composer.hidden = false;
    const rect = floatBtn.getBoundingClientRect();
    composer.style.top = `${Math.min(rect.bottom + 8, window.innerHeight - 220)}px`;
    composer.style.left = `${Math.min(rect.left, window.innerWidth - 280)}px`;
    area.focus();
    composer.onsubmit = (event) => {
      event.preventDefault();
      saveThread(quote, area.value, save);
    };
  }

  async function saveThread(quote, text, buttonEl) {
    buttonEl.disabled = true;
    try {
      const response = await postJson("/api/comments", {
        slug: docSlug,
        exact: quote.exact,
        prefix: quote.prefix,
        suffix: quote.suffix,
        body: text,
        author: currentAuthor(),
      });
      composer.hidden = true;
      window.getSelection()?.removeAllRanges();
      floatBtn.hidden = true;
      setPanel(true);
      await refresh(response.thread.id);
      scrollThread(response.thread.id);
    } catch (error) {
      buttonEl.disabled = false;
      showError(composer, error.message);
    }
  }

  async function sendReply(thread, text, buttonEl) {
    buttonEl.disabled = true;
    try {
      await postJson(`/api/comments/${docSlug}/${thread.id}/replies`, {
        body: text,
        author: currentAuthor(),
      });
      await refresh(thread.id);
    } catch (error) {
      buttonEl.disabled = false;
      showError(panel, error.message);
    }
  }

  async function changeStatus(thread, status) {
    try {
      await postJson(`/api/comments/${docSlug}/${thread.id}/status`, { status });
      await refresh(thread.id);
    } catch (error) {
      showError(panel, error.message);
    }
  }

  function focusThread(id, toggleSame) {
    state.activeId = toggleSame && state.activeId === id ? null : id;
    setPanel(true);
    paint();
    if (state.activeId) {
      scrollThread(id);
      const place = locate(state.threads.find((thread) => thread.id === id));
      if (place) {
        const mark = document.querySelector(`.comment-mark[data-thread="${CSS.escape(id)}"]`);
        mark?.scrollIntoView({ block: "center" });
      }
    }
  }

  document.addEventListener("click", (event) => {
    const mark = event.target.closest?.(".comment-mark");
    if (!mark) return;
    focusThread(mark.dataset.thread, false);
  });

  refresh().catch((error) => {
    panel.append(Object.assign(document.createElement("p"), { className: "comment-error", textContent: error.message }));
  });
}

function commentRoots() {
  const roots = [];
  document.querySelectorAll("article").forEach((article) => {
    const mast = article.querySelector(".doc-mast");
    const body = article.querySelector(".doc-body");
    if (mast || body) roots.push(...[mast, body].filter(Boolean));
    else roots.push(article);
  });
  document.querySelectorAll(".guide").forEach((guide) => roots.push(guide));
  return roots;
}

function readSelection() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const exact = range.toString();
  if (!exact.trim()) return null;
  const root = commentRoots().find((item) => item.contains(range.commonAncestorContainer));
  if (!root) return null;
  const indexed = indexRoot(root);
  const start = offsetOf(indexed, range.startContainer, range.startOffset);
  const end = offsetOf(indexed, range.endContainer, range.endOffset);
  if (start == null || end == null || end <= start) return null;
  return {
    exact: indexed.text.slice(start, end),
    prefix: indexed.text.slice(Math.max(0, start - CONTEXT), start),
    suffix: indexed.text.slice(end, end + CONTEXT),
    rect: range.getBoundingClientRect(),
  };
}

function locate(thread) {
  if (!thread) return null;
  let best = null;
  for (const root of commentRoots()) {
    const indexed = indexRoot(root);
    const found = findInText(indexed.text, thread);
    if (!found) continue;
    if (!best || found.score > best.score) best = { root, ...found };
  }
  return best;
}

function findInText(text, thread) {
  const exact = thread.exact || "";
  if (!exact) return null;
  const candidates = indexesOf(text, exact);
  if (!candidates.length) return findNormalized(text, thread);
  let best = candidates[0];
  let score = -1;
  for (const start of candidates) {
    const next = contextScore(text, start, exact.length, thread.prefix, thread.suffix);
    if (next > score) {
      score = next;
      best = start;
    }
  }
  return { start: best, end: best + exact.length, score };
}

function findNormalized(text, thread) {
  const map = [];
  let normalized = "";
  let previousSpace = false;
  for (let i = 0; i < text.length; i++) {
    const space = /\s/.test(text[i]);
    if (space) {
      if (previousSpace) continue;
      normalized += " ";
      map.push(i);
      previousSpace = true;
    } else {
      normalized += text[i];
      map.push(i);
      previousSpace = false;
    }
  }
  const exact = (thread.exact || "").replace(/\s+/g, " ").trim();
  if (!exact) return null;
  const start = normalized.indexOf(exact);
  if (start < 0) return null;
  return {
    start: map[start],
    end: map[start + exact.length - 1] + 1,
    score: 1,
  };
}

function indexesOf(text, exact) {
  const found = [];
  let from = 0;
  while (from <= text.length) {
    const index = text.indexOf(exact, from);
    if (index < 0) break;
    found.push(index);
    from = index + Math.max(exact.length, 1);
  }
  return found;
}

function contextScore(text, start, length, prefix, suffix) {
  let score = 1;
  if (prefix) {
    const before = text.slice(Math.max(0, start - prefix.length), start);
    score += sharedSuffix(before, prefix);
    if (before === prefix) score += 20;
  }
  if (suffix) {
    const after = text.slice(start + length, start + length + suffix.length);
    score += sharedPrefix(after, suffix);
    if (after === suffix) score += 20;
  }
  return score;
}

function sharedSuffix(value, expected) {
  let count = 0;
  for (let i = 1; i <= Math.min(value.length, expected.length); i++) {
    if (value[value.length - i] !== expected[expected.length - i]) break;
    count += 1;
  }
  return count;
}

function sharedPrefix(value, expected) {
  let count = 0;
  for (let i = 0; i < Math.min(value.length, expected.length); i++) {
    if (value[i] !== expected[i]) break;
    count += 1;
  }
  return count;
}

function indexRoot(root) {
  const nodes = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.closest("script, style, .toc")) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let text = "";
  while (walker.nextNode()) {
    nodes.push({ node: walker.currentNode, start: text.length });
    text += walker.currentNode.nodeValue;
  }
  return { text, nodes };
}

function offsetOf(indexed, container, offset) {
  if (container.nodeType === Node.TEXT_NODE) {
    const item = indexed.nodes.find((entry) => entry.node === container);
    return item ? item.start + offset : null;
  }
  let seen = 0;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (seen === offset) {
      const item = indexed.nodes.find((entry) => entry.node === walker.currentNode);
      return item ? item.start : null;
    }
    seen += 1;
  }
  return null;
}

function applyHighlights(root, jobs) {
  if (!jobs.length) return;
  const indexed = indexRoot(root);
  const byNode = new Map();
  const claimed = [];
  for (const job of jobs) {
    if (claimed.some((item) => job.start < item.end && job.end > item.start)) continue;
    claimed.push(job);
    for (const item of indexed.nodes) {
      const nodeEnd = item.start + item.node.nodeValue.length;
      const from = Math.max(job.start, item.start);
      const to = Math.min(job.end, nodeEnd);
      if (from >= to) continue;
      if (!byNode.has(item.node)) byNode.set(item.node, []);
      byNode.get(item.node).push({
        from: from - item.start,
        to: to - item.start,
        id: job.id,
        resolved: job.resolved,
      });
    }
  }
  for (const [node, parts] of byNode) {
    parts.sort((a, b) => b.from - a.from);
    for (const part of parts) {
      if (part.from < 0 || part.to > node.nodeValue.length) continue;
      const range = document.createRange();
      range.setStart(node, part.from);
      range.setEnd(node, part.to);
      const mark = document.createElement("mark");
      mark.className = part.resolved ? "comment-mark is-resolved" : "comment-mark";
      mark.dataset.thread = part.id;
      range.surroundContents(mark);
    }
  }
}

function unwrapMarks() {
  document.querySelectorAll("mark.comment-mark").forEach((mark) => {
    const parent = mark.parentNode;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  });
}

function savedAuthor() {
  return localStorage.getItem(AUTHOR_KEY) || "審閱者";
}

function currentAuthor() {
  const input = document.querySelector("#comment-author");
  const name = (input?.value || savedAuthor()).trim() || "審閱者";
  localStorage.setItem(AUTHOR_KEY, name);
  return name.slice(0, 40);
}

async function postJson(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
    throw new Error("需要登入。");
  }
  if (!response.ok) throw new Error(data.error || "沒有儲存。");
  return data;
}

function showError(container, message) {
  const note = document.createElement("p");
  note.className = "comment-error";
  note.textContent = message;
  container.append(note);
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-Hant", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function scrollThread(id) {
  document.querySelector(`.comment-thread[data-thread="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });
}

function button(text, className) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  el.textContent = text;
  return el;
}
