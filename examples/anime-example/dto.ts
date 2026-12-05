// Example Anime (example media source for a fake site): JSON response types.
//
// One interface per response of the fake site's API, fields as it sends them. Types only.

export interface ShowCardDto {
  slug: string;
  title: string;
  title_en: string | null;
  poster: string | null;
  year: number | null;
  genres: string[];
  sub_episodes: number;
  dub_episodes: number;
}

export interface HomeDto {
  sections: { id: string | null; title: string; items: ShowCardDto[] }[];
}

export interface BrowseDto {
  items: ShowCardDto[];
  has_next: boolean;
}

export interface SearchDto {
  results: ShowCardDto[];
  page: number;
  has_next: boolean;
}

export interface EpisodeDto {
  number: number;
  title: string | null;
  thumbnail: string | null;
  aired: string | null;
  filler: boolean;
}

export interface ShowDto extends ShowCardDto {
  synopsis_html: string;
  status: string;
  studios: string[];
  episodes: EpisodeDto[];
}

export interface ServerDto {
  id: string;
  name: string;
  audio: "sub" | "dub";
  /** "embed": ask the player for the stream; "direct": `file` is the stream. */
  type: "embed" | "direct";
  embed?: string;
  file?: string;
  quality?: string;
}

export interface ServersDto {
  servers: ServerDto[];
}

/** The fake player's answer: the stream URL, AES-encrypted, plus subtitles and skip times. */
export interface PlayerSourceDto {
  data: string;
  tracks: { file: string; label: string; lang: string; default?: boolean }[];
  intro: { start: number; end: number } | null;
  outro: { start: number; end: number } | null;
}
