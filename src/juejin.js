import { isRemoteImage, isSvgPath } from "./article.js";

export function prepareDraft(
  { title, description, cover, startsWithImage, body, images, references },
  assets,
) {
  if (!title.trim() || !body.trim()) throw new Error("请填写标题和正文");
  const uploads = [];
  const coverUrl =
    cover && isRemoteImage(cover) && !isSvgPath(cover) ? cover : "";
  const sources = new Set(
    images
      .map((i) => i.src)
      .filter((src) => !isRemoteImage(src) || isSvgPath(src)),
  );
  if (cover && !coverUrl) sources.add(cover);
  for (const src of sources) {
    const isCover = src === cover && !coverUrl;
    const data = assets.get(src) || (src.startsWith("data:") && src);
    if (!data) throw new Error("请在「图片」中选择文章所在文件夹，缺少 " + src);
    const refs = references.filter((r) => r.src === src);
    if (refs.length !== images.filter((i) => i.src === src).length)
      throw new Error("需要上传的图片请使用 Markdown 行内图片语法");
    const replacements = [];
    for (const raw of new Set(refs.map((r) => r.raw))) {
      const pos = raw.lastIndexOf("](");
      if (
        pos < 0 ||
        body.split(raw).length - 1 !== refs.filter((r) => r.raw === raw).length
      )
        throw new Error("图片引用有歧义，请使用独立的行内图片语法");
      replacements.push({ raw, prefix: raw.slice(0, pos + 2) });
    }
    uploads.push({ data, replacements, isCover });
  }
  return { title, description, coverUrl, startsWithImage, body, uploads };
}

// 在掘金页面上下文执行，不能引用模块变量。
export async function injectDraft({
  title,
  description,
  coverUrl,
  startsWithImage,
  body,
  uploads,
}) {
  try {
    const path = location.pathname;
    if (
      location.origin !== "https://juejin.cn" ||
      !/^\/editor\/drafts\/(new|\d+)$/.test(path)
    )
      throw new Error("请打开掘金空白草稿");
    const input = document.querySelector(
      "textarea.title-input,input.title-input,.title-input textarea,.title-input input",
    );
    const root = document.querySelector(".bytemd-editor .CodeMirror");
    const cm = root?.CodeMirror;
    if (!input || !cm)
      throw new Error("请登录掘金，等待 Markdown 编辑器加载完成");
    if (input.maxLength > 0 && title.length > input.maxLength)
      throw new Error("标题超过编辑器长度限制，请缩短");
    function checkBlank() {
      if (
        location.pathname !== path ||
        !root.isConnected ||
        !input.isConnected ||
        input.value ||
        cm.getValue()
      )
        throw new Error("草稿已有内容或页面已变化，请新建空白草稿");
    }
    checkBlank();
    const hasMetadata =
      description || coverUrl || uploads.some((upload) => upload.isCover);
    const editor = root.closest(".markdown-editor")?.__vue__;
    if (
      hasMetadata &&
      (!editor?.post || typeof editor.requestUpdate !== "function")
    )
      throw new Error("未找到掘金摘要和封面的保存入口");
    for (const { data, replacements, isCover } of uploads) {
      let node = root;
      while (node && !node.__vue__?.uploadImages) node = node.parentElement;
      if (!node)
        throw new Error("未找到掘金图片上传入口，请先在掘金上传并替换本地链接");
      const blob = await (await fetch(data)).blob();
      const file = new File([blob], "image." + blob.type.split("/")[1], {
        type: blob.type,
      });
      const [image] = await node.__vue__.uploadImages([file]);
      if (!image?.url?.startsWith("https://"))
        throw new Error("掘金图片上传失败");
      if (isCover) coverUrl = image.url;
      for (const { raw, prefix } of replacements)
        body = body.replaceAll(
          raw,
          () => prefix + image.url.replaceAll(")", "%29") + ")",
        );
    }
    if (coverUrl && !startsWithImage) {
      const imageUrl = new URL(coverUrl).href
        .replaceAll("(", "%28")
        .replaceAll(")", "%29");
      body = `![文章封面](${imageUrl})\n\n${body}`;
    }
    // 掘金新建草稿时从 screenshot 取封面，更新草稿时从 cover_image 取。
    function setMetadata() {
      if (description) editor.$set(editor.post, "brief_content", description);
      if (coverUrl) {
        editor.$set(editor.post, "cover_image", coverUrl);
        if (!editor.post.id) editor.$set(editor.post, "screenshot", coverUrl);
      }
    }
    // 掘金保存时可能把 Markdown 中的图床 URL 写成图片资源路径。
    const serializedBody = body.replace(
      /(!\[[^\]\n]*\]\()(https?:\/\/[^)\s]+\/tos-cn-i-73owjymdk6\/[^)\s]+)(\))/g,
      (_, prefix, url, suffix) =>
        prefix + new URL(url).pathname.split("~")[0].slice(1) + suffix,
    );
    checkBlank();
    if (hasMetadata) setMetadata();
    input.value = title;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    cm.setValue(body);
    if (cm.getValue() !== body || input.value !== title)
      throw new Error("编辑器内容未完整写入，请检查草稿");
    let requestedMetadata = false;
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const id = location.pathname.match(/^\/editor\/drafts\/(\d+)$/)?.[1];
      if (!id) continue;
      if (!path.endsWith("/new") && path !== location.pathname) break;
      const savedPath = location.pathname;
      try {
        const response = await fetch(
          "https://api.juejin.cn/content_api/v1/article_draft/detail",
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ draft_id: id }),
            signal: AbortSignal.timeout(3000),
          },
        );
        const { data, err_no } = await response.json();
        const draft = data?.article_draft ?? data;
        if (
          err_no === 0 &&
          draft?.title === title &&
          (draft.mark_content === body || draft.mark_content === serializedBody)
        ) {
          if (
            (!description || draft.brief_content === description) &&
            (!coverUrl || draft.cover_image === coverUrl)
          )
            return { id };
          if (!requestedMetadata) {
            if (
              location.pathname !== savedPath ||
              !root.isConnected ||
              input.value !== title ||
              cm.getValue() !== body ||
              String(editor.post.id) !== id
            )
              break;
            setMetadata();
            editor.requestUpdate();
            requestedMetadata = true;
          }
        }
        if (err_no !== 0) break;
      } catch {
        break;
      }
    }
    throw new Error(
      "已写入编辑器，未能确认全部内容已保存。请检查掘金草稿箱，避免重复导入",
    );
  } catch (e) {
    return { error: e.message };
  }
}
