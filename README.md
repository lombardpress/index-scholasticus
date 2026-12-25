# SCTA Citation Index (scta-index-scholasticus)

A statically-generated Next.js app that renders the SCTA citation index — for each
cited *source* (Bible, Lombard's *Sententiae*, Augustine, etc.) it shows which
passages are cited and, for each passage, which scholastic authors/works cite it.
It also runs the other way: for each *citing* work (Summa Halensis, Aquinas'
*Scriptum*, …) it shows each of its paragraphs and the passages that paragraph cites.

## Architecture

- **Data** comes from the SCTA citations API: its `/export` gives every quotation
  and reference in one download, with the divisions above both ends
  ([docs](https://scta.info/docs/citations-api/)). It is rebuilt every morning.
- **Data build** (`scripts/build-citation-data.ts`, about ten seconds) checks that
  the download is complete and writes the index in both directions, *forward*
  (cited source → passage → citing texts) and *reverse* (citing work → paragraph →
  cited passages). All of it is git-ignored:
  - `app/data/<citations|cites>/`, read when the pages are built: `index.json`
    (home page), `<work>.meta.json` (title, totals, books), `<work>.facets.json`
    (counts for the overview's filter);
  - `public/data/<source|cites>/<work>/<book>.json`, loaded by the browser: one
    compact file per book.
- **The tree** (`app/components/tree.ts`) turns a book's file into its nested
  groups and HTML. The build uses it to count and the browser to draw, so the
  numbers on a page and its tree can't disagree. In the reverse tree the "author"
  level is the cited source and the "work" level is the cited book.
- **What is counted:** citations. A paragraph that quotes a verse twice counts twice.
- **Citations that don't fit the tree** are kept:
  - "Unplaced": one end can't be traced to a work (a mistyped id in a text, or a
    resource the graph doesn't know);
  - "The work as a whole": the citation names only the work;
  - "Paragraphs outside any book": the graph knows the work, not the part of it.
- **Not included:** quotations marked with the older `ana="#hebr11_1"` instead of
  `source`, which the citations API doesn't read.
- **Matrix** (`/matrix`): who cites what as a table of counts, whose rows and columns can be whole works, the parts of
  one work, or the same part in every work (book 1, distinction 17 of every commentary). The table is `lbp-components`'
  `CitationMatrix`; it counts in the browser, from one file the build writes, `public/data/matrix.json`: every citation
  counted by the divisions its two ends are in (`app/components/counts.ts`; under 1 MB compressed). What is shown is in the
  URL. A number opens its citations (`CellCitations`, `cell.ts`), read from the citing books' own files. The shared
  parts, authors' dates and work groups come from fields of the export that scta-api added in December 2026; with an
  older export the build warns and the matrix does without them.
- **Pages** (App Router, `output: 'export'`). Both directions share the views
  in `app/components/views.tsx` and the data readers in `app/components/data.ts`:
  - `/` — list of all cited sources; `/cites` — list of all citing works (tabs).
  - `/source/[source]` and `/cites/[work]` — overview: sidebar + book table of
    contents. A work that appears in both indexes links across to its other view.
  - `/source/[source]/[book]` and `/cites/[work]/[book]` — one book's tree, loaded
    and drawn in the browser.
  - Overview and book pages share one header (`PageHeader`: title + stats at
    that page's scope) and one author/work filter bar (`FilterBar`). The filter
    state lives in the URL (`?author=…&work=…`), so a filter set on the overview
    (which narrows the book list using `<source>.facets.json`) carries into the book.
- **Book tree** (`BookTree`): loads the book's file, draws the outline, and draws
  what is under a passage when it is first opened. It also filters the tree, by the
  other text's **author** and **work title** (each matched as a whole piece of
  text, e.g. "Distinctio 2"); titles are matched down to the paragraph, and the
  counts are of what is left. Matches are opened, up to 500 passages.
- **Text comparison** (`CompareModal`): clicking a citation (a `.para-uri`) opens
  the citing text beside its source, in `lbp-components`' `PassagePanel`: the
  quotation is marked in the one, the cited words in the other, and wording they
  share is shaded. The cited words come from the data; the quotation is found in
  its paragraph by the corpus API's `/locate`, and a text whose quotation isn't
  found is shown without the mark. Selecting words opens the library's word menu.
  The library is loaded when the window first opens (`next/dynamic`, `ssr:false`),
  so it never runs during the static export or weighs on the page.
- **Viewer links** (`ExtLink`): every source verse and every citing id carries a
  small external-link icon to `https://scta.lombardpress.org/res?resourceid=<uri>`,
  opening that passage in the SCTA viewer in context. The icon appears both in the
  tree (`tree.ts`) and in the comparison modal.

## Local dependency: lbp-components (npm link)

`PassagePanel` and `CitationMatrix` come from the sibling component library `lbp-components`, consumed via
`npm link` (it is intentionally **not** listed in `package.json`). Set it up once:

```bash
# 1. register the global link (from the built dist)
cd ~/Projects/lombardpress/lbp-components/dist && npm link
# 2. link it into this app
cd ~/Projects/scta/scta-index-scholasticus && npm link lbp-components
```

Its runtime dependencies (react-bootstrap, swr, ngram-diff, react-tooltip, …)
resolve through the symlink from that repo's own `node_modules`, so the
`~/Projects/lombardpress/lbp-components` checkout must be present with its
dependencies installed (same arrangement as the `reader` app).

**Note:** because the link isn't tracked in `package.json`, a plain `npm install`
can prune it — re-run `npm link lbp-components` afterward if the import stops
resolving.

## Commands

```bash
npm install

# Regenerate the data, from the live API or a saved copy of its export
npm run build:data
npm run build:data -- /path/to/export.jsonl

# Dev server
npm run dev

# Full static export (runs build:data then next build → ./out)
npm run build

# Publish ./out to GitHub Pages (lombardpress.org/index-scholasticus)
npm run deploy
```
