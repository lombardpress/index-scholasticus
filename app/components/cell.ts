// The citations behind one number of the matrix. The matrix knows which divisions cite which; the citations
// themselves are in the files of the citing books, which are loaded as the reader goes on.

import type { CountsFile } from "./counts";
import { decodeTitles, cleanTitle, type BookFile, type Cite } from "./tree";

export interface MatrixView {
  rows: string;
  columns: string;
  kind: "all" | "quote" | "ref";
  values: "count" | "row" | "column";
  sortRows: string;
  sortColumns: string;
  focus: string;
}
export interface MatrixItem {
  key: string;
  label: string;
  name: string;
}
export interface MatrixCell {
  row: MatrixItem;
  column: MatrixItem;
  count: number;
  pairs: { citing: string; cited: string; count: number }[];
}

/** A citing paragraph and a passage, with every citation between the two. */
export interface Between {
  citing: string;
  citingTitle: string;
  cited: string;
  citedTitle: string;
  cites: Cite[];
}

export interface BookPart {
  /** Under public/data/cites. */
  file: string;
  /** "<citing division> <cited division>" */
  pairs: Set<string>;
}

const pairKey = (citing: string, cited: string) => `${citing} ${cited}`;

/** The book files a cell's citations are in, in the order of the texts. */
export function booksOf(counts: CountsFile, cell: MatrixCell): BookPart[] {
  const index = new Map(counts.nodes.map((n, i) => [n[0], i]));
  const parts = new Map<string, BookPart>();
  for (const { citing, cited } of cell.pairs) {
    const path: string[] = [];
    for (let i = index.get(citing) ?? -1; i >= 0; i = counts.nodes[i][2]) path.unshift(counts.nodes[i][0]);
    const [work, book] = path;
    const slugs = counts.books[work] ?? {};
    // paragraphs in no book are kept in files of their own (build-citation-data.ts)
    const files = book ? [slugs[book]] : ["paragraphs", "whole-work", "unplaced-passages"].map((b) => slugs[b]);
    for (const slug of files) {
      if (!slug) continue;
      const file = `${work}/${slug}.json`;
      if (!parts.has(file)) parts.set(file, { file, pairs: new Set() });
      parts.get(file)!.pairs.add(pairKey(citing, cited));
    }
  }
  return [...parts.values()];
}

/** The citations of one book that are in the cell, by citing paragraph and passage, in the order of the text. */
export function citationsIn(book: BookFile, part: BookPart, divisions: Set<string>, kind: MatrixView["kind"]): Between[] {
  const titles = decodeTitles(book.nodes);
  const title = (i: number) => cleanTitle(titles[i]).replace(/,? Paragraph [^,]*$/, "") || book.nodes[i][0];
  // a paragraph is counted in the nearest division above it
  const divisionOf = (i: number): string => {
    while (i >= 0 && !divisions.has(book.nodes[i][0])) i = book.nodes[i][2];
    return i >= 0 ? book.nodes[i][0] : "";
  };
  const found = new Map<string, Between>();
  for (const [own, far, ref, text, start, end] of book.cites) {
    if ((kind === "quote" && ref) || (kind === "ref" && !ref)) continue;
    if (!part.pairs.has(pairKey(divisionOf(own), divisionOf(far)))) continue;
    const key = `${own} ${far}`;
    let between = found.get(key);
    if (!between) {
      between = { citing: book.nodes[own][0], citingTitle: title(own), cited: book.nodes[far][0], citedTitle: title(far), cites: [] };
      found.set(key, between);
    }
    between.cites.push({ ref: ref === 1, text, start, end });
  }
  // the file has the order of the paragraphs in their own division, not across divisions
  const path = (i: number): number[] => (i < 0 ? [] : [...path(book.nodes[i][2]), book.nodes[i][3] ?? Number.MAX_SAFE_INTEGER]);
  return [...found]
    .map(([key, between]) => ({ between, at: path(Number(key.split(" ")[0])) }))
    .sort((a, b) => {
      const i = a.at.findIndex((n, j) => n !== b.at[j]);
      return i < 0 ? a.at.length - b.at.length : a.at[i] - (b.at[i] ?? -1);
    })
    .map(({ between }) => between);
}
