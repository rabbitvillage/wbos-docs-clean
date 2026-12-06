async function loadPublished() {
  const response = await fetch("/api/published", {
    headers: { Accept: "application/json" },
    cache: "no-store",
    credentials: "same-origin",
  });
  if (response.status === 401) {
    location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    return new Set();
  }
  if (!response.ok) throw new Error(String(response.status));
  const data = await response.json();
  return new Set(Array.isArray(data.slugs) ? data.slugs : []);
}

async function setPublished(slug, published) {
  const response = await fetch("/api/publish", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ slug, published }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "發佈沒有完成。");
  return data;
}

function publicUrl(slug) {
  return `${location.origin}/p/${slug}/`;
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const input = document.createElement("input");
    input.value = text;
    input.setAttribute("aria-hidden", "true");
    document.body.append(input);
    input.select();
    document.execCommand("copy");
    input.remove();
  }
  const previous = button.textContent;
  button.textContent = "已複製";
  window.setTimeout(() => {
    button.textContent = previous;
  }, 1400);
}

function renderPublishControls(container, doc, published, onChange) {
  container.replaceChildren();
  container.classList.add("publish-controls");
  if (published) {
    const url = publicUrl(doc.slug);
    const link = document.createElement("a");
    link.className = "public-url";
    link.href = `/p/${doc.slug}/`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = url;
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "publish-btn";
    copy.textContent = "複製";
    copy.addEventListener("click", () => copyText(url, copy));
    const revoke = document.createElement("button");
    revoke.type = "button";
    revoke.className = "publish-btn is-revoke";
    revoke.textContent = "取消發佈";
    revoke.addEventListener("click", () => onChange(false, revoke));
    container.append(link, copy, revoke);
    return;
  }
  const publish = document.createElement("button");
  publish.type = "button";
  publish.className = "publish-btn";
  publish.textContent = "發佈";
  publish.addEventListener("click", () => onChange(true, publish));
  container.append(publish);
}

async function togglePublished(slug, published, button, after) {
  button.disabled = true;
  try {
    await setPublished(slug, published);
    await after();
  } catch (error) {
    button.disabled = false;
    const note = document.createElement("span");
    note.className = "publish-error";
    note.textContent = error.message || "發佈沒有完成。";
    button.after(note);
  }
}

function mountDocumentBar() {
  const bar = document.querySelector("#publish-bar");
  if (!bar || !bar.dataset.slug) return;
  const slug = bar.dataset.slug;
  const doc = { slug };
  async function draw() {
    const published = await loadPublished();
    bar.hidden = false;
    renderPublishControls(bar, doc, published.has(slug), (next, button) => {
      togglePublished(slug, next, button, draw);
    });
  }
  draw().catch(() => {
    bar.hidden = false;
    bar.textContent = "無法讀取發佈狀態。";
  });
}

window.DocsPublish = {
  loadPublished,
  renderPublishControls,
  togglePublished,
};

if (document.querySelector("#publish-bar")) mountDocumentBar();
