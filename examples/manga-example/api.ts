// Example Manga (example source for a fake site): request URLs.
//
// One pure function per request the source makes: they take what the URL needs and return it.
// When the site changes its URLs, this is the only file that changes.
import { type FilterList, type HttpUrl, toHttpUrl } from "@sdk";
import { isUriFilter } from "./filters";

export function popularMangaUrl(baseUrl: string, page: number): HttpUrl {
  return toHttpUrl(`${baseUrl}/browse`).newBuilder().addQueryParameter("sort", "popular").addQueryParameter("page", String(page)).build();
}

export function latestUpdatesUrl(baseUrl: string, page: number): HttpUrl {
  return toHttpUrl(`${baseUrl}/browse`).newBuilder().addQueryParameter("sort", "latest").addQueryParameter("page", String(page)).build();
}

/** `/search?q=…&page=…` plus whatever each filter adds (filters.ts). */
export function searchMangaUrl(baseUrl: string, page: number, query: string, filters: FilterList): HttpUrl {
  const url = toHttpUrl(`${baseUrl}/search`).newBuilder();
  url.addQueryParameter("q", query.trim());
  url.addQueryParameter("page", String(page));
  for (const filter of filters) {
    if (isUriFilter(filter)) filter.addToUri(url);
  }
  return url.build();
}

/** Manga store paths (`/series/<slug>`), never full URLs, so a domain move keeps libraries. */
export function mangaDetailsUrl(baseUrl: string, mangaUrl: string): string {
  return baseUrl + mangaUrl;
}

/** The chapter list is a JSON endpoint next to the series page. */
export function chapterListUrl(baseUrl: string, mangaUrl: string): string {
  return `${baseUrl}/api${mangaUrl}/chapters`;
}

export function pageListUrl(baseUrl: string, chapterUrl: string): string {
  return baseUrl + chapterUrl;
}
