import { marked } from "marked";
import createDOMPurify from "dompurify";
import { parseDocument } from "yaml";

const allowedTags = [
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "b",
  "em",
  "i",
  "s",
  "del",
  "ul",
  "ol",
  "li",
  "blockquote",
  "a",
  "img",
  "pre",
  "code",
  "hr",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
];
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export function isRemoteImage(src) {
  return /^https?:\/\//i.test(src);
}

export function isSvgPath(src) {
  return /\.svg$/i.test(src.split(/[?#]/)[0]);
}

function safeImage(src) {
  return (
    (!!src && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(src)) ||
    /^https?:\/\//i.test(src) ||
    /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i.test(src)
  );
}

export function parseArticle(
  source,
  { document = globalThis.document, title = "", filename = "" } = {},
) {
  if (new TextEncoder().encode(source).length > MAX_SOURCE_BYTES)
    throw new Error("Markdown 超过 2 MB，请拆分后导入。");
  let body = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  let metaTitle = "",
    description = "",
    cover = "";
  const frontmatter = body.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (frontmatter) {
    const meta = parseDocument(frontmatter[1]);
    if (meta.errors.length)
      throw new Error(
        `frontmatter 格式有误：${meta.errors[0].message.split("\n")[0]}`,
      );
    const data = meta.toJS({ maxAliasCount: 20 });
    if (typeof data?.title === "string") metaTitle = data.title.trim();
    if (typeof data?.description === "string")
      description = data.description.trim();
    if (typeof data?.cover === "string") {
      cover = data.cover.trim();
      if (cover && !safeImage(cover)) throw new Error("封面图地址格式有误");
    }
    body = body.slice(frontmatter[0].length);
  }
  const purifier = createDOMPurify(document.defaultView);
  document = document.implementation.createHTMLDocument();
  const plain = (html) => {
    const el = document.createElement("div");
    el.innerHTML = purifier.sanitize(html);
    return el.textContent.trim();
  };
  const tokens = marked.lexer(body, { gfm: true });
  const first = tokens.find((t) => t.type !== "space");
  const heading =
    first?.type === "heading" && first.depth === 1
      ? plain(marked.parseInline(first.text))
      : "";
  if (heading && (!metaTitle || heading === metaTitle)) {
    body = body
      .slice(body.indexOf(first.raw) + first.raw.length)
      .replace(/^\n+/, "");
    tokens.splice(tokens.indexOf(first), 1);
  }
  const articleTitle =
    title.trim() ||
    metaTitle ||
    heading ||
    filename.replace(/\.(?:md|markdown)$/i, "") ||
    "";
  const references = [];
  const renderer = new marked.Renderer();
  const renderImage = renderer.image;
  renderer.image = function (token) {
    references.push({ raw: token.raw, src: token.href });
    return renderImage.call(this, token);
  };
  const html = purifier.sanitize(
    marked.parser(tokens, { gfm: true, renderer }),
    {
      ALLOWED_TAGS: allowedTags,
      ALLOWED_ATTR: ["href", "src", "alt", "title", "start", "align"],
      ALLOW_DATA_ATTR: false,
    },
  );
  const preview = document.createElement("div");
  preview.innerHTML = html;
  for (const img of preview.querySelectorAll("img")) {
    if (!safeImage(img.getAttribute("src"))) img.remove();
  }
  for (const a of preview.querySelectorAll("a")) {
    const href = a.getAttribute("href") || "";
    if (!/^(?:https?:\/\/|mailto:|#)/i.test(href)) a.removeAttribute("href");
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  }
  const firstContent = (element) =>
    [...element.childNodes].find(
      (node) =>
        node.nodeType === 1 || (node.nodeType === 3 && node.textContent.trim()),
    );
  let opening = firstContent(preview);
  if (opening?.nodeName === "P") opening = firstContent(opening);
  if (opening?.nodeName === "A") opening = firstContent(opening);
  const startsWithImage = opening?.nodeName === "IMG";
  const images = [...preview.querySelectorAll("img")].map((img, i) => ({
    id: i,
    src: img.getAttribute("src"),
    alt: img.getAttribute("alt") || `图片 ${i + 1}`,
  }));
  const stats = {
    characters: [...preview.textContent.trim()].length,
    images: images.length,
    tables: preview.querySelectorAll("table").length,
    codeBlocks: preview.querySelectorAll("pre").length,
  };
  const warnings = [];
  return {
    title: articleTitle,
    description,
    cover,
    startsWithImage,
    html: preview.innerHTML,
    text: preview.textContent.trim(),
    images,
    stats,
    warnings,
    body,
    references,
  };
}

export function resolveLocalImage(src, files) {
  let path;
  try {
    path = decodeURIComponent(src.split(/[?#]/)[0]);
  } catch {
    path = src;
  }
  path = path.replaceAll("\\", "/").replace(/^\.\//, "").replace(/^\//, "");
  const exact = files.filter((file) => {
    const relative = file.webkitRelativePath || file.name;
    return relative === path || relative.split("/").slice(1).join("/") === path;
  });
  if (exact.length === 1) return exact[0];
  // A basename fallback is safe only when there is exactly one candidate.
  const name = path.split("/").pop();
  const candidates = files.filter((file) => file.name === name);
  return candidates.length === 1 ? candidates[0] : null;
}
