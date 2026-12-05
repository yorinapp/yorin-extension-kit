// The base class for media sources. Override what the site supports; the defaults match what the
// apps do when a Zangetsu script leaves a function out.
import type { Headers } from "../src/http.js";
import { MediaClient } from "./http.js";
import type { Episode, HomeSection, MediaDetail, MediaInfo, MediaItem, MediaOptions, MediaType, SettingDef, VideoSource } from "./models.js";
import { prelude } from "./prelude.js";

export abstract class MediaSource {
  /** Stable lowercase id ("mysite"); also the default __SOURCE_ID. Never change it after release. */
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly lang: string;
  /** The site's default address. Sources with a base-URL setting read `baseUrl` from settings. */
  abstract readonly defaultBaseUrl: string;
  readonly type: MediaType = "anime";
  /** Shown to users; the build fills it from extension.json when left as is. */
  version = "1.0.0";

  readonly client = new MediaClient(() => this.headers());

  /** Headers sent with every request through `client`. */
  headers(): Headers {
    return {};
  }

  /** The base URL: the `baseUrl` setting when the user set one, else `defaultBaseUrl`. */
  get baseUrl(): string {
    const override = String(this.setting("baseUrl", "") ?? "").trim().replace(/\/+$/, "");
    return /^https?:\/\/[^/]+/.test(override) ? override : this.defaultBaseUrl;
  }

  /** What items carry as `sourceId`. */
  get sourceId(): string {
    try {
      return String(prelude().__SOURCE_ID || this.id);
    } catch {
      return this.id;
    }
  }

  /** A setting's value from `__settings[__SOURCE_ID]`, or `fallback`. */
  setting<T>(key: string, fallback: T): T {
    try {
      const bag = prelude().__settings?.[this.sourceId];
      const value = bag?.[key];
      return value === undefined || value === null ? fallback : (value as T);
    } catch {
      return fallback;
    }
  }

  getInfo(): MediaInfo {
    return { name: this.name, lang: this.lang, baseUrl: this.baseUrl, logo: null, type: this.type, version: this.version };
  }

  getHome(_options?: MediaOptions): Promise<HomeSection[]> {
    return Promise.resolve([]);
  }

  getHomePage(_rowId: string, _page: number, _options?: MediaOptions): Promise<MediaItem[]> {
    return Promise.resolve([]);
  }

  abstract search(query: string, page: number, options?: MediaOptions): Promise<MediaItem[]>;

  abstract getDetail(url: string, options?: MediaOptions): Promise<MediaDetail>;

  async getEpisodes(url: string, options?: MediaOptions): Promise<Episode[]> {
    return (await this.getDetail(url, options)).episodes;
  }

  abstract getVideoSources(episodeUrl: string, options?: MediaOptions): Promise<VideoSource[]>;

  getSettings(): SettingDef[] {
    return [];
  }
}
