// Example Manga (example source for a fake site): the site's responses → SManga, SChapter, Page.
//
// Pure functions from a parsed page (or a DTO from dto.ts) to the models: no requests and no
// settings lookups (the class passes setting values in). When the site changes its markup, this
// is the only file that changes.
import { type Document, type Element, MangasPage, Page, parseIsoDate, SChapter, SManga } from "@sdk";
import type { ChapterListDto } from "./dto";
import type { ImageQuality } from "./settings";

/** Popular, latest and search share one card layout. */
export function mangaListParse(document: Document): MangasPage {
  const mangas = document.select("ul.series-grid > li.card").map(mangaFromElement);
  const hasNextPage = document.selectFirst("nav.pagination a[rel=next]") !== null;
  return new MangasPage([...mangas], hasNextPage);
}

function mangaFromElement(element: Element): SManga {
  const manga = SManga.create();
  const link = element.expectFirst("a.card-link");
  manga.setUrlWithoutDomain(link.absUrl("href")); // store paths, not full URLs
  manga.title = element.expectFirst(".card-title").text();
  // Lazy-loaded covers keep the real address in data-src.
  const image = element.selectFirst("img");
  manga.thumbnail_url = image ? image.absUrl("data-src") || image.absUrl("src") || null : null;
  return manga;
}

export function mangaDetailsParse(document: Document): SManga {
  const manga = SManga.create();
  const info = document.expectFirst("article.series");
  manga.setUrlWithoutDomain(document.selectFirst("link[rel=canonical]")?.absUrl("href") ?? "");
  manga.title = info.expectFirst("h1.series-title").text();
  manga.author = info.select(".meta [itemprop=author]").eachText().join(", ") || null;
  manga.artist = info.select(".meta [itemprop=illustrator]").eachText().join(", ") || null;
  manga.genre = info.select(".genres a").eachText().join(", ") || null;
  manga.status = parseStatus(info.selectFirst(".meta .status")?.text() ?? "");
  manga.thumbnail_url = info.selectFirst(".cover img")?.absUrl("src") || null;
  const alternative = info.selectFirst(".alt-titles")?.text();
  const synopsis = info.select(".synopsis p").eachText().join("\n\n");
  manga.description = [synopsis, alternative ? `Alternative titles: ${alternative}` : ""].filter(Boolean).join("\n\n") || null;
  manga.initialized = true;
  return manga;
}

export function parseStatus(status: string): number {
  switch (status.trim().toLowerCase()) {
    case "ongoing":
      return SManga.ONGOING;
    case "completed":
      return SManga.COMPLETED;
    case "hiatus":
      return SManga.ON_HIATUS;
    case "cancelled":
      return SManga.CANCELLED;
    default:
      return SManga.UNKNOWN;
  }
}

/** Newest first, as the apps expect. `showTitles` comes from the "Show chapter titles" setting. */
export function chapterListParse(dto: ChapterListDto, mangaUrl: string, showTitles: boolean): SChapter[] {
  return [...dto.chapters]
    .sort((a, b) => b.number - a.number)
    .map((item) => {
      const chapter = SChapter.create();
      chapter.url = `${mangaUrl}/${item.slug}`;
      chapter.name = showTitles && item.title ? `Chapter ${item.number}: ${item.title}` : `Chapter ${item.number}`;
      chapter.chapter_number = item.number;
      chapter.date_upload = parseIsoDate(item.published_at);
      chapter.scanlator = item.group;
      return chapter;
    });
}

/**
 * The reader page lists its images in data-src. Each Page keeps the chapter's address in `url`,
 * which getImageRequest sends as the Referer.
 */
export function pageListParse(document: Document, chapterUrl: string, quality: ImageQuality): Page[] {
  return document.select("div.reader img.page").map((element, index) => {
    const src = element.absUrl("data-src") || element.absUrl("src");
    return new Page(index, chapterUrl, quality === "compressed" ? `${src}?q=70` : src);
  });
}
