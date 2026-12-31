import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import "../../corpus-client.js";
import { encodeEval, normalizeFen, positionKey } from "@/features/corpus/lib/evalCodec";
import type { CorpusPuzzle } from "@/features/corpus/lib/puzzleCodec";
import { encodeChunk, encodeEvalFile } from "@/features/corpus/lib/staticPack";
import { THEMES } from "@/features/corpus/lib/themes";

interface P { id: string; fen: string; moves: string[]; rating: number; popularity: number; themes: (string | number)[]; openings: number[] }
interface Q { min: number; max: number; theme?: string; opening?: string; skip?: (id: string) => boolean }
interface Ev { depth: number; source: string; lines: { move: string; cp: number | null; mate: number | null }[] }
interface Lib { ready(): Promise<unknown>; pick(q: Q): Promise<P | null>; daily(d: string): Promise<P | null>; evaluate(fen: string, cloud?: boolean): Promise<Ev | null> }
const C = (globalThis as unknown as { CMCorpus: { create(o: { base: string; fetch: unknown }): Lib; decodeChunk(b: Uint8Array): P[]; normalizeFen(f: string): string } }).CMCorpus;

const puzzle = (id: string, rating: number, themes: string[], openings: number[] = [], over: Partial<CorpusPuzzle> = {}): CorpusPuzzle => ({ sourceId: id, fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 3 3", moves: ["d7d6", "f3f7"], rating, deviation: 80, popularity: 95, plays: 10, themes, openings, ...over });
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function site(fail = false) {
  const chunks = [[puzzle("easy1", 700, ["fork"]), puzzle("easy2", 720, ["pin"], [4])], [puzzle("mid01", 1400, ["fork"], [4]), puzzle("mid02", 1500, ["mate", "mateIn1"])]];
  const bits = (rows: number, has: (r: number, c: number) => boolean) => gzipSync(Buffer.from(Array.from({ length: rows }, (_, r) => (has(r, 0) ? 1 : 0) | (has(r, 1) ? 2 : 0))));
  const key = positionKey(START), entry = encodeEval(key.tail, { depth: 40, lines: [{ move: "e2e4", cp: 30, mate: null, pv: ["e2e4"] }, { move: "d2d4", cp: null, mate: -3, pv: ["d2d4"] }] });
  const files: Record<string, Buffer | string> = {
    "manifest.json": JSON.stringify({ format: 1, version: "v1", puzzles: { total: 4 }, evaluations: {}, themes: THEMES, chunks: [[700, 720, 2], [1400, 1500, 2]] }),
    "v1/themes.bin": bits(THEMES.length, (r, c) => chunks[c].some((p) => p.themes.includes(THEMES[r]))),
    "v1/openings.bin": bits(1, () => true), "v1/openings.json": JSON.stringify([["Italian_Game", 2, 4]]),
    "v1/p/0.bin": gzipSync(encodeChunk(chunks[0])), "v1/p/1.bin": gzipSync(encodeChunk(chunks[1])),
    [`v1/e/${key.bucket >> 2}.bin`]: gzipSync(encodeEvalFile([0, 1, 2, 3].map((i) => (i === (key.bucket & 3) ? entry : Buffer.alloc(0))))),
  };
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    if (url.startsWith("https://lichess.org")) return new Response(JSON.stringify({ depth: 50, pvs: [{ moves: "e1h1 a7a6", cp: 12 }] }));
    const f = files[url.replace("https://x/corpus/", "")];
    if (fail || f === undefined) return new Response("", { status: 404 });
    return new Response(typeof f === "string" ? f : new Uint8Array(f));
  };
  return { lib: C.create({ base: "https://x/corpus/", fetch }), asked };
}

test("client decodes every field exactly as written", () => {
  const ps = [puzzle("00008", 1799, ["crushing", "hangingPiece", "zugzwang"], [1, 900]), puzzle("zzzzz9", 399, [], [], { fen: "8/P6k/8/3pP3/8/8/6K1/8 w - d6 12 340", moves: ["g2g3", "h7g7", "a7a8q"], popularity: -100 })];
  assert.deepEqual(C.decodeChunk(encodeChunk(ps)), ps.map((p) => ({ id: p.sourceId, fen: p.fen, moves: p.moves, rating: p.rating, popularity: p.popularity, openings: p.openings, themes: p.themes.map((t) => THEMES.indexOf(t as never)) })));
});
test("client rejects damaged files", () => { const b = encodeChunk([puzzle("a", 900, [])]); assert.throws(() => C.decodeChunk(b.subarray(0, b.length - 1))); assert.throws(() => C.decodeChunk(Buffer.concat([b, b])), /Damaged/); });
test("client filters by rating, theme, opening and puzzles already seen", async () => {
  const { lib } = site(), id = async (q: Q) => (await lib.pick(q))?.id ?? null;
  assert.equal(await id({ min: 1300, max: 1450 }), "mid01");
  assert.equal(await id({ min: 400, max: 3000, theme: "pin" }), "easy2");
  assert.equal(await id({ min: 400, max: 3000, theme: "fork", opening: "Italian_Game" }), "mid01");
  assert.equal(await id({ min: 600, max: 800, skip: (x) => x === "easy1" }), "easy2");
  assert.equal(await id({ min: 600, max: 800, skip: () => true }), null);
  assert.equal(await id({ min: 400, max: 3000, theme: "zugzwang" }), null);
  assert.equal(await id({ min: 400, max: 3000, opening: "Nothing" }), null);
});
test("client gives everyone the same daily puzzle", async () => { const a = await site().lib.daily("2026-12-27"), b = await site().lib.daily("2026-12-27"); assert.ok(a?.id); assert.equal(a?.id, b?.id); });
test("client finds a stored evaluation without asking anyone else", async () => {
  const { lib, asked } = site();
  assert.deepEqual(await lib.evaluate(START.replace("0 1", "7 9"), true), { depth: 40, source: "corpus", lines: [{ move: "e2e4", cp: 30, mate: null }, { move: "d2d4", cp: null, mate: -3 }] });
  assert.ok(!asked.some((u) => u.includes("lichess.org")));
});
test("client asks Lichess only when allowed, and normalises castling", async () => {
  const fen = "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 6 5";
  assert.equal(await site().lib.evaluate(fen), null);
  assert.deepEqual((await site().lib.evaluate(fen, true))?.lines[0], { move: "e1g1", cp: 12, mate: null });
});
test("client reports an unreachable library instead of inventing puzzles", async () => { const { lib } = site(true); assert.equal(await lib.ready(), null); await assert.rejects(lib.pick({ min: 0, max: 3000 })); });
test("client uses the importer's position identity", () => {
  for (const f of [START, "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 3", "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b qK e3 0 1", "8/8/8/8/8/8/8/K1k5 w - - 9 9"]) assert.equal(C.normalizeFen(f), normalizeFen(f));
});
