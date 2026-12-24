// Shapes emitted by scripts/build-citation-data.ts for the pages. The files the
// browser loads, one per book, are described in tree.ts.

export interface SourceIndexEntry {
  id: string;
  shortId: string;
  title: string;
  author?: string;
  totalPassages: number;
  totalCitations: number;
}

export interface BookMeta {
  slug: string;
  id: string;
  title: string;
  total: number; // citations
  passages: number;
}

// Per-book citation counts by (author, work), for the overview-page filter.
// rows: [bookIndex, authorIndex, workIndex, citationCount]
export interface Facets {
  authors: string[];
  works: string[];
  rows: [number, number, number, number][];
}

export interface SourceMeta extends SourceIndexEntry {
  built: string; // when the citations index behind the data was built
  books: BookMeta[];
}
