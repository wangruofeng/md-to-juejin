import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = process.cwd() + "/dist";
const context = await chromium.launchPersistentContext("", {
  channel: "chromium",
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
});
const fixture = await mkdtemp(join(tmpdir(), "md-to-juejin-"));
try {
  const worker =
    context.serviceWorkers()[0] ||
    (await context.waitForEvent("serviceworker"));
  const panel = await context.newPage();
  panel.on("pageerror", console.error);
  await panel.goto(new URL("sidepanel.html", worker.url()).href);
  assert.equal(await panel.locator('[data-icon="upload"] svg').count(), 3);
  for (const name of ["assets", "drafts", "writing"]) {
    const tab = panel.locator(`[data-tab="${name}"]`);
    await tab.click();
    assert.equal(await tab.getAttribute("aria-current"), "page");
    assert.equal(await panel.locator(".tab.active").count(), 1);
    assert.equal(await panel.locator(`#${name}`).isVisible(), true);
  }
  await panel.emulateMedia({ colorScheme: "light" });
  assert.equal(
    await panel
      .locator(".tab.active")
      .evaluate((tab) => getComputedStyle(tab, "::after").backgroundColor),
    "rgb(24, 26, 27)",
  );
  await panel.emulateMedia({ colorScheme: "dark" });
  assert.equal(
    await panel
      .locator(".tab.active")
      .evaluate((tab) => getComputedStyle(tab, "::after").backgroundColor),
    "rgb(238, 240, 233)",
  );
  const clipboardMarkdown =
    '---\ntitle: "剪贴板文章"\ndescription: "剪贴板摘要"\ncover: "./imgs/cover.svg"\n---\n剪贴板正文';
  await panel.evaluate((markdown) => {
    Object.defineProperty(navigator.clipboard, "readText", {
      value: async () => markdown,
    });
  }, clipboardMarkdown);
  await panel.locator("#import-clipboard").click();
  await panel.waitForFunction(
    () => document.querySelector("#filename").textContent === "剪贴板.md",
  );
  assert.equal(
    await panel.locator("#article-title").inputValue(),
    "剪贴板文章",
  );
  assert.equal(
    await panel.locator("#article-description").textContent(),
    "剪贴板摘要",
  );
  assert.match(
    await panel.locator("#article-cover").textContent(),
    /cover\.svg/,
  );
  assert.equal(
    await panel.locator("#markdown").inputValue(),
    clipboardMarkdown,
  );
  const originalBody = "![图](./imgs/cover.svg)\n\n## 章节";
  await mkdir(join(fixture, "imgs"));
  await writeFile(
    join(fixture, "sample.md"),
    '---\ntitle: "测试"\ndescription: "从 Front Matter 读取摘要。"\ncover: "./imgs/cover.svg"\n---\n' +
      originalBody,
  );
  await writeFile(
    join(fixture, "imgs", "cover.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="blue"/></svg>',
  );
  await panel.locator("#file-input").setInputFiles(join(fixture, "sample.md"));
  await panel.waitForFunction(
    () => document.querySelector("#article-title").value === "测试",
  );
  assert.equal(
    await panel.locator("#article-description").textContent(),
    "从 Front Matter 读取摘要。",
  );
  assert.equal(await panel.locator("#draft-count").textContent(), "1");
  await panel.locator('[data-tab="drafts"]').click();
  const clear = panel.locator("#clear-drafts");
  panel.once("dialog", (dialog) => dialog.dismiss());
  await clear.click();
  assert.equal(await panel.locator(".draft-item").count(), 1);
  panel.once("dialog", (dialog) => dialog.accept());
  await clear.click();
  await clear.waitFor({ state: "hidden" });
  assert.equal(await panel.locator("#draft-count").textContent(), "0");
  assert.deepEqual(
    await panel.evaluate(
      async () => (await chrome.storage.local.get("drafts")).drafts,
    ),
    [],
  );
  await panel.locator('[data-tab="writing"]').click();
  assert.equal(await panel.locator("#article-title").inputValue(), "测试");
  await panel.locator('[data-tab="assets"]').click();
  const coverPreview = panel.getByRole("button", { name: "预览 封面图" });
  assert.equal(await coverPreview.isDisabled(), true);
  await panel.locator("#folder-input").setInputFiles(fixture);
  await panel.waitForFunction(() =>
    document.querySelector("#image-summary").textContent.includes("2 张就绪"),
  );
  const imageDialog = panel.locator("#image-dialog");
  await coverPreview.click();
  await panel.waitForFunction(
    () => document.querySelector("#image-dialog-preview").naturalWidth > 0,
  );
  assert.equal(
    await imageDialog.getByRole("heading", { name: "封面图" }).isVisible(),
    true,
  );
  assert.match(
    await imageDialog.getByRole("img").getAttribute("src"),
    /^data:image\/png;base64,/,
  );
  for (const [key, label] of [
    ["ArrowLeft", "封面图"],
    ["ArrowRight", "图"],
    ["ArrowRight", "图"],
    ["ArrowLeft", "封面图"],
  ]) {
    await panel.keyboard.press(key);
    assert.equal(
      await imageDialog
        .getByRole("heading", { name: label, exact: true })
        .isVisible(),
      true,
    );
  }
  await panel.keyboard.press("Escape");
  await imageDialog.waitFor({ state: "hidden" });
  await panel.getByRole("button", { name: "预览 图", exact: true }).click();
  assert.equal(
    await imageDialog
      .getByRole("heading", { name: "图", exact: true })
      .isVisible(),
    true,
  );
  await imageDialog.getByRole("button", { name: "关闭图片预览" }).click();
  await imageDialog.waitFor({ state: "hidden" });
  await panel.locator('[data-tab="writing"]').click();
  await context.route("https://juejin.cn/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<textarea class="title-input"></textarea><div class="markdown-editor"><div class="bytemd-editor"><div class="CodeMirror"></div></div></div>',
    }),
  );
  const opened = context.waitForEvent("page");
  await panel.evaluate(() => document.querySelector("#check-editor").click());
  const page = await opened;
  await page.goto("https://juejin.cn/editor/drafts/new?v=2");
  await page.waitForSelector(".title-input");
  await page.evaluate(() => {
    const el = document.querySelector(".CodeMirror");
    let body = "";
    let savedMetadata = {};
    let uploads = 0;
    const post = {};
    const imagePath = "tos-cn-i-73owjymdk6/test-cover";
    const coverUrl = `https://p9-juejin.byteimg.com/${imagePath}~tplv-test.png`;
    el.closest(".markdown-editor").__vue__ = {
      post,
      $set: (target, key, value) => {
        target[key] = value;
      },
      requestUpdate: () => {
        savedMetadata = { ...post };
      },
    };
    el.CodeMirror = {
      getValue: () => body,
      setValue: (v) => {
        if (post.brief_content !== "从 Front Matter 读取摘要。")
          throw new Error("首次保存必须带上 Front Matter 摘要");
        if (post.screenshot !== coverUrl || post.cover_image !== coverUrl)
          throw new Error("首次保存必须带上上传后的封面");
        body = v;
        // 模拟首次保存只落库摘要，后续更新才保留配置中的封面。
        savedMetadata = { brief_content: post.brief_content };
        post.id = "123";
        history.replaceState(null, "", "/editor/drafts/123");
      },
    };
    el.parentElement.__vue__ = {
      uploadImages: async ([file]) => {
        if (
          ++uploads !== 1 ||
          file.type !== "image/png" ||
          !file.name.endsWith(".png")
        )
          throw new Error("预期只上传一张转换后的 PNG");
        const bytes = await file.arrayBuffer();
        const header = new Uint8Array(bytes, 0, 8);
        if (header.join(",") !== "137,80,78,71,13,10,26,10")
          throw new Error("上传内容不是 PNG");
        const png = new DataView(bytes);
        if (png.getUint32(16) !== 2560 || png.getUint32(20) !== 1920)
          throw new Error("PNG 应保持 SVG 宽高比并以高分辨率渲染");
        return [{ url: coverUrl }];
      },
    };
    const original = window.fetch;
    window.fetch = (url, options) =>
      url.startsWith("data:")
        ? original(url)
        : Promise.resolve(
            Response.json({
              err_no: 0,
              data: {
                article_draft: {
                  title: "测试",
                  mark_content: body.replaceAll(coverUrl, imagePath),
                  ...savedMetadata,
                },
              },
            }),
          );
  });
  async function write() {
    await page.bringToFront();
    await panel.evaluate(() => document.querySelector("#write").click());
    await panel.waitForFunction(
      () => !document.querySelector("#write").disabled,
      null,
      { timeout: 20000 },
    );
    return panel.locator("#status-message").textContent();
  }
  await panel.emulateMedia({ reducedMotion: "no-preference" });
  await panel.locator('[data-tab="assets"]').click();
  assert.match(await write(), /标题、正文、摘要、封面校验通过/);
  const confetti = panel.locator("#writing .save-confetti");
  assert.equal(await panel.locator("#writing").isVisible(), true);
  assert.equal(await confetti.locator("span").count(), 24);
  await confetti.waitFor({ state: "detached" });
  assert.equal(
    await page.evaluate(() =>
      document.querySelector(".CodeMirror").CodeMirror.getValue(),
    ),
    "![图](https://p9-juejin.byteimg.com/tos-cn-i-73owjymdk6/test-cover~tplv-test.png)\n\n## 章节",
  );
  assert.match(await write(), /已有内容/);
  assert.equal(await confetti.count(), 0);
  console.log("剪贴板导入、文件导入、图片替换、模拟回读、防覆盖通过");
} finally {
  await context.close();
  await rm(fixture, { recursive: true, force: true });
}
