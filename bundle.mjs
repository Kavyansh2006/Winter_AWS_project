import { readFileSync, writeFileSync } from "node:fs";

const html = readFileSync("dist/index.html", "utf8");
const readAsset = (assetPath) => {
  const normalized = assetPath.startsWith("/") ? assetPath.slice(1) : assetPath;
  return readFileSync(`dist/${normalized}`, "utf8");
};

let page = html
  .replace(
    /<script\s+[^>]*src="([^"]+)"[^>]*><\/script>/g,
    (_, assetPath) =>
      `<script type="module">${readAsset(assetPath).replaceAll("</script", "<\\/script")}</script>`,
  )
  .replace(
    /<link\s+[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,
    (_, assetPath) => `<style>${readAsset(assetPath)}</style>`,
  )
  .replace(
    /<link\s+[^>]*href="([^"]+\.css)"[^>]*>/g,
    (_, assetPath) => `<style>${readAsset(assetPath)}</style>`,
  );

if (!page.includes("<style>") || !page.includes('<script type="module">')) {
  throw new Error("Unrecognized Vite build output; cannot generate FogRoute.html.");
}

writeFileSync("FogRoute.html", page);
console.log(`Built FogRoute.html (${Buffer.byteLength(page, "utf8")} bytes)`);
