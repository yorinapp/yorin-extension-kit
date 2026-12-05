// Example Anime (example media source for a fake site): request URLs and the episode-URL format.
//
// Pure functions: they take what a URL needs and return it. When the site changes its URLs, this
// is the only file that changes.

export function homeUrl(baseUrl: string): string {
  return `${baseUrl}/api/v1/home`;
}

export function browseUrl(baseUrl: string, rowId: string, page: number): string {
  return `${baseUrl}/api/v1/browse/${encodeURIComponent(rowId)}?page=${page}`;
}

/** `audio=dub` when the app asks for the dub cut (options.category). */
export function searchUrl(baseUrl: string, query: string, page: number, category?: string): string {
  const audio = category === "dub" ? "&audio=dub" : "";
  return `${baseUrl}/api/v1/search?q=${encodeURIComponent(query.trim())}&page=${page}${audio}`;
}

export function showUrl(baseUrl: string, slug: string): string {
  return `${baseUrl}/api/v1/shows/${encodeURIComponent(slug)}`;
}

export function serversUrl(baseUrl: string, slug: string, episode: number): string {
  return `${baseUrl}/api/v1/episodes/${encodeURIComponent(slug)}/${episode}/servers`;
}

/**
 * Episode URLs are what the app hands back to getVideoSources: `<show slug>/<episode number>`.
 * Keep the format stable after release: the apps store it for watch history and downloads.
 */
export function episodeUrl(slug: string, number: number): string {
  return `${slug}/${number}`;
}

export function parseEpisodeUrl(url: string): { slug: string; number: number } {
  const match = /^([a-z0-9-]+)\/(\d+(?:\.\d+)?)$/.exec(url);
  if (!match) throw new Error(`Not an episode URL: ${url}`);
  return { slug: match[1], number: Number(match[2]) };
}

/** Item URLs are the show's slug. A pasted site link works too. */
export function slugFromUrl(url: string): string {
  return url.replace(/^https?:\/\/[^/]+\/(?:watch|show)\//, "").replace(/[/?#].*$/, "");
}
