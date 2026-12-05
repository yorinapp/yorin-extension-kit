// Example Manga (example source for a fake site): the search filters.
//
// Every filter that changes the search URL implements UriFilter; searchMangaUrl (api.ts) calls
// addToUri on each. The app sends the user's states back by position, so keep this order stable.
import {
  type Filter,
  type FilterList,
  Group,
  Header,
  type HttpUrlBuilder,
  Separator,
  Sort,
  Text,
  ValueSelect,
  ValueTriState,
} from "@sdk";

export interface UriFilter {
  addToUri(builder: HttpUrlBuilder): void;
}

export function isUriFilter(filter: Filter<unknown>): filter is Filter<unknown> & UriFilter {
  return typeof (filter as Partial<UriFilter>).addToUri === "function";
}

/** A select: one value from label → value pairs. */
class TypeFilter extends ValueSelect implements UriFilter {
  constructor() {
    super("Type", [["Any", ""], ["Manga", "manga"], ["Manhwa", "manhwa"], ["Manhua", "manhua"]]);
  }

  addToUri(builder: HttpUrlBuilder): void {
    if (this.selectedValue()) builder.addQueryParameter("type", this.selectedValue());
  }
}

class StatusFilter extends ValueSelect implements UriFilter {
  constructor() {
    super("Status", [["Any", ""], ["Ongoing", "ongoing"], ["Completed", "completed"], ["Hiatus", "hiatus"]]);
  }

  addToUri(builder: HttpUrlBuilder): void {
    if (this.selectedValue()) builder.addQueryParameter("status", this.selectedValue());
  }
}

/** A group of tri-states: tap once to include a genre, twice to exclude it. */
class GenreFilter extends Group<ValueTriState> implements UriFilter {
  constructor() {
    super(
      "Genres",
      [
        ["Action", "1"],
        ["Adventure", "2"],
        ["Comedy", "3"],
        ["Drama", "4"],
        ["Horror", "5"],
        ["Romance", "6"],
      ].map(([name, id]) => new ValueTriState(name, id)),
    );
  }

  addToUri(builder: HttpUrlBuilder): void {
    for (const genre of this.state) {
      if (genre.isIncluded()) builder.addQueryParameter("genre", genre.value);
      else if (genre.isExcluded()) builder.addQueryParameter("exclude", genre.value);
    }
  }
}

class AuthorFilter extends Text implements UriFilter {
  constructor() {
    super("Author");
  }

  addToUri(builder: HttpUrlBuilder): void {
    if (this.state.trim()) builder.addQueryParameter("author", this.state.trim());
  }
}

const SORTS: [label: string, value: string][] = [
  ["Popularity", "popular"],
  ["Latest update", "latest"],
  ["Rating", "rating"],
  ["Title", "title"],
];

/** Sort: a value and a direction. */
class SortFilter extends Sort implements UriFilter {
  constructor() {
    super("Sort by", SORTS.map(([label]) => label), { index: 0, ascending: false });
  }

  addToUri(builder: HttpUrlBuilder): void {
    const selection = this.state ?? { index: 0, ascending: false };
    const value = SORTS[selection.index]?.[1] ?? "popular";
    // The default sort adds nothing, so a plain search keeps a short URL.
    if (selection.index === 0 && !selection.ascending) return;
    builder.addQueryParameter("sort", value);
    builder.addQueryParameter("order", selection.ascending ? "asc" : "desc");
  }
}

export function getFilterList(): FilterList {
  return [
    new Header("Filters are ignored when the search box holds a link"),
    new TypeFilter(),
    new StatusFilter(),
    new Separator(),
    new GenreFilter(),
    new AuthorFilter(),
    new SortFilter(),
  ];
}
