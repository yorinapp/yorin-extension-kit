// The Node harness for media sources (mediaApi 1). A fake `__mediaHost` (docs/MEDIA-HOST.md)
// runs the real media-prelude.js and the source's script in a fresh JavaScript context, as the
// apps do, so an SDK bundle and a raw Zangetsu script are tested the same way.
import { createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { checkExpectations } from "./expect.mjs";
import { root } from "./extensions.mjs";
import { hostElement, parseDocument } from "./host/html.mjs";

export const MEDIA_API = 1;
export const PRELUDE_FILE = path.join(root, "sdk/media/media-prelude.js");
export const PRELUDE_HASH_FILE = path.join(root, "sdk/media/media-prelude.sha256");
export const MEDIA_CALLS = ["getInfo", "getHome", "getHomePage", "search", "getDetail", "getEpisodes", "getVideoSources", "getSettings"];
export const MEDIA_EXPECTATIONS = [
  "minResults",
  "firstTitleMatches",
  "titleMatches",
  "hasEpisodes",
  "malId",
  "count",
  "monotonic",
  "someHls",
  "headersHaveReferer",
  "subtitleLangs",
  "paths",
  "error",
];
/** Segment and media file extensions. Sources must never fetch these: the player does. */
export const SEGMENT_PATTERN = /\.(ts|m4s|aac|m4a|m4v|mp4|fmp4|cmfv|cmfa|mkv|webm)(?:[?#]|$)/i;

export const readPrelude = () => readFileSync(PRELUDE_FILE, "utf8");

const lowerKeys = (headers = {}) => Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value)]));

/**
 * A Node `__mediaHost`. HTTP goes to `transport` (fixtures or the network, the same transports as
 * the manga harness); timers are Node timers; AES is node:crypto; HTML is the harness's parse5 tree.
 */
export function createMediaHost({ transport, observer = () => {} }) {
  const timers = new Map();
  let nextTimer = 1;
  return {
    apiLevel: MEDIA_API,

    http(requestJSON, callback) {
      let request;
      try {
        request = JSON.parse(requestJSON);
      } catch (error) {
        callback(`Invalid HTTP request: ${error.message}`, null);
        return;
      }
      // The manga transports' payload shape, plus the media fields they understand.
      const payload = {
        source: 0,
        url: request.url,
        method: request.method ?? "GET",
        headers: request.headers ?? {},
        body: request.body ?? null,
        bodyBase64: null,
        fetch: null,
        initiator: null,
        cookies: [],
        rateLimit: null,
        followRedirects: request.followRedirects !== false,
        timeoutMs: request.timeoutMs,
      };
      observer({ type: "request", payload, request });
      const started = Date.now();
      Promise.resolve()
        .then(() => transport(payload))
        .then(
          (response) => {
            const bytes = Buffer.isBuffer(response.body) ? response.body : Buffer.from(response.body ?? "", "utf8");
            observer({ type: "response", payload, response: { ...response, body: bytes }, ms: Date.now() - started });
            const headers = lowerKeys(response.headers);
            delete headers["set-cookie"];
            callback(
              null,
              JSON.stringify({
                status: response.status,
                statusText: response.statusText ?? "",
                url: response.url || request.url,
                headers,
                setCookie: response.setCookie ?? [],
                body: request.responseType === "base64" ? bytes.toString("base64") : bytes.toString("utf8"),
              }),
            );
          },
          (error) => {
            observer({ type: "error", payload, error });
            callback(error instanceof Error ? error.message : String(error), null);
          },
        );
    },

    setTimer(ms, callback) {
      const id = nextTimer++;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          callback();
        }, ms),
      );
      return id;
    },

    clearTimer(id) {
      clearTimeout(timers.get(id));
      timers.delete(id);
    },

    aes(requestJSON) {
      try {
        const { mode, keyHex, ivHex, dataB64, padding } = JSON.parse(requestJSON);
        const key = Buffer.from(keyHex, "hex");
        const bits = key.length * 8;
        const iv = mode === "ecb" ? null : Buffer.from(ivHex, "hex");
        const decipher = createDecipheriv(`aes-${bits}-${mode}`, key, iv);
        decipher.setAutoPadding(mode !== "ctr" && padding !== "none");
        const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]);
        return JSON.stringify({ dataB64: plain.toString("base64") });
      } catch (error) {
        return JSON.stringify({ error: error.message });
      }
    },

    log(level, message) {
      observer({ type: "log", level, message });
    },

    parseHtml(html, baseUri) {
      return hostElement(parseDocument(html, baseUri));
    },

    dispose() {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    },
  };
}

const CONTENT_TYPES = [
  [/\.json$/, "application/json"],
  [/\.m3u8$/, "application/vnd.apple.mpegurl"],
  [/\.vtt$/, "text/vtt"],
  [/\.xml$/, "application/xml"],
  [/\.js$/, "application/javascript"],
];

/**
 * tests.json routes for media: exact URL or `"match": "prefix"`, fragment ignored, optional
 * `status` and `headers`; everything else is a 404. `rewrite` maps URL prefixes first (the compat
 * suite uses it when upstream still requests a site's old domain). A segment request fails the
 * case: sources hand segments to the player and never fetch them.
 */
export function mediaFixtureTransport(routes, directory, { rewrite = {} } = {}) {
  const loaded = routes.map((route) => ({ ...route, data: readFileSync(path.join(directory, route.file)) }));
  return async (payload) => {
    let url = payload.url.split("#")[0];
    for (const [from, to] of Object.entries(rewrite)) if (url.startsWith(from)) url = to + url.slice(from.length);
    if (SEGMENT_PATTERN.test(url.split("?")[0])) throw new Error(`segment requested: ${url} (sources must never fetch media segments)`);
    const route = loaded.find((candidate) => (candidate.match === "prefix" ? url.startsWith(candidate.url) : url === candidate.url));
    if (!route) return { status: 404, url, headers: { "content-type": "text/plain" }, body: `No fixture for ${url}`, unmatched: true };
    const type = CONTENT_TYPES.find(([pattern]) => pattern.test(route.file))?.[1] ?? "text/html; charset=utf-8";
    return { status: route.status ?? 200, url, headers: { "content-type": type, ...(route.headers ?? {}) }, body: route.data, route };
  };
}

/** A media source loaded the way the apps load one: prelude, then the script, in a fresh context. */
export class LoadedMedia {
  constructor(code, { host, sourceId, settings = {}, filename = `${sourceId}.js` }) {
    // Only ECMAScript built-ins, the bridge and the two globals the host sets.
    const context = vm.createContext({ __mediaHost: host, __SOURCE_ID: sourceId, __settings: { [sourceId]: settings } });
    vm.runInContext(readPrelude(), context, { filename: "media-prelude.js" });
    vm.runInContext(code, context, { filename });
    this.context = context;
    this.host = host;
    this.runtime = context.__mediaRuntime;
    this.description = JSON.parse(this.runtime.describe());
  }

  invoke(method, args = []) {
    return new Promise((resolve, reject) => {
      this.runtime.invoke(method, JSON.stringify(args), (error, json) => {
        if (error !== null && error !== undefined) reject(new Error(error));
        else resolve(JSON.parse(json ?? "null"));
      });
    });
  }

  dispose() {
    this.host.dispose?.();
  }
}

/** Default arguments, so a tests.json case can give only what matters. */
export function mediaArgs(call, args = []) {
  switch (call) {
    case "search":
      return [args[0] ?? "", args[1] ?? 1, args[2] ?? {}];
    case "getHome":
      return [args[0] ?? {}];
    case "getHomePage":
      return [args[0] ?? "", args[1] ?? 2, args[2] ?? {}];
    case "getDetail":
    case "getEpisodes":
      return [args[0] ?? "", args[1] ?? {}];
    case "getVideoSources":
      return [args[0] ?? "", args[1] ?? {}];
    default:
      return args;
  }
}

const headerValue = (headers, name) => Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1];

/** Checks a media case's `expect`; returns failure messages (empty when everything matches). */
export function checkMediaExpectations(call, result, expect) {
  const failures = [];
  const list = Array.isArray(result) ? result : null;
  const episodes = call === "getDetail" ? (result?.episodes ?? []) : call === "getEpisodes" ? (list ?? []) : null;
  for (const [name, wanted] of Object.entries(expect)) {
    switch (name) {
      case "minResults":
        if (!list || list.length < wanted) failures.push(`expected at least ${wanted} result(s), got ${list ? list.length : JSON.stringify(result)?.slice(0, 80)}`);
        break;
      case "firstTitleMatches":
        if (!new RegExp(wanted, "i").test(list?.[0]?.title ?? "")) failures.push(`first title ${JSON.stringify(list?.[0]?.title)} does not match /${wanted}/i`);
        break;
      case "titleMatches":
        if (!new RegExp(wanted, "i").test(result?.title ?? "")) failures.push(`title ${JSON.stringify(result?.title)} does not match /${wanted}/i`);
        break;
      case "hasEpisodes":
        if (Boolean(episodes?.length) !== Boolean(wanted)) failures.push(`expected ${wanted ? "episodes" : "no episodes"}, got ${episodes?.length ?? 0}`);
        break;
      case "malId":
        if (result?.malId !== wanted) failures.push(`malId = ${JSON.stringify(result?.malId)}, expected ${wanted}`);
        break;
      case "count":
        if ((episodes ?? list)?.length !== wanted) failures.push(`expected ${wanted} item(s), got ${(episodes ?? list)?.length}`);
        break;
      case "monotonic": {
        const numbers = (episodes ?? []).map((episode) => episode.number);
        const bad = numbers.findIndex((value, index) => index > 0 && !(value > numbers[index - 1]));
        if (wanted && (numbers.length === 0 || bad >= 0)) failures.push(`episode numbers are not increasing${bad >= 0 ? ` at index ${bad} (${numbers[bad - 1]} → ${numbers[bad]})` : " (no episodes)"}`);
        break;
      }
      case "someHls":
        if (Boolean(list?.some((source) => source.container === "hls")) !== Boolean(wanted)) failures.push(`expected ${wanted ? "an" : "no"} HLS source; containers: ${(list ?? []).map((source) => source.container).join(", ")}`);
        break;
      case "headersHaveReferer":
        if (wanted && !(list?.length && list.every((source) => headerValue(source.headers, "referer")))) failures.push("every source should carry a Referer header");
        break;
      case "subtitleLangs": {
        const langs = new Set((list ?? []).flatMap((source) => (source.subtitles ?? []).map((subtitle) => subtitle.lang)));
        const missing = wanted.filter((lang) => !langs.has(lang));
        if (missing.length) failures.push(`missing subtitle language(s) ${missing.join(", ")}; have ${[...langs].join(", ") || "none"}`);
        break;
      }
      case "paths":
        failures.push(...checkExpectations(result, wanted));
        break;
      case "error":
        break;
      default:
        failures.push(`unknown expectation ${name} (known: ${MEDIA_EXPECTATIONS.join(", ")})`);
    }
  }
  return failures;
}

/**
 * Runs one `media` case of a tests.json against its fixtures. `code` is the script to load (a
 * built bundle or a raw Zangetsu file). Returns {failures, events}.
 */
export async function runMediaCase({ code, filename, sourceId, directory, routes, testCase, rewrite }) {
  const events = [];
  const host = createMediaHost({ transport: mediaFixtureTransport(routes, directory, { rewrite }), observer: (event) => events.push(event) });
  let failures;
  let loaded;
  try {
    if (!MEDIA_CALLS.includes(testCase.call)) throw new Error(`unknown call ${testCase.call} (known: ${MEDIA_CALLS.join(", ")})`);
    loaded = new LoadedMedia(code, { host, sourceId, settings: testCase.settings ?? {}, filename });
    const expect = testCase.expect ?? {};
    let result;
    try {
      result = await loaded.invoke(testCase.call, mediaArgs(testCase.call, testCase.args));
    } catch (error) {
      if (expect.error && new RegExp(expect.error, "i").test(error.message)) return { failures: [], events };
      throw error;
    }
    failures = expect.error ? [`expected an error matching /${expect.error}/i, got a result`] : checkMediaExpectations(testCase.call, result, expect);
    const segments = events.filter((event) => event.type === "error" && /segment requested/.test(event.error?.message ?? ""));
    for (const event of segments) failures.push(event.error.message);
  } catch (error) {
    failures = [`${testCase.call} failed: ${error.message.split("\n")[0]}`];
  } finally {
    loaded?.dispose();
    host.dispose();
  }
  return { failures, events };
}

/** Prints a failing case's unrouted requests (and every request with `verbose`). */
export function reportMediaEvents(events, verbose) {
  const lines = [];
  for (const event of events) {
    if (event.type === "response" && event.response.unmatched) lines.push(`no route for ${event.payload.method} ${event.payload.url}`);
    else if (verbose && event.type === "response") lines.push(`${event.payload.method} ${event.payload.url} -> ${event.response.status}${event.response.route ? ` (${event.response.route.file})` : ""}`);
    else if (verbose && event.type === "log") lines.push(`log.${event.level}: ${event.message}`);
  }
  return lines;
}
