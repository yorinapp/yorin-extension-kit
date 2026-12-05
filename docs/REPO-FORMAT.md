# The repository format

An extension repository is a folder of static files on any HTTPS host: a JSON index, the scripts
it lists and their icons. `npm run build` writes exactly that into `dist/`; you publish `dist/`
as it is. Yorin's own index, `harold0011/ext-index`, is in this format and is a good model of the
URLs:

```
https://raw.githubusercontent.com/<owner>/<repo>/repo/index.json   manga extensions
https://raw.githubusercontent.com/<owner>/<repo>/repo/media.json   media sources
```

## Layout

```
dist/                         = the `repo` branch
  index.json                  manga extensions (an array; may be [])
  media.json                  media sources (an array; may be [])
  en.mysite.js                one script per extension, named <pkg>.js
  en.myanime.js
  icon/en.mysite.png          one icon per extension
  icon/en.myanime.png
  media-prelude.js            the prelude your media scripts were tested with (for reference; the apps use their own copy)
```

`file` and `icon` are relative to the index's URL, so the folder can live anywhere: a `repo`
branch on GitHub (what the [publish workflow](../.github/workflows/publish.yml) does), GitHub
Pages, any static host. Users add the URL of `index.json` (manga) or `media.json` (media) in the
app; the two kinds are added in different places because the apps run them differently.

## index.json (manga extensions)

```json
[
  {
    "name": "Example Manga",
    "pkg": "en.mangaexample",
    "versionCode": 1,
    "versionName": "2.1",
    "lang": "en",
    "nsfw": false,
    "api": 2,
    "file": "en.mangaexample.js",
    "sha256": "7f7a8076…",
    "icon": "icon/en.mangaexample.png",
    "sources": [
      { "name": "Example Manga", "lang": "en", "id": "712815673375441830", "baseUrl": "https://manga.example.invalid" }
    ]
  }
]
```

| Field | Meaning |
|---|---|
| `name` | The extension's name in the list (`extension.json` `name`) |
| `pkg` | `<lang>.<folder>`: unique within the repository, never changed after release |
| `versionCode` | Integer; the apps offer an update when it grows |
| `versionName` | Shown to users: `<api>.<versionCode>` |
| `lang` | `en`, `pt-BR`, … or `all` |
| `nsfw` | `true` when the site hosts adult content |
| `api` | The host API level the script needs (`2`). An app with a lower level refuses to install it and asks the user to update |
| `file` | The script, relative to the index |
| `sha256` | Lowercase hex SHA-256 of the script's bytes |
| `icon` | Optional; relative to the index |
| `sources[]` | One per source in the extension: `name`, `lang`, `id` (decimal string, see [Source IDs](API.md#source-ids)), `baseUrl` |

## media.json (media sources)

```json
[
  {
    "name": "Example Anime",
    "pkg": "en.animeexample",
    "kind": "media",
    "mediaApi": 1,
    "type": ["anime"],
    "versionCode": 1,
    "versionName": "1.1",
    "lang": "en",
    "nsfw": false,
    "file": "en.animeexample.js",
    "sha256": "e67217ed…",
    "icon": "icon/en.animeexample.png",
    "id": "animeexample",
    "baseUrl": "https://anime.example.invalid",
    "hasSettings": true
  }
]
```

| Field | Meaning |
|---|---|
| `kind` | Always `"media"`; how the apps tell this index from a manga one |
| `mediaApi` | The prelude level the script needs (`1`); an app with a lower level shows it as needing an update |
| `type` | `anime`, `movie`, `tv` |
| `versionCode`, `versionName` | As for manga; `versionName` is `<mediaApi>.<versionCode>` |
| `id` | The source's id (the folder name, its `__SOURCE_ID`). Library entries are keyed by `md5("<media.json URL>|<id>")`: never change it, and keep the repository URL stable |
| `baseUrl` | The default address, for display |
| `hasSettings` | Whether the source declares settings |
| `pkg`, `name`, `lang`, `nsfw`, `file`, `sha256`, `icon` | As for manga |

## Integrity

- The apps download `file`, hash it and **refuse it unless the SHA-256 matches** the entry. They
  re-hash installed scripts at every launch; a changed file is marked broken.
- The build is reproducible (same input, same bytes), so the hash only changes when the script
  does. Every change to the built script, including an SDK update it picks up, needs a higher
  `versionCode`, or installed apps never see it. `npm run validate` compares your build with the
  published index and names the extensions that need a bump; `npm run bump -- <ext>` (or
  `--changed`) does it.
- Indexes are fetched with cache-busting, so a new `versionCode` shows up on the next refresh.

## Icons

A square PNG, 192×192 or larger (256×256 is a good size), in `icon.png` next to the source. The
build copies it to `dist/icon/<pkg>.png`. Without one the apps show a placeholder.

## Versioning rules

| Change | What to do |
|---|---|
| Any change to an extension's script | Raise its `versionCode` |
| SDK update in this kit | Rebuild; raise `versionCode` of every extension whose hash changed (`npm run bump -- --changed`) |
| The site moved | Change `baseUrl` (or the default base URL) and raise `versionCode`. The source ID does not depend on the base URL |
| Rename a source, change its `lang` or `versionId` | Don't: the ID changes and users lose their library entries |
| Rename a media source's folder | Don't: its `id` changes, same effect |
| Remove an extension | Delete it; installed copies keep working until the user removes them |

Unknown fields in index entries are ignored by the apps today, but keep to the fields above: the
format is shared by several apps and readers.
