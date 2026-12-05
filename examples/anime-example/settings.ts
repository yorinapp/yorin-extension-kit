// Example Anime (example media source for a fake site): the source's settings.
//
// getSettings() declares them; the apps show them on the source's settings screen and hand the
// values back in __settings, which MediaSource.setting(key, fallback) reads. Never rename a key
// after release: users' values are stored under it. `baseUrl` is special: MediaSource.baseUrl
// uses it when the user set one.
import type { SettingDef } from "@sdk/media";

export const DEFAULT_BASE_URL = "https://anime.example.invalid";

export const PREFERRED_AUDIO = "preferredAudio";
export const MAX_QUALITY = "maxQuality";
export const HIDE_FILLER = "hideFiller";

export function getSettings(): SettingDef[] {
  return [
    {
      key: PREFERRED_AUDIO,
      label: "Preferred audio",
      type: "enum",
      default: "sub",
      options: [
        { value: "sub", label: "Japanese with subtitles" },
        { value: "dub", label: "English dub" },
      ],
    },
    {
      key: MAX_QUALITY,
      label: "Highest quality",
      type: "enum",
      default: "1080",
      options: [
        { value: "1080", label: "1080p" },
        { value: "720", label: "720p" },
        { value: "480", label: "480p" },
      ],
    },
    { key: HIDE_FILLER, label: "Hide filler episodes", type: "bool", default: false },
    { key: "baseUrl", label: "Site address (leave empty for the default)", type: "text", default: "" },
  ];
}
