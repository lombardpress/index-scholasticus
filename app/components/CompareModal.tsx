"use client";

import { useEffect, useMemo, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import { ExtLink } from "./ExtLink";
import type { Cite } from "./tree";

// The citing text beside the source it cites, with the quotation marked in the
// one and the cited words in the other; wording they share is shaded.
//
// lbp-components is a client-only library: loaded when the window first opens,
// so it never runs during the static export or weighs on the page.
// the library ships without types
interface PanelProps {
  source: string;
  marks: Mark[];
  compare: string;
  compareMarks: Mark[];
}
const PassagePanel = dynamic<PanelProps>(() => import("lbp-components").then((m) => m.PassagePanel as unknown as ComponentType<PanelProps>), {
  ssr: false,
  loading: () => <p className="cmp-status">Loading…</p>,
});

interface Mark {
  paragraph?: string;
  start: number;
  end: number;
}

export interface CompareTarget {
  quoteId: string; // the citing paragraph (URI)
  sourceId: string; // the cited passage (URI)
  sourceLabel: string;
  cites: Cite[]; // the citations between the two
}

// The data says which words are cited, but not where in its paragraph the
// quotation is: the SCTA corpus API finds it by its words.
function useQuotationMarks({ quoteId, cites }: CompareTarget): Mark[] {
  const [marks, setMarks] = useState<Mark[]>([]);
  useEffect(() => {
    let live = true;
    setMarks([]);
    const passages = cites.filter((c) => c.text).map((c) => ({ source: shortId(quoteId), exact: c.text }));
    if (!passages.length) return;
    import("lbp-components")
      .then((m) => m.locatePassages(quoteId, passages))
      .then((found: (Partial<Mark> & { status: string })[]) => {
        if (live) setMarks(found.flatMap(({ paragraph, start, end }) => (start && end ? [{ paragraph, start, end }] : [])));
      })
      .catch((e) => console.warn("The quotation could not be looked up", e)); // shown without its mark
    return () => {
      live = false;
    };
  }, [quoteId, cites]);
  return marks;
}

const shortId = (uri: string) => uri.split("/resource/")[1] || uri;

export default function CompareModal({ target, onClose }: { target: CompareTarget; onClose: () => void }) {
  const { quoteId, sourceId, sourceLabel, cites } = target;
  const quotation = useQuotationMarks(target);
  const cited = useMemo<Mark[]>(
    () => cites.flatMap(({ start, end }) => (start !== null && end !== null ? [{ start, end }] : [])),
    [cites]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="cmp-overlay" onClick={onClose}>
      <div className="cmp-panel" role="dialog" aria-modal="true" aria-label="Text comparison" onClick={(e) => e.stopPropagation()}>
        <div className="cmp-header">
          <div className="cmp-title">
            Text comparison
            <span className="cmp-source"> · source {sourceLabel}</span>
          </div>
          <div className="cmp-links">
            Citing text <ExtLink resourceId={quoteId} title="Open citing text in SCTA viewer" />
            Source <ExtLink resourceId={sourceId} title="Open source passage in SCTA viewer" />
          </div>
          <button className="cmp-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="cmp-body">
          <PassagePanel source={shortId(quoteId)} marks={quotation} compare={shortId(sourceId)} compareMarks={cited} />
        </div>
      </div>
    </div>
  );
}
