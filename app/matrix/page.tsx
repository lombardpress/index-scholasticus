import MatrixPage from "../components/MatrixPage";
import { HomeTabs } from "../components/views";
import { getMatrixMeta, matrixFile } from "../components/data";

export default function Matrix() {
  const meta = getMatrixMeta();
  return (
    <main className="home matrix-page">
      <div className="home-inner">
        <div className="home-header">
          <h1>Who cites what</h1>
          <p>
            Compare citations at any level: whole works, the parts of one work, or the same distinction in every commentary. Click a row or
            column to go into it, and a number to read its citations. Each citation is one an editor has marked, so a low count can also mean
            that less of a text has been marked.
          </p>
        </div>
        <HomeTabs active="matrix" />
        {meta && <MatrixPage src={matrixFile(meta)} />}
      </div>
    </main>
  );
}
