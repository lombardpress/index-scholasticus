"use client";

import { useCallback, useEffect, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import CellCitations from "./CellCitations";
import type { CountsFile } from "./counts";
import type { MatrixCell, MatrixView } from "./cell";

// The matrix itself is lbp-components' CitationMatrix. This page gives it the
// counts, keeps what it shows in the URL, and shows the citations of a cell.

// the library ships without types
interface MatrixProps {
  counts: CountsFile;
  view: MatrixView;
  onViewChange: (view: MatrixView) => void;
  onOpenCell: (cell: MatrixCell) => void;
}
const CitationMatrix = dynamic<MatrixProps>(
  () => import("lbp-components").then((m) => m.CitationMatrix as unknown as ComponentType<MatrixProps>),
  { ssr: false, loading: () => <p className="matrix-status">Loading…</p> }
);

export default function MatrixPage({ src }: { src: string }) {
  const [counts, setCounts] = useState<CountsFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<MatrixView | null>(null);
  const [cell, setCell] = useState<MatrixCell | null>(null);
  const close = useCallback(() => setCell(null), []);

  const load = useCallback(() => {
    setFailed(false);
    fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then(setCounts)
      .catch(() => setFailed(true));
  }, [src]);
  useEffect(load, [load]);

  // The back button goes back to the table before.
  useEffect(() => {
    let live = true;
    const read = () =>
      import("lbp-components").then((m) => {
        if (!live) return;
        setCell(null);
        setView(m.viewFromParams(new URLSearchParams(window.location.search)) as MatrixView);
      });
    read();
    window.addEventListener("popstate", read);
    return () => {
      live = false;
      window.removeEventListener("popstate", read);
    };
  }, []);

  const change = (next: MatrixView) => {
    setView(next);
    import("lbp-components").then((m) => {
      const query = m.viewToParams(next).toString();
      window.history.pushState(null, "", window.location.pathname + (query ? `?${query}` : ""));
    });
  };

  if (failed) {
    return (
      <p className="matrix-status" role="alert">
        The counts could not be loaded.{" "}
        <button className="tree-retry" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (!counts || !view) return <p className="matrix-status">Loading…</p>;
  return (
    <>
      <CitationMatrix counts={counts} view={view} onViewChange={change} onOpenCell={setCell} />
      {cell && <CellCitations counts={counts} cell={cell} kind={view.kind} onClose={close} />}
    </>
  );
}
