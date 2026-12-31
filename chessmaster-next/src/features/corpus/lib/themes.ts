// Lichess puzzle themes. The ORDER is the on-disk bit position inside every stored block:
// append new themes at the end, never reorder or remove.
export const THEMES = [
  "advancedPawn", "advantage", "anastasiaMate", "arabianMate", "attackingF2F7", "attraction", "backRankMate", "balestraMate",
  "bishopEndgame", "blindSwineMate", "bodenMate", "capturingDefender", "castling", "clearance", "collinearMove", "cornerMate",
  "crushing", "defensiveMove", "deflection", "discoveredAttack", "discoveredCheck", "doubleBishopMate", "doubleCheck", "dovetailMate",
  "enPassant", "endgame", "epauletteMate", "equality", "exposedKing", "fork", "hangingPiece", "hookMate",
  "interference", "intermezzo", "killBoxMate", "kingsideAttack", "knightEndgame", "long", "master", "masterVsMaster",
  "mate", "mateIn1", "mateIn2", "mateIn3", "mateIn4", "mateIn5", "middlegame", "morphysMate",
  "oneMove", "opening", "operaMate", "pawnEndgame", "pillsburysMate", "pin", "promotion", "queenEndgame",
  "queenRookEndgame", "queensideAttack", "quietMove", "rookEndgame", "sacrifice", "short", "skewer", "smotheredMate",
  "superGM", "swallowstailMate", "trappedPiece", "triangleMate", "underPromotion", "veryLong", "vukovicMate", "xRayAttack",
  "zugzwang",
] as const;
export type Theme = (typeof THEMES)[number];

const INDEX = new Map<string, number>(THEMES.map((t, i) => [t, i]));
export const THEME_CAPACITY = 126; // two signed bigint columns, 63 usable bits each
export const isTheme = (x: string): x is Theme => INDEX.has(x);
export const themeIndex = (x: string): number => INDEX.get(x) ?? -1;

const HALF = BigInt(63);
const LOW = (BigInt(1) << HALF) - BigInt(1);
export interface ThemeMask { lo: bigint; hi: bigint }

export function themeMask(themes: Iterable<string>): ThemeMask {
  let m = BigInt(0);
  for (const t of themes) {
    const i = INDEX.get(t);
    if (i === undefined) throw new Error(`Unknown theme: ${t}`);
    m |= BigInt(1) << BigInt(i);
  }
  return { lo: m & LOW, hi: m >> HALF };
}

// Selectable groups for the UI and training plans. Every theme listed is a real corpus theme.
export const THEME_GROUPS: { key: "tactics" | "mates" | "endgames" | "calculation" | "phase"; themes: Theme[] }[] = [
  { key: "tactics", themes: ["fork", "pin", "skewer", "discoveredAttack", "discoveredCheck", "doubleCheck", "deflection", "attraction", "interference", "intermezzo", "capturingDefender", "clearance", "hangingPiece", "trappedPiece", "sacrifice", "xRayAttack", "zugzwang", "quietMove", "defensiveMove", "exposedKing", "attackingF2F7", "kingsideAttack", "queensideAttack", "advancedPawn", "promotion", "underPromotion", "enPassant", "castling"] },
  { key: "mates", themes: ["mateIn1", "mateIn2", "mateIn3", "mateIn4", "mateIn5", "backRankMate", "smotheredMate", "anastasiaMate", "arabianMate", "bodenMate", "dovetailMate", "doubleBishopMate", "hookMate", "operaMate", "pillsburysMate", "morphysMate", "epauletteMate", "swallowstailMate", "triangleMate", "vukovicMate", "killBoxMate", "blindSwineMate", "balestraMate", "cornerMate"] },
  { key: "endgames", themes: ["endgame", "pawnEndgame", "rookEndgame", "queenEndgame", "bishopEndgame", "knightEndgame", "queenRookEndgame"] },
  { key: "calculation", themes: ["oneMove", "short", "long", "veryLong"] },
  { key: "phase", themes: ["opening", "middlegame", "endgame"] },
];

// Meta labels that describe length / outcome / origin rather than an idea to practise.
const NOT_A_SKILL = new Set<string>(["advantage", "crushing", "equality", "mate", "long", "short", "veryLong", "oneMove", "middlegame", "endgame", "opening", "master", "masterVsMaster", "superGM"]);

// The single most instructive theme of a puzzle: used for weakness tracking.
export function primaryTheme(themes: readonly string[]): string {
  const mate = themes.find((t) => /^mateIn\d$/.test(t));
  const named = themes.filter((t) => !NOT_A_SKILL.has(t) && t !== mate);
  return mate ?? named[0] ?? themes.find((t) => t === "endgame" || t === "opening") ?? themes[0] ?? "middlegame";
}

export function domainOf(themes: readonly string[]): "tactical_vision" | "calculation" | "checkmate_patterns" | "defensive_play" | "endgame" | "opening_knowledge" {
  if (themes.includes("mate") || themes.some((t) => /mate/i.test(t) && t !== "mate")) return "checkmate_patterns";
  if (themes.includes("defensiveMove") || themes.includes("equality")) return "defensive_play";
  if (themes.includes("endgame")) return "endgame";
  if (themes.includes("veryLong") || themes.includes("quietMove")) return "calculation";
  if (themes.includes("opening")) return "opening_knowledge";
  return "tactical_vision";
}

export type Band = "easy" | "medium" | "hard" | "expert";
export const BAND_RANGES: Record<Band, [number, number]> = { easy: [400, 1199], medium: [1200, 1699], hard: [1700, 2199], expert: [2200, 3400] };
export function bandOf(rating: number): Band {
  return rating < 1200 ? "easy" : rating < 1700 ? "medium" : rating < 2200 ? "hard" : "expert";
}
