"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CompareModal, { type CompareTarget } from "./CompareModal";
import FilterBar, { useUrlFilter } from "./FilterBar";
import { allPassages, buildTree, citesBetween, filterTree, renderGroups, renderOutline, type BookFile, type PassageNode } from "./tree";
import { WORDING, type Direction } from "./wording";

// A book's citations: the filter bar, the tree, and the comparison window. The
// book's file is loaded and drawn here, in the browser (tree.ts makes the HTML).
// What is under a passage is drawn when it is first opened: most never are, and
// a book can have thousands.

const HEADERS = ".cit-header,.verse-header,.author-header,.work-header,.div-header";
/** Filtered to more passages than this, they are listed closed. */
const OPEN_ALL = 500;

export default function BookTree({ src, direction }: { src: string; direction: Direction }) {
  const [book, setBook] = useState<PassageNode | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<CompareTarget | null>(null);
  const filter = useUrlFilter();
  const [applied, setApplied] = useState({ author: "", work: "" });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    fetch(src, { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`${src} answered ${r.status}`);
        return r.json() as Promise<BookFile>;
      })
      .then((file) => setBook(buildTree(file, direction)))
      .catch((e) => {
        if (abort.signal.aborted) return;
        console.error(e);
        setFailed(true);
      });
    return () => abort.abort();
  }, [src, direction, attempt]);

  useEffect(() => {
    const author = filter.author.trim();
    const work = filter.work.trim();
    const wait = setTimeout(() => setApplied({ author, work }), 180);
    return () => clearTimeout(wait);
  }, [filter.author, filter.work]);

  const active = applied.author !== "" || applied.work !== "";
  const shown = useMemo(
    () => (book && active ? filterTree(book, applied.author, applied.work) : book),
    [book, active, applied]
  );
  const passages = useMemo(() => new Map(shown ? allPassages(shown).map((p) => [p.id, p]) : []), [shown]);

  const fill = useCallback(
    (row: HTMLElement) => {
      const cites = row.querySelector<HTMLElement>(":scope > .verse-cites");
      const p = passages.get(row.dataset.id!);
      if (cites && p && !cites.hasChildNodes()) cites.innerHTML = renderGroups(p);
    },
    [passages]
  );

  useEffect(() => {
    const el = box.current;
    if (!el || !book) return;
    el.innerHTML = shown ? renderOutline(shown, direction) : "";
    if (!active) return;
    // a filter opens what it found
    el.querySelectorAll(".cit-node").forEach((n) => n.classList.add("open"));
    if (passages.size > OPEN_ALL) return;
    el.querySelectorAll<HTMLElement>(".verse-row").forEach((row) => {
      fill(row);
      row.classList.add("open");
      row.querySelectorAll(".author-group,.work-group,.div-group").forEach((n) => n.classList.add("open"));
    });
  }, [book, shown, active, passages, direction, fill]);

  const onClick = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    const row = el.closest<HTMLElement>(".verse-row");

    // A citation opens the comparison, unless the reader asks for a new tab.
    const para = el.closest<HTMLAnchorElement>(".para-uri");
    if (para && row) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const far = para.getAttribute("href")!;
      const own = row.dataset.sourceId!;
      const passage = passages.get(row.dataset.id!);
      const cites = passage ? citesBetween(passage, far) : [];
      // The citing text goes on the left, whichever way the index runs.
      setTarget(
        direction === "reverse"
          ? { quoteId: own, sourceId: far, sourceLabel: far.split("/resource/")[1] || far, cites }
          : { quoteId: far, sourceId: own, sourceLabel: row.dataset.sourceLabel || "", cites }
      );
      return;
    }
    if (el.closest("a")) return;

    const header = el.closest(HEADERS);
    if (!header) return;
    if (header.classList.contains("verse-header")) fill(row!);
    header.parentElement!.classList.toggle("open");
  };

  return (
    <>
      <FilterBar
        direction={direction}
        filter={filter}
        status={book && active ? WORDING[direction].unitCount(passages.size) : null}
      />
      {!book && !failed && (
        <p className="tree-status" role="status">
          Loading the citations…
        </p>
      )}
      {failed && (
        <p className="tree-status" role="alert">
          The citations could not be loaded.{" "}
          <button className="tree-retry" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}
      <noscript>
        <p className="tree-status">This page needs JavaScript to show the citations.</p>
      </noscript>
      <div id="citation-tree" className="book-section" ref={box} onClick={onClick} />
      {target && <CompareModal target={target} onClose={() => setTarget(null)} />}
    </>
  );
}
