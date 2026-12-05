// Checks the repository before you publish: extension.json, required files, tests.json (including
// cases that would never run or check anything), leftover template placeholders, the sandbox
// rules (no Cloudflare/captcha solving), unique packages and IDs, personal data in fixtures, and,
// when a published index is given or found, that every changed extension bumped its versionCode
// (the apps only update when versionCode grows) and that no ID changed.
//
//   npm run validate                       builds, then checks
//   options: --published <url|file>        your published index.json to compare against (media.json
//                                          is read next to it). Default: the `repo` branch of the
//                                          git remote `origin` on GitHub, when there is one.
//            --offline                     skip the comparison
//            --no-build                    use dist/ as it is
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { build, isMedia } from "./lib/build.mjs";
import { OPERATORS, TEST_CALLS } from "./lib/expect.mjs";
import { distDir, findExtensions, readJSON, root, themesDir } from "./lib/extensions.mjs";
import { MEDIA_API, MEDIA_CALLS, MEDIA_EXPECTATIONS, PRELUDE_FILE, PRELUDE_HASH_FILE } from "./lib/media-runner.mjs";
import { TODO_MARKER } from "./lib/template.mjs";

const { values: options } = parseArgs({
  options: {
    published: { type: "string" },
    offline: { type: "boolean", default: false },
    "no-build": { type: "boolean", default: false },
  },
});

const errors = [];
const warnings = [];
const error = (where, message) => errors.push(`${where}: ${message}`);
const warn = (where, message) => warnings.push(`${where}: ${message}`);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LANG = /^(all|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$/;
const MANGA_KEYS = new Set(["name", "lang", "versionCode", "nsfw"]);
const MEDIA_KEYS = new Set(["name", "lang", "versionCode", "nsfw", "kind", "type", "mediaApi", "broken"]);
const MEDIA_TYPES = new Set(["anime", "movie", "tv"]);
const TESTS_KEYS = new Set(["routes", "cases", "live"]);
const CASE_KEYS = new Set(["name", "call", "args", "expect", "source", "settings"]);
const MEDIA_TESTS_KEYS = new Set(["routes", "media", "mediaLive"]);
const MEDIA_CASE_KEYS = new Set(["name", "call", "args", "expect", "settings"]);
/** No Cloudflare or captcha solving: nothing may ask the host for a solver or clearance. */
const SOLVER_PATTERN = /\b(browser|cf)\s*:\s*true\b|cf_clearance|turnstile[-_]?token|2captcha|anti-?captcha|capsolver/i;
const PRIVATE_PATTERNS = [
  [/\/Users\/[A-Za-z0-9._-]+\//, "a local macOS path"],
  [/\/home\/[a-z][a-z0-9._-]*\//, "a local Linux path"],
  [/[A-Z]:\\Users\\/, "a local Windows path"],
  [/\bAuthorization:\s*Bearer\s+[A-Za-z0-9._-]{20,}/i, "a bearer token"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "a GitHub token"],
  [/\b(cf_clearance|PHPSESSID|session(id)?)=[A-Za-z0-9%._-]{16,}/i, "a session cookie"],
];

const lineCount = (text) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);

/** Every file of an extension, subfolders included, relative to its folder. */
function filesOf(dir, prefix = "") {
  const out = [];
  for (const name of readdirSync(path.join(dir, prefix))) {
    const relative = prefix ? `${prefix}/${name}` : name;
    if (statSync(path.join(dir, relative)).isDirectory()) out.push(...filesOf(dir, relative));
    else out.push(relative);
  }
  return out;
}

function checkExtensionJson(extension) {
  const where = `${extension.pkg}/extension.json`;
  let meta;
  try {
    meta = readJSON(path.join(extension.dir, "extension.json"));
  } catch (cause) {
    error(where, `not valid JSON (${cause.message})`);
    return null;
  }
  if (typeof meta.name !== "string" || meta.name.trim() === "") error(where, `"name" must be a non-empty string`);
  if (typeof meta.lang !== "string" || !LANG.test(meta.lang)) error(where, `"lang" must be "all" or a language tag such as "en" or "pt-BR"`);
  else if (!extension.example && meta.lang !== "all" && meta.lang.split("-")[0].toLowerCase() !== extension.lang) error(where, `"lang" ${meta.lang} does not belong in src/${extension.lang}/`);
  else if (!extension.example && meta.lang === "all" && extension.lang !== "all") error(where, `"lang": "all" belongs in src/all/`);
  if (!Number.isInteger(meta.versionCode) || meta.versionCode < 1) error(where, `"versionCode" must be an integer >= 1`);
  if (typeof meta.nsfw !== "boolean") error(where, `"nsfw" must be true or false`);
  if (!extension.example && !/^[a-z0-9]+$/.test(extension.name)) error(extension.pkg, "the folder name must be lowercase letters and digits");
  if (isMedia(meta)) {
    if (!Array.isArray(meta.type) || meta.type.length === 0 || meta.type.some((type) => !MEDIA_TYPES.has(type))) error(where, `"type" must be a non-empty array of ${[...MEDIA_TYPES].join(", ")}`);
    if (meta.mediaApi !== MEDIA_API) error(where, `"mediaApi" must be ${MEDIA_API} (the prelude's level)`);
    if (meta.broken !== undefined && (typeof meta.broken !== "string" || !meta.broken.trim())) error(where, `"broken" must say why the source is not published`);
    if (meta.broken) warn(extension.pkg, `marked broken, so it is left out of media.json: ${meta.broken}`);
    for (const key of Object.keys(meta)) if (!MEDIA_KEYS.has(key)) warn(where, `unknown key "${key}"`);
  } else {
    if (meta.kind !== undefined) error(where, `"kind" is "media" for a media source; leave it out for a manga extension`);
    for (const key of Object.keys(meta)) if (!MANGA_KEYS.has(key)) warn(where, `unknown key "${key}"`);
  }
  return meta;
}

function checkFiles(extension, meta) {
  if (!existsSync(path.join(extension.dir, "index.ts"))) error(extension.pkg, "index.ts is missing");
  const icon = path.join(extension.dir, "icon.png");
  if (!existsSync(icon)) warn(extension.pkg, "no icon.png: the apps show a placeholder");
  else if (!readFileSync(icon).subarray(0, 8).equals(PNG)) error(`${extension.pkg}/icon.png`, "is not a PNG");
  const files = filesOf(extension.dir).filter((file) => file.endsWith(".ts"));
  const texts = new Map(files.map((file) => [file, readFileSync(path.join(extension.dir, file), "utf8")]));
  for (const [file, text] of texts) {
    const where = `${extension.pkg}/${file}`;
    if (!text.startsWith("// ")) warn(where, `start with a one-line "// " comment saying what the file holds`);
    const lines = text.split("\n").flatMap((line, index) => (line.includes(TODO_MARKER) ? [index + 1] : []));
    if (lines.length) error(where, `${TODO_MARKER} placeholders are left on line ${lines.join(", ")}`);
    if (SOLVER_PATTERN.test(text)) error(where, "asks for a Cloudflare/captcha solver or clearance; challenges must surface as errors so the app can show them to the user");
  }
  const index = texts.get("index.ts");
  if (!index) return;
  if (isMedia(meta)) {
    if (!/defineMediaExtension\(/.test(index)) error(`${extension.pkg}/index.ts`, "must `export default defineMediaExtension(new …())`");
    if (/from\s+["']@sdk["']/.test([...texts.values()].join("\n"))) error(extension.pkg, `media sources import from "@sdk/media", not "@sdk" (the manga host's http is not available to them)`);
  } else {
    if (!/defineExtension\(/.test(index)) error(`${extension.pkg}/index.ts`, "must `export default defineExtension([...])`");
    if (/from\s+["']@sdk\/media["']/.test([...texts.values()].join("\n"))) error(extension.pkg, `manga extensions import from "@sdk", not "@sdk/media"`);
  }
  if (lineCount(index) > 400) warn(`${extension.pkg}/index.ts`, "over 400 lines; move URLs to api.ts and parsing to parse.ts");
  for (const file of filesOf(extension.dir)) {
    if (/\.(test|spec)\.(m?js|ts)$/.test(file) && !file.endsWith(".test.mjs")) error(`${extension.pkg}/${file}`, "unit tests must be named <name>.test.mjs, or no runner picks them up");
  }
}

function checkRoutes(where, extension, spec, media) {
  for (const route of spec.routes ?? []) {
    if (typeof route.url !== "string" || !/^https?:\/\//.test(route.url)) error(where, `route URL ${JSON.stringify(route.url)} is not absolute`);
    if (route.match !== undefined && route.match !== "prefix") error(where, `route match must be "prefix" or absent, not ${JSON.stringify(route.match)}`);
    if (typeof route.file !== "string" || !existsSync(path.join(extension.dir, route.file))) error(where, `route file ${route.file} does not exist`);
    if (media && /\.(ts|m4s|aac|mp4|mkv)(\?|$)/i.test(String(route.url).split("#")[0])) error(where, `route ${route.url} is a media segment; sources never fetch segments, so fixtures never hold them`);
  }
  const urls = (spec.routes ?? []).map((route) => route.url);
  for (const url of new Set(urls.filter((url, index) => urls.indexOf(url) !== index))) warn(where, `two routes for ${url}; the first wins`);
  const fixturesDir = path.join(extension.dir, "fixtures");
  if (existsSync(fixturesDir)) {
    const used = new Set((spec.routes ?? []).map((route) => path.normalize(route.file)));
    for (const name of readdirSync(fixturesDir)) {
      if (!name.startsWith(".") && !used.has(path.normalize(`fixtures/${name}`))) warn(`${extension.pkg}/fixtures/${name}`, "not used by any route");
    }
  }
}

function checkExpect(where, expect) {
  for (const [key, value] of Object.entries(expect)) {
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 1 && !OPERATORS.includes(Object.keys(value)[0])) {
      error(where, `"${key}": unknown expectation ${Object.keys(value)[0]} (known: ${OPERATORS.join(", ")})`);
    }
  }
}

function readTests(extension) {
  const file = path.join(extension.dir, "tests.json");
  if (!existsSync(file)) {
    warn(extension.pkg, "no tests.json");
    return null;
  }
  try {
    return readJSON(file);
  } catch (cause) {
    error(`${extension.pkg}/tests.json`, `not valid JSON (${cause.message})`);
    return null;
  }
}

function checkTests(extension) {
  const spec = readTests(extension);
  if (!spec) return;
  const where = `${extension.pkg}/tests.json`;
  for (const key of Object.keys(spec)) {
    if (key === "media") error(where, `"media" cases are for media sources; manga cases go under "cases"`);
    else if (!TESTS_KEYS.has(key)) error(where, `unknown key "${key}": only ${[...TESTS_KEYS].join(", ")} are read, so anything under it never runs`);
  }
  checkRoutes(where, extension, spec, false);
  if ((spec.cases ?? []).length === 0) warn(where, `no "cases"`);
  for (const group of ["cases", "live"]) {
    const names = new Set();
    for (const testCase of spec[group] ?? []) {
      const label = `${where} ${group} "${testCase.name}"`;
      if (!testCase.name) error(where, `a ${group} entry has no name`);
      if (names.has(testCase.name)) error(label, "duplicate name");
      names.add(testCase.name);
      if (!TEST_CALLS.includes(testCase.call)) error(label, `unknown call ${testCase.call} (known: ${TEST_CALLS.join(", ")})`);
      if (testCase.args !== undefined && !Array.isArray(testCase.args)) error(label, `"args" must be an array`);
      for (const key of Object.keys(testCase)) if (!CASE_KEYS.has(key)) error(label, `unknown key "${key}" (a case has ${[...CASE_KEYS].join(", ")}); the runner ignores it`);
      if (testCase.source !== undefined && !(Number.isInteger(testCase.source) && testCase.source >= 0)) error(label, `"source" must be a source index (0, 1, …)`);
      if (testCase.settings !== undefined && (typeof testCase.settings !== "object" || Array.isArray(testCase.settings))) error(label, `"settings" must be an object of key → value`);
      if (!testCase.expect || typeof testCase.expect !== "object" || Object.keys(testCase.expect).length === 0) {
        error(label, `no "expect", so the case checks nothing`);
        continue;
      }
      checkExpect(label, testCase.expect);
    }
  }
}

function checkMediaTests(extension) {
  const spec = readTests(extension);
  if (!spec) return;
  const where = `${extension.pkg}/tests.json`;
  for (const key of Object.keys(spec)) {
    if (key === "cases" || key === "live") error(where, `"${key}" is for manga extensions; media cases go under "media"`);
    else if (!MEDIA_TESTS_KEYS.has(key)) error(where, `unknown key "${key}": only ${[...MEDIA_TESTS_KEYS].join(", ")} are read`);
  }
  checkRoutes(where, extension, spec, true);
  const names = new Set();
  if ((spec.media ?? []).length === 0) warn(where, `no "media" cases`);
  for (const testCase of spec.media ?? []) {
    const label = `${where} media "${testCase.name}"`;
    if (!testCase.name) error(where, "a media case has no name");
    if (names.has(testCase.name)) error(label, "duplicate name");
    names.add(testCase.name);
    if (!MEDIA_CALLS.includes(testCase.call)) error(label, `unknown call ${testCase.call} (known: ${MEDIA_CALLS.join(", ")})`);
    if (testCase.args !== undefined && !Array.isArray(testCase.args)) error(label, `"args" must be an array`);
    for (const key of Object.keys(testCase)) if (!MEDIA_CASE_KEYS.has(key)) error(label, `unknown key "${key}" (a media case has ${[...MEDIA_CASE_KEYS].join(", ")})`);
    if (!testCase.expect || typeof testCase.expect !== "object" || Object.keys(testCase.expect).length === 0) {
      error(label, `no "expect", so the case checks nothing`);
      continue;
    }
    for (const key of Object.keys(testCase.expect)) if (!MEDIA_EXPECTATIONS.includes(key)) error(label, `unknown expectation "${key}" (known: ${MEDIA_EXPECTATIONS.join(", ")})`);
    if (testCase.expect.paths) checkExpect(label, testCase.expect.paths);
  }
  if (spec.mediaLive !== undefined && typeof spec.mediaLive?.query !== "string") error(where, `"mediaLive" must be {"query": "…"}`);
}

function scanForPrivateData(extension) {
  for (const file of filesOf(extension.dir)) {
    if (/\.(png|jpe?g|webp|gif)$/i.test(file)) continue;
    const text = readFileSync(path.join(extension.dir, file), "utf8");
    for (const [pattern, label] of PRIVATE_PATTERNS) {
      if (pattern.test(text)) error(`${extension.pkg}/${file}`, `contains ${label}; remove it before publishing`);
    }
  }
}

/** The apps bundle their own copy of the prelude; this one must be the same file. */
function checkPrelude() {
  const hash = createHash("sha256").update(readFileSync(PRELUDE_FILE)).digest("hex");
  const pinned = existsSync(PRELUDE_HASH_FILE) ? readFileSync(PRELUDE_HASH_FILE, "utf8").trim().split(/\s+/)[0] : null;
  if (pinned !== hash) error("sdk/media/media-prelude.js", `SHA-256 ${hash} does not match sdk/media/media-prelude.sha256: the apps run their own copy of the prelude, so a changed file here only makes your tests lie. Restore it.`);
}

function checkThemes() {
  for (const theme of readdirSync(themesDir)) {
    const dir = path.join(themesDir, theme);
    if (!statSync(dir).isDirectory()) continue;
    if (!existsSync(path.join(dir, "index.ts"))) error(`sdk/themes/${theme}`, "index.ts is missing");
    if (!existsSync(path.join(dir, "theme.json"))) error(`sdk/themes/${theme}`, "theme.json is missing");
  }
}

function githubRepository() {
  try {
    const remote = execFileSync("git", ["-C", root, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    return /github\.com[:/]([^/]+\/[^/.]+)/.exec(remote)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function loadIndex(target) {
  if (/^https?:/.test(target)) {
    const response = await fetch(target);
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${target}`);
    return response.json();
  }
  return existsSync(path.resolve(target)) ? readJSON(path.resolve(target)) : [];
}

/** [index.json entries, media.json entries] as published, or null when there is nothing to compare. */
async function loadPublished() {
  let target = options.published;
  if (!target) {
    const repo = githubRepository();
    if (!repo) return null;
    target = `https://raw.githubusercontent.com/${repo}/repo/index.json`;
  }
  const mediaTarget = target.replace(/index\.json$/, "media.json");
  return [await loadIndex(target), mediaTarget === target ? [] : await loadIndex(mediaTarget)];
}

function checkAgainstPublished(entries, published, idOf) {
  for (const entry of entries) {
    const old = published.find((candidate) => candidate.pkg === entry.pkg);
    if (!old) continue;
    if (entry.versionCode < old.versionCode) error(entry.pkg, `versionCode ${entry.versionCode} is lower than the published ${old.versionCode}`);
    else if (entry.sha256 !== old.sha256 && entry.versionCode === old.versionCode) error(entry.pkg, `the built script differs from the published one but versionCode is still ${old.versionCode}; bump it (npm run bump -- ${entry.pkg}) so the apps update. SDK changes count too.`);
    idOf(entry, old);
  }
}

// Run

const extensions = findExtensions();
for (const extension of extensions) {
  const meta = checkExtensionJson(extension);
  if (!meta) continue;
  checkFiles(extension, meta);
  if (isMedia(meta)) checkMediaTests(extension);
  else checkTests(extension);
  scanForPrivateData(extension);
}
checkThemes();
checkPrelude();

let index = null;
if (errors.length === 0) {
  try {
    index = options["no-build"] ? Object.assign(readJSON(path.join(distDir, "index.json")), { media: readJSON(path.join(distDir, "media.json")) }) : await build([], { quiet: true });
  } catch (cause) {
    error("build", cause.message);
  }
}

if (index) {
  const ids = new Map();
  for (const entry of index) {
    for (const source of entry.sources) {
      if (ids.has(source.id)) error(entry.pkg, `source ID ${source.id} (${source.name}, ${source.lang}) is also used by ${ids.get(source.id)}`);
      ids.set(source.id, `${entry.pkg} ${source.name} (${source.lang})`);
    }
  }
  const mediaIds = new Map();
  for (const entry of index.media ?? []) {
    if (mediaIds.has(entry.id)) error(entry.pkg, `media id ${entry.id} is also used by ${mediaIds.get(entry.id)}`);
    mediaIds.set(entry.id, entry.pkg);
  }
  if (!options.offline) {
    try {
      const published = await loadPublished();
      if (published) {
        checkAgainstPublished(index, published[0], (entry, old) => {
          for (const source of old.sources ?? []) {
            const now = entry.sources.find((candidate) => candidate.lang === source.lang && candidate.name === source.name);
            if (now && now.id !== source.id) error(entry.pkg, `source ID of ${source.name} (${source.lang}) changed from ${source.id} to ${now.id}; that orphans every library entry`);
            if (!entry.sources.some((candidate) => candidate.id === source.id)) warn(entry.pkg, `published source ${source.name} (${source.lang}, ${source.id}) is gone`);
          }
        });
        checkAgainstPublished(index.media ?? [], published[1], (entry, old) => {
          if (old.id !== entry.id) error(entry.pkg, `media id changed from ${old.id} to ${entry.id}; that orphans every library entry`);
        });
      }
    } catch (cause) {
      warn("published index", `not compared (${cause.message}); use --published <url|file> or --offline`);
    }
  }
}

for (const message of warnings) console.log(`warning  ${message}`);
for (const message of errors) console.log(`error    ${message}`);
console.log(`\n${extensions.length} extension(s) checked: ${errors.length} error(s), ${warnings.length} warning(s)`);
process.exitCode = errors.length > 0 ? 1 : 0;
