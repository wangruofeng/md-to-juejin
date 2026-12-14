<p align="center">
  <img src="public/icons/128.png" width="72" height="72" alt="MD to 掘金图标">
</p>

<h1 align="center">MD to 掘金</h1>

<p align="center">在 Chrome 侧栏预览 Markdown，连同标题、摘要、封面和图片一起写入掘金草稿箱。</p>

<p align="center">
  <img alt="Chrome 116+" src="https://img.shields.io/badge/Chrome-116%2B-4285F4?style=flat-square">
  <a href="LICENSE"><img alt="MIT 许可证" src="https://img.shields.io/badge/License-MIT-2EA44F?style=flat-square"></a>
</p>

<p align="center">
  <strong><a href="https://github.com/wangruofeng/md-to-juejin/releases/latest/download/md-to-juejin.zip">下载最新版 ZIP</a></strong> · <a href="#安装">安装</a> · <a href="#预览">预览</a> · <a href="#使用">使用</a> · <a href="#开发">开发</a>
</p>

## 安装

1. 使用 Chrome 116+，[下载最新版扩展 ZIP](https://github.com/wangruofeng/md-to-juejin/releases/latest/download/md-to-juejin.zip)并解压。
2. 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」。
3. 选择解压后包含 `manifest.json` 的文件夹，再点击工具栏里的扩展图标打开侧栏。

也可以使用 Node.js 24 LTS 从源码构建。在项目目录运行 `npm ci` 和 `npm run build`，再加载生成的 `dist` 目录。

## 预览

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/writing.png" alt="写作标签页中导入后的 Markdown 文章预览" width="100%"><br>
      <strong>文章预览</strong><br>
      切换源码与预览，检查正文、摘要和封面。
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/image-preview.png" alt="图片标签页弹出的封面大图预览" width="100%"><br>
      <strong>图片预览</strong><br>
      单独查看封面或正文图片，按方向键切换。
    </td>
  </tr>
</table>

## 使用

1. **导入文章。** 选择或拖入 `.md`、`.markdown` 文件，也可以点击「粘贴 MD」从剪贴板导入整篇文章。扩展读取 Front Matter 的 `title`、`description` 和 `cover`。缺少标题时会尝试使用正文开头的一级标题或文件名。
2. **检查图片。** 在「图片」标签页选择文章所在文件夹，匹配封面和正文中的本地相对路径。SVG 会转成高分辨率 PNG，网络 SVG 需要原站允许跨域读取。单张图片上限 15 MB。
3. **写入草稿。** 点击「新建草稿」，登录掘金并等待空白编辑器加载，再点击「写入掘金」。扩展会上传本地图片、填写草稿并尝试回读核对。正文开头已有图片时，封面只写入封面字段。草稿发布由你在掘金手动完成。

Markdown 导入上限 2 MB。「存本地」最多保留 20 份侧栏草稿，重新打开后需重新选择本地图片文件夹。若扩展提示未能确认云端保存，请先查看掘金草稿箱。

## 开发

```bash
npm run dev              # 本地预览侧栏
npm run check            # 单元测试及构建
npx playwright install chromium
npm run test:e2e         # 在独立 Chromium 中测试扩展和模拟编辑器
```

扩展依赖掘金网页版的编辑器和草稿接口，无独立后端。浏览器测试使用模拟编辑器。

发布版本由 [package.json](package.json) 管理，构建号记录在 [build-info.json](build-info.json)。成功构建有变动的源码或资源时，构建号自动递增。项目规则见 [AGENTS.md](AGENTS.md)。

发布时先更新版本并运行 `npm run check`，提交版本文件和构建号，再将与 `package.json` 版本一致的 `vX.Y.Z` tag 推送到 GitHub。工作流通过单元和浏览器测试后，将 `md-to-juejin.zip` 发布到对应的 GitHub Release。

项目界面以 MD to X 为基础，采用 [MIT 许可证](LICENSE)。
