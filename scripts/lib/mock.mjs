// The local mock site: a tiny HTTP server that answers for the examples' fake domains
// (*.example.invalid) from the routes in each extension's tests.json, so `npm run debug`,
// `npm run live` and `npm run fixture` can run end to end over real HTTP with `--mock`.
//
// How a request reaches it: with `--mock`, the harness's live transport sends a request for
// https://<host>.invalid/<path> to http://127.0.0.1:<port>/<path> with the header
// `X-Yorin-Mock-Host: <host>`. Browsers can open http://127.0.0.1:<port>/_/<host>/<path> instead.
// The extension never sees the rewrite: its scripts still ask for https://…example.invalid/…
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { distDir, findExtensions, readJSON } from "./extensions.mjs";

export const DEFAULT_MOCK_URL = "http://127.0.0.1:4555";
export const MOCK_HOST_HEADER = "x-yorin-mock-host";

/** The mock's base URL: `--mock <url>`, else $YORIN_MOCK_URL, else the default. */
export function mockBase(value) {
  if (typeof value === "string" && /^https?:\/\//.test(value)) return value.replace(/\/+$/, "");
  return (process.env.YORIN_MOCK_URL ?? DEFAULT_MOCK_URL).replace(/\/+$/, "");
}

/** Hosts the mock answers for. `.invalid` is reserved (RFC 2606), so it never reaches a real site. */
export const isMockHost = (host) => host === "example.invalid" || host.endsWith(".invalid");

/** Where to send a request for `url` when the mock is on: {url, headers} or null for other hosts. */
export function rewriteForMock(url, base) {
  const parsed = new URL(url);
  if (!isMockHost(parsed.hostname)) return null;
  return { url: `${base}${parsed.pathname}${parsed.search}`, headers: { "X-Yorin-Mock-Host": parsed.host } };
}

const CONTENT_TYPES = [
  [/\.json$/, "application/json; charset=utf-8"],
  [/\.m3u8$/, "application/vnd.apple.mpegurl"],
  [/\.vtt$/, "text/vtt; charset=utf-8"],
  [/\.srt$/, "text/plain; charset=utf-8"],
  [/\.xml$/, "application/xml"],
  [/\.js$/, "application/javascript"],
  [/\.png$/, "image/png"],
  [/\.jpe?g$/, "image/jpeg"],
  [/\.webp$/, "image/webp"],
  [/\.txt$/, "text/plain; charset=utf-8"],
];
const contentType = (file) => CONTENT_TYPES.find(([pattern]) => pattern.test(file))?.[1] ?? "text/html; charset=utf-8";

/** Every route of every extension's tests.json, in order (first match wins, as in the tests). */
export function loadRoutes() {
  const routes = [];
  for (const extension of findExtensions()) {
    const file = path.join(extension.dir, "tests.json");
    if (!existsSync(file)) continue;
    for (const route of readJSON(file).routes ?? []) routes.push({ ...route, pkg: extension.pkg, path: path.join(extension.dir, route.file) });
  }
  return routes;
}

const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function indexPage(routes) {
  const rows = routes
    .map((route) => {
      const url = new URL(route.url);
      const local = `/_/${url.host}${url.pathname}${url.search}`;
      return `<tr><td>${escape(route.pkg)}</td><td><a href="${escape(local)}">${escape(route.url)}</a>${route.match === "prefix" ? " <em>(prefix)</em>" : ""}</td><td>${escape(route.file)}</td></tr>`;
    })
    .join("\n");
  return `<!doctype html><meta charset="utf-8"><title>Yorin mock site</title>
<style>body{font:14px system-ui;margin:2rem}td{padding:2px 8px;border-bottom:1px solid #ddd}</style>
<h1>Yorin mock site</h1>
<p>Answers for <code>*.example.invalid</code> from the routes in each extension's <code>tests.json</code>.
Run <code>npm run debug -- manga-example popular 1 --mock</code> in another terminal.
Your built repository (after <code>npm run build</code>) is at <a href="/repo/index.json">/repo/index.json</a> and <a href="/repo/media.json">/repo/media.json</a>.</p>
<table><tr><th>Extension</th><th>URL</th><th>File</th></tr>
${rows}
</table>`;
}

/** Starts the mock server. Routes are re-read on every request, so editing a fixture needs no restart. */
export function startMock({ port = Number(new URL(mockBase()).port) || 4555, host = "127.0.0.1", log = console.log } = {}) {
  const server = createServer((request, response) => {
    const send = (status, type, body, extra = {}) => {
      response.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
      response.end(body);
    };
    try {
      const local = new URL(request.url ?? "/", `http://${host}`);
      // The built repository, as the apps would download it from the `repo` branch.
      if (local.pathname.startsWith("/repo/")) {
        const file = path.join(distDir, path.normalize(local.pathname.slice("/repo/".length)).replace(/^(\.\.[/\\])+/, ""));
        if (!file.startsWith(distDir) || !existsSync(file) || !statSync(file).isFile()) return send(404, "text/plain", "Not built: run npm run build");
        return send(200, contentType(file), readFileSync(file));
      }
      let target;
      const mockHost = request.headers[MOCK_HOST_HEADER];
      if (typeof mockHost === "string" && mockHost) target = `https://${mockHost}${local.pathname}${local.search}`;
      else if (local.pathname.startsWith("/_/")) target = `https://${local.pathname.slice(3)}${local.search}`;
      else if (local.pathname === "/") return send(200, "text/html; charset=utf-8", indexPage(loadRoutes()));
      else return send(404, "text/plain", "Unknown path: open / for the list of routes");
      const routes = loadRoutes();
      const route = routes.find((candidate) => (candidate.match === "prefix" ? target.startsWith(candidate.url) : target === candidate.url));
      if (!route) {
        log(`404 ${request.method} ${target}`);
        return send(404, "text/plain; charset=utf-8", `The mock has no route for ${target}. Add one to a tests.json.`);
      }
      log(`${route.status ?? 200} ${request.method} ${target} -> ${route.pkg}/${route.file}`);
      send(route.status ?? 200, contentType(route.file), readFileSync(route.path), route.headers ?? {});
    } catch (error) {
      send(500, "text/plain", String(error?.stack ?? error));
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}
