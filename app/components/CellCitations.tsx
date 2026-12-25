"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CompareModal, { type CompareTarget } from "./CompareModal";
import { booksOf, citationsIn, type Between, type MatrixCell, type MatrixView } from "./cell";
import type { CountsFile } from "./counts";
import { uri } from "./tree";

const PAGE = 50;

// The citations behind a number of the matrix, beside it. Each opens in the
// comparison window. A cell can cover many books: they are loaded one by one,
// until there is enough to read.
export default function CellCitations({
  counts,
  cell,
  kind,
  onClose,
}: {
  counts: CountsFile;
  cell: MatrixCell;
  kind: MatrixView["kind"];
  onClose: () => void;
}) {
  const parts = useMemo(() => booksOf(counts, cell), [counts, cell]);
  const divisions = useMemo(() => new Set(counts.nodes.map((n) => n[0])), [counts]);
  const [found, setFound] = useState<Between[]>([]);
  const [loaded, setLoaded] = useState(0); // books
  const [wanted, setWanted] = useState(PAGE);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<CompareTarget | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeComparison = useCallback(() => setTarget(null), []);

  useEffect(() => {
    setFound([]);
    setLoaded(0);
    setWanted(PAGE);
    setFailed(false);
    closeButton.current?.focus();
  }, [parts]);

  useEffect(() => {
    if (failed || loaded >= parts.length || found.length >= wanted) return;
    const part = parts[loaded];
    const abort = new AbortController();
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    fetch(`${base}/data/cites/${part.file}?v=${encodeURIComponent(counts.built)}`, { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((book) => {
        if (abort.signal.aborted) return;
        setFound((f) => [...f, ...citationsIn(book, part, divisions, kind)]);
        setLoaded((n) => n + 1);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [parts, loaded, found.length, wanted, failed, counts.built, divisions, kind]);

  useEffect(() => {
    if (target) return; // the comparison window closes first
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target, onClose]);

  const shown = found.slice(0, wanted);
  const read = shown.reduce((n, b) => n + b.cites.length, 0);
  const more = found.length > wanted || loaded < parts.length;
  const loading = !failed && loaded < parts.length && found.length < wanted;

  return (
    <>
      <aside className="cell-panel" role="dialog" aria-label="Citations">
        <header>
          <div>
            <b>{cell.row.name}</b> cites <b>{cell.column.name}</b>
            <small>
              {read.toLocaleString()} of {cell.count.toLocaleString()} citation{cell.count === 1 ? "" : "s"}
            </small>
          </div>
          <button ref={closeButton} className="cmp-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <ul>
          {shown.map((b, i) => (
            <li key={i}>
              <button
                className="cell-citation"
                onClick={() =>
                  setTarget({ quoteId: uri(b.citing), sourceId: uri(b.cited), sourceLabel: `${b.citedTitle} (${b.cited})`, cites: b.cites })
                }
              >
                <span>{b.citingTitle}</span>
                {b.cites.map((c, j) => (
                  <span key={j} className="cite-text" lang="la">
                    {c.text ? (c.ref ? c.text : `“${c.text}”`) : c.ref ? "(reference)" : "(quotation)"}
                  </span>
                ))}
                <small>
                  {b.citedTitle} · {b.cited}
                </small>
              </button>
            </li>
          ))}
        </ul>
        {failed && (
          <p role="alert">
            The citations could not be loaded.{" "}
            <button className="tree-retry" onClick={() => setFailed(false)}>
              Try again
            </button>
          </p>
        )}
        {loading && <p>Loading…</p>}
        {!loading && !failed && more && (
          <p>
            <button className="tree-retry" onClick={() => setWanted((w) => w + PAGE)}>
              Show more
            </button>
          </p>
        )}
      </aside>
      {target && <CompareModal target={target} onClose={closeComparison} />}
    </>
  );
}
