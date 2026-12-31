import assert from "node:assert/strict";
import { validateSnapshotPuzzle } from "./validated-puzzle.ts";
import { checkPuzzle } from "./transform.ts";

const row = {
  source_id: "1mbym", original_fen: "r4bk1/p1Rb4/1p1q3p/3p1pp1/3Pp3/1P2P1P1/PBQ2P1P/5BK1 b - - 4 25",
  display_fen: "r5k1/p1Rbb3/1p1q3p/3p1pp1/3Pp3/1P2P1P1/PBQ2P1P/5BK1 w - - 5 26",
  setup_move: "f8e7", solution_lines: [["b2a3","d6e6","a3e7"]],
  original_rating: 1829, rating_deviation: 83, popularity: 83,
  themes: ["hangingPiece","kingsideAttack","master","mate","middlegame","short"],
  opening_tags: [], exact_duplicate: false, original_metadata: {NbPlays:"33"}
};
assert.equal(checkPuzzle(row),null);
const result=validateSnapshotPuzzle(row);
assert.deepEqual(result?.themes,row.themes.filter(t=>t!=="mate"));
assert.deepEqual(result?.moves,[row.setup_move,...row.solution_lines[0]]);
assert.equal(validateSnapshotPuzzle({...row,solution_lines:[["b2b8"]]}),null);
assert.equal(validateSnapshotPuzzle({...row,themes:[...row.themes,"mateIn2"]}),null);
assert.equal(validateSnapshotPuzzle({...row,themes:[...row.themes,"invalid"]}),null);
