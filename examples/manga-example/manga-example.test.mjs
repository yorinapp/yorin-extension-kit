// Unit tests for what a tests.json case cannot express: the image request's headers, the client
// rules the app applies (rate limits, cookies), the settings screen and a base-URL override.
// Run with `npm run test:unit` (or `npm test`); the bundle is built first.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { build } from "../../scripts/lib/build.mjs";
import { createHost } from "../../scripts/lib/host/fake-host.mjs";
import { LoadedExtension } from "../../scripts/lib/runner.mjs";

const PKG = "en.mangaexample";

/** Loads the bundle with stored settings and a transport that records requests. */
function load(settings = {}) {
  const requests = [];
  const preferences = new Map(Object.entries(settings).map(([key, value]) => [`0:${key}`, JSON.stringify(value)]));
  const host = createHost({
    preferences,
    transport: async (payload) => {
      requests.push(payload);
      return { status: 200, url: payload.url, headers: { "content-type": "text/html" }, body: "<html><body></body></html>" };
    },
  });
  return { extension: new LoadedExtension(PKG, host), requests };
}

before(async () => {
  await build([PKG], { quiet: true });
});

test("describe: name, base URL, settings and rate limits", () => {
  const { extension } = load();
  const [source] = extension.sources;
  assert.equal(source.name, "Example Manga");
  assert.equal(source.baseUrl, "https://manga.example.invalid");
  assert.deepEqual(
    source.preferences.map((preference) => preference.key),
    ["imageQuality", "showChapterTitles", "overrideBaseUrl"],
  );
  assert.equal(source.client.rateLimits.length, 2);
});

test("images are requested with the chapter page as Referer", async () => {
  const { extension } = load();
  const request = await extension.invoke(0, "getImageRequest", [
    { index: 0, url: "https://manga.example.invalid/series/moonlit-garden/chapter-3", imageUrl: "https://cdn.example.invalid/pages/moonlit-garden/3/01.jpg" },
  ]);
  assert.equal(request.url, "https://cdn.example.invalid/pages/moonlit-garden/3/01.jpg");
  assert.equal(request.headers.Referer, "https://manga.example.invalid/series/moonlit-garden/chapter-3");
  assert.equal(request.headers["X-Requested-With"], "YorinExample");
});

test("the CDN has its own rate-limit rule, and the site gets a cookie", () => {
  const { extension } = load();
  assert.equal(extension.exports.rateLimitFor(0, "https://cdn.example.invalid/pages/x/1/01.jpg"), 0);
  assert.equal(extension.exports.rateLimitFor(0, "https://manga.example.invalid/browse"), 1);
  assert.deepEqual(JSON.parse(extension.exports.cookiesFor(0, "https://manga.example.invalid/")), [["reader_mode", "webtoon"]]);
});

test("a base-URL override changes where requests go", async () => {
  const { extension, requests } = load({ overrideBaseUrl: "https://mirror.example.invalid/" });
  await extension.invoke(0, "getPopularManga", [1]);
  assert.equal(requests[0].url, "https://mirror.example.invalid/browse?sort=popular&page=1");
  assert.equal(requests[0].fetch, "document");
});
