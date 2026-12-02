// Copies the static app into /docs for GitHub Pages. No bundler needed: the app is plain ES modules.
import { cpSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
const out = new URL("../docs/", import.meta.url);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const p of ["index.html", "src", "data"]) cpSync(new URL(`../${p}`, import.meta.url), new URL(p, out), { recursive: true });
writeFileSync(new URL(".nojekyll", out), "");
console.log("Built to docs/");
