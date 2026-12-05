// A small HTTP client for media sources over the prelude's fetch. Returns the SDK's Response, so
// `asJsoup()` and `parseAs<T>()` work as in manga sources.
import { type Headers, HttpError, type RequestBody, Response } from "../src/http.js";
import { prelude } from "./prelude.js";

export interface MediaRequestOptions {
  headers?: Headers;
  /** Shorthand for the Referer header. */
  referer?: string;
  /** Adds `X-Requested-With: XMLHttpRequest`, as the sites' own ajax calls do. */
  xhr?: boolean;
  timeoutMs?: number;
  followRedirects?: boolean;
  /** Throw on a status outside 200–299 (default `true`). */
  ensureSuccess?: boolean;
}

export class MediaClient {
  constructor(private readonly defaultHeaders: () => Headers = () => ({})) {}

  get(url: string, options: MediaRequestOptions = {}): Promise<Response> {
    return this.request("GET", url, null, options);
  }

  post(url: string, body: RequestBody | null, options: MediaRequestOptions = {}): Promise<Response> {
    return this.request("POST", url, body, options);
  }

  async request(method: string, url: string, body: RequestBody | null, options: MediaRequestOptions = {}): Promise<Response> {
    const headers: Headers = { ...this.defaultHeaders(), ...(options.headers ?? {}) };
    if (options.referer) headers.Referer = options.referer;
    if (options.xhr) headers["X-Requested-With"] = "XMLHttpRequest";
    if (body && !Object.keys(headers).some((name) => name.toLowerCase() === "content-type")) headers["Content-Type"] = body.contentType;
    const response = await prelude().fetch(url, {
      method,
      headers,
      body: body?.content ?? null,
      timeoutMs: options.timeoutMs,
      followRedirects: options.followRedirects,
    });
    if ((options.ensureSuccess ?? true) && !response.ok) throw new HttpError(`HTTP ${response.status} (${method} ${url})`);
    return new Response(response.status, response.url, response.headers, response.body);
  }

  /** The body as text, or "" on any failure except a Cloudflare/captcha check (which propagates). */
  async text(url: string, options: MediaRequestOptions = {}): Promise<string> {
    try {
      return (await this.get(url, { ensureSuccess: false, ...options })).body;
    } catch (error) {
      if ((error as Error).name === "ChallengeError") throw error;
      return "";
    }
  }

  /** The body parsed as JSON, or null on any failure except a Cloudflare/captcha check. */
  async json<T>(url: string, options: MediaRequestOptions = {}): Promise<T | null> {
    const text = await this.text(url, options);
    try {
      return JSON.parse(text || "null") as T | null;
    } catch {
      return null;
    }
  }
}
