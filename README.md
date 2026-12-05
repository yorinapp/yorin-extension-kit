# Yorin extension kit

Everything you need to write manga and anime extensions for [Yorin](https://yorin.app) in its own
JavaScript extension format: the SDKs, a test harness that runs your extension the way the apps
do, two complete example extensions with a fake site to run them against, and the build that
packages a repository Yorin can install from.

Extensions are TypeScript, bundled into one plain script each and published in a repository: an
`index.json` (manga) or `media.json` (anime and other video) that lists every script with its
SHA-256. Yorin runs them in a sandboxed JavaScript engine: JavaScriptCore on iPhone and iPad,
QuickJS on Android and desktop.

## Quick start

```sh
npm install                                          # Node 24 or newer
npm test                                             # build and test both examples
npm run mock                                         # leave running: a local fake site
npm run live -- manga-example anime-example --mock   # in a second terminal: run them end to end
npm run new -- --name "My Site" --lang en --base-url https://my-site.example   # start your own
```

Then follow [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) to test it, publish it on GitHub
and add it in Yorin.

## What's inside

| | |
|---|---|
| [`docs/GETTING-STARTED.md`](docs/GETTING-STARTED.md) | Install, build, test, the mock site, writing and publishing an extension, adding it in Yorin |
| [`docs/API.md`](docs/API.md) | The extension contract: models, source methods, filters, settings, HTTP/HTML helpers, media streams, host API levels, sandbox rules and limits, tests |
| [`docs/REPO-FORMAT.md`](docs/REPO-FORMAT.md) | `index.json` and `media.json`, SHA-256 pinning, API levels, icons, versioning |
| [`examples/manga-example`](examples/manga-example) | A manga extension for a fake HTML site: browse, search with filters, details, chapters, pages, image headers, settings |
| [`examples/anime-example`](examples/anime-example) | A media source for a fake JSON API: home rows, search, episodes, HLS streams with headers, subtitles and skip times, settings |
| `sdk/src`, `sdk/themes` | The manga SDK (`@sdk`) and engines for site software many sites share |
| `sdk/media` | The media SDK (`@sdk/media`) and the media prelude the apps load before every media script |
| `scripts/` | Build, test runner, mock site, debugger, fixture recorder, scaffolding, validation |
| `src/` | Where your extensions go (`src/<lang>/<name>/`) |
| `.github/workflows/publish.yml` | Checks every push and publishes `dist/` to a `repo` branch |

The examples use `*.example.invalid` addresses, which can never resolve, so nothing in this kit
talks to a real site. Yorin's own index, `harold0011/ext-index`, shows the published layout:
`https://raw.githubusercontent.com/<owner>/<repo>/repo/index.json`.

## Rules for extensions

Extensions run inside other people's apps, so: no Cloudflare or captcha bypassing (the app shows
challenges to the user), no credentials or tokens in code or fixtures, no tracking or ads, mark
adult sites `nsfw`, and media sources return streams without downloading media segments. The
details are in [API.md › Sandbox and limits](docs/API.md#sandbox-and-limits).

## Licence

Apache License 2.0, see [LICENSE](LICENSE). The manga SDK and themes are ports of
[keiyoushi/extensions-source](https://github.com/keiyoushi/extensions-source) code (Apache-2.0);
attributions are in [NOTICE](NOTICE). Not affiliated with Tachiyomi, Mihon or Keiyoushi.
