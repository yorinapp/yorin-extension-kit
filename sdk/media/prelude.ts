// Typed access to the globals media-prelude.js defines (docs/MEDIA-HOST.md). Media sources run
// with the prelude loaded, never with the manga host's `__host.http`.

export interface PreludeResponse {
  ok: boolean;
  status: number;
  statusText: string;
  /** Lowercase names. `set-cookie` joins every Set-Cookie with ", "; `setCookie` has them apart. */
  headers: Record<string, string>;
  setCookie: string[];
  /** Final URL, after redirects. */
  url: string;
  redirected: boolean;
  body: string;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | object | null;
  /** Default 20 000, at most 60 000. */
  timeoutMs?: number;
  followRedirects?: boolean;
  responseType?: "text" | "base64";
}

export interface AesOptions {
  mode: "cbc" | "ctr" | "ecb";
  keyHex: string;
  ivHex?: string;
  dataB64: string;
  padding?: "pkcs7" | "none";
  output?: "utf8" | "base64" | "hex" | "bytes";
}

export interface Prelude {
  fetch(url: string, options?: FetchOptions): Promise<PreludeResponse>;
  setTimeout(fn: () => void, ms?: number): number;
  clearTimeout(id: number): void;
  atob(text: string): string;
  btoa(text: string): string;
  unpackJs(source: string): string;
  htmlText(html: string): string;
  absUrl(href: string, base?: string): string;
  sha256Hex(message: string): Promise<string>;
  base64ToBytes(text: string): number[];
  bytesToB64(bytes: ArrayLike<number>): string;
  bytesToHex(bytes: ArrayLike<number>): string;
  aesDecrypt(options: AesOptions & { output?: "utf8" | "base64" | "hex" }): Promise<string>;
  extractVideo(url: string): Promise<never>;
  __SOURCE_ID: string;
  __settings: Record<string, Record<string, unknown>>;
}

/** The prelude's globals, or a clear error when it is not loaded (for example in a unit test). */
export function prelude(): Prelude {
  const g = globalThis as unknown as Partial<Prelude>;
  if (typeof g.fetch !== "function" || typeof g.unpackJs !== "function") {
    throw new Error("The media prelude is not loaded here (media sources run after media-prelude.js)");
  }
  return g as Prelude;
}
