// Creates a new extension under src/<lang>/<name>/: extension.json, the source files, fixtures/
// and a tests.json skeleton.
//
//   npm run new                                                     asks for everything
//   npm run new -- --name "My Site" --lang en --base-url https://my-site.example
//   npm run new -- --name "My Site" --lang en --base-url https://my-site.example --theme madara
//   npm run new -- --name "My Anime" --lang en --base-url https://my-anime.example --kind media
//
// Options: --kind manga|media (default manga), --name, --lang, --base-url, --theme <name|none>
// (manga only), --pkg <folder>, --nsfw, --yes (no questions; take defaults).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { findExtensions, srcDir, themesDir } from "./lib/extensions.mjs";
import { mediaFiles, standaloneFiles, TODO_MARKER } from "./lib/template.mjs";
import { generateId } from "./source-id.mjs";

const { values: flags } = parseArgs({
  options: {
    kind: { type: "string" },
    name: { type: "string" },
    lang: { type: "string" },
    "base-url": { type: "string" },
    theme: { type: "string" },
    pkg: { type: "string" },
    nsfw: { type: "boolean" },
    yes: { type: "boolean", short: "y", default: false },
  },
});

const themes = readdirSync(themesDir).filter((dir) => existsSync(path.join(themesDir, dir, "theme.json")));
const themeInfo = (theme) => JSON.parse(readFileSync(path.join(themesDir, theme, "theme.json"), "utf8"));

const interactive = !flags.yes && process.stdin.isTTY;
const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
async function ask(question, fallback) {
  if (!rl) return fallback ?? "";
  const answer = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ""}: `)).trim();
  return answer || fallback || "";
}
function fail(message) {
  console.error(message);
  rl?.close();
  process.exit(1);
}

const kind = flags.kind ?? (await ask("Kind (manga or media)", "manga"));
if (kind !== "manga" && kind !== "media") fail(`--kind must be manga or media, not '${kind}'.`);
const name = flags.name ?? (await ask("Source name", undefined));
if (!name) fail("A name is required (--name).");
const lang = flags.lang ?? (await ask("Language (en, pt-BR, …; all for a multi-language manga extension)", "en"));
const baseUrl = (flags["base-url"] ?? (await ask("Base URL", undefined))).replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+$/.test(baseUrl)) fail(`Base URL must look like https://my-site.example, not '${baseUrl}'.`);
let theme = kind === "manga" ? (flags.theme ?? (await ask(`Theme (${themes.join(", ")}, or none)`, "none"))) : null;
if (theme === "none" || theme === "") theme = null;
if (theme && !themes.includes(theme)) fail(`No theme '${theme}' in sdk/themes (have ${themes.join(", ")}).`);
const pkgName = (flags.pkg ?? name.toLowerCase().replace(/[^a-z0-9]/g, "")).toLowerCase();
if (!/^[a-z0-9]+$/.test(pkgName)) fail(`Package folder must be lowercase letters and digits, not '${pkgName}'.`);
const langDir = lang === "all" ? "all" : lang.split("-")[0].toLowerCase();
const pkg = `${langDir}.${pkgName}`;
const nsfw = flags.nsfw ?? false;
rl?.close();

const dir = path.join(srcDir, langDir, pkgName);
if (existsSync(dir)) fail(`${path.relative(process.cwd(), dir)} already exists.`);
if (findExtensions().some((extension) => extension.pkg === pkg)) fail(`${pkg} already exists.`);

const className = name.replace(/[^A-Za-z0-9]+(.)?/g, (_, next) => (next ?? "").toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/^(\d)/, "S$1");

let files;
let extensionJson;
let testsJson;
if (kind === "media") {
  files = mediaFiles({ name, className, id: pkgName, lang, baseUrl });
  extensionJson = { name, lang, versionCode: 1, nsfw, kind: "media", type: ["anime"], mediaApi: 1 };
  testsJson = { routes: [], media: [], mediaLive: { query: "" } };
} else {
  const sourceFields = [`  readonly name = ${JSON.stringify(name)};`, `  readonly lang = ${JSON.stringify(lang)};`, `  readonly baseUrl = ${JSON.stringify(baseUrl)};`].join("\n");
  if (theme) {
    const info = themeInfo(theme);
    files = {
      "index.ts": `// ${name} on sdk/themes/${theme}.
import { defineExtension } from "@sdk";
import { ${info.baseClass} } from "@sdk/themes/${theme}";

// ${info.hint}
class ${className} extends ${info.baseClass} {
${sourceFields}
}

export default defineExtension([new ${className}()]);
`,
    };
  } else {
    files = standaloneFiles({ header: name, className, sourceFields, langsConst: "", sourcesList: `[new ${className}()]` });
  }
  extensionJson = { name, lang, versionCode: 1, nsfw };
  testsJson = { routes: [], cases: [], live: [{ name: "popular", call: "popular", args: [1], expect: { "mangas.length": { gt: 0 } } }] };
}

mkdirSync(path.join(dir, "fixtures"), { recursive: true });
writeFileSync(path.join(dir, "extension.json"), JSON.stringify(extensionJson, null, 2) + "\n");
for (const [file, content] of Object.entries(files)) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}
writeFileSync(path.join(dir, "tests.json"), JSON.stringify(testsJson, null, 2) + "\n");
writeFileSync(path.join(dir, "fixtures/.gitkeep"), "");

const relative = path.relative(process.cwd(), dir);
const idLine = kind === "media" ? `media id    ${pkgName} (the folder name; never rename it after release)` : `source ID   ${generateId(name, lang, 1)} (from "${name.toLowerCase()}/${lang}/1"; never rename the source after release)`;
console.log(`
Created ${relative}/  (${pkg}, ${kind}${theme ? `, theme ${theme}` : ""})
  ${idLine}
  icon        MISSING: add a square icon.png (192×192 or larger)

Next:
  1. Fill in every ${TODO_MARKER} in ${relative}/ (docs/API.md explains each method).
  2. Try it on the site:  ${kind === "media" ? `npm run live -- ${pkg} --query "<title>"` : `npm run debug -- ${pkg} popular 1`}
  3. Save fixtures:       ${kind === "media" ? `npm run live -- ${pkg} --query "<title>" --save` : `npm run debug -- ${pkg} popular 1 --save`}
  4. Write cases in tests.json, then: npm run test:ext ${pkg}
  5. npm run check, then publish (docs/GETTING-STARTED.md).`);
