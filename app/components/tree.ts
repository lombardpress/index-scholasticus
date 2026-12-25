// The citation tree of one book: from the compact file the data build writes
// (public/data/…/<book>.json) to nested groups, to HTML. Pure functions, no DOM
// and no Node: the build script uses them to count, the browser to draw, so
// the two can't disagree.
//
//   passage → author → work → division → paragraph → the quotations in it
//
// In the "reverse" index the passage is a citing paragraph, and the author and
// work levels are the cited source and its book.

import type { Direction } from "./wording";

// ── The file ──────────────────────────────────────────────────────────────────

/** [id, title code (see encodeTitle), index of what it is part of or -1, order] */
export type NodeRow = [string, string | 0, number, number | null];
/** [passage, the other end (both indexes of nodes), 1 for a reference, text, first and last cited word] */
export type CiteRow = [number, number, 0 | 1, string, number | null, number | null];

export interface BookFile {
  nodes: NodeRow[];
  cites: CiteRow[];
  /** Author of each work (a node without a parent), by node index. */
  authors: Record<number, string>;
}

// Titles repeat everything above them ("Biblia, ad Corinthios I, Caput 13,
// Paragraph Icor13_5"), so a file stores what a title adds to its parent's:
// 0 for ", Paragraph <id>", "+…" for another ending, "=…" for a title in full.
export function encodeTitle(title: string | null, id: string, parent: string | null): string | 0 {
  if (!title) return "=";
  if (parent && title.startsWith(parent)) {
    const rest = title.slice(parent.length);
    return rest === `, Paragraph ${id}` ? 0 : `+${rest}`;
  }
  return `=${title}`;
}

export function decodeTitles(nodes: NodeRow[]): string[] {
  const titles: string[] = [];
  const title = (i: number): string => {
    if (titles[i] === undefined) {
      const [id, code, parent] = nodes[i];
      const above = parent >= 0 ? title(parent) : "";
      titles[i] =
        code === 0 ? `${above}, Paragraph ${id}` : code[0] === "+" ? above + code.slice(1) : code.slice(1);
    }
    return titles[i];
  };
  nodes.forEach((_, i) => title(i));
  return titles;
}

// ── The tree ──────────────────────────────────────────────────────────────────

/** One quotation or reference. The words are of the cited passage. */
export interface Cite {
  ref: boolean;
  text: string;
  start: number | null;
  end: number | null;
}
/** A paragraph at the other end, with every citation between it and the passage. */
export interface Entry {
  id: string;
  order: number;
  cites: Cite[];
}
export interface CiteNode {
  label: string;
  order: number;
  entries: Entry[];
  children: CiteNode[];
}
export interface Group {
  author: string;
  works: CiteNode[];
}
export interface Passage {
  id: string;
  order: number;
  count: number;
  groups: Group[];
}
export interface PassageNode {
  label: string;
  order: number;
  passages: Passage[];
  children: PassageNode[];
}

const LAST = Number.MAX_SAFE_INTEGER;

// Some works have an empty top-level title, so their descendants' long titles
// come out as ", Liber primus". Drop that leading separator.
export const cleanTitle = (t: string) => t.replace(/^(\s*,)+\s*/, "");

const collator = new Intl.Collator("en", { numeric: true });
const inOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

export function buildTree(file: BookFile, direction: Direction): PassageNode {
  const titles = decodeTitles(file.nodes);
  const id = (i: number) => file.nodes[i][0];
  const order = (i: number) => file.nodes[i][3] ?? LAST;
  const label = (i: number) => cleanTitle(titles[i]) || id(i);
  const chains: number[][] = [];
  const chain = (i: number): number[] =>
    (chains[i] ??= file.nodes[i][2] >= 0 ? [...chain(file.nodes[i][2]), i] : [i]);

  const author = (top: number) => {
    const name = file.authors[top];
    if (direction === "forward") return name ?? "Unknown";
    return name ? `${name}, ${label(top)}` : label(top);
  };

  // Every node made is remembered by its index, so siblings merge by id, not by title.
  const root: PassageNode = { label: "", order: 0, passages: [], children: [] };
  const divisions = new Map<number, PassageNode>();
  const passages = new Map<number, { passage: Passage; groups: Map<string, Group>; nodes: Map<number, CiteNode>; entries: Map<number, Entry> }>();

  const divisionOf = (path: number[]): PassageNode => {
    let node = root;
    for (const i of path) {
      let next = divisions.get(i);
      if (!next) {
        next = { label: label(i), order: order(i), passages: [], children: [] };
        divisions.set(i, next);
        node.children.push(next);
      }
      node = next;
    }
    return node;
  };

  for (const [own, far, ref, text, start, end] of file.cites) {
    let p = passages.get(own);
    if (!p) {
      p = { passage: { id: id(own), order: order(own), count: 0, groups: [] }, groups: new Map(), nodes: new Map(), entries: new Map() };
      passages.set(own, p);
      // the work and the book are the page itself
      divisionOf(chain(own).slice(2, -1)).passages.push(p.passage);
    }
    p.passage.count++;

    let entry = p.entries.get(far);
    if (!entry) {
      const path = chain(far);
      const name = author(path[0]);
      let group = p.groups.get(name);
      if (!group) {
        group = { author: name, works: [] };
        p.groups.set(name, group);
        p.passage.groups.push(group);
      }
      // the first level is the work's own book; a citation of a whole work has only the work
      let level = group.works;
      let node: CiteNode | undefined;
      for (const i of path.length > 1 ? path.slice(1) : path) {
        node = p.nodes.get(i);
        if (!node) {
          node = { label: label(i), order: order(i), entries: [], children: [] };
          p.nodes.set(i, node);
          level.push(node);
        }
        level = node.children;
      }
      entry = { id: id(far), order: order(far), cites: [] };
      p.entries.set(far, entry);
      node!.entries.push(entry);
    }
    entry.cites.push({ ref: ref === 1, text, start, end });
  }

  const sortCites = (n: CiteNode) => {
    n.children.sort(inOrder);
    n.children.forEach(sortCites);
  };
  for (const { passage } of passages.values()) {
    passage.groups.sort((a, b) => collator.compare(a.author, b.author));
    for (const g of passage.groups) {
      g.works.sort((a, b) => collator.compare(a.label, b.label));
      g.works.forEach(sortCites);
    }
  }
  const sortDivisions = (n: PassageNode) => {
    n.passages.sort((a, b) => a.order - b.order || collator.compare(a.id, b.id));
    n.children.sort(inOrder);
    n.children.forEach(sortDivisions);
  };
  sortDivisions(root);
  return root;
}

// ── Counts ────────────────────────────────────────────────────────────────────

export const countCites = (n: CiteNode): number =>
  n.entries.reduce((s, e) => s + e.cites.length, 0) + n.children.reduce((s, c) => s + countCites(c), 0);
export const countGroup = (g: Group): number => g.works.reduce((s, w) => s + countCites(w), 0);
export const allPassages = (n: PassageNode): Passage[] => [...n.passages, ...n.children.flatMap(allPassages)];
const countAll = (n: PassageNode): number =>
  n.passages.reduce((s, p) => s + p.count, 0) + n.children.reduce((s, c) => s + countAll(c), 0);

/** The citations between a passage and a paragraph at the other end (its URI). */
export function citesBetween(p: Passage, far: string): Cite[] {
  const find = (n: CiteNode): Cite[] | undefined => {
    const here = n.entries.find((e) => uri(e.id) === far)?.cites;
    if (here) return here;
    for (const c of n.children) {
      const found = find(c);
      if (found) return found;
    }
  };
  for (const g of p.groups) for (const w of g.works) {
    const found = find(w);
    if (found) return found;
  }
  return [];
}

// ── Filter ────────────────────────────────────────────────────────────────────

// By author and by work title. Each is matched as a whole (contiguous) piece of
// text, so "Distinctio 2" doesn't match just anything with a "2" in it. The work
// text is looked for in the titles all the way down to the paragraph, and in the
// paragraph's address; where a title matches, everything under it is kept.

export const uri = (id: string) => (/^https?:/.test(id) ? id : `http://scta.info/resource/${id}`);

function filterNode(n: CiteNode, wanted: string): CiteNode | null {
  if (n.label.toLowerCase().includes(wanted)) return n;
  const entries = n.entries.filter((e) => uri(e.id).toLowerCase().includes(wanted));
  const children = n.children.map((c) => filterNode(c, wanted)).filter((c) => c !== null);
  return entries.length || children.length ? { ...n, entries, children } : null;
}

/** The tree with only the citations that match (counts are of what is left), or null when none do. */
export function filterTree(n: PassageNode, author: string, work: string): PassageNode | null {
  const a = author.trim().toLowerCase();
  const w = work.trim().toLowerCase();
  const passages = n.passages.flatMap((p) => {
    const groups = p.groups
      .filter((g) => g.author.toLowerCase().includes(a))
      .map((g) => ({ ...g, works: w ? g.works.map((x) => filterNode(x, w)).filter((x) => x !== null) : g.works }))
      .filter((g) => g.works.length);
    return groups.length ? [{ ...p, groups, count: groups.reduce((s, g) => s + countGroup(g), 0) }] : [];
  });
  const children = n.children.map((c) => filterTree(c, author, work)).filter((c) => c !== null);
  return passages.length || children.length ? { ...n, passages, children } : null;
}

// ── HTML ──────────────────────────────────────────────────────────────────────

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// The link to the SCTA viewer. Kept in step with ExtLink.tsx (the same icon, in the comparison window).
const VIEWER = "https://scta.lombardpress.org/res?resourceid=";
const EXT_ICON =
  '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>';
const extLink = (id: string, title: string) =>
  `<a class="ext-link" href="${esc(VIEWER + uri(id))}" target="_blank" rel="noopener" title="${esc(title)}">${EXT_ICON}</a>`;

const paraLink = (id: string) =>
  `<a class="para-uri" href="${esc(uri(id))}" target="_blank" rel="noopener" title="Click to view and compare with the source text">${esc(uri(id))}</a>${extLink(id, "Open citing text in SCTA viewer")}`;

function renderCites(cites: Cite[]): string {
  return cites
    .map(({ ref, text, start, end }) => {
      const words = start === null ? "" : start === end ? `word ${start}` : `words ${start}–${end}`;
      const about = [ref || !text ? (ref ? "reference" : "quotation") : "", words].filter(Boolean).join(" · ");
      const said = text && `<span class="cite-text" lang="la">${ref ? esc(text) : `“${esc(text)}”`}</span>`;
      return `<div class="cite-quote">${said}${about && ` <span class="cite-about"${words && ' title="The words of the cited passage"'}>${about}</span>`}</div>`;
    })
    .join("");
}

const renderEntry = (e: Entry, indent: number) =>
  `<div class="para-entry" style="padding-left:${indent}px"><div class="citation-link">${paraLink(e.id)}</div>${renderCites(e.cites)}</div>`;

// One node of the work/division chain. A run of levels with a single branch is
// one row, not nested headers that each repeat the same lone citation: a title
// already carries the whole path above it, so only the last one is needed.
function renderChain(n: CiteNode, indent: number, kind: "work" | "div"): string {
  if (n.entries.length + n.children.length === 1) {
    if (n.children.length) return renderChain(n.children[0], indent, "div");
    const [e] = n.entries;
    return `<div class="citation-row" style="padding-left:${indent}px"><div class="citation-path">${esc(n.label)}</div>${renderCites(e.cites)}<div class="citation-link">${paraLink(e.id)}</div></div>`;
  }
  const body =
    n.entries.map((e) => renderEntry(e, indent + 16)).join("") +
    n.children.map((c) => renderChain(c, indent + 16, "div")).join("");
  return `<div class="${kind}-group"><div class="${kind}-header" style="padding:5px 12px 5px ${indent}px"><span class="${kind}-toggle">►</span><span class="${kind === "work" ? "work-title" : "div-label"}">${esc(n.label)}</span><span class="group-count">${countCites(n)}</span></div><div class="${kind}-body">${body}</div></div>`;
}

/** What opens under a passage: who cites it, or what it cites. */
export function renderGroups(p: Passage): string {
  return p.groups
    .map((g) => {
      const n = countGroup(g);
      return `<div class="author-group"><div class="author-header"><span class="author-toggle">►</span><span class="author-name">${esc(g.author)}</span><span class="group-count">${n} citation${n !== 1 ? "s" : ""}</span></div><div class="author-body">${g.works.map((w) => renderChain(w, 40, "work")).join("")}</div></div>`;
    })
    .join("");
}

/** The passages in their divisions, each closed and empty until it is opened (renderGroups). */
export function renderOutline(n: PassageNode, direction: Direction, depth = 0): string {
  const indent = 32 + depth * 16;
  return (
    n.passages.map((p) => renderPassage(p, direction, indent)).join("") +
    n.children
      .map(
        (c) =>
          `<div class="cit-node"><div class="cit-header" style="padding:10px 8px 10px ${indent}px"><span class="cit-toggle">►</span><span class="cit-label">${esc(c.label)}</span><span class="cit-count">${countAll(c)}</span></div><div class="cit-body">${renderOutline(c, direction, depth + 1)}</div></div>`
      )
      .join("")
  );
}

function renderPassage(p: Passage, direction: Direction, indent: number): string {
  // Cited passages have a number ("v. 13"); the ids of citing paragraphs carry none that means anything.
  const label = direction === "reverse" ? "¶" : `v. ${p.id.slice(p.id.lastIndexOf("_") + 1)}`;
  return `<div class="verse-row" data-id="${esc(p.id)}" data-source-id="${esc(uri(p.id))}" data-source-label="${esc(`${label} (${p.id})`)}"><div class="verse-header" style="padding:8px 8px 8px ${indent}px"><span class="verse-toggle">►</span><span class="verse-label">${esc(label).replace(" ", "&nbsp;")}<span class="verse-shortid">${esc(p.id)}</span></span><span class="verse-badge">${p.count}</span>${extLink(p.id, "Open passage in SCTA viewer")}</div><div class="verse-cites"></div></div>`;
}
