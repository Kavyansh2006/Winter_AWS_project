import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync("dist/index.html", "utf8");
const contents = (path) => readFileSync("dist" + path, "utf8");
const page = html
  .replace(
    /<script [^>]*src="([^"]+)"><\/script>/,
    (_, path) =>
      '<script type="module">' +
      contents(path).replaceAll("</script", "<\\/script") +
      "</script>",
  )
  .replace(
    /<link [^>]*href="([^"]+\.css)">/,
    (_, path) => "<style>" + contents(path) + "</style>",
  );
if (!page.includes("<style>") || !page.includes('<script type="module">'))
  throw Error("Unrecognized Vite output");
writeFileSync("FogRoute.html", page);
