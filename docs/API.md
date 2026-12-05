# The extension API

Everything an extension can use and everything the apps expect from it. Yorin runs two kinds of
JavaScript extension, each with its own contract:

| | Manga extensions | Media sources (anime, movies, TV) |
|---|---|---|
| Import from | `"@sdk"` | `"@sdk/media"` |
| Entry point | `export default defineExtension([new MySource()])` | `export default defineMediaExtension(new MySource())` |
| Base class | `KeiSource` | `MediaSource` |
| Contract level | host API level **2** (`api` in `index.json`) | **mediaApi 1** (`mediaApi` in `media.json`) |
| Published in | `index.json` | `media.json` |
| Runs in | its own JavaScript context with `__host` | its own context with `media-prelude.js` and `__mediaHost` |
| Example | [`examples/manga-example`](../examples/manga-example) | [`examples/anime-example`](../examples/anime-example) |

Both run in JavaScriptCore on iPhone and iPad and in QuickJS on Android and desktop. The build
(`npm run build`) bundles your TypeScript with esbuild into one plain script; the publishing side
is in [REPO-FORMAT.md](REPO-FORMAT.md).

Contents:
[Sandbox and limits](#sandbox-and-limits) ·
**Manga:** [The layout](#the-layout) · [The source class](#the-source-class) · [Models](#models) ·
[Popular and latest](#popular-and-latest) · [Search](#search) · [Filters](#filters) ·
[Details and chapters](#details-and-chapters) · [Pages](#pages) · [Image requests](#image-requests) ·
[Scrambled images (image interceptors)](#scrambled-images-image-interceptors) ·
[Opening a manga from a URL (deep links)](#opening-a-manga-from-a-url-deep-links) ·
[Settings (preferences)](#settings-preferences) · [Rate limits, headers, cookies](#rate-limits-headers-cookies) ·
[HTTP](#http) · [HTML](#html) · [JSON APIs (dto.ts)](#json-apis-dtots) · [Helpers](#helpers) ·
[Several sources in one extension](#several-sources-in-one-extension) · [Themes](#themes) ·
[Source IDs](#source-ids) · [The host (`__host`)](#the-host-__host) ·
**Media:** [Media sources](#media-sources) · [Calls](#calls) · [Media models](#media-models) ·
[Video sources](#video-sources) · [MediaSource and MediaClient](#mediasource-and-mediaclient) ·
[Media settings](#media-settings) · [The prelude](#the-prelude) · [Errors](#errors) ·
**Testing:** [tests.json](#testsjson) · [Unit tests](#unit-tests) · [Node harness vs the apps](#node-harness-vs-the-apps)

## Sandbox and limits

An extension is untrusted code running inside the app, so it gets very little:

- **Only ECMAScript built-ins plus the host bridge.** No `URL`, no global `fetch` for manga
  extensions (media sources get the prelude's `fetch`), no `setTimeout` for manga extensions, no
  DOM, no `TextEncoder`, no Node or browser APIs, no `require`/`import` at run time. The SDK
  provides what you need on top of the bridge: `HttpUrl` instead of `URL`, `this.client` instead
  of `fetch`, the crypto helpers instead of `crypto.subtle`.
- **One context per extension.** Extensions never share globals with each other or with the app.
- **Every request goes through the app.** The app adds browser headers, keeps cookies, applies
  your rate limits and refuses local-network addresses (loopback, private, link-local, CGNAT,
  `localhost`, `.local`), checked again after DNS resolution and on every redirect.
- **No protection bypassing.** A Cloudflare or captcha challenge must reach the user: the apps
  show the page in a web view, the user passes it, and later requests carry that cookie. Never
  add solvers, clearance cookies or captcha services; `npm run validate` refuses the common ones.
- **No credentials in code.** No accounts, passwords, API keys or tokens in the script, fixtures
  or tests. A media source can declare a `secret` setting the user fills in; the apps keep it in
  the system keychain.
- **Media sources never fetch segments.** Return playlists or file URLs plus the headers they
  need; the player fetches the media. Reading a master playlist to list its qualities is fine.

| Limit | Manga | Media |
|---|---|---|
| Time per call | 60 s | 60 s; 90 s for `getVideoSources` |
| Time per request | the app's default | `timeoutMs`: default 20 s, at most 60 s |
| `evaluateIsolated` | 5 s, fresh empty context | not available |
| Response body | | 20 MB |
| Synchronous code | interrupted when it runs too long | same |

The script is loaded once and kept, so module-level code runs once: read settings inside calls,
never at load time (the host is not ready while the script loads, and the build loads it with no
settings to read your source's name and base URL).

---

# Manga extensions

## The layout

```
src/<lang>/<name>/
  extension.json   {"name", "lang", "versionCode", "nsfw"}
  index.ts         the source class: client setup and one method per app call; fetches, delegates
  api.ts           pure request building: URLs and bodies
  parse.ts         pure response parsing: Document / DTO → SManga, SChapter, Page, MangasPage
  dto.ts           JSON response types (JSON APIs only)
  filters.ts       filter classes and the list
  settings.ts      preference keys, setupPreferenceScreen, getters over SharedPreferences
  icon.png         square PNG, 192×192 or larger
  fixtures/        saved responses for the tests
  tests.json       routes and test cases
```

Data flows one way: `index.ts` asks `api.ts` for a URL, fetches it with `this.client`, and passes
the response (and any setting values) to `parse.ts`. Only `index.ts` touches the network and
`this.preferences`, which keeps `api.ts` and `parse.ts` plain functions you can read and test on
their own. A small source may be one `index.ts`. esbuild inlines the imports, so the published
script is one file either way.

`extension.json`:

| Key | |
|---|---|
| `name` | Shown in the extension list; for a single-source extension also the source's name |
| `lang` | `en`, `pt-BR`, …, or `all` for an extension with several languages (it then lives in `src/all/`) |
| `versionCode` | Integer from 1. Raise it for every change to the built script, or the apps never update (`npm run bump`) |
| `nsfw` | `true` when the site hosts adult content |

`npm run new` writes this layout with placeholder code; every line to change is marked `TODO(new)`
and `npm run validate` fails while one is left.

## The source class

```ts
import { defineExtension, Fetch, type FilterList, KeiSource, type MangasPage, type Page, type SChapter, type SManga, SMangaUpdate } from "@sdk";

class MySite extends KeiSource {
  readonly name = "My Site";
  readonly lang = "en";
  readonly baseUrl = "https://my-site.example";

  async getPopularManga(page: number): Promise<MangasPage> { … }
  async getLatestUpdates(page: number): Promise<MangasPage> { … }
  async getSearchMangaList(page: number, query: string, filters: FilterList): Promise<MangasPage> { … }
  async fetchMangaUpdate(manga: SManga, chapters: SChapter[], fetchDetails: boolean, fetchChapters: boolean): Promise<SMangaUpdate> { … }
  async getPageList(chapter: SChapter): Promise<Page[]> { … }
}

export default defineExtension([new MySite()]);
```

| Member | Required | What the app uses it for |
|---|---|---|
| `name`, `lang`, `baseUrl` | yes | Display, the source ID (`name` + `lang`), "Open in web view". `baseUrl` may be a getter (for a base-URL setting) |
| `supportsLatest` | no (`true`) | `false` hides the Latest tab; still implement `getLatestUpdates` (throw) |
| `versionId` | no (`1`) | Part of the source ID. Raise only when old URLs are useless; it orphans libraries |
| `id` | no | A fixed ID (decimal string) instead of the generated one |
| `getPopularManga(page)` | yes | Browse › Popular |
| `getLatestUpdates(page)` | yes | Browse › Latest |
| `getSearchMangaList(page, query, filters)` | yes | Search, with the user's filter states |
| `getMangaByUrl(url)` | no | A pasted link in search (see [deep links](#opening-a-manga-from-a-url-deep-links)) |
| `getFilterList()` | no (`[]`) | The filter sheet |
| `fetchMangaUpdate(manga, chapters, fetchDetails, fetchChapters)` | yes | Details page, chapter list, library updates |
| `getPageList(chapter)` | yes | The reader |
| `getImageUrl(page)` | no | When pages only know their image after another request |
| `getImageRequest(page)` | no | Headers for each image (may be `async`) |
| `getImageTransform(page, width, height)` | no | Unscrambling images (host level 2) |
| `setupPreferenceScreen(screen)` | no | The source's settings screen |
| `configureClient(builder)` | no | Rate limits and cookies |
| `configureHeaders(headers)` | no | Headers for every request (default: `Referer: <baseUrl>/`) |
| `getMangaUrl(manga)`, `getChapterUrl(chapter)` | no | The page "Open in web view" opens (default `baseUrl + url`) |
| `client`, `preferences`, `headers` | provided | The HTTP client, the stored settings, the current headers |

Errors you throw reach the user as `My Site (EN) getPageList failed: <message>` and the app's log.
Throw with a message that says what was missing: `expectFirst` already does
(`Selector 'div.reader' matched 0 nodes on https://…`).

## Models

Field names are the Tachiyomi/Mihon ones, so code from that world reads the same.

```ts
const manga = SManga.create();
manga.setUrlWithoutDomain(link.absUrl("href")); // store paths, not full URLs
manga.title = "…";
manga.author = "…";          // null when unknown
manga.artist = "…";
manga.description = "…";
manga.genre = "Action, Drama"; // comma-separated
manga.status = SManga.ONGOING; // UNKNOWN, ONGOING, COMPLETED, LICENSED, PUBLISHING_FINISHED, CANCELLED, ON_HIATUS
manga.thumbnail_url = "https://…";
manga.initialized = true;      // details have been fetched

const chapter = SChapter.create();
chapter.url = "/series/x/chapter-3";
chapter.name = "Chapter 3: Title";
chapter.date_upload = parseIsoDate("2026-11-01T09:00:00Z"); // milliseconds, 0 when unknown
chapter.chapter_number = 3;    // -1 when unknown
chapter.scanlator = "Group";   // null when none

new Page(index, url, imageUrl);          // url: anything you need later (a Referer, a page to load)
new MangasPage(mangas, hasNextPage);
new SMangaUpdate(manga, chapters);
```

**Store paths, not full URLs** (`setUrlWithoutDomain`): the app keeps `url` in the library and
hands it back to you, so a site that moves domains keeps working once `baseUrl` changes.

## Popular and latest

Return one page of results and whether there is a next one. Most sites share one card layout
between popular, latest and search, so one parse function serves all three:

```ts
async getPopularManga(page: number): Promise<MangasPage> {
  const document = (await this.client.get(popularMangaUrl(this.baseUrl, page), Fetch.DOCUMENT)).asJsoup();
  return mangaListParse(document);
}

// parse.ts
export function mangaListParse(document: Document): MangasPage {
  const mangas = document.select("ul.series-grid > li.card").map(mangaFromElement);
  const hasNextPage = document.selectFirst("nav.pagination a[rel=next]") !== null;
  return new MangasPage([...mangas], hasNextPage);
}
```

## Search

`getSearchMangaList(page, query, filters)` receives your own filter objects with the user's
states applied. When the query is a URL, the SDK calls `getMangaByUrl` instead. Build the URL in
`api.ts` and let each filter add its own parameters:

```ts
export function searchMangaUrl(baseUrl: string, page: number, query: string, filters: FilterList): HttpUrl {
  const url = toHttpUrl(`${baseUrl}/search`).newBuilder();
  url.addQueryParameter("q", query.trim());
  url.addQueryParameter("page", String(page));
  for (const filter of filters) if (isUriFilter(filter)) filter.addToUri(url);
  return url.build();
}
```

## Filters

All the Tachiyomi kinds exist: `Header`, `Separator`, `Select`, `Text`, `CheckBox`, `TriState`,
`Group`, `Sort`. Subclass them and find them again with `instanceof`. For the common
"label → value" pattern use `ValueSelect`, `ValueCheckBox` and `ValueTriState`:

```ts
class TypeFilter extends ValueSelect {
  constructor() { super("Type", [["Any", ""], ["Manga", "manga"], ["Manhwa", "manhwa"]]); }
}
class GenreFilter extends Group<ValueTriState> {
  constructor() { super("Genres", [new ValueTriState("Action", "1"), new ValueTriState("Horror", "5")]); }
}

override getFilterList(): FilterList {
  return [new Header("Ignored when searching for a link"), new TypeFilter(), new Separator(), new GenreFilter(),
          new Text("Author"), new Sort("Sort by", ["Popularity", "Rating"], { index: 0, ascending: false })];
}

// In search:
if (filter instanceof TypeFilter) url.addQueryParameter("type", filter.selectedValue());
if (filter instanceof GenreFilter) for (const genre of filter.state) {
  if (genre.isIncluded()) url.addQueryParameter("genre", genre.value);
  if (genre.isExcluded()) url.addQueryParameter("exclude", genre.value);
}
```

| Kind | `state` |
|---|---|
| `Select` / `ValueSelect` | index of the chosen value; `selectedValue()` on `ValueSelect` |
| `Text` | the text |
| `CheckBox` | `true` / `false` |
| `TriState` | `0` ignore, `1` include, `2` exclude (`isIncluded()`, `isExcluded()`) |
| `Group` | the child filters |
| `Sort` | `{index, ascending}` or `null` |
| `Header`, `Separator` | none (labels) |

**The app sends states back by position** onto a fresh `getFilterList()`, so keep the list's order
and length stable. Filters loaded from the site: `FilterDataCache` returns stored data at once and
refreshes it in the background (kept three days in settings); show a `Header(FILTER_FETCH_HINT)`
until it has data. Helpers: `checkedValues(group)`, `firstInstanceOrNull(filters, Type)`.

## Details and chapters

The app asks for both through one call and says which part it needs:

```ts
async fetchMangaUpdate(manga: SManga, chapters: SChapter[], fetchDetails: boolean, fetchChapters: boolean): Promise<SMangaUpdate> {
  const [updatedManga, updatedChapters] = await Promise.all([
    fetchDetails ? this.getMangaDetails(manga) : Promise.resolve(manga),
    fetchChapters ? this.getChapterList(manga) : Promise.resolve(chapters),
  ]);
  return new SMangaUpdate(updatedManga, updatedChapters);
}
```

Return chapters **newest first**. Set `date_upload` (`parseDate`, `parseIsoDate`) and, when the
name has no plain number, `chapter_number`. If one page holds both details and chapters, fetch it
once and parse both from the same document.

## Pages

`getPageList(chapter)` returns `Page`s with `imageUrl` set, or with only `url` plus a
`getImageUrl(page)` override when each image needs another request. Lazy-loaded images usually
keep the real address in `data-src`.

## Image requests

The app calls `getImageRequest(page)` for every image. The default sends `this.headers` (with
`Referer: <baseUrl>/`). Override it for a CDN that wants something else; keep it free of network
work unless it must refresh a token (it may be `async`):

```ts
override getImageRequest(page: Page): ImageRequest {
  if (!page.imageUrl) throw new Error(`Page ${page.index + 1} has no image URL`);
  return { url: page.imageUrl, headers: { ...this.headers, Referer: page.url } };
}
```

## Scrambled images (image interceptors)

Host level 2. Given the downloaded image's size, return tile moves and the app draws them
(`null`: leave the image as it is). Byte-level rewriting (XOR, custom codecs) is not possible.

```ts
override async getImageTransform(page: Page, width: number, height: number): Promise<ImageTransform | null> {
  const order = orderFromUrl(page.imageUrl);
  if (!order) return null;
  const w = Math.trunc(width / 4), h = Math.trunc(height / 4);
  return { width, height, tiles: order.map((from, to) => ({
    sx: (from % 4) * w, sy: Math.trunc(from / 4) * h, sw: w, sh: h,
    dx: (to % 4) * w, dy: Math.trunc(to / 4) * h,
  })) };
}
```

## Opening a manga from a URL (deep links)

When the search query is a URL, the SDK calls `getMangaByUrl(url)` and shows what it returns:

```ts
protected override async getMangaByUrl(url: HttpUrl): Promise<SManga | null> {
  const [section, slug] = url.pathSegments;
  if (url.host !== toHttpUrl(this.baseUrl).host || section !== "series" || !slug) return null;
  return mangaDetailsParse((await this.client.get(`${this.baseUrl}/series/${slug}`, Fetch.DOCUMENT)).asJsoup());
}
```

## Settings (preferences)

```ts
override setupPreferenceScreen(screen: PreferenceScreen): void {
  screen.addPreference(new SwitchPreferenceCompat({ key: "showTitles", title: "Show chapter titles", summary: "", defaultValue: true }));
  screen.addPreference(new ListPreference({ key: "quality", title: "Image quality", summary: "%s",
    entries: ["Original", "Compressed"], entryValues: ["original", "compressed"], defaultValue: "original" }));
  screen.addPreference(new MultiSelectListPreference({ key: "langs", title: "Languages",
    entries: ["English", "Spanish"], entryValues: ["en", "es"], defaultValue: ["en"] }));
  screen.addPreference(new EditTextPreference({ key: "suffix", title: "Title suffix", summary: "", defaultValue: "" }));
}

// Read them in calls, fresh every time:
this.preferences.getBoolean("showTitles", true);
this.preferences.getString("quality", "original");
this.preferences.getStringSet("langs", ["en"]);
this.preferences.edit().putString("cache", json).apply(); // a source may store its own data
```

Ready-made: `baseUrlPreference(default)` + `preferredBaseUrl(preferences, default)` (a base-URL
override for sites that move; the source ID does not change) and
`deduplicateChaptersPreference()` + `deduplicateChapters(chapters)`. **Never rename a key after
release**: users' values are stored under it.

## Rate limits, headers, cookies

```ts
protected override configureClient(builder: ClientBuilder): void {
  builder.rateLimit(4, seconds(1), (url) => url.host === "cdn.my-site.example"); // specific rules first
  builder.rateLimit(2, seconds(1));                                              // then the rest
  builder.addCookie("my-site.example", [["adult", "1"]]);                        // sent with every request there
}

protected override configureHeaders(headers: Headers): Headers {
  return { ...headers, Origin: this.baseUrl };
}
```

The first matching rate-limit rule applies. The app adds a real browser's headers (Safari's) for
the `Fetch` kind of each request and keeps cookies per site, shared with its web view, so a
challenge the user passed there applies to your requests.

## HTTP

```ts
const response = await this.client.get(url, Fetch.DOCUMENT);                       // a page
const json = (await this.client.get(apiUrl, Fetch.XHR)).parseAs<MyDto>();          // an API
await this.client.post(url, new FormBody().add("q", query).build(), { headers, fetch: Fetch.XHR });
await this.client.post(url, jsonBody({ q: query }), Fetch.XHR);
const res = await this.client.get(url, { ensureSuccess: false });                  // handle 404 yourself
if (!res.isSuccessful) …
await this.client.get(url, { responseType: "base64" });                            // binary body as Base64
```

| | |
|---|---|
| `Fetch.DOCUMENT`, `Fetch.XHR`, `Fetch.IMAGE` | Which browser headers the app adds; `.from(pageUrl)` sets the initiator |
| `Response` | `code`, `url` (final, after redirects), `body`, `header(name)`, `isSuccessful`, `asJsoup()`, `parseAs<T>()` |
| `ensureSuccess` | Default `true`: a status outside 200–299 throws `HTTP <code> from <host>` |
| Errors | `HttpError` with the host's message first; a Cloudflare message lets the app offer its web view |

## HTML

`response.asJsoup()` (or `parseHtml(html, baseUri)`) gives a Jsoup-style tree, built by the app:

| | |
|---|---|
| `select(css)`, `selectFirst(css)`, `expectFirst(css)` | `expectFirst` throws "Selector '…' matched 0 nodes on <url>" |
| `text()`, `ownText()`, `wholeText()`, `data()`, `html()`, `outerHtml()`, `val()` | Normalised text, own text, raw text, script data, markup |
| `attr(name)`, `hasAttr(name)`, `absUrl(name)`, `attr("abs:href")` | Attributes; `absUrl` resolves against the page URL |
| `parent()`, `children()`, `nextElementSibling()`, `previousElementSibling()`, `tagName()`, `id()`, `hasClass()` | Navigation |
| `Elements`: `eachText()`, `attr(name)` (first match), `text()`, `html()`, `first()`, `last()`, `isEmpty()`, `isNotEmpty()`, `expectFirst()`, `select()` | Lists (also a normal array: `map`, `filter` …) |

Selectors are Jsoup's: `:contains(text)` (case-insensitive), `:containsOwn`, `:containsData`,
`:has(sel)`, `:matches(regex)`, `:eq(n)`, `:lt(n)`, `:gt(n)`, `[attr~=regex]`, `[attr!=value]`,
`[^prefix]`, a leading `> child`. `element.select(css)` includes the element itself. Prefer
selectors that do not depend on class-name case or on the exact markup `html()` prints (see
[Node harness vs the apps](#node-harness-vs-the-apps)).

## JSON APIs (dto.ts)

Declare each response in `dto.ts` and map it in `parse.ts`:

```ts
// dto.ts
export interface ChapterListDto { chapters: { number: number; title: string | null; slug: string; published_at: string }[] }
// index.ts
const dto = (await this.client.get(chapterListUrl(this.baseUrl, manga.url), Fetch.XHR)).parseAs<ChapterListDto>();
return chapterListParse(dto, manga.url);
```

`parseAs` errors name the URL and show the start of the body, so an HTML error page instead of
JSON is easy to spot.

## Helpers

| Area | Functions |
|---|---|
| Strings | `substringAfter`, `substringBefore`, `substringAfterLast`, `substringBeforeLast`, `removePrefix`, `removeSuffix` |
| Dates | `parseDate(text, "MMM d, yyyy")` (English, device time zone; `yyyy yy MMMM MMM MM M dd d HH H hh h mm ss SSS a`; 0 on failure), `parseIsoDate`, `startOfDay(daysAgo)`, `seconds(n)`, `minutes(n)` |
| URLs | `toHttpUrl(s)`, `toHttpUrlOrNull(s)`, `HttpUrl.parse`; `url.host`, `pathSegments`, `queryParameter(name)`, `resolve(link)`, `newBuilder()` → `addQueryParameter`, `setQueryParameter`, `addPathSegment(s)`, `build()` (OkHttp's encoding) |
| Hashing, Base64 | `md5(text)`, `sha256(text)`, `base64Encode`, `base64Decode`, `md5Bytes`, `base64ToBytes`, `bytesToBase64`, `hexToBytes`, `bytesToHex`, `utf8Encode`, `utf8Decode` |
| Crypto | `aesCbcDecrypt(bytes, key, iv)`, `cryptoJsDecrypt(ciphertextB64, passphrase, saltHex)`, `evpBytesToKey` |
| Scripts | `evaluateIsolated(script)`: run a site's packed or obfuscated script in a fresh, empty context (5 s, no DOM) and get its result as a string |
| Web view | `runWebView({url, userAgent?, headers?, script?, pollScript?, timeoutMs?, loadImages?, visible?})` (host level 2): load a page in a real browser and collect data from it. `script` runs before the page's scripts and may call `__tachiyomi.post(text)` / `__tachiyomi.done()`; `pollScript` is evaluated every half second and a non-empty string ends the run; result `{payloads, result, html, url, timedOut}`. The Node tools cannot run it; test it in the app |
| Logging | `log.debug(…)`, `log.warn(…)`, `log.error(…)` reach the app's log |
| Strings in several languages | `new Intl(lang, messages).get(key)` |

## Several sources in one extension

One extension can hold several sources, for example one per language. Each gets its own ID from
its `name` and `lang`; `extension.json` says `"lang": "all"` and the folder is `src/all/<name>`:

```ts
class MySite extends KeiSource {
  readonly name = "My Site";
  readonly baseUrl = "https://my-site.example";
  constructor(readonly lang: string, private readonly siteLang = lang) { super(); }
}
export default defineExtension([new MySite("en"), new MySite("es-419", "es-la"), new MySite("pt-BR", "pt")]);
```

Test another source of the extension with `"source": 1` in a case, or `--source 1` in `npm run debug`.

## Themes

`sdk/themes/` holds engines for site software many sites share (`madara`, `mangathemesia`,
`mmrcms`). A site on one is a subclass with a few overrides:

```ts
import { defineExtension } from "@sdk";
import { ChapterMode, Madara } from "@sdk/themes/madara";

class MySite extends Madara {
  readonly name = "My Site";
  readonly lang = "en";
  readonly baseUrl = "https://my-site.example";
  protected override get chapterMode() { return ChapterMode.MangaAjax; }
}
export default defineExtension([new MySite()]);
```

`npm run new -- --theme madara …` writes this. Each `theme.json` has the base class and a hint
listing the common overrides; read the theme's source for the rest (overridable values are
`protected get x()` getters).

## Source IDs

A manga source's ID is the first 8 bytes of `MD5("<name lowercased>/<lang>/<versionId>")`, sign bit
cleared, as a decimal string (the Tachiyomi scheme; `scripts/source-id.mjs`). Library entries,
history and downloads are keyed by it, so **never rename a published source or change its `lang`
or `versionId`**. The base URL is not part of it. `npm run validate` refuses an ID change against
your published index.

## The host (`__host`)

What the apps define before your script runs. The SDK wraps all of it; you never call it directly.

| `__host` | |
|---|---|
| `apiLevel` | `2` |
| `http(payloadJSON, callback)` | Every request: `{source, url, method, headers, body, bodyBase64, fetch, initiator, cookies, rateLimit, ensureSuccess, responseType}` → `{status, url, headers, body}` |
| `parseHtml(html, baseUri)` | The element tree |
| `prefGet(source, key)`, `prefSet(source, key, valueJSON)` | Per-source settings |
| `evaluate(script)` | `evaluateIsolated` |
| `md5`, `sha256`, `base64Encode`, `base64Decode` | Text helpers |
| `log(level, message)` | The app's log |
| `webview(payloadJSON, callback)` | Level 2: `runWebView` |

Level 1 is HTTP, HTML, settings, hashing and isolated evaluation; level 2 adds web-view runs and
image transforms. An app refuses an extension whose `api` is above its own level. What the
contract does not carry: arbitrary response rewriting (only image tile moves), web-view request
interception, related-manga lists, and per-entry memo fields (keep what you need in the URL).

---

# Media sources

A media source finds shows (anime, and later movies and TV) and returns playable streams. It runs
in its own context: the app installs `__mediaHost`, sets `__SOURCE_ID` and `__settings`, loads
`media-prelude.js` (bundled in the apps and pinned by hash; the copy in `sdk/media/` is the same
file), then your script, then calls `__mediaRuntime.describe()` once and `invoke(method, argsJSON,
callback)` for each call.

```
src/<lang>/<name>/
  extension.json   {"name", "lang", "versionCode", "nsfw", "kind": "media", "type": ["anime"], "mediaApi": 1}
  index.ts         the MediaSource subclass: one method per app call; fetches, delegates
  api.ts           pure request building: URLs, the episode-URL format
  parse.ts         pure response parsing: JSON → MediaItem, MediaDetail, Episode
  dto.ts           response types
  settings.ts      getSettings() and the default base URL
  keys.ts          keys or tokens that rotate, so a change is a one-line fix
  extractors/      one file per embedded player host → VideoSource[]
  icon.png, fixtures/, tests.json
```

`extension.json` adds `kind: "media"`, `type` (non-empty array of `anime`, `movie`, `tv`) and
`mediaApi: 1`, and optionally `broken: "<reason>"` (built and tested, but left out of `media.json`).
**The folder name is the source's `id`** in `media.json` and its `__SOURCE_ID`; the apps key
library entries by `md5("<repository URL>|<id>")`, so never rename it after release (a different
repository URL also makes it a different source).

## Calls

| Method | Arguments | Returns | Required |
|---|---|---|---|
| `getInfo` | `[]` | `{name, lang, baseUrl, logo, type, version}` | provided by `MediaSource` |
| `getHome` | `[options]` | `[{title, id?, items: [MediaItem]}]`; a row with `id` pages through `getHomePage` | no (`[]`) |
| `getHomePage` | `[rowId, page, options]` | `[MediaItem]` | no (`[]`) |
| `search` | `[query, page, options]` | `[MediaItem]` | yes |
| `getDetail` | `[url, options]` | `MediaDetail` | yes |
| `getEpisodes` | `[url, options]` | `[Episode]` | no (`getDetail(url).episodes`) |
| `getVideoSources` | `[episodeUrl, options]` | `[VideoSource]` | yes |
| `getSettings` | `[]` | `[SettingDef]` | no (`[]`) |

`options` is `{category?: "sub" | "dub"}` (the cut the user picked) plus anything later levels add;
the app sends `{}` when nothing is set.

## Media models

```ts
interface MediaItem {        // a card
  id: string;                // stable within the source
  title: string;
  url: string;               // what the app passes back to getDetail
  cover?: string | null;
  englishTitle?: string | null;
  type?: "anime" | "movie" | "tv";
  year?: number | string | null;
  genres?: string[];
  subCount?: number; dubCount?: number;
  sourceId?: string;         // this.sourceId
}

interface MediaDetail extends MediaItem {
  description?: string | null;
  status?: string;
  studios?: string[];
  episodes: Episode[];       // increasing numbers
  malId?: number | null; anilistId?: number | null; tmdbId?: number | null; tmdbIsTv?: boolean; // tracker matching
}

interface Episode {
  id: string;                // stable within the show
  number: number;            // the source's number; the apps map it to tracker numbering
  title?: string | null;
  url: string;               // what the app passes to getVideoSources
  thumbnail?: string | null; airDate?: string | null; filler?: boolean;
}
```

Unknown extra fields are allowed everywhere and passed through. Keep the `url` formats stable after
release: the apps store them for history and downloads.

## Video sources

```ts
interface VideoSource {
  url: string;                       // master playlist or file
  quality: string;                   // "auto" for an adaptive master, "1080p", "720p" …
  container: "hls" | "mp4" | "mkv";  // guessed from the URL when left out
  headers: Record<string, string>;   // sent with EVERY request for this stream
  kind: "sub" | "dub" | "raw";
  audioLang?: string | null;         // "ja", "en" …
  label?: string | null;             // the server's name in the source picker
  subtitles: { url: string; lang: string; label?: string; format?: "vtt" | "srt" | "ass"; default?: boolean }[];
  skips?: { type: "intro" | "outro" | "recap"; start: number; end: number }[]; // seconds
}
```

- **`headers` go with every request** for that stream: playlist, variant playlists, segments,
  keys and subtitles. Most CDNs answer 403 without the embed host's `Referer`/`Origin` and often
  its `User-Agent`.
- Use `kind` honestly: never put a subtitled stream under a dub label.
- `qualitySources(masterUrl, playlist, template, {maxHeight, includeAuto})` turns one HLS master
  into `"auto"` plus one source per height (tallest first); `parseHlsMaster` gives you the
  variants and renditions if you need more.
- The prelude normalises every result (defaults `quality: "auto"`, `kind: "sub"`, subtitle
  `format` from the URL, string headers), so a missing field never crashes the player.

## MediaSource and MediaClient

```ts
import { defineMediaExtension, type MediaDetail, type MediaItem, type MediaOptions, MediaSource, type VideoSource } from "@sdk/media";

class MyAnime extends MediaSource {
  readonly id = "myanime";              // = the folder name
  readonly name = "My Anime";
  readonly lang = "en";
  readonly defaultBaseUrl = "https://my-anime.example";

  override headers() { return { Referer: `${this.baseUrl}/` }; }  // every request through this.client

  override async search(query: string, page: number, options?: MediaOptions): Promise<MediaItem[]> { … }
  override async getDetail(url: string): Promise<MediaDetail> { … }
  override async getVideoSources(episodeUrl: string, options?: MediaOptions): Promise<VideoSource[]> { … }
}
export default defineMediaExtension(new MyAnime());
```

| `MediaSource` | |
|---|---|
| `baseUrl` | The user's `baseUrl` setting when set, else `defaultBaseUrl` |
| `setting(key, fallback)` | The user's value for a key you declared in `getSettings()` |
| `sourceId` | What items carry as `sourceId` |
| `type`, `version` | For `getInfo()` (`"anime"`, `"1.0.0"` by default) |
| `client` | A `MediaClient` |

`this.client.get(url, options)` / `post(url, body, options)` return the SDK's `Response` (`code`,
`url`, `body`, `header()`, `parseAs<T>()`). Options: `headers`, `referer`, `xhr` (adds
`X-Requested-With`), `timeoutMs`, `followRedirects`, `ensureSuccess` (default `true`).
`client.text(url)` / `client.json(url)` return `""` / `null` on failure instead of throwing,
except for a Cloudflare check, which always propagates.

**HTML in media sources.** The media hosts on iPhone and desktop do not provide an HTML parser
(`parseHtml` / `asJsoup()` fail there with "this host has no HTML parser"); only Android has one.
Prefer a site's JSON API, or read HTML with regular expressions and `prelude().htmlText()`.

Also exported from `@sdk/media`: `HttpUrl`, `toHttpUrl`, `FormBody`, `jsonBody`, the crypto
helpers, `parseHlsMaster`, `qualitySources`, and `prelude()` for typed access to the prelude's
globals. Never import `"@sdk"` in a media source: the manga host's HTTP is not there.

## Media settings

```ts
override getSettings(): SettingDef[] {
  return [
    { key: "preferredAudio", label: "Preferred audio", type: "enum", default: "sub",
      options: [{ value: "sub", label: "Subtitles" }, { value: "dub", label: "Dub" }] },
    { key: "hideFiller", label: "Hide filler episodes", type: "bool", default: false },
    { key: "baseUrl", label: "Site address", type: "text", default: "" },
    { key: "apiKey", label: "Your API key", type: "secret", default: "" },   // kept in the keychain
  ];
}
// in a call:
const audio = this.setting("preferredAudio", "sub");
```

Types: `text`, `secret`, `bool`, `enum`. The app replaces `__settings` when the user changes a
value, so read settings inside calls.

## The prelude

`media-prelude.js` defines, for every media script: `fetch(url, {method, headers, body,
timeoutMs, followRedirects | redirect: "manual", responseType})` → `{ok, status, statusText,
headers, setCookie, url, redirected, body, text(), json()}`; `setTimeout`/`clearTimeout`;
`atob`/`btoa`; `base64ToBytes`, `bytesToB64`, `bytesToHex`; `sha256Hex` (a Promise);
`aesDecrypt({mode: "cbc" | "ctr" | "ecb", keyHex, ivHex, dataB64, padding?, output?})` (a Promise,
native AES in every app: prefer it to a JavaScript AES); `unpackJs` (Dean Edwards packer);
`htmlText` (tags removed, entities decoded, whitespace collapsed); `absUrl(href, base)`; `console`;
`__SOURCE_ID`; `__settings`. Reach them with `prelude()` from `@sdk/media`.

`fetch` refuses non-http(s) schemes and local-network addresses, applies the timeout, and turns a
Cloudflare/captcha page (`cf-mitigated: challenge`, or a 403/429/503 with challenge markers) into
an error. Every HTTP status is a response, not an error.

The prelude also accepts scripts in the Zangetsu provider format (plain global functions
`getInfo`, `search`, `getDetail`, `getVideoSources`, …), which is why the models use those names.
Write new sources with the SDK.

## Errors

A failed call reaches the app as `<Source name> <method> failed: <message>`. One prefix has a
meaning: `challenge: <host> is showing a Cloudflare or captcha check`. The app then offers the
page in a web view; after the user passes it, that host's cookies and the web view's User-Agent go
with later requests. You get this for free by not catching the prelude's challenge errors (rethrow
any error whose `name` is `ChallengeError`).

---

# Testing

## tests.json

Each extension has a `tests.json`: **routes** (which saved file answers which URL) and **cases**
(a call and what its result must contain). `npm test` runs every case offline against the
fixtures; `npm run mock` serves the same routes over HTTP.

```json
{
  "routes": [
    { "url": "https://manga.example.invalid/browse?sort=popular&page=1", "file": "fixtures/popular.html" },
    { "url": "https://manga.example.invalid/search?", "match": "prefix", "file": "fixtures/search-empty.html" }
  ],
  "cases": [
    { "name": "popular", "call": "popular", "args": [1], "expect": { "mangas.length": 2, "mangas.0.title": "Moonlit Garden", "hasNextPage": true } }
  ],
  "live": [{ "name": "popular", "call": "popular", "args": [1], "expect": { "mangas.length": { "gt": 0 } } }]
}
```

Routes match the exact URL, or every URL starting with it (`"match": "prefix"`); the fragment is
ignored and the first match wins, so put exact routes before a prefix fallback. Anything else is a
404 that names the URL. A route may add `"status"` and `"headers"`.

**Manga cases** (`cases`):

| `call` | `args` | Result |
|---|---|---|
| `popular`, `latest` | `[page]` | `{mangas: [...], hasNextPage}` |
| `search` | `[page, query]` or `[page, query, filterStates]` | same |
| `details` | `[{url, title}]` | the manga, merged as the app merges |
| `chapters` | `[{url, title}]` | `[chapter, …]` |
| `mangaUpdate` | `[{url, title}]` | `{manga, chapters}` |
| `pages` | `[{url, name}]` | `[{index, url, imageUrl}, …]` |
| `imageURL` | `[{index, url}]` | a string (use `""` as the path) |
| `imageTransform` | `[{index, url, imageUrl}, width, height]` | `{width, height, tiles}` or null |
| `filters` | `[]` | the filter list as JSON |

`expect` maps a dotted path (`chapters.0.name`; `length` for arrays; `""` for the whole result) to
a value, or to `{"contains": text}`, `{"gt": number}` or `{"localDate": "yyyy-MM-dd"}`. Field names
are the model's (`thumbnail_url`, `date_upload`, `chapter_number`); a null field never equals
anything, so leave it out. `"settings": {"key": value}` sets stored preferences for the case and
`"source": 1` calls another source of the extension. Filter states are the JSON of
`npm run debug -- <ext> filters`, by position; only `type` and `state` matter
(`examples/manga-example/tests.json` has one). `live` cases are not run by `npm test`; they
document a smoke test against the real site.

**Media cases** (`media`), plus `"mediaLive": {"query": "…"}` for `npm run live`:

| Expectation | Passes when |
|---|---|
| `minResults: n` | the result list has at least n items |
| `firstTitleMatches: "re"` | the first item's title matches (case-insensitive) |
| `titleMatches: "re"` | the detail's title matches |
| `hasEpisodes: true` | the detail (or episode list) is non-empty |
| `malId: n` | the detail's `malId` is n |
| `count: n` | exactly n episodes (or results) |
| `monotonic: true` | episode numbers strictly increase |
| `someHls: true` | at least one source is HLS |
| `headersHaveReferer: true` | every source carries a Referer |
| `subtitleLangs: [...]` | each listed language is among the subtitles |
| `paths: {...}` | path expectations on the raw result, as for manga |
| `error: "re"` | the call fails with a matching message |

Calls: `getInfo`, `getHome`, `getHomePage`, `search`, `getDetail`, `getEpisodes`,
`getVideoSources`, `getSettings`; missing arguments default (`search` page 1, options `{}`). A case
can pass `"settings": {…}` for `__settings`. A request for a media segment fails the case.

`npm run validate` catches the usual slips: an unknown top-level key or case key (whose cases
would silently never run), a case without `expect`, a route to a missing file, unused fixtures.

## Unit tests

What a case cannot express (request headers, rate-limit rules, many settings combinations) goes in
`<name>.test.mjs` next to the source, run by `npm run test:unit` with `node:test`. Load the built
bundle with the Node host and a transport of your own; `examples/manga-example/manga-example.test.mjs`
is the example. The name must end in `.test.mjs`.

## Node harness vs the apps

The harness runs your real bundle with a Node implementation of the host, shaped like the apps
(same calls, same JSON, results merged and rounded as the apps do). The apps remain the final
check; the known differences:

| Area | Node harness | Apps |
|---|---|---|
| Class selectors | `.Foo` is case-sensitive | iPhone matches classes case-insensitively |
| `html()`, `outerHtml()` | Not pretty-printed | Pretty-printed on iPhone; avoid asserting on raw markup |
| `:matches()`, `[attr~=regex]` | JavaScript regex; a leading `(?i)` becomes the `i` flag | Java-style regex; possessive quantifiers and some `\p{…}` classes differ |
| `:matchText`, `[abs:attr]` in selectors | Not supported | Supported |
| Body charset | Fixtures are read as UTF-8 | Decoded with the response's charset |
| `runWebView` | Fails with "no web view" | Runs a real browser |
| Media `parseHtml` | Available | Missing on iPhone and desktop |
| Dates | Machine time zone | Device time zone |
| Cloudflare | `debug`/`live` report it, never bypass it | The user passes it in a web view |

If a case passes in Node and fails in the app (or the reverse), the cause is usually in this table.
