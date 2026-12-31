import { Chess } from "chess.js";
import { checkPuzzle, type RawPuzzle } from "./transform.ts";

// Some historical snapshots attach a bare "mate" tag to a legal material win.
// Only repair this one annotation, and only after independent full replay.
export function validateSnapshotPuzzle(row: RawPuzzle) {
  const original = checkPuzzle(row);
  if (original || !row.themes.includes("mate") || row.themes.some(t => /^mateIn/.test(t))) return original;
  const corrected = checkPuzzle({...row, themes: row.themes.filter(t => t !== "mate")});
  if (!corrected) return null;
  const game = new Chess(row.original_fen);
  for (const uci of corrected.moves) {
    game.move({from: uci.slice(0,2), to: uci.slice(2,4), promotion: uci[4]});
  }
  if (game.isCheckmate() || game.isStalemate()) return null;
  return corrected;
}
