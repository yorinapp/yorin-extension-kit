// Example Manga (example source for a fake site): the source's settings.
//
// Keys and defaults live here; the source reads them through the getters below on every call
// (never in a constructor or field initialiser: the host is not ready while the script loads).
// Never rename a key after release: users' values are stored under it.
import {
  baseUrlPreference,
  ListPreference,
  type PreferenceScreen,
  preferredBaseUrl,
  type SharedPreferences,
  SwitchPreferenceCompat,
} from "@sdk";

export const DEFAULT_BASE_URL = "https://manga.example.invalid";

const PREF_IMAGE_QUALITY = "imageQuality";
const PREF_CHAPTER_TITLES = "showChapterTitles";

export type ImageQuality = "original" | "compressed";

export function setupPreferenceScreen(screen: PreferenceScreen): void {
  screen.addPreference(
    new ListPreference({
      key: PREF_IMAGE_QUALITY,
      title: "Image quality",
      summary: "%s",
      entries: ["Original", "Compressed (saves data)"],
      entryValues: ["original", "compressed"],
      defaultValue: "original",
    }),
  );
  screen.addPreference(
    new SwitchPreferenceCompat({
      key: PREF_CHAPTER_TITLES,
      title: "Show chapter titles",
      summary: "Off: chapters are listed as \"Chapter 12\" only.",
      defaultValue: true,
    }),
  );
  // An editable base URL for when the site moves; the source ID does not change.
  screen.addPreference(baseUrlPreference(DEFAULT_BASE_URL));
}

export function imageQuality(preferences: SharedPreferences): ImageQuality {
  return preferences.getString(PREF_IMAGE_QUALITY, "original") === "compressed" ? "compressed" : "original";
}

export function showChapterTitles(preferences: SharedPreferences): boolean {
  return preferences.getBoolean(PREF_CHAPTER_TITLES, true);
}

export function baseUrl(preferences: SharedPreferences): string {
  return preferredBaseUrl(preferences, DEFAULT_BASE_URL);
}
