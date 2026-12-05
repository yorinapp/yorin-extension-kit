// Bumps versionCode in extension.json.
//
//   npm run bump -- <ext> [<ext> …]    those extensions
//   npm run bump -- --changed          every extension whose built script differs from the
//                                      published one at the same versionCode (what validate flags),
//                                      media sources (media.json) included. Reads the `repo` branch
//                                      of your GitHub remote, or --published <url|file of index.json>
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { build } from "./lib/build.mjs";
import { findExtensions, resolveExtension, root } from "./lib/extensions.mjs";

const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { changed: { type: "boolean", default: false }, published: { type: "string" } } });

let targets = positionals.map(resolveExtension);
const publishedVersion = new Map();
if (options.changed) {
  let repo = process.env.GITHUB_REPOSITORY;
  try {
    repo ??= /github\.com[:/]([^/]+\/[^/.]+)/.exec(readFileSync(path.join(root, ".git/config"), "utf8"))?.[1];
  } catch {
    // Not a git checkout.
  }
  if (!options.published && !repo) {
    console.error("No GitHub remote to read the published index from: pass --published <url or file of your index.json>.");
    process.exit(2);
  }
  const source = options.published ?? `https://raw.githubusercontent.com/${repo}/repo/index.json`;
  const load = async (file) => {
    if (/^https?:/.test(file)) {
      const response = await fetch(file);
      return response.ok ? response.json() : [];
    }
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return [];
    }
  };
  // Media sources are published in media.json, next to index.json.
  const published = [...(await load(source)), ...(await load(source.replace(/index\.json$/, "media.json")))];
  const index = await build([], { quiet: true });
  const changed = [...index, ...index.media].filter((entry) => {
    const old = published.find((candidate) => candidate.pkg === entry.pkg);
    if (old) publishedVersion.set(entry.pkg, old.versionCode);
    return old && old.sha256 !== entry.sha256 && old.versionCode >= entry.versionCode;
  });
  targets = findExtensions().filter((extension) => changed.some((entry) => entry.pkg === extension.pkg));
}
if (targets.length === 0) {
  console.log("Nothing to bump.");
  process.exit(0);
}
for (const extension of targets) {
  const file = path.join(extension.dir, "extension.json");
  const text = readFileSync(file, "utf8");
  const meta = JSON.parse(text);
  const next = Math.max(meta.versionCode, publishedVersion.get(extension.pkg) ?? 0) + 1;
  writeFileSync(file, text.replace(/("versionCode"\s*:\s*)\d+/, `$1${next}`));
  console.log(`${extension.pkg}: versionCode ${meta.versionCode} -> ${next}`);
}
