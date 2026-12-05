// The files `npm run new` writes for a manga source without a theme: the standard layout
// (docs/API.md#the-layout) with working placeholder code for an HTML site. Every
// line a contributor must change is marked `TODO(new)`; `npm run validate` fails while one is left.

export const TODO_MARKER = "TODO(new)";
const DOCS = "docs/API.md";

/**
 * @param {object} options
 * @param {string} options.header        first-line text after "// " naming the site, without the role
 * @param {string} options.className
 * @param {string} options.sourceFields  the class's name/lang/baseUrl/id lines
 * @param {string} options.langsConst    the LANGS constant for one-source-per-language extensions, or ""
 * @param {string} options.sourcesList   what defineExtension receives
 * @returns {Record<string, string>} file name → content
 */
export function standaloneFiles({ header, className, sourceFields, langsConst, sourcesList }) {
  const head = (role) => `// ${header}: ${role}`;

  const indexTs = `${head("the source class.")}
//
// The flow only: each call builds its URL in api.ts, fetches it with this.client and hands the
// response to parse.ts. Filters are in filters.ts, settings in settings.ts. Each method links to
// the section of ${DOCS} that explains it; examples/manga-example is a finished example.
import {
  defineExtension,
  Fetch,
  type FilterList,
  KeiSource,
  type MangasPage,
  type Page,
  type PreferenceScreen,
  type SChapter,
  type SManga,
  SMangaUpdate,
} from "@sdk";
import { chapterListUrl, latestUpdatesUrl, mangaDetailsUrl, pageListUrl, popularMangaUrl, searchMangaUrl } from "./api";
import { getFilterList } from "./filters";
import { chapterListParse, mangaDetailsParse, pageListParse, searchMangaParse } from "./parse";
import * as settings from "./settings";
${langsConst}
class ${className} extends KeiSource {
${sourceFields}

  // Rate limits, cookies and headers for every request: ${DOCS}#rate-limits-headers-cookies
  // protected override configureClient(builder: ClientBuilder): void {
  //   builder.rateLimit(2, seconds(1));
  // }

  // ============================== Popular ===============================
  // ${DOCS}#popular-and-latest

  async getPopularManga(page: number): Promise<MangasPage> {
    const document = (await this.client.get(popularMangaUrl(this.baseUrl, page), Fetch.DOCUMENT)).asJsoup();
    return searchMangaParse(document);
  }

  // =============================== Latest ===============================
  // ${DOCS}#popular-and-latest (a site without a latest list: \`override readonly supportsLatest = false\`)

  async getLatestUpdates(page: number): Promise<MangasPage> {
    const document = (await this.client.get(latestUpdatesUrl(this.baseUrl, page), Fetch.DOCUMENT)).asJsoup();
    return searchMangaParse(document);
  }

  // =============================== Search ===============================
  // ${DOCS}#search

  async getSearchMangaList(page: number, query: string, filters: FilterList): Promise<MangasPage> {
    const document = (await this.client.get(searchMangaUrl(this.baseUrl, page, query, filters), Fetch.DOCUMENT)).asJsoup();
    return searchMangaParse(document);
  }

  // A pasted link opens the manga: ${DOCS}#opening-a-manga-from-a-url-deep-links
  // protected override async getMangaByUrl(url: HttpUrl): Promise<SManga | null> { … }

  // ======================== Details and chapters ========================
  // ${DOCS}#details-and-chapters

  async fetchMangaUpdate(manga: SManga, chapters: SChapter[], fetchDetails: boolean, fetchChapters: boolean): Promise<SMangaUpdate> {
    const [updatedManga, updatedChapters] = await Promise.all([
      fetchDetails ? this.getMangaDetails(manga) : Promise.resolve(manga),
      fetchChapters ? this.getChapterList(manga) : Promise.resolve(chapters),
    ]);
    return new SMangaUpdate(updatedManga, updatedChapters);
  }

  private async getMangaDetails(manga: SManga): Promise<SManga> {
    const document = (await this.client.get(mangaDetailsUrl(this.baseUrl, manga.url), Fetch.DOCUMENT)).asJsoup();
    return mangaDetailsParse(document);
  }

  private async getChapterList(manga: SManga): Promise<SChapter[]> {
    const document = (await this.client.get(chapterListUrl(this.baseUrl, manga.url), Fetch.DOCUMENT)).asJsoup();
    return chapterListParse(document);
  }

  // =============================== Pages ================================
  // ${DOCS}#pages (headers for images: #image-requests, scrambled images: #scrambled-images-image-interceptors)

  async getPageList(chapter: SChapter): Promise<Page[]> {
    const document = (await this.client.get(pageListUrl(this.baseUrl, chapter.url), Fetch.DOCUMENT)).asJsoup();
    return pageListParse(document);
  }

  // ========================= Filters and settings =========================
  // ${DOCS}#filters and ${DOCS}#settings-preferences

  override getFilterList(): FilterList {
    return getFilterList();
  }

  override setupPreferenceScreen(screen: PreferenceScreen): void {
    settings.setupPreferenceScreen(screen);
  }
}

export default defineExtension(${sourcesList});
`;

  const apiTs = `${head("request URLs.")}
//
// One function per request the source makes, pure (no fetching): they take what the URL needs
// and return it.
import { type FilterList, type HttpUrl, toHttpUrl } from "@sdk";
import { isUriFilter } from "./filters";

// ${DOCS}#popular-and-latest
export function popularMangaUrl(baseUrl: string, page: number): HttpUrl {
  return toHttpUrl(\`\${baseUrl}/popular\`).newBuilder().addQueryParameter("page", String(page)).build(); // ${TODO_MARKER}: the site's popular list
}

export function latestUpdatesUrl(baseUrl: string, page: number): HttpUrl {
  return toHttpUrl(\`\${baseUrl}/latest\`).newBuilder().addQueryParameter("page", String(page)).build(); // ${TODO_MARKER}: the site's latest updates
}

// ${DOCS}#search
export function searchMangaUrl(baseUrl: string, page: number, query: string, filters: FilterList): HttpUrl {
  const url = toHttpUrl(\`\${baseUrl}/search\`).newBuilder(); // ${TODO_MARKER}: the site's search
  url.addQueryParameter("q", query);
  url.addQueryParameter("page", String(page));
  for (const filter of filters) {
    if (isUriFilter(filter)) filter.addToUri(url);
  }
  return url.build();
}

// ${DOCS}#details-and-chapters
export function mangaDetailsUrl(baseUrl: string, mangaUrl: string): string {
  return baseUrl + mangaUrl;
}

export function chapterListUrl(baseUrl: string, mangaUrl: string): string {
  return baseUrl + mangaUrl; // ${TODO_MARKER}: often the details page; some sites have a separate list
}

// ${DOCS}#pages
export function pageListUrl(baseUrl: string, chapterUrl: string): string {
  return baseUrl + chapterUrl;
}
`;

  const parseTs = `${head("the site's responses → SManga, SChapter and Page.")}
//
// Pure functions from a parsed page (or a DTO from dto.ts) to the models: no requests, no
// settings lookups (pass what they need as arguments). Every selector below is a placeholder.
import { type Document, type Element, MangasPage, Page, parseDate, SChapter, SManga } from "@sdk";

// ${DOCS}#popular-and-latest

/** Popular, latest and search share one list layout on most sites; split it when they differ. */
export function searchMangaParse(document: Document): MangasPage {
  const mangas = document.select("div.manga-card").map(searchMangaFromElement); // ${TODO_MARKER}: one entry of the list
  const hasNextPage = document.selectFirst("a.next") !== null; // ${TODO_MARKER}: the next-page link
  return new MangasPage([...mangas], hasNextPage);
}

function searchMangaFromElement(element: Element): SManga {
  const manga = SManga.create();
  const link = element.expectFirst("a");
  manga.setUrlWithoutDomain(link.absUrl("href")); // store paths, not full URLs
  manga.title = link.text();
  manga.thumbnail_url = element.selectFirst("img")?.absUrl("src") ?? null;
  return manga;
}

// ${DOCS}#details-and-chapters

export function mangaDetailsParse(document: Document): SManga {
  const manga = SManga.create();
  manga.title = document.expectFirst("h1").text(); // ${TODO_MARKER}: the details selectors
  manga.author = document.selectFirst(".author")?.text() ?? null;
  manga.description = document.selectFirst(".description")?.text() ?? null;
  manga.genre = document.select(".genres a").eachText().join(", ");
  manga.status = parseStatus(document.selectFirst(".status")?.text() ?? "");
  manga.thumbnail_url = document.selectFirst(".cover img")?.absUrl("src") ?? null;
  return manga;
}

function parseStatus(status: string): number {
  switch (status.trim().toLowerCase()) {
    case "ongoing":
      return SManga.ONGOING;
    case "completed":
      return SManga.COMPLETED;
    default:
      return SManga.UNKNOWN;
  }
}

/** Newest first, as the app expects. */
export function chapterListParse(document: Document): SChapter[] {
  return document.select("ul.chapters > li").map((element) => { // ${TODO_MARKER}: one chapter row
    const chapter = SChapter.create();
    const link = element.expectFirst("a");
    chapter.setUrlWithoutDomain(link.absUrl("href"));
    chapter.name = link.text();
    chapter.date_upload = parseDate(element.selectFirst(".date")?.text() ?? "", "MMM d, yyyy");
    return chapter;
  });
}

// ${DOCS}#pages

export function pageListParse(document: Document): Page[] {
  return document.select("div.reader img").map((element, index) => new Page(index, "", element.absUrl("src"))); // ${TODO_MARKER}: the page images
}
`;

  const dtoTs = `${head("response types.")}
//
// For sites with a JSON API: one interface per response, fields as the API sends them. Read a response with \`response.parseAs<SearchDto>()\`
// and map it in parse.ts. ${DOCS}#json-apis-dtots. Delete this file if the site only serves HTML.

export interface SearchDto {
  data: MangaDto[];
  hasNextPage: boolean;
}

export interface MangaDto {
  slug: string;
  title: string;
  cover?: string | null;
}
`;

  const filtersTs = `${head("the search filters.")}
//
// ${DOCS}#filters. Each filter that changes the search URL implements UriFilter; searchMangaUrl
// (api.ts) calls addToUri on all of them. Keep the list's order stable: the app sends states back
// by position. Return [] if the site has no filters.
import { type Filter, type FilterList, type HttpUrlBuilder, ValueSelect } from "@sdk";

export interface UriFilter {
  addToUri(builder: HttpUrlBuilder): void;
}

export function isUriFilter(filter: Filter<unknown>): filter is Filter<unknown> & UriFilter {
  return typeof (filter as Partial<UriFilter>).addToUri === "function";
}

class SortFilter extends ValueSelect implements UriFilter {
  constructor() {
    super("Sort by", [["Popular", "popular"], ["Latest", "latest"]]); // ${TODO_MARKER}: the site's options, or remove
  }

  addToUri(builder: HttpUrlBuilder): void {
    builder.addQueryParameter("sort", this.selectedValue());
  }
}

export function getFilterList(): FilterList {
  return [new SortFilter()];
}
`;

  const settingsTs = `${head("the source's settings.")}
//
// ${DOCS}#settings-preferences. Keys and defaults live here; the source reads them through the
// getters below, on every call (never in a constructor). Leave setupPreferenceScreen empty if the
// source has no settings.
import type { PreferenceScreen } from "@sdk";

export function setupPreferenceScreen(_screen: PreferenceScreen): void {
  // const PREF_CLEAN_TITLE = "pref_clean_title";
  // screen.addPreference(new SwitchPreferenceCompat({ key: PREF_CLEAN_TITLE, title: "Clean title", summary: "", defaultValue: false }));
}

// export function cleanTitle(preferences: SharedPreferences): boolean {
//   return preferences.getBoolean(PREF_CLEAN_TITLE, false);
// }
`;

  return { "index.ts": indexTs, "api.ts": apiTs, "parse.ts": parseTs, "dto.ts": dtoTs, "filters.ts": filtersTs, "settings.ts": settingsTs };
}

/**
 * The files `npm run new -- --kind media` writes: a media source on a JSON API, in the layout of
 * examples/anime-example (index.ts, api.ts, parse.ts, settings.ts). Placeholders are marked
 * `TODO(new)`.
 * @returns {Record<string, string>} file name → content
 */
export function mediaFiles({ name, className, id, lang, baseUrl }) {
  const head = (role) => `// ${name}: ${role}`;
  const indexTs = `${head("the source's flow, one method per app call.")}
//
// Each method builds its URL in api.ts, fetches it with this.client and hands the response to
// parse.ts. docs/API.md explains every call; examples/anime-example is a finished example.
import { defineMediaExtension, type MediaDetail, type MediaItem, type MediaOptions, MediaSource, type SettingDef, type VideoSource } from "@sdk/media";
import { parseEpisodeUrl, searchUrl, showUrl, sourcesUrl } from "./api";
import { toMediaDetail, toMediaItem, toVideoSources } from "./parse";
import { DEFAULT_BASE_URL, getSettings } from "./settings";

class ${className} extends MediaSource {
  readonly id = ${JSON.stringify(id)}; // never change it after release: libraries are keyed by it
  readonly name = ${JSON.stringify(name)};
  readonly lang = ${JSON.stringify(lang)};
  readonly defaultBaseUrl = DEFAULT_BASE_URL;

  override headers() {
    return { Referer: \`\${this.baseUrl}/\` };
  }

  override async search(query: string, page: number, options?: MediaOptions): Promise<MediaItem[]> {
    const json = (await this.client.get(searchUrl(this.baseUrl, query, page, options?.category))).parseAs<{ results: unknown[] }>();
    return json.results.map((item) => toMediaItem(item, this.sourceId));
  }

  override async getDetail(url: string): Promise<MediaDetail> {
    const json = (await this.client.get(showUrl(this.baseUrl, url))).parseAs<unknown>();
    return toMediaDetail(json, this.sourceId);
  }

  override async getVideoSources(episodeUrl: string, _options?: MediaOptions): Promise<VideoSource[]> {
    const { show, number } = parseEpisodeUrl(episodeUrl);
    const json = (await this.client.get(sourcesUrl(this.baseUrl, show, number))).parseAs<unknown>();
    return toVideoSources(json, this.baseUrl);
  }

  override getSettings(): SettingDef[] {
    return getSettings();
  }
}

export default defineMediaExtension(new ${className}());
`;
  const apiTs = `${head("request URLs and the episode-URL format.")}
//
// Pure functions: they take what a URL needs and return it.

export function searchUrl(baseUrl: string, query: string, page: number, category?: string): string {
  return \`\${baseUrl}/api/search?q=\${encodeURIComponent(query)}&page=\${page}\${category ? \`&audio=\${category}\` : ""}\`; // ${TODO_MARKER}: the site's search
}

export function showUrl(baseUrl: string, url: string): string {
  return \`\${baseUrl}/api/show/\${encodeURIComponent(url)}\`; // ${TODO_MARKER}: the show's details
}

export function sourcesUrl(baseUrl: string, show: string, episode: number): string {
  return \`\${baseUrl}/api/show/\${encodeURIComponent(show)}/episode/\${episode}\`; // ${TODO_MARKER}: an episode's streams
}

/** What the app hands back to getVideoSources. Keep the format stable after release. */
export function episodeUrl(show: string, number: number): string {
  return \`\${show}/\${number}\`;
}

export function parseEpisodeUrl(url: string): { show: string; number: number } {
  const index = url.lastIndexOf("/");
  if (index < 1) throw new Error(\`Not an episode URL: \${url}\`);
  return { show: url.slice(0, index), number: Number(url.slice(index + 1)) };
}
`;
  const parseTs = `${head("API responses → MediaItem, MediaDetail, VideoSource.")}
//
// Pure functions of their input. Replace \`any\` with response types (a dto.ts) once you know the
// API. The media hosts on iPhone and desktop have no HTML parser: read JSON, or use regular
// expressions and prelude().htmlText() on HTML.
import type { MediaDetail, MediaItem, VideoSource } from "@sdk/media";
import { episodeUrl } from "./api";

export function toMediaItem(item: any, sourceId: string): MediaItem {
  return { id: String(item.id), title: String(item.title), url: String(item.id), cover: item.poster ?? null, sourceId }; // ${TODO_MARKER}
}

export function toMediaDetail(show: any, sourceId: string): MediaDetail {
  return {
    ...toMediaItem(show, sourceId),
    description: show.description ?? null, // ${TODO_MARKER}
    episodes: (show.episodes ?? []).map((episode: any) => ({
      id: \`\${show.id}-\${episode.number}\`,
      number: Number(episode.number),
      title: episode.title ?? null,
      url: episodeUrl(String(show.id), Number(episode.number)),
    })),
  };
}

export function toVideoSources(json: any, baseUrl: string): VideoSource[] {
  return (json.sources ?? []).map((source: any) => ({ // ${TODO_MARKER}
    url: String(source.url),
    quality: source.quality ?? "auto",
    container: String(source.url).includes(".m3u8") ? "hls" : "mp4",
    headers: { Referer: \`\${baseUrl}/\` }, // whatever the CDN needs on every request
    kind: source.dub ? "dub" : "sub",
    subtitles: [],
  }));
}
`;
  const settingsTs = `${head("the source's settings.")}
//
// getSettings() declares them; values arrive through MediaSource.setting(key, fallback). Never
// rename a key after release. \`baseUrl\` is read by MediaSource.baseUrl.
import type { SettingDef } from "@sdk/media";

export const DEFAULT_BASE_URL = ${JSON.stringify(baseUrl)};

export function getSettings(): SettingDef[] {
  return [{ key: "baseUrl", label: "Site address (leave empty for the default)", type: "text", default: "" }];
}
`;
  return { "index.ts": indexTs, "api.ts": apiTs, "parse.ts": parseTs, "settings.ts": settingsTs };
}
