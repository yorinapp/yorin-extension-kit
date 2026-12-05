// lib-multisrc/madara @ d9420cd1. A site on this theme:
//
//   class MySite extends Madara {
//     readonly name = "My Site";
//     readonly lang = "en";
//     readonly baseUrl = "https://my-site.example";
//     protected override get chapterMode() { return ChapterMode.MangaAjax; }
//   }
export * from "./filters";
export { Madara } from "./madara";
export { ChapterMode, MadaraBase, type SearchCard } from "./madara-base";
export { MadaraNoAjax } from "./madara-no-ajax";
