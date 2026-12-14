import { build } from "esbuild";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const statePath = "build-info.json";
const previous = JSON.parse(await readFile(statePath, "utf8"));
const inputs = ["index.html", "package.json", "package-lock.json"];
for (const dir of ["public", "scripts", "src", "tests"]) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name !== ".DS_Store")
      inputs.push(`${entry.parentPath}/${entry.name}`);
  }
}
const hash = createHash("sha256");
for (const path of inputs.sort()) {
  const content = await readFile(path);
  hash.update(JSON.stringify([path, content.length])).update(content);
}
const fingerprint = hash.digest("hex");
const buildNumber =
  previous.buildNumber + Number(previous.fingerprint !== fingerprint);
if (
  !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
  [...version.split(".").map(Number), buildNumber].some((part) => part > 65535)
)
  throw new Error(
    "Chrome 版本需要三个合法的版本数字和一个构建号，每段最大 65535",
  );
const versionName = `v${version} (${buildNumber})`;
const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"));
const displayName = `${manifest.name} ${versionName}`;
manifest.version = `${version}.${buildNumber}`;
manifest.version_name = versionName;

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
await writeFile("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
await build({
  entryPoints: ["src/sidepanel.js"],
  bundle: true,
  outdir: "dist",
  target: "chrome116",
  format: "esm",
});
await writeFile(
  "dist/sidepanel.html",
  (await readFile("index.html", "utf8"))
    .replace(
      "长文工作台</span>",
      `长文工作台 · <span class="brand-version">${versionName}</span></span>`,
    )
    .replace("/src/sidepanel.js", "./sidepanel.js")
    .replace(
      "</head>",
      '<link rel="stylesheet" href="./sidepanel.css"></head>',
    ),
);
if (previous.fingerprint !== fingerprint)
  await writeFile(
    statePath,
    JSON.stringify({ buildNumber, fingerprint }, null, 2) + "\n",
  );
console.log(`${displayName} 已生成于 dist/`);
