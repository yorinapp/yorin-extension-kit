// Example Manga (example source for a fake site): JSON response types.
//
// One interface per JSON response, fields as the API sends them. Types only.

export interface ChapterListDto {
  series: string;
  chapters: ChapterDto[];
}

export interface ChapterDto {
  number: number;
  title: string | null;
  slug: string;
  /** ISO 8601. */
  published_at: string;
  group: string | null;
}
