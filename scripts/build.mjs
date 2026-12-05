// Builds every extension into dist/<pkg>.js, copies its icon.png to dist/icon/<pkg>.png and writes
// dist/index.json (manga) and dist/media.json (media). dist/ is what you publish (docs/REPO-FORMAT.md).
//
// Usage: npm run build [-- <pkg> ...]   (no arguments builds everything)
//        npm run build -- --examples    also package examples/ when src/ has extensions of its own
//        npm run build -- --no-examples leave the examples out even when src/ is empty
import { build } from "./lib/build.mjs";

const args = process.argv.slice(2);
const examples = args.includes("--examples") ? true : args.includes("--no-examples") ? false : undefined;
try {
  await build(args.filter((arg) => !arg.startsWith("--")), { examples });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
