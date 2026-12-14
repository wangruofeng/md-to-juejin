import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { parseArticle } from "../src/article.js";
import { prepareDraft } from "../src/juejin.js";
const { document } = new JSDOM().window;
test("去掉元数据和重复标题，保留原文和引用定义", () => {
  const body =
    "## 章节\n\n[文档][a]\n\n~~~js\n  1\n~~~\n\n[a]: https://example.com";
  const a = parseArticle("---\ntitle: 测试\n---\n# 测试\n\n" + body, {
    document,
  });
  assert.equal(a.title, "测试");
  assert.equal(a.body, body);
});
test("本地图片去重，外链保留", () => {
  const a = parseArticle(
    "# 图\n\n![a](img.png) ![b](img.png) ![c](https://example.com/a.jpg)",
    { document },
  );
  assert.throws(() => prepareDraft(a, new Map()), /缺少/);
  assert.equal(
    prepareDraft(a, new Map([["img.png", "data:image/png;base64,AA=="]]))
      .uploads.length,
    1,
  );
});
test("从 Front Matter 读取摘要及独立封面，正文保留原样", () => {
  const cover = "./imgs/codex-context-compaction-cover.svg";
  const article = parseArticle(
    `---
title: "使用 Codex，什么时候压缩上下文最合适？"
description: "从一次 Flutter 构建排错说起。"
cover: "${cover}"
tags: ["OpenAI", "CLI"]
ai_summary:
  - "预先写好下一条指令。"
---
正文`,
    { document },
  );
  assert.equal(article.title, "使用 Codex，什么时候压缩上下文最合适？");
  assert.equal(article.description, "从一次 Flutter 构建排错说起。");
  assert.equal(article.cover, cover);
  assert.throws(() => prepareDraft(article, new Map()), /缺少.*\.svg/);
  const data = "data:image/png;base64,AA==";
  const draft = prepareDraft(article, new Map([[cover, data]]));
  assert.equal(draft.body, "正文");
  assert.deepEqual(draft.uploads, [{ data, replacements: [], isCover: true }]);
});
test("网络 SVG 正文图片和封面共用转换后的 PNG", () => {
  const cover = "https://example.org/cover.svg?size=large";
  const raw = `![封面](${cover})`;
  const article = parseArticle(
    `---\ntitle: 测试\ncover: "${cover}"\n---\n${raw}`,
    { document },
  );
  const data = "data:image/png;base64,AA==";
  const draft = prepareDraft(article, new Map([[cover, data]]));
  assert.equal(draft.coverUrl, "");
  assert.deepEqual(draft.uploads, [
    { data, replacements: [{ raw, prefix: "![封面](" }], isCover: true },
  ]);
});

test("按首个实际正文元素判断是否已有开头图片", () => {
  const image = "![图](https://example.org/first.png)";
  const frontmatter =
    "---\ntitle: 测试\ncover: https://example.org/cover.png\n---\n";
  for (const [body, expected] of [
    [`# 测试\n\n<!-- 注释 -->\n\n${image}`, true],
    [`[${image}](https://example.org)`, true],
    [`<img src="https://example.org/first.png" alt="图">\n\n内容`, true],
    [`正文 ${image}`, false],
    [`## 章节\n\n${image}`, false],
  ]) {
    const article = parseArticle(frontmatter + body, { document });
    assert.equal(prepareDraft(article, new Map()).startsWithImage, expected);
  }
});
