// media-prelude.js through the Node bridge: the globals media sources use, registration, result
// shapes, the network rules and Cloudflare handling.
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import vm from "node:vm";
import { createMediaHost, LoadedMedia } from "../../scripts/lib/media-runner.mjs";

const MINIMAL = `
function getInfo() { return { name: 'T', lang: 'en', baseUrl: 'https://t.example', type: 'anime', version: '1' }; }
function search() { return Promise.resolve([]); }
function getDetail() { return Promise.resolve({ episodes: [] }); }
function getVideoSources() { return Promise.resolve([]); }
`;

function load(code = MINIMAL, transport = async () => ({ status: 200, url: "", headers: {}, body: "" }), observer) {
  const host = createMediaHost({ transport, observer });
  return new LoadedMedia(code, { host, sourceId: "t", settings: { token: "abc" } });
}

/** Runs an expression in the source's context; a Promise result is awaited by the caller. */
function evalIn(source, expression) {
  return Promise.resolve().then(() => vm.runInContext(expression, source.context));
}

test("atob/btoa and the byte helpers match Node", async () => {
  const s = load();
  const bytes = randomBytes(100);
  const binary = bytes.toString("latin1");
  assert.equal(await evalIn(s, `btoa(${JSON.stringify(binary)})`), bytes.toString("base64"));
  assert.equal(await evalIn(s, `atob(${JSON.stringify(bytes.toString("base64"))})`), binary);
  assert.equal(await evalIn(s, `atob("aGk")`), "hi"); // padding optional
  assert.deepEqual(Array.from(await evalIn(s, `base64ToBytes("-_8")`)), [0xfb, 0xff]); // URL-safe
  assert.equal(await evalIn(s, `bytesToHex([0, 15, 255])`), "000fff");
  assert.equal(await evalIn(s, `bytesToB64(${JSON.stringify([...bytes])})`), bytes.toString("base64"));
  await assert.rejects(() => evalIn(s, `btoa("漢")`));
  s.dispose();
});

test("sha256Hex resolves to Node's digest", async () => {
  const s = load();
  for (const text of ["", "abc", "x".repeat(55), "x".repeat(64), "ünïcödé 漢字 🙂".repeat(20)]) {
    assert.equal(await evalIn(s, `sha256Hex(${JSON.stringify(text)})`), createHash("sha256").update(text, "utf8").digest("hex"));
  }
  s.dispose();
});

// A small Dean Edwards packer, to check the unpacker against real packed shapes.
function pack(code, radix) {
  const words = [...new Set(code.match(/\b\w+\b/g))];
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const encode = (n) => (n < radix ? "" : encode(Math.floor(n / radix))) + alphabet[n % radix];
  const index = new Map(words.map((word, i) => [word, encode(i)]));
  const payload = code.replace(/\b\w+\b/g, (word) => index.get(word)).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  return `eval(function(p,a,c,k,e,d){e=function(c){return c};if(!''.replace(/^/,String)){while(c--){d[c]=k[c]||c}k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1};while(c--){if(k[c]){p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c])}}return p}('${payload}',${radix},${words.length},'${words.join("|")}'.split('|'),0,{}))`;
}

test("unpackJs reverses the packer in bases 10, 36 and 62, and leaves other code alone", async () => {
  const s = load();
  const original = `var player=jwplayer("vplayer");player.setup({sources:[{file:"https://cdn.example/hls/master.m3u8"}],tracks:[{file:'it\\'s.vtt',kind:"captions"}],image:"x.jpg"});var a1=1,a2=2,a3=3,a4=4,a5=5,a6=6,a7=7,a8=8,a9=9,b1=10,b2=11;`;
  for (const radix of [10, 36, 62]) {
    const packed = `<script>${pack(original, radix)}</script>`;
    assert.equal(await evalIn(s, `unpackJs(${JSON.stringify(packed)})`), `<script>${original}</script>`, `radix ${radix}`);
  }
  assert.equal(await evalIn(s, `unpackJs("var x = 1;")`), "var x = 1;");
  s.dispose();
});

test("htmlText and absUrl", async () => {
  const s = load();
  assert.equal(await evalIn(s, `htmlText("<p>Tom &amp; Jerry&#8212;&#x2014;&nbsp; <b>ok</b><br>x</p>")`), "Tom & Jerry—— ok x");
  assert.equal(await evalIn(s, `htmlText(null)`), "");
  const cases = [
    ["/a/b", "https://x.example/c/d", "https://x.example/a/b"],
    ["e", "https://x.example/c/d", "https://x.example/c/e"],
    ["../e?q=1", "https://x.example/c/d/f", "https://x.example/c/e?q=1"],
    ["//cdn.example/i.jpg", "https://x.example/", "https://cdn.example/i.jpg"],
    ["?page=2", "https://x.example/list?page=1", "https://x.example/list?page=2"],
    ["item", "https://x.example", "https://x.example/item"],
    ["https://y.example/z", "https://x.example/", "https://y.example/z"],
    ["", "https://x.example/", ""],
  ];
  for (const [href, base, expected] of cases) assert.equal(await evalIn(s, `absUrl(${JSON.stringify(href)}, ${JSON.stringify(base)})`), expected, `${href} on ${base}`);
  s.dispose();
});

test("aesDecrypt goes through the native bridge for CBC, CTR and ECB", async () => {
  const s = load();
  const plain = Buffer.from(JSON.stringify({ file: "https://cdn.example/master.m3u8", label: "日本語" }));
  for (const [mode, bits] of [["cbc", 256], ["cbc", 128], ["ctr", 256], ["ecb", 192]]) {
    const key = randomBytes(bits / 8);
    const iv = mode === "ecb" ? null : randomBytes(16);
    const cipher = createCipheriv(`aes-${bits}-${mode}`, key, iv);
    const data = Buffer.concat([cipher.update(plain), cipher.final()]);
    const options = { mode, keyHex: key.toString("hex"), ivHex: iv ? iv.toString("hex") : "", dataB64: data.toString("base64url") };
    assert.equal(await evalIn(s, `aesDecrypt(${JSON.stringify(options)})`), plain.toString("utf8"), `${mode}-${bits}`);
  }
  await assert.rejects(() => evalIn(s, `aesDecrypt({ mode: "cbc", keyHex: "00", ivHex: "00", dataB64: "" })`), /keyHex/);
  await assert.rejects(() => evalIn(s, `aesDecrypt({ mode: "gcm", keyHex: "${"0".repeat(32)}", ivHex: "${"0".repeat(32)}", dataB64: "" })`), /unknown mode/);
  s.dispose();
});

test("fetch: request shape, timeouts, response shape and cookies", async () => {
  const requests = [];
  const s = load(MINIMAL, async (payload) => ({
    status: 201,
    statusText: "Created",
    url: `${payload.url}?final`,
    headers: { "Content-Type": "application/json", "X-Thing": "1" },
    setCookie: ["a=1; Path=/", "b=2"],
    body: '{"ok":true}',
  }), (event) => event.type === "request" && requests.push(event.request));
  const response = await evalIn(s, `fetch("https://api.example/x", { method: "post", headers: { "X-A": "1" }, body: { q: 1 }, timeoutMs: 999999 }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, statusText: r.statusText, url: r.url, type: r.headers["content-type"], cookie: r.headers["set-cookie"], setCookie: r.setCookie, body: r.body, json: j }; }); })`);
  assert.deepEqual(JSON.parse(JSON.stringify(response)), {
    ok: true,
    status: 201,
    statusText: "Created",
    url: "https://api.example/x?final",
    type: "application/json",
    cookie: "a=1; Path=/, b=2",
    setCookie: ["a=1; Path=/", "b=2"],
    body: '{"ok":true}',
    json: { ok: true },
  });
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].timeoutMs, 60000);
  assert.equal(requests[0].body, '{"q":1}');
  assert.equal(requests[0].headers["Content-Type"], "application/json");
  assert.equal(requests[0].followRedirects, true);
  assert.equal(requests[0].sourceId, "t");
  await evalIn(s, `fetch("https://api.example/y", { redirect: "manual" })`);
  assert.equal(requests[1].timeoutMs, 20000);
  assert.equal(requests[1].followRedirects, false);
  s.dispose();
});

test("fetch rejects when the host never answers (JS backstop after timeoutMs)", async () => {
  const s = load(MINIMAL, () => new Promise(() => {}));
  const started = Date.now();
  await assert.rejects(() => evalIn(s, `fetch("https://slow.example/", { timeoutMs: 50 })`), /timed out after 50 ms/);
  assert.ok(Date.now() - started < 4000);
  s.dispose();
});

test("fetch refuses non-HTTP schemes, loopback and private networks", async () => {
  const s = load();
  for (const url of ["file:///etc/passwd", "http://localhost:8080/", "http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.1/", "http://172.20.0.1/", "http://[::1]/", "http://printer.local/", "http://169.254.169.254/latest"]) {
    await assert.rejects(() => evalIn(s, `fetch(${JSON.stringify(url)})`), /fetch refused/, url);
  }
  s.dispose();
});

test("a Cloudflare check rejects fetch, and an empty result caused by one becomes a challenge error", async () => {
  const code = `${MINIMAL}
    function getHome() { return fetch('https://cf.example/home').then(function (r) { return [r.body]; }).catch(function () { return []; }); }`;
  const s = load(code, async (payload) => ({ status: 403, url: payload.url, headers: { "content-type": "text/html" }, body: "<title>Just a moment...</title>" }));
  await assert.rejects(() => evalIn(s, `fetch("https://cf.example/")`), /challenge: cf\.example/);
  await assert.rejects(() => s.invoke("getHome", [{}]), /^Error: challenge: cf\.example is showing a Cloudflare or captcha check/);
  s.dispose();
  const mitigated = load(code, async (payload) => ({ status: 200, url: payload.url, headers: { "cf-mitigated": "challenge" }, body: "" }));
  await assert.rejects(() => mitigated.invoke("getHome", [{}]), /challenge:/);
  mitigated.dispose();
});

test("registration: Zangetsu globals, defaults for missing functions, settings and __SOURCE_ID", async () => {
  const code = `${MINIMAL}
    function getSettings() { return [{ key: 'token', label: 'Token', type: 'text', default: '' }]; }
    function getEpisodes() { return Promise.resolve([{ token: __settings[__SOURCE_ID].token }]); }`;
  const s = load(code);
  assert.equal(s.description.format, "zangetsu");
  assert.equal(s.description.mediaApi, 1);
  assert.equal(s.description.info.name, "T");
  assert.deepEqual(s.description.settings.map((setting) => setting.key), ["token"]);
  assert.deepEqual(await s.invoke("getEpisodes", ["x", {}]), [{ token: "abc" }]);
  assert.deepEqual(await s.invoke("getHome", [{}]), []);
  await assert.rejects(() => s.invoke("popular", []), /popular is not supported/);
  await assert.rejects(() => s.invoke("deleteEverything", []), /unknown method/);
  s.dispose();
  assert.throws(() => load("function getInfo() { return {}; }"), /not a media source: search, getDetail, getVideoSources missing/);
});

test("registration: __mediaExtension wins over globals and a newer mediaApi is refused", async () => {
  const code = `${MINIMAL}
    var __mediaExtension = { default: { mediaApi: 1, getInfo: function () { return { name: 'SDK', lang: 'en', baseUrl: 'https://s.example', type: 'anime', version: '2' }; },
      search: function (q) { return Promise.resolve([{ id: q, title: q, url: q }]); }, getDetail: function () {}, getVideoSources: function () { return []; } } };`;
  const s = load(code);
  assert.equal(s.description.format, "sdk");
  assert.equal(s.description.info.name, "SDK");
  assert.deepEqual(await s.invoke("search", ["moon", 1, {}]), [{ id: "moon", title: "moon", url: "moon" }]);
  s.dispose();
  assert.throws(() => load(`var __mediaExtension = { mediaApi: 2, getInfo: function () {}, search: function () {}, getDetail: function () {}, getVideoSources: function () {} };`), /needs mediaApi 2/);
});

test("getVideoSources results are normalised for the players", async () => {
  const code = MINIMAL.replace(
    "function getVideoSources() { return Promise.resolve([]); }",
    `function getVideoSources() { return Promise.resolve([
      { url: 'https://c.example/master.m3u8?t=1', headers: { Referer: 'https://e.example/', Bad: null }, subtitles: [{ url: 'https://c.example/en.srt', label: 'English' }, { lang: 'x' }], subtitleSkewSeconds: 7 },
      { url: 'https://c.example/movie.mkv', kind: 'dub', quality: '1080p', audioLang: 'en' },
      { url: '' }, null
    ]); }`,
  );
  const s = load(code);
  const sources = await s.invoke("getVideoSources", ["ep", {}]);
  assert.deepEqual(sources, [
    {
      url: "https://c.example/master.m3u8?t=1",
      headers: { Referer: "https://e.example/" },
      subtitles: [{ url: "https://c.example/en.srt", lang: "English", label: "English", format: "srt", default: false }],
      subtitleSkewSeconds: 7,
      quality: "auto",
      container: "hls",
      kind: "sub",
      audioLang: null,
      label: null,
    },
    { url: "https://c.example/movie.mkv", kind: "dub", quality: "1080p", audioLang: "en", container: "mkv", headers: {}, label: null, subtitles: [] },
  ]);
  s.dispose();
});

test("timers, extractVideo and console", async () => {
  const logs = [];
  const s = load(MINIMAL, undefined, (event) => event.type === "log" && logs.push(`${event.level}:${event.message}`));
  assert.equal(await evalIn(s, `new Promise(function (resolve) { var fired = []; var t = setTimeout(function () { fired.push('cancelled'); }, 5); clearTimeout(t); setTimeout(function (a, b) { fired.push(a + b); resolve(fired.join(',')); }, 10, 'o', 'k'); })`), "ok");
  await assert.rejects(() => evalIn(s, `extractVideo("https://www.videohost.example/e/1")`), /unsupported host www\.videohost\.example/);
  await evalIn(s, `console.log("a", { b: 1 }); console.warn("w")`);
  assert.deepEqual(logs, ['info:a {"b":1}', "warn:w"]);
  s.dispose();
});

