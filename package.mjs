import { build } from "esbuild";
import { mkdirSync, statSync, writeFileSync } from "node:fs";

const targets = [
  { name: "api", outfile: "dist-lambda/api/index.js" },
  { name: "monitor", outfile: "dist-lambda/monitor/index.js" },
];

for (const target of targets) {
  const dir = `dist-lambda/${target.name}`;
  mkdirSync(dir, { recursive: true });
  await build({
    entryPoints: ["backend/lambda.ts"],
    outfile: target.outfile,
    bundle: true,
    minify: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    // Node.js 22 Lambda runtime provides AWS SDK v3.
    external: ["@aws-sdk/*"],
    sourcemap: false,
  });
  // Ensure CommonJS resolution even when root package.json sets "type": "module".
  writeFileSync(`${dir}/package.json`, JSON.stringify({ type: "commonjs" }));
  const bytes = statSync(target.outfile).size;
  console.log(`Built ${target.outfile} (${bytes} bytes)`);
}

console.log(
  "Lambda zip artifacts ready for AWS SAM (infra/template.yaml). No AWS resources deployed.",
);
