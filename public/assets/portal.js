const state = { view: "time", type: "all", docs: [], published: new Set(), warning: "" };

const statusEl = document.querySelector("#status");
const countEl = document.querySelector("#count");
const groupsEl = document.querySelector("#groups");

function readState() {
  const params = new URLSearchParams(location.search);
  state.view = params.get("view") === "recipient" ? "recipient" : "time";
  const type = params.get("type");
  state.type = type === "quote" || type === "proposal" ? type : "all";
}

function writeState() {
  const params = new URLSearchParams();
  if (state.view !== "time") params.set("view", state.view);
  if (state.type !== "all") params.set("type", state.type);
  const query = params.toString();
  history.replaceState(null, "", query ? `/?${query}` : "/");
}

function validDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseManifest(data) {
  const errors = [];
  if (!Array.isArray(data)) return { docs: [], errors: ["manifest.json 必須是陣列"] };
  const docs = [];
  const seen = new Set();
  data.forEach((item, index) => {
    const slug = item && typeof item.slug === "string" ? item.slug : "";
    const where = slug || `第 ${index + 1} 筆`;
    if (!item || typeof item !== "object") {
      errors.push(`${where} 不是物件`);
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      errors.push(`${where} 的 slug 只能用小寫英文、數字與連字號`);
      return;
    }
    if (seen.has(slug)) {
      errors.push(`${slug} 重複`);
      return;
    }
    if (typeof item.title !== "string" || !item.title.trim()) {
      errors.push(`${slug} 缺少 title`);
      return;
    }
    if (typeof item.date !== "string" || !validDate(item.date)) {
      errors.push(`${slug} 的 date 須為 YYYY-MM-DD`);
      return;
    }
    if (typeof item.recipient !== "string" || !item.recipient.trim()) {
      errors.push(`${slug} 缺少 recipient`);
      return;
    }
    if (item.type !== "quote" && item.type !== "proposal") {
      errors.push(`${slug} 的 type 須為 quote 或 proposal`);
      return;
    }
    if (typeof item.language !== "string" || !item.language.trim()) {
      errors.push(`${slug} 缺少 language`);
      return;
    }
    seen.add(slug);
    docs.push({
      slug,
      title: item.title.trim(),
      date: item.date,
      recipient: item.recipient.trim(),
      type: item.type,
      language: item.language.trim(),
      template: item.template === true,
      summary: typeof item.summary === "string" ? item.summary.trim() : "",
    });
  });
  return { docs, errors };
}

function compareDocs(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.template !== b.template) return a.template ? 1 : -1;
  return a.title.localeCompare(b.title, "zh");
}

function dayLabel(iso) {
  return `${Number(iso.slice(8, 10))} 日`;
}

function renderList(items) {
  const list = document.createElement("ol");
  list.className = "doc-list";
  for (const doc of items) {
    const item = document.createElement("li");
    item.className = doc.template ? "doc-item is-template" : "doc-item";
    const link = document.createElement("a");
    link.className = "doc-row";
    link.href = `/docs/${doc.slug}/`;

    const time = document.createElement("time");
    time.dateTime = doc.date;
    time.textContent = dayLabel(doc.date);

    const main = document.createElement("span");
    main.className = "doc-main";

    const tags = document.createElement("span");
    tags.className = "tags";
    const type = document.createElement("span");
    type.className = `tag tag-${doc.type}`;
    type.textContent = doc.type === "quote" ? "報價單" : "企劃書";
    tags.append(type);
    if (doc.template) {
      const template = document.createElement("span");
      template.className = "tag tag-template";
      template.textContent = "範本";
      tags.append(template);
    }
    if (state.published.has(doc.slug)) {
      const live = document.createElement("span");
      live.className = "tag tag-live";
      live.textContent = "已發佈";
      tags.append(live);
    }

    const title = document.createElement("span");
    title.className = "doc-title";
    title.textContent = doc.title;

    const meta = document.createElement("span");
    meta.className = "doc-meta-line";
    meta.textContent = `${doc.recipient} · ${doc.language}`;

    main.append(tags, title, meta);
    if (doc.summary) {
      const summary = document.createElement("span");
      summary.className = "doc-summary";
      summary.textContent = doc.summary;
      main.append(summary);
    }
    link.append(time, main);
    item.append(link);
    const controls = document.createElement("div");
    controls.className = "no-print";
    window.DocsPublish.renderPublishControls(controls, doc, state.published.has(doc.slug), (next, button) => {
      window.DocsPublish.togglePublished(doc.slug, next, button, async () => {
        state.published = await window.DocsPublish.loadPublished();
        render();
      });
    });
    item.append(controls);
    list.append(item);
  }
  return list;
}

function byTime(list) {
  const years = new Map();
  for (const doc of [...list].sort(compareDocs)) {
    const year = doc.date.slice(0, 4);
    const month = doc.date.slice(5, 7);
    if (!years.has(year)) years.set(year, new Map());
    const months = years.get(year);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(doc);
  }
  const fragment = document.createDocumentFragment();
  for (const year of [...years.keys()].sort((a, b) => (a < b ? 1 : -1))) {
    const section = document.createElement("section");
    section.className = "year";
    const heading = document.createElement("h2");
    heading.textContent = `${year} 年`;
    section.append(heading);
    const months = years.get(year);
    for (const month of [...months.keys()].sort((a, b) => (a < b ? 1 : -1))) {
      const block = document.createElement("div");
      block.className = "month";
      const sub = document.createElement("h3");
      sub.textContent = `${Number(month)} 月`;
      block.append(sub, renderList(months.get(month)));
      section.append(block);
    }
    fragment.append(section);
  }
  return fragment;
}

function byRecipient(list) {
  const groups = new Map();
  for (const doc of list) {
    if (!groups.has(doc.recipient)) {
      groups.set(doc.recipient, { label: doc.recipient, latest: doc.date, template: doc.template, docs: [] });
    }
    const group = groups.get(doc.recipient);
    group.docs.push(doc);
    if (doc.date > group.latest) group.latest = doc.date;
    if (!doc.template) group.template = false;
  }
  const ordered = [...groups.values()].sort((a, b) => {
    if (a.template !== b.template) return a.template ? 1 : -1;
    if (a.latest !== b.latest) return a.latest < b.latest ? 1 : -1;
    return a.label.localeCompare(b.label, "zh-Hant");
  });
  const fragment = document.createDocumentFragment();
  for (const group of ordered) {
    const section = document.createElement("section");
    section.className = "recipient";
    const heading = document.createElement("h2");
    const kicker = document.createElement("span");
    kicker.className = "group-kicker";
    kicker.textContent = "對象";
    heading.append(kicker, document.createTextNode(group.label));
    group.docs.sort(compareDocs);
    section.append(heading, renderList(group.docs));
    fragment.append(section);
  }
  return fragment;
}

function syncButtons() {
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
  });
  document.querySelectorAll("[data-type]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.type === state.type));
  });
}

function countLabel(list) {
  const noun = state.type === "quote" ? "份報價單" : state.type === "proposal" ? "份企劃書" : "份文件";
  return `${list.length} ${noun}`;
}

function render() {
  syncButtons();
  const filtered = state.docs.filter((doc) => state.type === "all" || doc.type === state.type);
  countEl.textContent = countLabel(filtered);
  groupsEl.replaceChildren();
  statusEl.className = "status";
  if (state.warning) {
    statusEl.classList.add("is-warn");
    statusEl.textContent = state.warning;
  } else if (state.docs.length === 0) {
    statusEl.textContent = "目前沒有文件。";
    return;
  } else if (filtered.length === 0) {
    statusEl.textContent = "這個篩選下沒有文件。";
    return;
  } else {
    statusEl.textContent = "";
  }
  groupsEl.append(state.view === "recipient" ? byRecipient(filtered) : byTime(filtered));
}

async function init() {
  readState();
  statusEl.className = "status";
  statusEl.textContent = "正在讀取文件目錄…";
  countEl.textContent = "";
  groupsEl.replaceChildren();
  try {
    const response = await fetch("/manifest.json", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (response.status === 401) {
      location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    if (!response.ok) throw new Error(String(response.status));
    const { docs, errors } = parseManifest(await response.json());
    state.docs = docs;
    state.published = await window.DocsPublish.loadPublished();
    state.warning = errors.length ? `有資料未列入目錄：${errors.join("；")}` : "";
    render();
  } catch {
    statusEl.className = "status is-error";
    statusEl.textContent = "無法讀取文件目錄。請重新整理，或先登出再登入。";
  }
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => {
    state.view = button.dataset.view;
    writeState();
    render();
  });
});

document.querySelectorAll("[data-type]").forEach((button) => {
  button.addEventListener("click", () => {
    state.type = button.dataset.type;
    writeState();
    render();
  });
});

window.addEventListener("pageshow", () => {
  init();
});
