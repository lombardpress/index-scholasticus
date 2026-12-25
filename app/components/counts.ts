// The counts behind the matrix page (public/data/matrix.json): every citation, counted once by the divisions its two ends
// are in. The build writes the file, the browser reads it. lbp-components' CitationMatrix takes the first part as it is
// (its CitationCounts, described in its matrix.ts); `books` is this site's own.

import { cleanTitle } from "./tree";

/** [id, short title or 0, index of what it is part of (-1: a work), order, indexes of its expression types] */
export type CountNode = [string, string | 0, number, number | null, number[]?];

export interface CountsFile {
  built: string;
  nodes: CountNode[];
  works: Record<number, { author?: string; born?: number; died?: number; groups?: number[] }>;
  groups: [string, string][];
  types: [string, string, number][];
  /** [citing node, cited node, quotations, references] for each pair, one after another */
  pairs: number[];
  /** The files of each citing work's books (public/data/cites/<work>/<slug>.json), by the id of the book. */
  books: Record<string, Record<string, string>>;
}

export interface CountedPlace {
  id: string;
  label: string | null;
  order: number | null;
  types: string[];
}
export interface CountedWork {
  author?: string | null;
  born?: number | null;
  died?: number | null;
  groups: string[];
}

export class CountsBuilder {
  private nodes: CountNode[] = [];
  private index = new Map<string, number>();
  private works: CountsFile["works"] = {};
  private counts = new Map<string, [number, number, number, number]>();
  private typeIndex: Map<string, number>;
  private groupIndex: Map<string, number>;

  constructor(
    private types: { id: string; title: string | null; parent: string | null }[],
    private groups: { id: string; title: string | null }[],
    private work: (id: string) => CountedWork | undefined
  ) {
    this.typeIndex = new Map(types.map((t, i) => [t.id, i]));
    this.groupIndex = new Map(groups.map((g, i) => [g.id, i]));
  }

  /** A resource is where it is in its work, so its id is enough to know it by. */
  private node(chain: CountedPlace[]): number {
    let parent = -1;
    for (const p of chain) {
      let i = this.index.get(p.id);
      if (i === undefined) {
        i = this.nodes.length;
        this.index.set(p.id, i);
        const label = cleanTitle(p.label ?? "") || 0;
        const types = p.types.flatMap((t) => this.typeIndex.get(t) ?? []);
        this.nodes.push(types.length ? [p.id, label, parent, p.order, types] : [p.id, label, parent, p.order]);
        const w = parent < 0 ? this.work(p.id) : undefined;
        if (w) {
          this.works[i] = {
            author: w.author ?? undefined,
            born: w.born ?? undefined,
            died: w.died ?? undefined,
            groups: w.groups.flatMap((g) => this.groupIndex.get(g) ?? []),
          };
        }
      }
      parent = i;
    }
    return parent;
  }

  /** Both ends as paths of divisions, from the work down. */
  add(citing: CountedPlace[], cited: CountedPlace[], reference: boolean) {
    const [a, b] = [this.node(citing), this.node(cited)];
    const key = `${a} ${b}`;
    let row = this.counts.get(key);
    if (!row) this.counts.set(key, (row = [a, b, 0, 0]));
    row[reference ? 3 : 2]++;
  }

  file(built: string, books: CountsFile["books"]): CountsFile {
    return {
      built,
      nodes: this.nodes,
      works: this.works,
      groups: this.groups.map((g) => [g.id, g.title ?? g.id]),
      types: this.types.map((t) => [t.id, t.title ?? t.id, this.typeIndex.get(t.parent ?? "") ?? -1]),
      pairs: [...this.counts.values()].flat(),
      books,
    };
  }
}
