/**
 * build-citation-data.ts
 *
 * Builds the site's data from the SCTA citations API, whose /export gives every
 * citation in the archive with the divisions above both of its ends
 * (https://scta.info/docs/citations-api/, "Everything at once").
 *
 * The index is written in both directions from the same citations:
 *  - "forward" (cited source → passage → citing texts)
 *  - "reverse" (citing work → paragraph → cited passages)
 *
 * For the pages, read when the site is built:
 *   app/data/<citations|cites>/index.json, <work>.meta.json, <work>.facets.json
 * For the browser, one compact file per book (its format: app/components/tree.ts):
 *   public/data/<source|cites>/<work>/<book>.json
 * and for the matrix page, every citation counted by division (app/components/counts.ts):
 *   public/data/matrix.json, and app/data/matrix.json with what the page itself says about it
 *
 *   tsx scripts/build-citation-data.ts [URL or file]     (or CITATIONS_EXPORT)
 */

import fs from "fs";
import path from "path";
import {
  allPassages,
  buildTree,
  cleanTitle,
  countCites,
  encodeTitle,
  type BookFile,
  type NodeRow,
} from "../app/components/tree";
import { CountsBuilder, type CountsFile } from "../app/components/counts";
import type { BookMeta, Facets, SourceIndexEntry, SourceMeta } from "../app/components/types";
import type { Direction } from "../app/components/wording";

const INPUT = process.argv[2] || process.env.CITATIONS_EXPORT || "https://scta.info/api/citations/v1/export";
const ROOT = process.cwd();
const OUT: Record<Direction, { pages: string; books: string }> = {
  forward: { pages: path.join(ROOT, "app/data/citations"), books: path.join(ROOT, "public/data/source") },
  reverse: { pages: path.join(ROOT, "app/data/cites"), books: path.join(ROOT, "public/data/cites") },
};

// ── The export's records ──────────────────────────────────────────────────────

interface Header { record: "index"; built: string; works: number; resources: number; citations: number }
interface WorkRecord { record: "work"; id: string; title: string | null; author_title: string | null; author_born?: number | null; author_died?: number | null; groups?: string[] }
interface Group { record: "group"; id: string; title: string | null }
interface ExpressionType { record: "expression_type"; id: string; title: string | null; parent: string | null }
interface Resource { record: "resource"; id: string; title: string | null; label: string | null; type: string | null; level: number | null; order: number | null; parent: string | null; work: string | null; expression_types?: string[] }
interface Citation { record: "citation"; element: string; kind: "quote" | "ref"; text: string | null; citing: string | null; cited: string | null; start: number | null; end: number | null }
type AnyRecord = Header | Group | ExpressionType | WorkRecord | Resource | Citation;

interface Export {
  built: string;
  groups: Group[];
  types: ExpressionType[];
  works: Map<string, WorkRecord>;
  resources: Map<string, Resource>;
  citations: Citation[];
}

async function load(input: string): Promise<Export> {
  let text: string;
  if (/^https?:/.test(input)) {
    const res = await fetch(input);
    if (!res.ok) throw new Error(`${input} answered ${res.status}`);
    text = await res.text();
  } else {
    text = fs.readFileSync(input, "utf-8");
  }
  let header: Header | undefined;
  const groups: Group[] = [];
  const types: ExpressionType[] = [];
  const works = new Map<string, WorkRecord>();
  const resources = new Map<string, Resource>();
  const citations: Citation[] = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const r = JSON.parse(line) as AnyRecord;
    if (r.record === "index") header = r;
    else if (r.record === "group") groups.push(r);
    else if (r.record === "expression_type") types.push(r);
    else if (r.record === "work") works.set(r.id, r);
    else if (r.record === "resource") resources.set(r.id, r);
    else if (r.record === "citation") citations.push(r);
  }
  // a download that was cut off must not replace good data with part of it
  if (!header || !header.citations || header.works !== works.size || header.resources !== resources.size || header.citations !== citations.length) {
    throw new Error(`the export is incomplete: ${JSON.stringify(header)}, but read ${works.size} works, ${resources.size} resources, ${citations.length} citations`);
  }
  if (!types.length) console.warn("the export has no expression types: the matrix can't show the same part in every work");
  return { built: header.built, groups, types, works, resources, citations };
}

// ── Where a resource is ───────────────────────────────────────────────────────

interface Place { id: string; title: string | null; order: number | null; paragraph?: boolean }

// What can't be traced to a work (its id is mistyped in a text, or the graph
// doesn't know it) is kept, in a group of its own.
const UNPLACED: Place[] = [
  { id: "unplaced", title: "Unplaced", order: null },
  { id: "unplaced-passages", title: "Passages not traced to a work", order: null },
];

/** The path to a resource, from its work down to itself. */
function placer({ resources, works }: Export) {
  const known = new Map<string, Place[]>();
  return (id: string): Place[] => {
    let chain = known.get(id);
    if (chain) return chain;
    const up: Place[] = [];
    const seen = new Set<string>();
    let r = resources.get(id);
    let top = r;
    while (r && !seen.has(r.id)) {
      seen.add(r.id);
      up.unshift({ id: r.id, title: r.title, order: r.order, paragraph: r.type === "structureBlock" });
      top = r;
      r = r.parent ? resources.get(r.parent) : undefined;
    }
    if (!up.length) up.push({ id, title: null, order: null });
    if (top?.level === 1) chain = up;
    else {
      // the chain is broken, but the graph may still say which work it is in
      const work = resources.get(id)?.work;
      const w = work ? works.get(work) : undefined;
      chain = w && w.id !== up[0].id ? [{ id: w.id, title: w.title, order: null }, ...up] : [...UNPLACED, ...up];
    }
    known.set(id, chain);
    return chain;
  };
}

// ── One direction ─────────────────────────────────────────────────────────────

const urlSafe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");

/** Collects one book's citations into the compact file. */
class BookBuilder {
  readonly file: BookFile = { nodes: [], cites: [], authors: {} };
  private index = new Map<string, number>();

  constructor(readonly id: string, readonly title: string, readonly order: number, private works: Export["works"]) {}

  /** The index of the last node of a path, adding what isn't there yet. */
  private node(chain: Place[]): number {
    let parent = -1;
    let above: string | null = null;
    for (const p of chain) {
      const key = `${parent} ${p.id}`;
      let i = this.index.get(key);
      if (i === undefined) {
        i = this.file.nodes.length;
        this.index.set(key, i);
        const row: NodeRow = [p.id, encodeTitle(p.title, p.id, above), parent, p.order];
        this.file.nodes.push(row);
        const author = parent < 0 ? this.works.get(p.id)?.author_title : null;
        if (author) this.file.authors[i] = author;
      }
      parent = i;
      above = p.title;
    }
    return parent;
  }

  add(own: Place[], far: Place[], c: Citation) {
    this.file.cites.push([this.node(own), this.node(far), c.kind === "ref" ? 1 : 0, c.text ?? "", c.start, c.end]);
  }
}

/** Writes one direction's files. Returns the files of each work's books, by the id of the book. */
function buildDirection(data: Export, direction: Direction, place: (id: string) => Place[]): CountsFile["books"] {
  const works = new Map<string, { title: string; books: Map<string, BookBuilder> }>();
  let skipped = 0;
  for (const c of data.citations) {
    if (!c.cited) {
      skipped++; // it says that it cites something, but not what
      continue;
    }
    // a quotation in a paragraph without an id is known by its own
    const citing = place(c.citing ?? c.element);
    const cited = place(c.cited);
    let [own, far] = direction === "forward" ? [cited, citing] : [citing, cited];
    // a citation of a work as a whole: a book of its own, so that it has a page
    if (own.length === 1) own = [own[0], { id: "whole-work", title: "The work as a whole", order: -1 }, own[0]];
    // the graph doesn't say which part of the work some paragraphs are in: together, not a book each
    if (own.length === 2 && own[1].paragraph) {
      own = [own[0], { id: "paragraphs", title: "Paragraphs outside any book", order: null }, own[1]];
    }

    const [top, bookPlace] = own;
    let work = works.get(top.id);
    if (!work) works.set(top.id, (work = { title: cleanTitle(top.title ?? "") || top.id, books: new Map() }));
    // a book cited as a whole is also the passage in it
    if (own.length === 2) own = [...own, bookPlace];
    let book = work.books.get(bookPlace.id);
    if (!book) {
      book = new BookBuilder(bookPlace.id, cleanTitle(bookPlace.title ?? "") || bookPlace.id, bookPlace.order ?? Number.MAX_SAFE_INTEGER, data.works);
      work.books.set(bookPlace.id, book);
    }
    book.add(own, far, c);
  }

  const { pages, books: booksDir } = OUT[direction];
  for (const dir of [pages, booksDir]) {
    fs.rmSync(dir, { recursive: true, force: true }); // nothing left from works that are gone
    fs.mkdirSync(dir, { recursive: true });
  }

  const index: SourceIndexEntry[] = [];
  const files: CountsFile["books"] = {};
  for (const [shortId, work] of works) {
    const books = [...work.books.values()].sort((a, b) => a.order - b.order);
    const slugs = new Set<string>();
    const metas: BookMeta[] = [];
    const facets = new FacetBuilder();
    fs.mkdirSync(path.join(booksDir, shortId));
    files[shortId] = {};
    books.forEach((book, bi) => {
      const base = urlSafe(book.id.split("/").pop() || book.id) || "book";
      let slug = base;
      for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
      slugs.add(slug);
      files[shortId][book.id] = slug;
      const passages = allPassages(buildTree(book.file, direction));
      for (const p of passages)
        for (const g of p.groups) for (const w of g.works) facets.add(bi, g.author, w.label, countCites(w));
      metas.push({ slug, id: book.id, title: book.title, total: book.file.cites.length, passages: passages.length });
      fs.writeFileSync(path.join(booksDir, shortId, `${slug}.json`), JSON.stringify(book.file));
    });
    const entry: SourceIndexEntry = {
      id: shortId,
      shortId,
      title: work.title,
      author: data.works.get(shortId)?.author_title ?? undefined,
      totalPassages: metas.reduce((s, b) => s + b.passages, 0),
      totalCitations: metas.reduce((s, b) => s + b.total, 0),
    };
    index.push(entry);
    const meta: SourceMeta = { ...entry, built: data.built, books: metas };
    fs.writeFileSync(path.join(pages, `${shortId}.meta.json`), JSON.stringify(meta));
    fs.writeFileSync(path.join(pages, `${shortId}.facets.json`), JSON.stringify(facets.done()));
  }

  // Most citations first; what has no place, last.
  const rank = (e: SourceIndexEntry) => (e.id === UNPLACED[0].id ? -1 : e.totalCitations);
  index.sort((a, b) => rank(b) - rank(a));
  fs.writeFileSync(path.join(pages, "index.json"), JSON.stringify(index, null, 2));

  const total = index.reduce((s, e) => s + e.totalCitations, 0);
  const lost = index.find((e) => e.id === UNPLACED[0].id)?.totalCitations ?? 0;
  console.log(`[${direction}] ${index.length} works, ${total} citations (${lost} unplaced; ${skipped} left out: they don't say what they cite)`);
  return files;
}

// ── The matrix ────────────────────────────────────────────────────────────────

function buildMatrix(data: Export, place: (id: string) => Place[], books: CountsFile["books"]) {
  const counts = new CountsBuilder(data.types, data.groups, (id) => {
    const w = data.works.get(id);
    return w && { author: w.author_title, born: w.author_born, died: w.author_died, groups: w.groups ?? [] };
  });
  // the divisions above a paragraph; what can't be placed is one row, not a row for each mistyped id
  const divisions = (id: string) => {
    const chain = place(id);
    const kept = chain[0].id === UNPLACED[0].id ? [chain[0]] : chain.filter((p) => !p.paragraph);
    return kept.map((p) => {
      const r = data.resources.get(p.id);
      return { id: p.id, label: r?.label || p.title, order: p.order, types: r?.expression_types ?? [] };
    });
  };
  const known = new Map<string, ReturnType<typeof divisions>>();
  const of = (id: string) => {
    if (!known.has(id)) known.set(id, divisions(id));
    return known.get(id)!;
  };
  let total = 0;
  for (const c of data.citations) {
    if (!c.cited) continue;
    counts.add(of(c.citing ?? c.element), of(c.cited), c.kind === "ref");
    total++;
  }
  const file = counts.file(data.built, books);
  const text = JSON.stringify(file);
  fs.writeFileSync(path.join(ROOT, "public/data/matrix.json"), text);
  fs.writeFileSync(path.join(ROOT, "app/data/matrix.json"), JSON.stringify({ built: data.built, total }));
  console.log(`[matrix] ${total} citations between ${file.pairs.length / 4} pairs of divisions, ${(text.length / 1e6).toFixed(1)} MB`);
}

// Citation counts by (book, author, work), so that an overview page can filter
// its books without loading them. Names are stored once.
class FacetBuilder {
  private names = { authors: new Map<string, number>(), works: new Map<string, number>() };
  private counts = new Map<string, number>();
  private n(kind: "authors" | "works", name: string) {
    const m = this.names[kind];
    if (!m.has(name)) m.set(name, m.size);
    return m.get(name)!;
  }
  add(book: number, author: string, work: string, count: number) {
    const key = `${book}|${this.n("authors", author)}|${this.n("works", work)}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + count);
  }
  done(): Facets {
    return {
      authors: [...this.names.authors.keys()],
      works: [...this.names.works.keys()],
      rows: [...this.counts].map(([key, n]) => [...key.split("|").map(Number), n] as Facets["rows"][number]),
    };
  }
}

async function main() {
  console.log(`Loading ${INPUT} ...`);
  const data = await load(INPUT);
  console.log(`${data.citations.length} citations, index built ${data.built}`);
  const place = placer(data);
  buildDirection(data, "forward", place);
  const books = buildDirection(data, "reverse", place);
  buildMatrix(data, place, books);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
