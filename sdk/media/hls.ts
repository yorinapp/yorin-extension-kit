// HLS master playlists (RFC 8216): variants and renditions, so a source can offer a quality menu
// from one master. Only playlists are read here; segments are never fetched.
import { HttpUrl } from "../src/url.js";
import type { VideoSource } from "./models.js";

export interface HlsVariant {
  url: string;
  bandwidth: number | null;
  averageBandwidth: number | null;
  width: number | null;
  height: number | null;
  codecs: string | null;
  frameRate: number | null;
  /** GROUP-IDs of the renditions this variant plays with. */
  audio: string | null;
  subtitles: string | null;
  /** Some CDNs put a quality name here. */
  name: string | null;
}

export interface HlsRendition {
  type: "AUDIO" | "VIDEO" | "SUBTITLES" | "CLOSED-CAPTIONS";
  groupId: string;
  name: string;
  language: string | null;
  url: string | null;
  isDefault: boolean;
  autoselect: boolean;
}

export interface HlsMaster {
  /** False for a media playlist (segments), which has no variants. */
  isMaster: boolean;
  variants: HlsVariant[];
  renditions: HlsRendition[];
}

/** `KEY=value,KEY="quoted, value"` → map. */
export function parseAttributes(list: string): Record<string, string> {
  const out: Record<string, string> = {};
  const pattern = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(list)) !== null) {
    out[match[1]] = match[2].startsWith('"') ? match[2].slice(1, -1) : match[2];
  }
  return out;
}

/** Drops "." and ".." path segments (RFC 3986 5.2.4), which HttpUrl.resolve keeps. */
function removeDotSegments(url: string): string {
  const match = /^(https?:\/\/[^/?#]*)([^?#]*)(.*)$/i.exec(url);
  if (!match) return url;
  const out: string[] = [];
  const segments = match[2].split("/");
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === "..") {
      if (out.length > 1) out.pop();
      if (last) out.push("");
    } else if (segment === ".") {
      if (last) out.push("");
    } else out.push(segment);
  });
  return match[1] + out.join("/") + match[3];
}

function resolve(uri: string, base: string): string {
  if (/^https?:\/\//i.test(uri)) return uri;
  return removeDotSegments(HttpUrl.parse(base)?.resolve(uri)?.toString() ?? uri);
}

const numberOrNull = (value: string | undefined) => (value === undefined || value === "" || Number.isNaN(Number(value)) ? null : Number(value));

export function parseHlsMaster(text: string, baseUrl: string): HlsMaster {
  const lines = String(text).split(/\r?\n/).map((line) => line.trim());
  const variants: HlsVariant[] = [];
  const renditions: HlsRendition[] = [];
  let pending: Record<string, string> | null = null;
  for (const line of lines) {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      pending = parseAttributes(line.slice("#EXT-X-STREAM-INF:".length));
    } else if (line.startsWith("#EXT-X-MEDIA:")) {
      const a = parseAttributes(line.slice("#EXT-X-MEDIA:".length));
      renditions.push({
        type: (a.TYPE ?? "AUDIO") as HlsRendition["type"],
        groupId: a["GROUP-ID"] ?? "",
        name: a.NAME ?? "",
        language: a.LANGUAGE ?? null,
        url: a.URI ? resolve(a.URI, baseUrl) : null,
        isDefault: a.DEFAULT === "YES",
        autoselect: a.AUTOSELECT === "YES",
      });
    } else if (pending && line && !line.startsWith("#")) {
      const [width, height] = (pending.RESOLUTION ?? "").split("x").map((part) => numberOrNull(part));
      variants.push({
        url: resolve(line.split("#")[0], baseUrl),
        bandwidth: numberOrNull(pending.BANDWIDTH),
        averageBandwidth: numberOrNull(pending["AVERAGE-BANDWIDTH"]),
        width: width ?? null,
        height: height ?? null,
        codecs: pending.CODECS ?? null,
        frameRate: numberOrNull(pending["FRAME-RATE"]),
        audio: pending.AUDIO ?? null,
        subtitles: pending.SUBTITLES ?? null,
        name: pending.NAME ?? null,
      });
      pending = null;
    }
  }
  return { isMaster: variants.length > 0, variants, renditions };
}

/** The variant's height for a quality label: RESOLUTION, else a numeric NAME ("1080"). */
export function variantHeight(variant: HlsVariant): number | null {
  if (variant.height) return variant.height;
  const named = /(\d{3,4})/.exec(variant.name ?? "");
  return named ? Number(named[1]) : null;
}

/** Everything of a VideoSource except url and quality. */
export type SourceTemplate = Pick<VideoSource, "container" | "headers" | "kind" | "subtitles"> & Partial<Omit<VideoSource, "url" | "quality">>;

export interface QualityOptions {
  /** Leave out renditions taller than this (1440p/2160p renditions, say). */
  maxHeight?: number;
  /** Put the adaptive master first as "auto" (default true). */
  includeAuto?: boolean;
}

/**
 * The master as "auto" plus one source per rendition height, tallest first, each a copy of
 * `template` with its own url and quality. One source per height: the highest bandwidth wins.
 */
export function qualitySources(masterUrl: string, playlist: string, template: SourceTemplate, options: QualityOptions = {}): VideoSource[] {
  const master = parseHlsMaster(playlist, masterUrl);
  const byHeight = new Map<number, HlsVariant>();
  for (const variant of master.variants) {
    const height = variantHeight(variant);
    if (!height || (options.maxHeight && height > options.maxHeight)) continue;
    const seen = byHeight.get(height);
    if (!seen || (variant.bandwidth ?? 0) > (seen.bandwidth ?? 0)) byHeight.set(height, variant);
  }
  const renditions = [...byHeight.entries()].sort((a, b) => b[0] - a[0]).map(([height, variant]): VideoSource => ({ ...template, url: variant.url, quality: `${height}p` }));
  return options.includeAuto === false ? renditions : [{ ...template, url: masterUrl, quality: "auto" } as VideoSource, ...renditions];
}
