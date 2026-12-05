// Runs each extension's tests.json cases against its fixtures, in Node, with a host that behaves
// like the apps' (same call shapes, same JSON). The apps remain the final check; this is the fast
// local and CI loop.
//
// Usage:
//   node scripts/test.mjs                    all extensions
//   node scripts/test.mjs <ext> [<ext> …]    some (en.mysite, mysite or examples/manga-example)
//   options: --case <text>  only cases whose name contains <text>
//            --verbose      print every request and selector of failing cases
//            --no-build     use the bundles already in dist/
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { build } from "./lib/build.mjs";
import { checkExpectations, TEST_CALLS } from "./lib/expect.mjs";
import { distDir, findExtensions, readJSON, readMeta, readTests, resolveExtension } from "./lib/extensions.mjs";
import { createHost } from "./lib/host/fake-host.mjs";
import { fixtureTransport } from "./lib/host/transports.mjs";
import { reportMediaEvents, runMediaCase } from "./lib/media-runner.mjs";
import { LoadedExtension, performCall } from "./lib/runner.mjs";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    case: { type: "string" },
    verbose: { type: "boolean", short: "v", default: false },
    "no-build": { type: "boolean", default: false },
  },
});

let extensions;
try {
  extensions = positionals.length ? positionals.map(resolveExtension) : findExtensions();
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

if (!options["no-build"]) await build(extensions.map((extension) => extension.pkg), { quiet: true });

const totals = { passed: 0, failed: 0, extensionsWithoutCases: [] };

/** A media source's `media` cases (tests.json), run through the prelude like the apps run them. */
async function runMediaCases(extension) {
  let spec;
  try {
    spec = readJSON(path.join(extension.dir, "tests.json"));
  } catch {
    spec = {};
  }
  const all = spec.media ?? [];
  if (all.length === 0) totals.extensionsWithoutCases.push(extension.pkg);
  const code = readFileSync(path.join(distDir, `${extension.pkg}.js`), "utf8");
  for (const testCase of all.filter((candidate) => !options.case || candidate.name.includes(options.case))) {
    const started = Date.now();
    const { failures, events } = await runMediaCase({ code, filename: `${extension.pkg}.js`, sourceId: extension.name, directory: extension.dir, routes: spec.routes ?? [], testCase });
    report(extension.pkg, testCase.name, failures, Date.now() - started, failures.length ? reportMediaEvents(events, options.verbose) : []);
  }
}

function report(pkg, name, failures, ms, extra) {
  if (failures.length === 0) {
    totals.passed++;
    console.log(`ok    ${pkg}: ${name} (${ms} ms)`);
    return;
  }
  totals.failed++;
  console.log(`FAIL  ${pkg}: ${name}`);
  for (const failure of failures) console.log(`        ${failure.replace(/\n/g, "\n        ")}`);
  for (const line of extra) console.log(`        ${line}`);
}

for (const extension of extensions) {
  if (readMeta(extension).kind === "media") {
    await runMediaCases(extension);
    continue;
  }
  const spec = readTests(extension);
  const cases = spec.cases.filter((testCase) => !options.case || testCase.name.includes(options.case));
  if (spec.cases.length === 0) totals.extensionsWithoutCases.push(extension.pkg);
  for (const testCase of cases) {
    const events = [];
    const started = Date.now();
    let failures;
    try {
      if (!TEST_CALLS.includes(testCase.call)) throw new Error(`Unknown call ${testCase.call} (known: ${TEST_CALLS.join(", ")})`);
      // "settings": {key: value} are the source's stored preferences for this case.
      const sourceIndex = testCase.source ?? 0;
      const preferences = new Map(Object.entries(testCase.settings ?? {}).map(([key, value]) => [`${sourceIndex}:${key}`, JSON.stringify(value)]));
      const host = createHost({ transport: fixtureTransport(spec.routes, extension.dir), observer: (event) => events.push(event), preferences });
      const loaded = new LoadedExtension(extension.pkg, host);
      const result = await performCall(loaded, sourceIndex, testCase.call, testCase.args ?? []);
      failures = checkExpectations(result, testCase.expect ?? {});
    } catch (error) {
      failures = [`${testCase.call} failed: ${error.message}`];
    }
    const ms = Date.now() - started;
    if (failures.length === 0) {
      totals.passed++;
      console.log(`ok    ${extension.pkg}: ${testCase.name} (${ms} ms)`);
      continue;
    }
    totals.failed++;
    console.log(`FAIL  ${extension.pkg}: ${testCase.name}`);
    for (const failure of failures) console.log(`        ${failure.replace(/\n/g, "\n        ")}`);
    const unmatched = events.filter((event) => event.type === "response" && event.response.unmatched);
    for (const event of unmatched) console.log(`        no route for ${event.payload.method} ${event.payload.url}`);
    if (options.verbose) {
      for (const event of events) {
        if (event.type === "response") console.log(`        ${event.payload.method} ${event.payload.url} -> ${event.response.status}${event.response.route ? ` (${event.response.route.file})` : ""}`);
        else if (event.type === "select") console.log(`          select ${JSON.stringify(event.selector)} -> ${event.count}`);
        else if (event.type === "log") console.log(`        log.${event.level}: ${event.message}`);
      }
    }
  }
}

console.log(`\n${totals.passed} passed, ${totals.failed} failed`);
if (totals.extensionsWithoutCases.length) console.log(`no fixture cases: ${totals.extensionsWithoutCases.join(", ")}`);
process.exitCode = totals.failed > 0 ? 1 : 0;
