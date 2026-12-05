// Example Manga (example source for a fake site): the source class.
//
// The flow only: each call builds its URL in api.ts, fetches it with this.client and hands the
// response to parse.ts. Filters are in filters.ts, settings in settings.ts. docs/API.md explains
// every method; the fake site is served by `npm run mock` from fixtures/ (see tests.json).
import {
  type ClientBuilder,
  defineExtension,
  Fetch,
  type FilterList,
  type Headers,
  type HttpUrl,
  type ImageRequest,
  KeiSource,
  type MangasPage,
  type Page,
  type PreferenceScreen,
  type SChapter,
  type SManga,
  SMangaUpdate,
  seconds,
  toHttpUrl,
} from "@sdk";
import { chapterListUrl, latestUpdatesUrl, mangaDetailsUrl, pageListUrl, popularMangaUrl, searchMangaUrl } from "./api";
import type { ChapterListDto } from "./dto";
import { getFilterList } from "./filters";
import { chapterListParse, mangaDetailsParse, mangaListParse, pageListParse } from "./parse";
import * as settings from "./settings";

const CDN_HOST = "cdn.example.invalid";

class ExampleManga extends KeiSource {
  readonly name = "Example Manga";
  readonly lang = "en";

  // The base URL the index lists. A getter so the user's override (settings.ts) applies; the
  // source ID comes from name + lang, so changing the address keeps everyone's library.
  get baseUrl(): string {
    return settings.baseUrl(this.preferences);
  }

  // ===================== Rate limits, headers, cookies ======================

  protected override configureClient(builder: ClientBuilder): void {
    builder.rateLimit(4, seconds(1), (url) => url.host === CDN_HOST); // the image CDN: specific rules first
    builder.rateLimit(2, seconds(1)); // everything else
    builder.addCookie("manga.example.invalid", [["reader_mode", "webtoon"]]);
  }

  protected override configureHeaders(headers: Headers): Headers {
    return { ...headers, "X-Requested-With": "YorinExample" };
  }

  // ========================= Popular and latest =========================

  async getPopularManga(page: number): Promise<MangasPage> {
    const document = (await this.client.get(popularMangaUrl(this.baseUrl, page), Fetch.DOCUMENT)).asJsoup();
    return mangaListParse(document);
  }

  async getLatestUpdates(page: number): Promise<MangasPage> {
    const document = (await this.client.get(latestUpdatesUrl(this.baseUrl, page), Fetch.DOCUMENT)).asJsoup();
    return mangaListParse(document);
  }

  // ================================ Search ================================

  async getSearchMangaList(page: number, query: string, filters: FilterList): Promise<MangasPage> {
    const filterList = filters.length > 0 ? filters : this.getFilterList();
    const document = (await this.client.get(searchMangaUrl(this.baseUrl, page, query, filterList), Fetch.DOCUMENT)).asJsoup();
    return mangaListParse(document);
  }

  // A pasted link (https://manga.example.invalid/series/<slug>) opens that series.
  protected override async getMangaByUrl(url: HttpUrl): Promise<SManga | null> {
    const [section, slug] = url.pathSegments;
    if (url.host !== toHttpUrl(this.baseUrl).host || section !== "series" || !slug) return null;
    const document = (await this.client.get(mangaDetailsUrl(this.baseUrl, `/series/${slug}`), Fetch.DOCUMENT)).asJsoup();
    return mangaDetailsParse(document);
  }

  // ========================= Details and chapters =========================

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
    const response = await this.client.get(chapterListUrl(this.baseUrl, manga.url), Fetch.XHR);
    return chapterListParse(response.parseAs<ChapterListDto>(), manga.url, settings.showChapterTitles(this.preferences));
  }

  // ================================ Pages ================================

  async getPageList(chapter: SChapter): Promise<Page[]> {
    const url = pageListUrl(this.baseUrl, chapter.url);
    const document = (await this.client.get(url, Fetch.DOCUMENT)).asJsoup();
    return pageListParse(document, url, settings.imageQuality(this.preferences));
  }

  // The CDN wants the chapter page as Referer (pages carry it in `url`). The app calls this for
  // every image, so keep it free of network work.
  override getImageRequest(page: Page): ImageRequest {
    if (!page.imageUrl) throw new Error(`Page ${page.index + 1} has no image URL`);
    return { url: page.imageUrl, headers: { ...this.headers, Referer: page.url || `${this.baseUrl}/` } };
  }

  // ========================= Filters and settings =========================

  override getFilterList(): FilterList {
    return getFilterList();
  }

  override setupPreferenceScreen(screen: PreferenceScreen): void {
    settings.setupPreferenceScreen(screen);
  }
}

export default defineExtension([new ExampleManga()]);
