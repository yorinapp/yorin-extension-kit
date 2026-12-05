// The media SDK: HLS master parsing and quality lists, and defineMediaExtension through the prelude.
import assert from "node:assert/strict";
import { test } from "node:test";
import { importTs } from "./sdk.mjs";
import { createMediaHost, LoadedMedia } from "../../scripts/lib/media-runner.mjs";
import * as esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const media = await importTs("sdk/media/index.ts");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Japanese",LANGUAGE="ja",DEFAULT=YES,AUTOSELECT=YES,URI="audio/ja.m3u8"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="English",LANGUAGE="en",URI="https://subs.example/en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2",AUDIO="aud"
360/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,AVERAGE-BANDWIDTH=4500000,RESOLUTION=1920x1080,FRAME-RATE=23.976,CODECS="avc1.640028,mp4a.40.2",AUDIO="aud",SUBTITLES="subs"
1080/index.m3u8?k=1
#EXT-X-STREAM-INF:BANDWIDTH=4000000,RESOLUTION=1920x1080
../alt/1080.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2500000,NAME="720"
https://other.example/720.m3u8#cell=x
`;

test("parseHlsMaster reads variants and renditions and resolves URIs", () => {
  const master = media.parseHlsMaster(MASTER, "https://cdn.example/v/abc/master.m3u8?t=9");
  assert.equal(master.isMaster, true);
  assert.equal(master.variants.length, 4);
  assert.deepEqual(master.variants[1], {
    url: "https://cdn.example/v/abc/1080/index.m3u8?k=1",
    bandwidth: 5000000,
    averageBandwidth: 4500000,
    width: 1920,
    height: 1080,
    codecs: "avc1.640028,mp4a.40.2",
    frameRate: 23.976,
    audio: "aud",
    subtitles: "subs",
    name: null,
  });
  assert.equal(master.variants[2].url, "https://cdn.example/v/alt/1080.m3u8");
  assert.equal(master.variants[3].url, "https://other.example/720.m3u8");
  assert.deepEqual(master.renditions.map((r) => [r.type, r.language, r.url, r.isDefault]), [
    ["AUDIO", "ja", "https://cdn.example/v/abc/audio/ja.m3u8", true],
    ["SUBTITLES", "en", "https://subs.example/en.m3u8", false],
  ]);
  assert.equal(media.parseHlsMaster("#EXTM3U\n#EXTINF:4,\nseg0.ts\n", "https://x.example/a.m3u8").isMaster, false);
});

test("qualitySources: auto first, one per height (highest bandwidth), tallest first, maxHeight", () => {
  const template = { container: "hls", headers: { Referer: "https://e.example/" }, kind: "sub", subtitles: [] };
  const list = media.qualitySources("https://cdn.example/v/abc/master.m3u8", MASTER, template);
  assert.deepEqual(list.map((s) => [s.quality, s.url]), [
    ["auto", "https://cdn.example/v/abc/master.m3u8"],
    ["1080p", "https://cdn.example/v/abc/1080/index.m3u8?k=1"],
    ["720p", "https://other.example/720.m3u8"],
    ["360p", "https://cdn.example/v/abc/360/index.m3u8"],
  ]);
  assert.equal(list[1].headers.Referer, "https://e.example/");
  const capped = media.qualitySources("https://cdn.example/m.m3u8", MASTER, template, { maxHeight: 720, includeAuto: false });
  assert.deepEqual(capped.map((s) => s.quality), ["720p", "360p"]);
});

test("parseAttributes handles quoted commas", () => {
  assert.deepEqual(media.parseAttributes('BANDWIDTH=1,CODECS="a,b",NAME=x'), { BANDWIDTH: "1", CODECS: "a,b", NAME: "x" });
});

test("a MediaSource bundle registers through the prelude, reads settings and the base-URL override", async () => {
  const entry = `
    import { defineMediaExtension, MediaSource, parseHtml } from "@sdk/media";
    class Demo extends MediaSource {
      id = "demo"; name = "Demo"; lang = "en"; defaultBaseUrl = "https://demo.example";
      async search(q) {
        const r = await this.client.get(this.baseUrl + "/s?q=" + q, { referer: this.baseUrl + "/", xhr: true });
        return parseHtml(r.body, r.url).select("a").map((a) => ({ id: a.attr("href"), title: a.text(), url: a.attr("abs:href") }));
      }
      async getDetail(url) { return { id: url, title: this.setting("greeting", "none"), url, episodes: [{ id: "1", number: 1, url: "e1" }] }; }
      async getVideoSources() { return [{ url: "https://c.example/a.m3u8" }]; }
    }
    export default defineMediaExtension(new Demo());`;
  const built = await esbuild.build({
    stdin: { contents: entry, resolveDir: root, loader: "ts" },
    bundle: true, format: "iife", globalName: "__mediaExtension", platform: "neutral", target: "es2020", write: false,
    tsconfig: path.join(root, "tsconfig.json"), absWorkingDir: root, logLevel: "silent",
  });
  const requests = [];
  const host = createMediaHost({
    transport: async (payload) => ({ status: 200, url: payload.url, headers: {}, body: '<a href="/w/1">One</a>' }),
    observer: (event) => event.type === "request" && requests.push(event.request),
  });
  const source = new LoadedMedia(built.outputFiles[0].text, { host, sourceId: "demo", settings: { greeting: "hi", baseUrl: "https://mirror.example/" } });
  assert.equal(source.description.format, "sdk");
  assert.equal(source.description.info.baseUrl, "https://mirror.example");
  assert.deepEqual(await source.invoke("search", ["x", 1, {}]), [{ id: "/w/1", title: "One", url: "https://mirror.example/w/1" }]);
  assert.equal(requests[0].headers.Referer, "https://mirror.example/");
  assert.equal(requests[0].headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal((await source.invoke("getDetail", ["d", {}])).title, "hi");
  assert.deepEqual((await source.invoke("getEpisodes", ["d", {}])).map((e) => e.number), [1]);
  assert.equal((await source.invoke("getVideoSources", ["e1", {}]))[0].container, "hls");
  source.dispose();
});
