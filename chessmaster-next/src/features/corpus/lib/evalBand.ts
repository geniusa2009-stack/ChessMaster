export type EvalBand = "white_winning" | "white_better" | "equal" | "black_better" | "black_winning";
export const EVAL_BANDS: EvalBand[] = ["white_winning", "white_better", "equal", "black_better", "black_winning"];
// Centipawns, White's point of view. Up to 0.6 counts as equal; 2.0 or more as winning.
export function evalBand(cp: number): EvalBand {
  return cp >= 200 ? "white_winning" : cp > 60 ? "white_better" : cp >= -60 ? "equal" : cp > -200 ? "black_better" : "black_winning";
}
