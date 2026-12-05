// Example Anime (example media source for a fake site): API responses → MediaItem, MediaDetail,
// Episode.
//
// Pure functions of their input (setting values are passed in). The media hosts on iPhone and
// desktop have no HTML parser, so this source reads the site's JSON API; for HTML, use regular
// expressions and prelude().htmlText() rather than parseHtml.
import { type Episode, type MediaDetail, type MediaItem, prelude } from "@sdk/media";
import { episodeUrl } from "./api";
import type { ShowCardDto, ShowDto } from "./dto";

export function toMediaItem(card: ShowCardDto, sourceId: string): MediaItem {
  return {
    id: card.slug,
    title: card.title,
    url: card.slug,
    cover: card.poster,
    englishTitle: card.title_en,
    type: "anime",
    year: card.year,
    genres: card.genres,
    subCount: card.sub_episodes,
    dubCount: card.dub_episodes,
    sourceId,
  };
}

export function toEpisode(slug: string, episode: ShowDto["episodes"][number]): Episode {
  return {
    id: `${slug}-${episode.number}`,
    number: episode.number,
    title: episode.title,
    url: episodeUrl(slug, episode.number),
    thumbnail: episode.thumbnail,
    airDate: episode.aired,
    filler: episode.filler,
  };
}

/** HTML to plain text, one blank line between paragraphs (htmlText collapses all whitespace). */
export function htmlToText(html: string): string {
  return html
    .split(/<\/p\s*>/i)
    .map((paragraph) => prelude().htmlText(paragraph))
    .filter(Boolean)
    .join("\n\n");
}

/** Episodes in increasing order, without fillers when the user hid them. */
export function toMediaDetail(show: ShowDto, sourceId: string, hideFiller: boolean): MediaDetail {
  const episodes = [...show.episodes]
    .sort((a, b) => a.number - b.number)
    .filter((episode) => !(hideFiller && episode.filler))
    .map((episode) => toEpisode(show.slug, episode));
  return {
    ...toMediaItem(show, sourceId),
    description: htmlToText(show.synopsis_html) || null,
    status: show.status,
    studios: show.studios,
    episodes,
  };
}
