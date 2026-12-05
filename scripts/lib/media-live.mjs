// `npm run live` for media sources: search → detail → episode 1 → video sources on the real site,
// through the real prelude. A Cloudflare or captcha check is reported, never bypassed.
//
// --probe also looks at what the player would get (the survey): the master playlist's codecs,
// one ranged request for the first segment with and without the source's Referer/Origin (to see
// whether the CDN needs them) and the first subtitle file's format. --save keeps every response
// of the run (not the probe's) as fixtures and adds their routes to tests.json.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readJSON } from "./extensions.mjs";
import { CloudflareError, liveTransport } from "./host/transports.mjs";
import { parseHlsMasterLite } from "./hls-lite.mjs";
import { createMediaHost, LoadedMedia, SEGMENT_PATTERN } from "./media-runner.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

async function step(report, label, run, describe) {
  const started = Date.now();
  try {
    const result = await run();
    report.push(`  ok    ${label.padEnd(12)} ${describe(result)} (${Date.now() - started} ms)`);
    return result;
  } catch (error) {
    const blocked = error instanceof CloudflareError || /^challenge:/.test(error.message);
    report.push(`  ${blocked ? "CF  " : "FAIL"}  ${label.padEnd(12)} ${error.message.split("\n")[0]}`);
    throw Object.assign(new Error(error.message.split("\n")[0]), { blocked, reported: true });
  }
}

/** One ranged GET; returns status, the first bytes and a container guess. Never reads a whole segment. */
async function peek(url, headers) {
  try {
    const response = await fetch(url, { headers: { "User-Agent": UA, ...headers, Range: "bytes=0-2047" }, signal: AbortSignal.timeout(15000) });
    const reader = response.body?.getReader();
    let bytes = Buffer.alloc(0);
    while (reader && bytes.length < 2048) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes = Buffer.concat([bytes, Buffer.from(value)]);
    }
    await reader?.cancel().catch(() => {});
    return { status: response.status, type: response.headers.get("content-type") ?? "", bytes };
  } catch (error) {
    return { status: 0, type: "", bytes: Buffer.alloc(0), error: error.message };
  }
}

const TS_STREAM_TYPES = { 0x1b: "H.264", 0x24: "HEVC", 0x0f: "AAC", 0x11: "AAC-LATM", 0x03: "MP3", 0x04: "MP3", 0x81: "AC-3", 0x87: "E-AC-3", 0x15: "ID3" };

/** Stream types from the first PMT in an MPEG-TS start (ISO 13818-1 2.4.4.8). */
function tsCodecs(bytes, offset) {
  for (let at = offset; at + 188 <= bytes.length; at += 188) {
    if (bytes[at] !== 0x47 || !(bytes[at + 1] & 0x40)) continue;
    let p = at + 4;
    if ((bytes[at + 3] & 0x30) === 0x30) p += 1 + bytes[at + 4];
    p += 1 + bytes[p]; // pointer field
    if (bytes[p] !== 0x02) continue; // PMT table id
    const sectionEnd = p + 3 + (((bytes[p + 1] & 0x0f) << 8) | bytes[p + 2]) - 4;
    let q = p + 12 + (((bytes[p + 10] & 0x0f) << 8) | bytes[p + 11]);
    const found = [];
    while (q + 5 <= sectionEnd && q + 5 <= at + 188) {
      found.push(TS_STREAM_TYPES[bytes[q]] ?? `type 0x${bytes[q].toString(16)}`);
      q += 5 + (((bytes[q + 3] & 0x0f) << 8) | bytes[q + 4]);
    }
    if (found.length) return found.join(" + ");
  }
  return null;
}

function sniff(bytes) {
  if (bytes.length === 0) return "empty";
  const tsAt = bytes.indexOf(0x47);
  if (bytes[0] === 0x47 && (bytes.length < 189 || bytes[188] === 0x47)) {
    const codecs = tsCodecs(bytes, 0);
    return codecs ? `MPEG-TS (${codecs})` : "MPEG-TS";
  }
  const box = bytes.subarray(4, 8).toString("latin1");
  if (["ftyp", "styp", "moof", "sidx", "moov"].includes(box)) return `fMP4 (${box})`;
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    if (tsAt > 0 && bytes[tsAt + 188] === 0x47) return `MPEG-TS behind a fake PNG header${tsCodecs(bytes, tsAt) ? ` (${tsCodecs(bytes, tsAt)})` : ""}`;
    return "PNG";
  }
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "Matroska/WebM";
  if (bytes.subarray(0, 3).toString("latin1") === "ID3") return "ID3 (packed audio)";
  if (bytes.subarray(0, 7).toString("latin1") === "#EXTM3U") return "playlist";
  return `unknown (${bytes.subarray(0, 8).toString("hex")})`;
}

async function text(url, headers) {
  const response = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.text(), url: response.url };
}

/** What the player would get for one source: codecs, segment format, whether headers matter. */
export async function probeSource(source) {
  const out = [];
  const headers = source.headers ?? {};
  const bare = Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(referer|origin)$/i.test(name)));
  if (source.container !== "hls") {
    const withHeaders = await peek(source.url, headers);
    const without = await peek(source.url, bare);
    out.push(`file: ${sniff(withHeaders.bytes)}, ${withHeaders.status} with Referer, ${without.status} without`);
    return out;
  }
  const master = await text(source.url, headers);
  const masterBare = await text(source.url, bare).catch((error) => ({ status: `error ${error.message}` }));
  out.push(`playlist: ${master.status} with Referer, ${masterBare.status} without`);
  let mediaUrl = source.url;
  let media = master;
  const parsed = parseHlsMasterLite(master.body, master.url);
  if (parsed.variants.length) {
    const codecs = [...new Set(parsed.variants.map((variant) => variant.codecs).filter(Boolean))];
    out.push(`variants: ${parsed.variants.map((variant) => variant.resolution ?? variant.name ?? "?").join(", ")}; codecs: ${codecs.join(" | ") || "not listed"}`);
    const groups = parsed.media.map((rendition) => `${rendition.type}:${rendition.language ?? rendition.name}`);
    if (groups.length) out.push(`renditions: ${groups.join(", ")}`);
    const lowest = [...parsed.variants].sort((a, b) => (a.bandwidth ?? 0) - (b.bandwidth ?? 0))[0];
    mediaUrl = lowest.url;
    media = await text(mediaUrl, headers);
  }
  const lines = media.body.split(/\r?\n/);
  const key = lines.find((line) => line.startsWith("#EXT-X-KEY"));
  const map = lines.find((line) => line.startsWith("#EXT-X-MAP"));
  if (key) out.push(`encryption: ${/METHOD=([^,]+)/.exec(key)?.[1]}`);
  const segment = lines.find((line) => line && !line.startsWith("#"));
  const target = map ? new URL(/URI="([^"]+)"/.exec(map)[1], mediaUrl).href : segment ? new URL(segment, mediaUrl).href : null;
  if (!target) {
    out.push(`media playlist: ${media.status}, no segments found`);
    return out;
  }
  const withHeaders = await peek(target, headers);
  const without = await peek(target, bare);
  out.push(`${map ? "init segment" : "first segment"} (${new URL(target).host}): ${sniff(withHeaders.bytes)}; ${withHeaders.status} with Referer, ${without.status} without${withHeaders.error ? ` (${withHeaders.error})` : ""}`);
  return out;
}

async function probeSubtitle(subtitle, headers) {
  const bare = Object.fromEntries(Object.entries(headers ?? {}).filter(([name]) => !/^(referer|origin)$/i.test(name)));
  const withHeaders = await peek(subtitle.url, headers);
  const without = await peek(subtitle.url, bare);
  const head = withHeaders.bytes.toString("utf8").replace(/^\ufeff/, "");
  const format = head.startsWith("WEBVTT") ? "WebVTT" : /^\[Script Info\]/.test(head) ? "ASS" : /^\d+\r?\n\d\d:\d\d/.test(head) ? "SRT" : `unknown (${head.slice(0, 20).replace(/\s+/g, " ")})`;
  return `subtitle ${subtitle.lang}: ${format}, ${withHeaders.status} with Referer, ${without.status} without`;
}

function fixtureName(url, contentType, used) {
  const parsed = new URL(url);
  const clean = (text, max) => text.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, max);
  const host = parsed.host.replace(/^www\./, "").split(".")[0];
  const tail = parsed.pathname.split("/").filter(Boolean).slice(-2).join("-");
  const query = [...parsed.searchParams.values()].join("-");
  const base = [host, clean(tail, 40), clean(query, 20)].filter(Boolean).join("-");
  const ext = /json/.test(contentType) ? "json" : /mpegurl/i.test(contentType) || /\.m3u8/.test(parsed.pathname) ? "m3u8" : /vtt/.test(contentType) ? "vtt" : /xml/.test(contentType) ? "xml" : "html";
  let name = `${base}.${ext}`;
  for (let n = 2; used.has(name); n++) name = `${base}-${n}.${ext}`;
  used.add(name);
  return name;
}

/** Saves the run's responses as fixtures and adds routes to tests.json (existing routes win). */
function saveFixtures(extension, responses) {
  const file = path.join(extension.dir, "tests.json");
  const spec = existsSync(file) ? readJSON(file) : { routes: [], media: [] };
  spec.routes ??= [];
  const dir = path.join(extension.dir, "fixtures");
  mkdirSync(dir, { recursive: true });
  const used = new Set(spec.routes.map((route) => path.basename(route.file)));
  let added = 0;
  for (const { url, status, headers, body } of responses) {
    if (spec.routes.some((route) => route.url === url) || SEGMENT_PATTERN.test(url.split("?")[0])) continue;
    const name = fixtureName(url, headers["content-type"] ?? "", used);
    writeFileSync(path.join(dir, name), body);
    spec.routes.push({ url, file: `fixtures/${name}`, ...(status !== 200 ? { status } : {}) });
    added++;
  }
  writeFileSync(file, JSON.stringify(spec, null, 2) + "\n");
  return added;
}

/**
 * Runs the live flow for one media script. `code` is the bundle or raw script, `query` what to
 * search. Returns {status, report, sources}.
 */
export async function liveMedia({ code, filename, sourceId, query, episode = 1, probe = false, save = null, settings = {}, mock = null }) {
  const report = [];
  const responses = [];
  let requests = 0;
  const host = createMediaHost({
    transport: liveTransport({ passChallenges: true, mock }),
    observer: (event) => {
      if (event.type === "request") requests++;
      if (event.type === "response") {
        // Requests go out exactly as given, so the saved route is the URL the script asked for.
        responses.push({ url: event.payload.url.split("#")[0], status: event.response.status, headers: Object.fromEntries(Object.entries(event.response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])), body: event.response.body });
      }
    },
  });
  const loaded = new LoadedMedia(code, { host, sourceId, settings, filename });
  const info = loaded.description.info;
  let status = "ok";
  let sources = [];
  try {
    const results = await step(report, "search", () => loaded.invoke("search", [query, 1, {}]), (list) => `${list.length} result(s) for "${query}"`);
    const first = results[0];
    if (!first) throw Object.assign(new Error("search returned nothing"), { blocked: false });
    report.push(`        first: ${first.title} (${first.url})`);
    const detail = await step(report, "getDetail", () => loaded.invoke("getDetail", [first.url, {}]), (d) => `${d.title}, ${d.episodes?.length ?? 0} episode(s), malId ${d.malId ?? "none"}`);
    const ep = (detail.episodes ?? []).find((candidate) => candidate.number === episode) ?? detail.episodes?.[0];
    if (!ep) throw Object.assign(new Error("no episodes"), { blocked: false });
    report.push(`        episode: ${ep.number} ${ep.title ?? ""} (${ep.url.slice(0, 100)})`);
    sources = await step(report, "videoSources", () => loaded.invoke("getVideoSources", [ep.url, {}]), (list) => `${list.length} source(s): ${list.map((s) => `${s.container}/${s.quality}/${s.kind}`).join(", ")}`);
    for (const source of sources.slice(0, 4)) {
      report.push(`        ${source.container} ${source.quality} ${source.kind} ${source.url.slice(0, 110)}`);
      report.push(`          headers: ${Object.keys(source.headers).join(", ") || "none"}; subtitles: ${source.subtitles.map((s) => `${s.lang}(${s.format})`).join(", ") || "none"}`);
    }
    if (probe && mock) report.push("  probe skipped: the mock site has no media segments");
    else if (probe && sources[0]) {
      try {
        for (const line of await probeSource(sources[0])) report.push(`  probe ${line}`);
        const subtitle = sources[0].subtitles?.[0];
        if (subtitle) report.push(`  probe ${await probeSubtitle(subtitle, sources[0].headers)}`);
      } catch (error) {
        report.push(`  probe failed: ${error.message}`);
      }
    }
  } catch (error) {
    status = error.blocked ? "blocked" : "failed";
    if (!error.reported) report.push(`  FAIL  ${error.message}`);
  } finally {
    loaded.dispose();
  }
  if (save) report.push(`  saved ${saveFixtures(save, responses)} fixture(s) to ${path.relative(process.cwd(), save.dir)}/fixtures`);
  return { status, info, report, requests, sources };
}
