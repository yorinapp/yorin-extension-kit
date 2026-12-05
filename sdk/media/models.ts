// Media source models (mediaApi 1): what a media source returns to the apps.
//
// The shapes are the Zangetsu provider contract's, so a Zangetsu-format script and an SDK source
// look the same to the apps. Extra fields are allowed and passed through.

export type MediaType = "anime" | "movie" | "tv";
export type Container = "hls" | "mp4" | "mkv";
/** What the audio is: the original with subtitles, a dub, or the original without subtitles. */
export type AudioKind = "sub" | "dub" | "raw";

/** What `getInfo()` returns. */
export interface MediaInfo {
  name: string;
  lang: string;
  baseUrl: string;
  logo?: string | null;
  /** The main type (Zangetsu reads one string). */
  type: MediaType;
  version: string;
}

/** Options the apps pass to browse and detail calls. */
export interface MediaOptions {
  /** The cut the user picked; sources that list sub and dub separately use it. */
  category?: "sub" | "dub";
  [key: string]: unknown;
}

/** A card: one show or movie in a list. */
export interface MediaItem {
  /** Stable within the source. */
  id: string;
  title: string;
  /** What the app passes back to getDetail. */
  url: string;
  cover?: string | null;
  englishTitle?: string | null;
  type?: MediaType;
  sourceId?: string;
  year?: number | string | null;
  genres?: string[];
  subCount?: number;
  dubCount?: number;
  [key: string]: unknown;
}

export interface Episode {
  /** Stable within the show. */
  id: string;
  /** The source's episode number; the apps map it to tracker numbering. */
  number: number;
  title?: string | null;
  /** What the app passes to getVideoSources. */
  url: string;
  thumbnail?: string | null;
  airDate?: string | null;
  filler?: boolean;
  [key: string]: unknown;
}

export interface MediaDetail extends MediaItem {
  description?: string | null;
  status?: string;
  studios?: string[];
  episodes: Episode[];
  /** MyAnimeList id: the apps verify matches and sync trackers with it. */
  malId?: number | null;
  anilistId?: number | null;
  tmdbId?: number | null;
  tmdbIsTv?: boolean;
}

export type SubtitleFormat = "vtt" | "srt" | "ass";

export interface Subtitle {
  url: string;
  /** Language code or the site's label ("English"). */
  lang: string;
  label?: string;
  format?: SubtitleFormat;
  default?: boolean;
}

/** An intro/outro range in seconds, when the site provides one. */
export interface SkipSegment {
  type: "intro" | "outro" | "recap";
  start: number;
  end: number;
}

/** One playable stream. */
export interface VideoSource {
  url: string;
  /** "auto" for an adaptive master, "1080p", "720p" … for one rendition. */
  quality: string;
  container: Container;
  /** Sent with the playlist, segment, key and subtitle requests. */
  headers: Record<string, string>;
  kind: AudioKind;
  audioLang?: string | null;
  /** The server's name, shown in the source picker. */
  label?: string | null;
  subtitles: Subtitle[];
  skips?: SkipSegment[];
  [key: string]: unknown;
}

/** A row on the source's home screen. `id` makes it pageable through getHomePage. */
export interface HomeSection {
  title: string;
  id?: string;
  items: MediaItem[];
}

/** A user setting, as Zangetsu's getSettings() describes it. Values arrive in __settings. */
export type SettingDef =
  | { key: string; label: string; type: "text" | "secret"; default: string }
  | { key: string; label: string; type: "bool"; default: boolean }
  | { key: string; label: string; type: "enum"; default: string; options: { value: string; label: string }[] };
