import { injectDraft, prepareDraft } from "./juejin.js";
import "./sidepanel.css";
import { EditHistory } from "./edit-history.js";
import {
  parseArticle,
  resolveLocalImage,
  isRemoteImage,
  isSvgPath,
  MAX_IMAGE_BYTES,
  MAX_SOURCE_BYTES,
} from "./article.js";
const $ = (id) => document.getElementById(id);
const extension = !!globalThis.chrome?.runtime?.id;
const storage = extension
  ? chrome.storage.local
  : {
      async get(key) {
        return { [key]: JSON.parse(localStorage.getItem(key) || "null") };
      },
      async set(values) {
        for (const [k, v] of Object.entries(values))
          localStorage.setItem(k, JSON.stringify(v));
      },
    };
let filename = "未命名.md",
  article,
  files = [],
  assets = new Map(),
  drafts = [],
  busy = false,
  timer;
const source = $("markdown");
const editValue = () => ({
  source: source.value,
  title: $("article-title").value,
  start: source.selectionStart,
  end: source.selectionEnd,
});
let history = new EditHistory(editValue());
const message = (text, error = false) => {
  $("status-message").hidden = !text;
  $("status-message").textContent = text;
  $("status-message").classList.toggle("error", error);
};
const snapshot = () => ({
  source: source.value,
  title: $("article-title").value,
  filename,
  updatedAt: Date.now(),
  history: history.serialize(),
});
async function save() {
  try {
    await storage.set({ current: snapshot() });
    $("save-state").textContent = "已自动保存";
  } catch {
    $("save-state").textContent = "保存失败";
  }
}
function tab(name) {
  for (const id of ["writing", "assets", "drafts"]) $(id).hidden = id !== name;
  document.querySelectorAll("[data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === name);
    b.setAttribute("aria-current", b.dataset.tab === name ? "page" : "false");
  });
}
function celebrateDraftSaved() {
  tab("writing");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const confetti = document.createElement("div");
  confetti.className = "save-confetti";
  confetti.setAttribute("aria-hidden", "true");
  const colors = ["#1769de", "#22a483", "#e9a62c", "#e56a86", "#8561ce"];
  for (let i = 0; i < 24; i++) {
    const ribbon = document.createElement("span");
    ribbon.style.left = `${4 + (92 * i) / 23}%`;
    ribbon.style.backgroundColor = colors[i % colors.length];
    ribbon.style.animationDelay = `${Math.random() * 200}ms`;
    ribbon.style.setProperty(
      "--drift",
      `${Math.round(Math.random() * 120 - 60)}px`,
    );
    ribbon.style.setProperty("--spin", i % 2 ? "540deg" : "-540deg");
    confetti.append(ribbon);
  }
  $("writing").append(confetti);
  setTimeout(() => confetti.remove(), 1500);
}
function showImagePreview(img) {
  const preview = $("image-dialog-preview");
  const label = img.alt || img.src;
  $("image-dialog-title").textContent = label;
  $("image-dialog-error").hidden = true;
  preview.hidden = false;
  preview.alt = label;
  preview.src = assets.get(img.src) || img.src;
}
function imageState() {
  $("image-list").replaceChildren();
  const images = article?.images.slice() || [];
  if (article?.cover) images.unshift({ src: article.cover, alt: "封面图" });
  const ready = (img) =>
    assets.has(img.src) || /^(https?:|data:)/i.test(img.src);
  const previewable = images.filter(ready);
  for (const img of images) {
    const row = document.createElement("div");
    row.className = "image-item";
    const text = document.createElement("p");
    const label = img.alt || img.src;
    text.textContent = `${ready(img) ? "✓" : "○"} ${label}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button quiet";
    button.textContent = "预览";
    button.setAttribute("aria-label", `预览 ${label}`);
    button.disabled = !ready(img);
    button.onclick = () => {
      const dialog = $("image-dialog");
      let index = previewable.indexOf(img);
      showImagePreview(img);
      dialog.onkeydown = (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const next = index + (event.key === "ArrowLeft" ? -1 : 1);
        if (!previewable[next]) return;
        index = next;
        showImagePreview(previewable[index]);
      };
      dialog.showModal();
    };
    row.append(text, button);
    $("image-list").append(row);
  }
  $("image-summary").textContent =
    `${images.length} 张图片 · ${previewable.length} 张就绪`;
}
function render() {
  try {
    article = parseArticle(source.value, {
      document,
      title: $("article-title").value,
      filename,
    });
    if (!$("article-title").value && source.value.trim())
      $("article-title").value = article.title;
    $("welcome").hidden = !!source.value;
    $("document").hidden = !source.value;
    $("filename").textContent = filename;
    $("stats").textContent =
      `${article.stats.characters} 字符 · ${article.images.length} 图 · ${article.stats.tables} 表格`;
    $("asset-count").textContent =
      article.images.length + Number(!!article.cover);
    $("article-description").hidden = !article.description;
    $("article-description").textContent = article.description;
    $("article-cover").hidden = !article.cover;
    $("article-cover").textContent = article.cover
      ? `封面图 · ${article.cover}`
      : "";
    const template = document.createElement("template");
    template.innerHTML = article.html;
    template.content.querySelectorAll("img").forEach((img) => {
      const src = img.getAttribute("src");
      if (assets.has(src)) img.src = assets.get(src);
      else if (/^https?:\/\//i.test(src)) {
        img.referrerPolicy = "no-referrer";
      } else if (!src.startsWith("data:")) {
        const placeholder = document.createElement("p");
        placeholder.className = "image-placeholder";
        placeholder.textContent = `▧ ${img.alt || "图片"} · 请在「图片」中加载`;
        img.replaceWith(placeholder);
      }
    });
    $("preview").replaceChildren(template.content);
    $("checks").hidden = !article.warnings.length;
    $("checks-summary").textContent = `${article.warnings.length} 项格式提示`;
    $("check-list").replaceChildren(
      ...article.warnings.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    imageState();
    $("write").disabled = !source.value || busy;
    $("save-draft").disabled = !source.value || busy;
  } catch (error) {
    article = null;
    message(error.message, true);
    $("write").disabled = true;
  }
}
function load(data) {
  clearTimeout(timer);
  filename = data.filename || "未命名.md";
  source.value = data.source || "";
  $("article-title").value = data.title || "";
  assets.clear();
  files = [];
  render();
  history = new EditHistory(editValue(), data.history);
  save();
  tab("writing");
}
async function importFile(file) {
  if (!file) return;
  if (!/\.(md|markdown)$/i.test(file.name))
    return message("请选择 .md 或 .markdown 文件", true);
  if (file.size > MAX_SOURCE_BYTES)
    return message("Markdown 文件不能超过 2 MB", true);
  await importMarkdown(await file.text(), file.name);
}
async function importMarkdown(text, name) {
  if (busy) return;
  parseArticle(text, { document, filename: name });
  if (source.value.trim()) await addDraft();
  load({ source: text, filename: name });
  message("已导入，检查预览后即可写入掘金");
}
async function importClipboard() {
  let text;
  try {
    text = await navigator.clipboard.readText();
  } catch {
    throw new Error("无法读取剪贴板，请复制 Markdown 后重试，或用粘贴快捷键。");
  }
  if (!text.trim()) throw new Error("剪贴板中没有 Markdown 文本。");
  await importMarkdown(text, "剪贴板.md");
}
function renderDrafts() {
  $("draft-count").textContent = drafts.length;
  $("draft-actions").hidden = !drafts.length;
  $("draft-list").replaceChildren();
  if (!drafts.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "还没有保存的版本。";
    $("draft-list").append(p);
  }
  for (const draft of drafts) {
    const row = document.createElement("div");
    row.className = "draft-item";
    const open = document.createElement("button");
    open.className = "text-button";
    open.textContent = `${draft.title || draft.filename} · ${new Date(draft.updatedAt).toLocaleString("zh-CN")}`;
    open.onclick = () => load(draft);
    const remove = document.createElement("button");
    remove.className = "draft-delete";
    remove.textContent = "删除";
    remove.setAttribute("aria-label", "删除草稿");
    remove.onclick = async () => {
      drafts = drafts.filter((d) => d.id !== draft.id);
      await storage.set({ drafts });
      renderDrafts();
    };
    row.append(open, remove);
    $("draft-list").append(row);
  }
}
$("clear-drafts").onclick = async () => {
  if (
    !confirm(
      `确定清空全部 ${drafts.length} 份本地草稿吗？删除后无法恢复。当前编辑内容和掘金云端草稿会保留。`,
    )
  )
    return;
  try {
    await storage.set({ drafts: [] });
    drafts = [];
    renderDrafts();
    message("已清空本地草稿箱");
  } catch {
    message("清空本地草稿箱失败，请重试", true);
  }
};
async function addDraft() {
  drafts = [{ ...snapshot(), id: crypto.randomUUID() }, ...drafts].slice(0, 20);
  await storage.set({ drafts });
  renderDrafts();
}
const readData = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("无法读取图片"));
    reader.readAsDataURL(blob);
  });
async function svgToPng(file) {
  const url = URL.createObjectURL(file.slice(0, file.size, "image/svg+xml"));
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("无法读取 SVG 图片");
    }
    const canvas = document.createElement("canvas");
    const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
    const targetSide = Math.min(8192, Math.max(2560, longestSide * 2));
    const scale = targetSide / longestSide;
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (png?.type !== "image/png") throw new Error("无法将 SVG 转换为 PNG");
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function prepareFile(file, path) {
  const isSvg = file.type === "image/svg+xml" || isSvgPath(path);
  if (file.size > MAX_IMAGE_BYTES) throw new Error("图片不能超过 15 MB");
  if (isSvg) file = await svgToPng(file);
  if (
    !/^image\/(png|jpeg|webp|gif)$/.test(file.type) ||
    file.size > MAX_IMAGE_BYTES
  )
    throw new Error("图片仅支持 PNG/JPEG/WebP/GIF/SVG，且不能超过 15 MB");
  return readData(file);
}
$("demo-banner").hidden = extension;
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
$("import").onclick = $("welcome-import").onclick = () =>
  $("file-input").click();
$("import-clipboard").onclick = () =>
  importClipboard().catch((e) => message(e.message, true));
$("file-input").onchange = (e) =>
  importFile(e.target.files[0]).catch((e) => message(e.message, true));
$("sample").onclick = () =>
  load({
    filename: "欢迎使用.md",
    source:
      "# 把写作的时间，还给写作\n\n从 Markdown 到掘金长文，只需要一份文档。\n\n## 专注内容\n\n保留 **重要观点**、*语气*和[参考链接](https://example.com)。\n\n- 导入 Markdown\n- 检查文章预览\n- 写入空白草稿\n\n> 好的工具，让表达更轻松。",
  });
source.oninput = () => {
  render();
  history.record(editValue());
  $("save-state").textContent = "正在保存…";
  clearTimeout(timer);
  timer = setTimeout(save, 400);
};
$("article-title").oninput = source.oninput;
document.addEventListener("paste", (e) => {
  if (
    busy ||
    $("writing").hidden ||
    $("welcome").hidden ||
    $("help-dialog").open ||
    e.target.closest?.("input, textarea, [contenteditable]")
  )
    return;
  const text = e.clipboardData.getData("text/plain");
  if (!text.trim()) return;
  e.preventDefault();
  importMarkdown(text, "剪贴板.md").catch((error) =>
    message(error.message, true),
  );
});
for (const event of ["dragenter", "dragover"])
  $("drop-zone").addEventListener(event, (e) => {
    e.preventDefault();
    if (!busy) $("drop-overlay").hidden = false;
  });
$("drop-zone").addEventListener("dragleave", (e) => {
  if (!$("drop-zone").contains(e.relatedTarget))
    $("drop-overlay").hidden = true;
});
$("drop-zone").addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop-overlay").hidden = true;
  if (!busy)
    importFile(e.dataTransfer.files[0]).catch((e) => message(e.message, true));
});
function view(preview) {
  $("preview").hidden = !preview;
  $("source-container").hidden = preview;
  $("source-view").classList.toggle("selected", !preview);
  $("preview-view").classList.toggle("selected", preview);
  $("source-view").setAttribute("aria-pressed", String(!preview));
  $("preview-view").setAttribute("aria-pressed", String(preview));
}
$("source-view").onclick = () => view(false);
$("preview-view").onclick = () => view(true);
function format(kind) {
  if (busy) return;
  view(false);
  const [before, after] = {
    bold: ["**", "**"],
    italic: ["*", "*"],
    heading: ["\n## ", "\n"],
    subheading: ["\n### ", "\n"],
    quote: ["\n> ", "\n"],
    list: ["\n- ", "\n"],
    "ordered-list": ["\n", "\n"],
    link: ["[", "](https://example.com)"],
    image: ["![", "](imgs/image.png)"],
    code: ["\n```\n", "\n```\n"],
  }[kind];
  const start = source.selectionStart,
    end = source.selectionEnd;
  const selected = source.value.slice(start, end) || "内容";
  const content =
    kind === "ordered-list"
      ? selected
          .split("\n")
          .map((line, i) => `${i + 1}. ${line}`)
          .join("\n")
      : selected;
  source.setRangeText(before + content + after, start, end, "select");
  source.focus();
  source.oninput();
}
document
  .querySelectorAll("[data-format]")
  .forEach((b) => (b.onclick = () => format(b.dataset.format)));
source.onkeydown = (e) => {
  if ((e.metaKey || e.ctrlKey) && ["b", "i"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    format(e.key.toLowerCase() === "b" ? "bold" : "italic");
  }
};
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.isComposing) return;
  const key = e.key.toLowerCase();
  if (key === "s") {
    e.preventDefault();
    clearTimeout(timer);
    save();
    return;
  }
  if (
    busy ||
    (![source, $("article-title")].includes(e.target) &&
      !(e.target === document.body && !$("writing").hidden))
  )
    return;
  if (key !== "z" && !(key === "y" && e.ctrlKey)) return;
  e.preventDefault();
  const value = history.move(e.shiftKey || key === "y" ? 1 : -1);
  if (!value) return;
  source.value = value.source;
  $("article-title").value = value.title;
  render();
  source.setSelectionRange(value.start ?? 0, value.end ?? 0);
  clearTimeout(timer);
  save();
});
$("save-draft").onclick = () =>
  addDraft().then(
    () => {
      clearTimeout(timer);
      load({});
      message("已存入草稿，编辑区已清空");
    },
    (e) => message(e.message, true),
  );
$("choose-folder").onclick = () => $("folder-input").click();
$("folder-input").onchange = async (e) => {
  const selectedFiles = [...e.target.files];
  assets.clear();
  files = selectedFiles;
  try {
    const paths = new Set(article?.images.map((image) => image.src));
    if (article?.cover) paths.add(article.cover);
    for (const src of paths) {
      if (/^(https?:|data:)/i.test(src)) continue;
      const file = resolveLocalImage(src, selectedFiles);
      if (!file) continue;
      const dataURL = await prepareFile(file, file.name);
      if (files !== selectedFiles) return;
      assets.set(src, dataURL);
    }
    $("folder-state").textContent =
      `已选择 ${files.length} 个文件；仅载入文章引用的图片`;
    render();
  } catch (e) {
    if (files === selectedFiles) message(e.message, true);
  }
};
$("check-editor").onclick = () => {
  if (!extension) return message("请先加载 Chrome 扩展", true);
  chrome.tabs.create({ url: "https://juejin.cn/editor/drafts/new?v=2" });
};
$("write").onclick = async () => {
  if (busy || !article) return;
  busy = true;
  try {
    if (!extension) throw new Error("请先加载 Chrome 扩展");
    const currentArticle = article;
    const draftAssets = new Map(assets);
    document
      .querySelectorAll("button,input,textarea")
      .forEach((el) => (el.disabled = true));
    const [active] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (active?.url?.startsWith("https://juejin.cn/login"))
      throw new Error("请先登录掘金，再打开空白草稿");
    if (!active?.url?.startsWith("https://juejin.cn/editor/drafts/"))
      throw new Error("请点击「新建草稿」，等待掘金编辑器加载后再写入");
    message("正在导入并核对云端草稿，请保持编辑器打开…");
    const { cover } = currentArticle;
    const remoteSvgs = new Set(
      [...currentArticle.images.map((image) => image.src), cover].filter(
        (src) => isRemoteImage(src) && isSvgPath(src),
      ),
    );
    for (const src of remoteSvgs) {
      const response = await fetch(src, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      if (!response?.ok)
        throw new Error(
          `无法读取网络 SVG：${src}。请下载到文章目录后使用相对路径。`,
        );
      draftAssets.set(src, await prepareFile(await response.blob(), src));
    }
    if (
      cover &&
      !draftAssets.has(cover) &&
      !isRemoteImage(cover) &&
      !cover.startsWith("data:")
    ) {
      const file = resolveLocalImage(cover, files);
      if (file) draftAssets.set(cover, await prepareFile(file, cover));
    }
    const payload = prepareDraft(currentArticle, draftAssets);
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: active.id },
      world: "MAIN",
      func: injectDraft,
      args: [payload],
    });
    if (!frame?.result) throw new Error("未收到结果，请先检查掘金草稿箱");
    if (frame.result.error) throw new Error(frame.result.error);
    const verified = ["标题", "正文"];
    if (currentArticle.description) verified.push("摘要");
    if (cover) verified.push("封面");
    message(`已保存至掘金草稿箱，${verified.join("、")}校验通过`);
    celebrateDraftSaved();
  } catch (e) {
    message(e.message, true);
  } finally {
    busy = false;
    document
      .querySelectorAll("button,input,textarea")
      .forEach((el) => (el.disabled = false));
    render();
  }
};
$("image-dialog-preview").onerror = () => {
  $("image-dialog-preview").hidden = true;
  $("image-dialog-error").hidden = false;
};
$("image-dialog").onclose = () => {
  $("image-dialog").onkeydown = null;
  $("image-dialog-preview").removeAttribute("src");
};
$("help").onclick = () => $("help-dialog").showModal();
document.querySelectorAll("[data-icon]").forEach((el) => {
  el.textContent =
    {
      help: "?",
      file: "▤",
      quote: "❞",
      list: "☷",
      code: "‹›",
      eye: "◉",
      lock: "◇",
      folder: "▱",
    }[el.dataset.icon] || "";
  if (el.dataset.icon === "upload")
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V4a2 2 0 0 1 2-2h7l6 6v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-1M14 2v7h7M2 14h12m-4-4 4 4-4 4"/></svg>';
  if (el.dataset.icon === "send")
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>';
  if (el.dataset.icon === "ordered-list")
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h11M10 12h11M10 18h11M3 3h1v5M3 8h3M3 12c0-2 3-2 3 0 0 1-3 3-3 4h3M3 19h2a1 1 0 0 1 0 2H3"/></svg>';
  if (el.dataset.icon === "link")
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  if (el.dataset.icon === "image")
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';
  el.setAttribute("aria-hidden", "true");
});
try {
  const result = await storage.get("current");
  const saved = await storage.get("drafts");
  drafts = saved.drafts || [];
  if (result.current) load(result.current);
  else render();
  renderDrafts();
} catch (e) {
  render();
  message(`无法恢复本地草稿：${e.message}`, true);
}
