// Finding extensions and reading their files. Shared by every script.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const srcDir = path.join(root, "src");
export const examplesDir = path.join(root, "examples");
export const distDir = path.join(root, "dist");
export const themesDir = path.join(root, "sdk/themes");

/**
 * Every extension, sorted by package name:
 *   src/<lang>/<name>/extension.json   your extensions (package `<lang>.<name>`)
 *   examples/<folder>/extension.json   the examples (package `<lang>.<folder without dashes>`)
 */
export function findExtensions() {
  const found = [];
  if (existsSync(srcDir)) {
    for (const lang of readdirSync(srcDir)) {
      const langDir = path.join(srcDir, lang);
      if (!statSync(langDir).isDirectory()) continue;
      for (const name of readdirSync(langDir)) {
        const dir = path.join(langDir, name);
        if (existsSync(path.join(dir, "extension.json"))) found.push({ pkg: `${lang}.${name}`, lang, name, dir, example: false });
      }
    }
  }
  if (existsSync(examplesDir)) {
    for (const folder of readdirSync(examplesDir)) {
      const dir = path.join(examplesDir, folder);
      if (!existsSync(path.join(dir, "extension.json"))) continue;
      const meta = readJSON(path.join(dir, "extension.json"));
      const lang = meta.lang === "all" ? "all" : String(meta.lang ?? "en").split("-")[0].toLowerCase();
      const name = folder.toLowerCase().replace(/[^a-z0-9]/g, "");
      found.push({ pkg: `${lang}.${name}`, lang, name, dir, folder, example: true });
    }
  }
  return found.sort((a, b) => a.pkg.localeCompare(b.pkg));
}

/**
 * Resolves what a person typed (`en.mysite`, `mysite`, `src/en/mysite`, `examples/manga-example`,
 * `manga-example`) to one extension.
 * Throws with the close matches when it is ambiguous or unknown.
 */
export function resolveExtension(query) {
  const all = findExtensions();
  const trimmed = query.replace(/\/+$/, "").replace(/^\.\//, "");
  const folder = trimmed.replace(/^examples\//, "");
  const byFolder = all.find((extension) => extension.folder === folder);
  if (byFolder) return byFolder;
  const cleaned = trimmed.replace(/^src\//, "").replace("/", ".");
  const exact = all.find((extension) => extension.pkg === cleaned);
  if (exact) return exact;
  const byName = all.filter((extension) => extension.name === cleaned);
  if (byName.length === 1) return byName[0];
  const similar = all.filter((extension) => extension.pkg.includes(cleaned)).map((extension) => extension.pkg);
  throw new Error(
    byName.length > 1
      ? `'${query}' is ambiguous: ${byName.map((extension) => extension.pkg).join(", ")}`
      : `No extension '${query}'.${similar.length ? ` Did you mean ${similar.join(", ")}?` : ""}`,
  );
}

export function readJSON(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function readMeta(extension) {
  return readJSON(path.join(extension.dir, "extension.json"));
}

/** tests.json, or an empty spec when there is none. Media sources keep their cases under `media`. */
export function readTests(extension) {
  const file = path.join(extension.dir, "tests.json");
  if (!existsSync(file)) return { routes: [], cases: [], live: [], media: [] };
  const spec = readJSON(file);
  return { routes: spec.routes ?? [], cases: spec.cases ?? [], live: spec.live ?? [], media: spec.media ?? [] };
}

/** The theme an extension builds on, from its `@sdk/themes/<name>` import, or null. */
export function themeOf(extension) {
  const files = readdirSync(extension.dir).filter((file) => file.endsWith(".ts"));
  for (const file of files) {
    const match = /from\s+["']@sdk\/themes\/([\w-]+)["']/.exec(readFileSync(path.join(extension.dir, file), "utf8"));
    if (match) return match[1];
  }
  return null;
}
