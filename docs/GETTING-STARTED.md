# Getting started

From an empty folder to an extension running in Yorin on your phone. Everything here runs in
Node: no Xcode or Android Studio needed.

1. [Install](#1-install)
2. [Build and test the examples](#2-build-and-test-the-examples)
3. [Run them against the mock site](#3-run-them-against-the-mock-site)
4. [Write your own extension](#4-write-your-own-extension)
5. [Save fixtures and write tests](#5-save-fixtures-and-write-tests)
6. [Package it](#6-package-it)
7. [Host the repository on GitHub](#7-host-the-repository-on-github)
8. [Add it in Yorin](#8-add-it-in-yorin)
9. [Update an extension](#9-update-an-extension)
10. [When something breaks](#10-when-something-breaks)

## 1. Install

You need [Node.js](https://nodejs.org) 24 or newer and git.

```sh
cd yorin-extension-kit
npm install
```

That installs the build tools (esbuild, TypeScript) and the HTML parser the test harness uses.
Nothing here is published to npm.

## 2. Build and test the examples

```sh
npm run build    # dist/: en.mangaexample.js, en.animeexample.js, index.json, media.json, icons
npm test         # SDK tests, unit tests, every tests.json case of both examples
npm run check    # what CI runs: typecheck + test + validate
```

The two examples are complete extensions for a fake site at `*.example.invalid` (a domain that
can never exist, so nothing ever reaches a real server):

- [`examples/manga-example`](../examples/manga-example): an HTML site with a JSON chapter API.
  Popular and latest with paging, search with filters (select, tri-state genres, text, sort),
  pasted links, details, chapters, pages, image headers, rate limits, cookies and three settings.
- [`examples/anime-example`](../examples/anime-example): a JSON API. Home rows with paging, search
  (with the sub/dub cut), details with episodes, video sources from an embedded player
  (AES-encrypted stream URL, HLS qualities, headers, subtitles, intro/outro skips), a direct MP4
  server, a broken server the source survives, and four settings.

Read their `index.ts` first: it is the whole flow on one screen, and each method points to the file
that does the work.

## 3. Run them against the mock site

`npm test` answers requests from saved files. To see an extension talk HTTP end to end, start the
mock site, which serves the same files over a real local server:

```sh
npm run mock                                   # terminal 1: http://127.0.0.1:4555/ lists every route
```

```sh
npm run debug -- manga-example popular 1 --mock                 # terminal 2: one call, with every request and selector
npm run debug -- manga-example details /series/moonlit-garden --mock
npm run debug -- manga-example search moon --mock
npm run debug -- manga-example filters --mock                   # the filter list as JSON
npm run live -- manga-example anime-example --mock              # popular → details → chapters → pages, search → episode → streams
```

`--mock` sends requests for `*.example.invalid` to the mock and leaves every other host alone;
the extension still asks for `https://manga.example.invalid/…`. Search with filter states:

```sh
npm run debug -- manga-example search "" 1 --mock --filters '[{"type":"header"},{"type":"select","state":2},{"type":"select","state":2},{"type":"separator"},{"type":"group","state":[{"type":"tristate","state":1},{"type":"tristate","state":0},{"type":"tristate","state":0},{"type":"tristate","state":0},{"type":"tristate","state":2},{"type":"tristate","state":0}]},{"type":"text","state":""},{"type":"sort","state":{"index":2,"ascending":false}}]'
```

The mock answers only URLs that a `tests.json` routes (edit a fixture and the next request sees
it). It also serves your built repository at `http://127.0.0.1:4555/repo/index.json`, so you can
look at what you would publish. The apps never load extensions from your computer (they refuse
local addresses), so trying an extension in Yorin needs a published repository (step 7).

## 4. Write your own extension

```sh
npm run new                                                                       # asks for everything
npm run new -- --name "My Site" --lang en --base-url https://my-site.example      # a manga extension
npm run new -- --name "My Site" --lang en --base-url https://my-site.example --theme madara   # on a shared engine
npm run new -- --kind media --name "My Anime" --lang en --base-url https://my-anime.example  # a media source
```

This creates `src/<lang>/<name>/` with `extension.json`, the source files with placeholder code,
an empty `fixtures/` and a `tests.json`. Every line to change is marked `TODO(new)`. Add an
`icon.png`. [API.md](API.md) explains each method, model and helper; the examples show them
working.

Then try it on the real site:

```sh
npm run debug -- mysite popular 1
npm run debug -- mysite search "title"
npm run debug -- mysite details /manga/some-title
npm run debug -- mysite pages /manga/some-title/chapter-1
npm run live -- myanime --query "title"                        # media: search → detail → episode 1 → streams
```

`debug` prints every request (status, size, time; `--verbose` adds headers and bodies), every
selector that matched nothing, log messages and the result. Before you start, check the site
opens without a Cloudflare check: the tools report one and never get past it, and neither should
your extension (the app lets the user pass it in a web view).

Once `src/` has an extension of its own, `npm run build` leaves the examples out of `dist/`, so
your repository never offers them. You can delete `examples/` whenever you like (update
`tsconfig.json`'s `include` if you do).

## 5. Save fixtures and write tests

Fixtures are saved responses, so tests run offline and keep passing until you change something.

```sh
npm run debug -- mysite popular 1 --save         # saves every response, routes it in tests.json, adds a case
npm run fixture -- mysite https://my-site.example/manga/x manga        # one URL as fixtures/manga.html
npm run fixture -- mysite "https://my-site.example/api/pages?id=" --prefix
npm run live -- myanime --query "title" --save   # media: the whole run's responses
npm run test:ext mysite                          # this extension's cases
npm run test:ext mysite -- --case popular -v     # one case, with its requests
```

Review the generated expectations, rename fixtures to readable names, and add cases for popular,
latest, search, details, chapters and pages (or search, detail and video sources). The format is
in [API.md › tests.json](API.md#testsjson). Fixtures are public once you push them: no account
pages, cookies, tokens or personal data (`npm run validate` catches the obvious ones).

## 6. Package it

```sh
npm run check     # typecheck, all tests, validation
npm run build     # dist/ is the repository
```

`dist/index.json` lists your manga extensions and `dist/media.json` your media sources, each with
the script's SHA-256; [REPO-FORMAT.md](REPO-FORMAT.md) describes every field. Publish `dist/` as
it is.

## 7. Host the repository on GitHub

**With the included workflow** (recommended):

1. Create an empty GitHub repository and push this folder to its `main` branch.
2. In the repository settings, under Actions › General › Workflow permissions, allow "Read and
   write permissions".
3. Every push to `main` runs `npm run check`; when `src/` has an extension of your own, the
   workflow publishes `dist/` to a branch named `repo` (force-pushed, one commit).

Your repository URLs are then:

```
https://raw.githubusercontent.com/<you>/<repo>/repo/index.json   (manga)
https://raw.githubusercontent.com/<you>/<repo>/repo/media.json   (media)
```

This is the layout `harold0011/ext-index` uses as well.

**By hand**, from a clean build:

```sh
npm run check && npm run build
cd dist
git init -b repo && git add -A && git commit -m "Publish"
git push -f https://github.com/<you>/<repo>.git repo
```

Any static HTTPS host works the same way: upload the contents of `dist/`.

## 8. Add it in Yorin

Manga extensions and media sources are added in different places, because the apps run them
differently. Paste the raw URL of the index:

| | Manga (`index.json`) | Media (`media.json`) |
|---|---|---|
| iPhone and iPad | Browse › Extensions › Add a repository | Sources › Sources › Add repository |
| Android | Source repositories (Browse › Extensions) › add the URL | Sources › Repositories › Add repository |
| Desktop (Windows, macOS, Linux) | Sources › Add a repository (the `index.json` field) | Sources › Add a repository (the `media.json` field) |

Then install your extension from the list. The app checks each script against its SHA-256 and
offers an update whenever `versionCode` grows. Menu names can move between app versions; if you
cannot find the screen, search the app's settings for "repository".

## 9. Update an extension

1. Change the code, refresh the fixtures that changed (`npm run debug -- mysite <call> --save --refresh`).
2. `npm run bump -- mysite` (raises `versionCode`), or `npm run bump -- --changed` after an SDK update.
3. `npm run check`, push. The apps offer the update on their next refresh.

`npm run validate` compares your build with what the `repo` branch already serves and fails when a
changed script kept its `versionCode`, or when a source ID would change (which would empty
everyone's library). Never rename a published source, change its `lang`, or rename a media
source's folder.

## 10. When something breaks

| Symptom | Try | Usual cause |
|---|---|---|
| Browse or search is empty | `npm run debug -- <ext> popular 1` | Selectors with **0 nodes** are listed: the markup changed |
| "Selector '…' matched 0 nodes on …" | `npm run debug -- <ext> details <url> --verbose` | Same, on one page; compare with the saved HTML |
| HTTP 404 everywhere | `npm run debug -- <ext> details <url>` | URLs or the domain changed: update `api.ts` / `baseUrl` |
| "… is showing a Cloudflare check" | try in the app | The tools never bypass it; the app lets the user pass it |
| HTTP 429 / 503 after a few requests | `npm run live -- <ext>` | Add or tighten `builder.rateLimit(...)` |
| "JSON parse failed at <url> … body starts: <!DOCTYPE" | `npm run debug -- <ext> <call>` | The API returned an error page; check the headers it needs |
| Chapter dates are 0 | `npm run debug -- <ext> chapters <url>` | The date pattern changed or is relative ("2 days ago") |
| Images fail in the app but URLs look right | override `getImageRequest` | The image host needs a `Referer` or other header |
| Streams fail to play | check the source's `headers` | The CDN needs `Referer`/`Origin`/`User-Agent` on every request |
| "is a fake .invalid domain" | `npm run mock`, then add `--mock` | You ran an example without the mock |
| Works in Node, fails in the app | [Node harness vs the apps](API.md#node-harness-vs-the-apps) | Class-name case, regex dialect, no HTML parser for media on iPhone/desktop |

## Command reference

| Command | What it does |
|---|---|
| `npm run build [-- <pkg>]` | Build `dist/` (`--examples` / `--no-examples` to force the examples in or out) |
| `npm test` | SDK tests, unit tests, every extension's cases |
| `npm run test:ext <ext>` | One extension's cases (`--case <text>`, `-v`) |
| `npm run check` | typecheck + test + validate (what CI runs) |
| `npm run validate` | Schema, files, tests.json, placeholders, sandbox rules, IDs, versionCode bumps |
| `npm run mock` | The local mock site for `*.example.invalid` (`--port <n>`) |
| `npm run debug -- <ext> <call> [args]` | One call with requests, selectors and the result (`--mock`, `--fixtures`, `--save`, `--verbose`, `--full`, `--source <n>`, `--filters <json>`) |
| `npm run live -- <ext> …` | The whole flow on the site (`--mock`, `--query`, `--episode`, `--save`, `--probe`) |
| `npm run fixture -- <ext> <url> [name]` | Save one response as a fixture (`--prefix`, `--post`, `--header`, `--mock`) |
| `npm run new` | Scaffold an extension (`--kind`, `--name`, `--lang`, `--base-url`, `--theme`, `--nsfw`, `--yes`) |
| `npm run bump -- <ext> \| --changed` | Raise `versionCode` |

`<ext>` can be the package (`en.mysite`), the folder name (`mysite`), the path, or an example's
folder (`manga-example`).
