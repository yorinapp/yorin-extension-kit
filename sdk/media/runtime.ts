// defineMediaExtension: what a media bundle exports. The build wraps the default export as
// `__mediaExtension`, and media-prelude.js registers it in place of Zangetsu's global functions.
import type { MediaSource } from "./source.js";

/** Must match MEDIA_API in media-prelude.js and the apps. */
export const MEDIA_API = 1;

export interface MediaExtensionExports {
  mediaApi: number;
  source: MediaSource;
  getInfo: MediaSource["getInfo"];
  getHome: MediaSource["getHome"];
  getHomePage: MediaSource["getHomePage"];
  search: MediaSource["search"];
  getDetail: MediaSource["getDetail"];
  getEpisodes: MediaSource["getEpisodes"];
  getVideoSources: MediaSource["getVideoSources"];
  getSettings: MediaSource["getSettings"];
}

/** An entry file does `export default defineMediaExtension(new MySource())`. */
export function defineMediaExtension(source: MediaSource): MediaExtensionExports {
  return {
    mediaApi: MEDIA_API,
    source,
    getInfo: () => source.getInfo(),
    getHome: (options) => source.getHome(options),
    getHomePage: (rowId, page, options) => source.getHomePage(rowId, page, options),
    search: (query, page, options) => source.search(String(query ?? ""), Number(page) || 1, options),
    getDetail: (url, options) => source.getDetail(String(url), options),
    getEpisodes: (url, options) => source.getEpisodes(String(url), options),
    getVideoSources: (episodeUrl, options) => source.getVideoSources(String(episodeUrl), options),
    getSettings: () => source.getSettings(),
  };
}
