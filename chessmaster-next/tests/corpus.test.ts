import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "chess.js";
import { decodeBlock, encodeBlock, isCorpusRef, makeRef, parseRef, type CorpusPuzzle } from "@/features/corpus/lib/puzzleCodec";
import { encodeEval, findEval, normalizeFen, positionKey, selectEval } from "@/features/corpus/lib/evalCodec";
import { FastBoard } from "@/features/corpus/lib/fastRules";
import { judge, explain, targetRating } from "@/features/corpus/lib/judge";
import { buildPlan, weaknesses } from "@/features/corpus/lib/plan";
import { nextSchema, attemptSchema } from "@/features/corpus/lib/schemas";
import { evalBand } from "@/features/corpus/lib/evalBand";
import { corpusAr, corpusEn } from "@/i18n/messages/corpus";
import { contentSecurityPolicy } from "@/lib/csp";

const root = join(import.meta.dirname, "..");
// Black's setup move is played first, then White solves with a back-rank mate.
const mate: CorpusPuzzle = { sourceId: "abcde", fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1", moves: ["g8f8", "a1a8"], rating: 1000, deviation: 80, popularity: -5, plays: 12, themes: ["mate", "mateIn1", "short"], openings: [3, 900] };

test("puzzle blocks survive a round trip, including en passant, castling rights and promotions", () => {
  const ps: CorpusPuzzle[] = [mate, { ...mate, sourceId: "ZZ001", fen: "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3", moves: ["d4e3", "f2e3"], popularity: 100, openings: [] }, { ...mate, fen: "8/P6k/8/8/8/8/6p1/K7 b - - 99 250", moves: ["g2g1q", "a7a8n"] }];
  assert.deepEqual(decodeBlock(encodeBlock(ps)), ps);
});
test("references are reversible and never collide with the built-in puzzles", () => {
  assert.deepEqual(parseRef(makeRef(2, 619, 9999)), { slot: 2, shard: 619, block: 78, offset: 15 });
  assert.equal(isCorpusRef(202), false); assert.equal(parseRef(202), null); assert.equal(parseRef(2 ** 31), null);
});
test("the bulk importer's rules engine agrees with chess.js over random games", () => {
  let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n; let plies = 0, mates = 0;
  for (let game = 0; game < 60; game++) {
    const g = new Chess(), f = new FastBoard(g.fen());
    for (let i = 0; i < 160 && !g.isGameOver(); i++) {
      const ms = g.moves({ verbose: true }), special = ms.filter((m) => m.promotion || m.flags.includes("e") || /[kq]/.test(m.flags)), m = special.length && rnd(2) ? special[rnd(special.length)] : ms[rnd(ms.length)];
      if (i % 9 === 0) { const from = "abcdefgh"[rnd(8)] + (1 + rnd(8)), to = "abcdefgh"[rnd(8)] + (1 + rnd(8)); if (from !== to && !ms.some((x) => x.from === from && x.to === to)) assert.equal(new FastBoard(g.fen()).play(from + to), false, `${g.fen()} ${from}${to}`); }
      g.move(m); assert.equal(f.play(m.lan), true, m.lan); assert.equal(f.placement(), g.fen().split(" ")[0]); assert.equal(f.inCheck(), g.isCheck());
      if (g.isCheck() || i % 16 === 0) assert.equal(f.isMate(), g.isCheckmate()); if (g.isCheckmate()) mates++; plies++;
    }
  }
  assert.ok(plies > 5000); assert.equal(new FastBoard("R4k2/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1").isMate(), false); assert.equal(new FastBoard("R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1").isMate(), true);
});
test("judging follows the stored line after the opponent's setup move", () => {
  const fen = "r5k1/5ppp/8/8/8/8/1R3PPP/6K1 b - - 0 1", moves = ["a8a1", "b2b1", "a1b1"];
  assert.deepEqual(judge(fen, [...moves, "g1h1"], ["b2b1"]), { status: "progress", reply: "a1b1" });
  assert.equal(judge(fen, moves.slice(0, 2), ["b2b1"]).status, "solved"); assert.equal(judge(fen, moves.slice(0, 2), ["b2b8"]).status, "wrong", "a different legal move"); assert.equal(judge(fen, moves.slice(0, 2), ["b2c3"]).status, "wrong", "an illegal move");
});
test("any checkmate is accepted as an alternative solution", () => {
  // Two mates in one: Ra8# and Qe8#.
  const fen = "6k1/1p3ppp/8/8/8/8/5PPP/R3Q1K1 b - - 0 1", g = new Chess(fen); g.move("b6"); const mates = g.moves({ verbose: true }).filter((m) => new Chess(m.after).isCheckmate()).map((m) => m.lan);
  assert.ok(mates.length >= 2); assert.deepEqual(judge(fen, ["b7b6", mates[0]], [mates[1]]), { status: "solved", alternative: true }); assert.deepEqual(judge(fen, ["b7b6", mates[0]], [mates[0]]), { status: "solved", alternative: false });
});
test("explanations contain only facts of the legal line", () => {
  const e = explain("r5k1/5ppp/8/8/8/8/1R3PPP/6K1 b - - 0 1", ["a8b8", "b2b8"]); assert.equal(e.mate, true); assert.equal(e.materialGain, 5); assert.equal(e.steps[0].captured, "r"); assert.equal(e.steps[0].san, "Rxb8#");
});
test("difficulty follows rating and recent form within limits", () => {
  assert.equal(targetRating(1200, [true, false]), 1200); assert.equal(targetRating(1200, Array(10).fill(true)), 1300); assert.equal(targetRating(1200, Array(10).fill(false)), 1050); assert.equal(targetRating(100, []), 500);
});
test("evaluations: position identity, storage and choice of the deepest search", () => {
  assert.equal(normalizeFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"), "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -", "an uncapturable en-passant square is ignored");
  const a = positionKey("8/8/8/8/8/8/8/K1k5 w - - 0 1"), e = { depth: 40, lines: [{ move: "a1a2", cp: -31, mate: null, pv: ["a1a2", "c1c2"] }, { move: "a1b1", cp: null, mate: -3, pv: ["a1b1"] }] };
  assert.deepEqual(findEval(Buffer.concat([encodeEval(a.tail + 1, e), encodeEval(a.tail, e)]), a.tail), e); assert.equal(findEval(encodeEval(a.tail, e), a.tail + 5), null);
  const s = selectEval({ fen: "8/8/8/8/8/8/8/K1k5 w - -", evals: [{ depth: 20, knodes: 1, pvs: [{ cp: 1, line: "a1a2" }] }, { depth: 33, knodes: 9, pvs: [{ cp: 5, line: "a1b1" }] }] }); assert.equal(s!.depth, 33); assert.equal(s!.lines[0].cp, 5);
  assert.equal(evalBand(0), "equal"); assert.equal(evalBand(900), "white_winning"); assert.equal(evalBand(-900), "black_winning");
});
test("the plan uses recorded results only and never exceeds its targets", () => {
  const base = { day: 3, due: 0, themes: [], openings: [], dailyDone: false, today: [], evaluationsToday: 9 };
  assert.ok(buildPlan(base).every((s) => s.reason !== "missed" && s.reason !== "due" && s.done <= s.target));
  const p = buildPlan({ ...base, due: 4, themes: [{ theme: "pin", attempts: 5, fails: 4 }, { theme: "fork", attempts: 2, fails: 2 }] }); assert.equal(p[0].kind, "review"); assert.equal(p.find((s) => s.kind === "weakness")!.theme, "pin"); assert.equal(weaknesses([{ theme: "fork", attempts: 2, fails: 2 }]).length, 0, "too little evidence");
});
test("requests are validated", () => {
  assert.equal(nextSchema.safeParse({ mode: "training", theme: "fork", min: 900, max: 1200 }).success, true); assert.equal(nextSchema.safeParse({ mode: "training", theme: "nope" }).success, false); assert.equal(attemptSchema.safeParse({ ref: 1e8, playerMoves: Array(21).fill("e2e4") }).success, false);
});
test("corpus text exists in English and Arabic with the same placeholders", () => {
  assert.deepEqual(Object.keys(corpusEn).sort(), Object.keys(corpusAr).sort());
  for (const [k, v] of Object.entries(corpusEn)) assert.deepEqual((v.match(/\{\w+\}/g) ?? []).sort(), ((corpusAr as Record<string, string>)[k].match(/\{\w+\}/g) ?? []).sort(), k);
});
test("the security policy allows Next.js startup scripts by nonce only", () => {
  const c = contentSecurityPolicy("abc", "https://x.supabase.co", false); assert.match(c, /script-src 'self' 'nonce-abc' 'wasm-unsafe-eval';/); assert.doesNotMatch(c.split(";")[1], /unsafe-inline|unsafe-eval'.*unsafe-eval/); assert.match(c, /wss:\/\/x\.supabase\.co/);
  assert.match(readFileSync(join(root, "src/middleware.ts"), "utf8"), /contentSecurityPolicy\(/);
});
test("repository credentials and corpus storage never reach client code", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((e) => { const p = join(d, e); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk(join(root, "src"))) { const s = readFileSync(f, "utf8"); assert.doesNotMatch(s, /CORPUS_GITHUB_TOKEN|ChessMaster-(Puzzles|Chess-Library|Raw-Archives)/, f); if (/^["']use client["']/.test(s)) assert.doesNotMatch(s, /corpus_(puzzle_blocks|eval_buckets|games|openings)|puzzleCodec|evalCodec/, f); }
  for (const f of walk(join(root, "src/app/api/corpus"))) assert.match(readFileSync(f, "utf8"), /corpusRoute\(/, f);
});
test("the migration protects every corpus table", () => {
  const s = readFileSync(join(root, "supabase/migrations/0018_corpus.sql"), "utf8"), tables = [...s.matchAll(/create table if not exists public\.(corpus_\w+)/g)].map((m) => m[1]); assert.ok(tables.length >= 12);
  assert.match(s, /corpus_public_requires_rights/); for (const t of tables) assert.match(s, new RegExp(`alter table public\\.${t}\\s+enable row level security`), t);
});
