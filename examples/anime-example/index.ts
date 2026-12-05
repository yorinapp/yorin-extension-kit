// Example Anime (example media source for a fake site): the source's flow, one method per app
// call. Each method builds its URL in api.ts, fetches it with this.client and hands the JSON to
// parse.ts (or to an extractor for a player host). docs/API.md explains every call; the fake site
// is served by `npm run mock` from fixtures/ (see tests.json).
import {
  defineMediaExtension,
  type HomeSection,
  type MediaDetail,
  type MediaItem,
  type MediaOptions,
  MediaSource,
  type SettingDef,
  type VideoSource,
} from "@sdk/media";
import { browseUrl, homeUrl, parseEpisodeUrl, searchUrl, serversUrl, showUrl, slugFromUrl } from "./api";
import type { BrowseDto, HomeDto, SearchDto, ServersDto, ShowDto } from "./dto";
import { extractPlayer } from "./extractors/player";
import { toMediaDetail, toMediaItem } from "./parse";
import { DEFAULT_BASE_URL, getSettings, HIDE_FILLER, MAX_QUALITY, PREFERRED_AUDIO } from "./settings";

class ExampleAnime extends MediaSource {
  readonly id = "animeexample";
  readonly name = "Example Anime";
  readonly lang = "en";
  readonly defaultBaseUrl = DEFAULT_BASE_URL;

  // Sent with every request through this.client.
  override headers() {
    return { Accept: "application/json", Referer: `${this.baseUrl}/` };
  }

  // Rows on the source's home screen; a row with an id pages through getHomePage.
  override async getHome(): Promise<HomeSection[]> {
    const home = (await this.client.get(homeUrl(this.baseUrl))).parseAs<HomeDto>();
    return home.sections.map((section) => ({
      title: section.title,
      ...(section.id ? { id: section.id } : {}),
      items: section.items.map((card) => toMediaItem(card, this.sourceId)),
    }));
  }

  override async getHomePage(rowId: string, page: number): Promise<MediaItem[]> {
    const browse = (await this.client.get(browseUrl(this.baseUrl, rowId, page))).parseAs<BrowseDto>();
    return browse.items.map((card) => toMediaItem(card, this.sourceId));
  }

  override async search(query: string, page: number, options?: MediaOptions): Promise<MediaItem[]> {
    const result = (await this.client.get(searchUrl(this.baseUrl, query, page, options?.category))).parseAs<SearchDto>();
    return result.results.map((card) => toMediaItem(card, this.sourceId));
  }

  override async getDetail(url: string): Promise<MediaDetail> {
    const show = (await this.client.get(showUrl(this.baseUrl, slugFromUrl(url)))).parseAs<ShowDto>();
    return toMediaDetail(show, this.sourceId, this.setting(HIDE_FILLER, false));
  }

  // getEpisodes is left out: the SDK answers it with getDetail(url).episodes.

  override async getVideoSources(episodeUrl: string, options?: MediaOptions): Promise<VideoSource[]> {
    const { slug, number } = parseEpisodeUrl(episodeUrl);
    const { servers } = (await this.client.get(serversUrl(this.baseUrl, slug, number))).parseAs<ServersDto>();
    const maxHeight = Number(this.setting(MAX_QUALITY, "1080")) || 1080;
    // The app may ask for one cut (options.category); otherwise offer both, preferred first.
    const wanted = servers.filter((server) => !options?.category || server.audio === options.category);
    const preferred = this.setting(PREFERRED_AUDIO, "sub");
    wanted.sort((a, b) => Number(b.audio === preferred) - Number(a.audio === preferred));

    const sources: VideoSource[] = [];
    const failures: string[] = [];
    for (const server of wanted) {
      try {
        if (server.type === "embed" && server.embed) {
          sources.push(...(await extractPlayer(this.client, server.embed, server.name, server.audio, maxHeight)));
        } else if (server.type === "direct" && server.file) {
          sources.push({
            url: server.file,
            quality: server.quality ?? "auto",
            container: "mp4",
            headers: { Referer: `${this.baseUrl}/` },
            kind: server.audio,
            audioLang: server.audio === "dub" ? "en" : "ja",
            label: server.name,
            subtitles: [],
          });
        }
      } catch (error) {
        // One broken server should not hide the others. A Cloudflare check must still surface.
        if ((error as Error).name === "ChallengeError") throw error;
        failures.push(`${server.name}: ${(error as Error).message}`);
      }
    }
    if (sources.length === 0) throw new Error(`No playable server for this episode${failures.length ? ` (${failures.join("; ")})` : ""}`);
    return sources;
  }

  override getSettings(): SettingDef[] {
    return getSettings();
  }
}

export default defineMediaExtension(new ExampleAnime());
