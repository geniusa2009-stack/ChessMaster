import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import "../../corpus-client.js";

// Files are written here byte by byte from the documented layout, independently of corpus-builder, so a reader change cannot hide.
interface Move { move: string; all: number[]; strong: number[]; rating: number }
interface Game { ref: string; id: string; white: string; result: string; opening: string; date: string; sacrifice: number; moves: string[]; evals: (number | null)[] }
interface Query { opening?: string; player?: string; min?: number; max?: number; result?: string; sacrifice?: boolean; fen?: string; limit?: number }
interface Lib { evaluate(f: string): Promise<{ depth: number; lines: { move: string; cp: number | null; mate: number | null }[] } | null>; explore(f: string): Promise<{ total: number; moves: Move[]; games: string[] } | null>; findGames(q: Query): Promise<Game[] | null>; game(r: string): Promise<Game | null>; exercise(k: string, r?: () => number): Promise<unknown>; openingLibrary(): Promise<{ openings: string[][] } | null> }
const C = (globalThis as unknown as { CMCorpus: { create(o: object): Lib; hash64(s: string): number[]; findEval2(b: Uint8Array, h: number): unknown } }).CMCorpus;
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", KEY = START.split(" ").slice(0, 4).join(" ");
const le = (n: number, size: number) => Array.from({ length: size }, (_, i) => Math.floor(n / 256 ** i) & 255);
const vi = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...vi(Math.floor(n / 128))]);
const mv = (m: string) => (m.charCodeAt(0) - 97) + 8 * (+m[1] - 1) + 64 * ((m.charCodeAt(2) - 97) + 8 * (+m[3] - 1)) + 4096 * ["", "n", "b", "r", "q"].indexOf(m[4] ?? "");
const gz = (b: number[] | string) => gzipSync(typeof b === "string" ? Buffer.from(b) : Buffer.from(b));

function evalFile(fp: number, depth: number, lines: [string, number][], single?: [number, number, string, number]) {
  const all = [...lines, ...(single ? [[single[2], single[3]] as [string, number]] : [])], m = all.map((l) => mv(l[0])), s = all.map((l) => l[1] & 0xffff);
  return [...le(1, 4), ...le(single ? 1 : 0, 4), ...vi(fp), ...(single ? vi(single[0]) : []), lines.length, depth, ...(single ? [single[1]] : []), ...m.map((x) => x & 255), ...m.map((x) => x >> 8), ...s.map((x) => x & 255), ...s.map((x) => x >> 8)];
}
const node = (fp: number, total: number, moves: Move[], games: number[]) => [...le(fp, 4), ...vi(total), moves.length, ...moves.flatMap((m) => [...le(mv(m.move), 2), ...[...m.all, ...m.strong, m.rating].flatMap(vi)]), games.length, ...games.flatMap((g) => le(g, 3))];
function gamesFile() {
  const h = JSON.stringify({ id: "aaaaaaaabbbbbbbb", w: ["Ann", "__proto__"], b: ["Bob", "Cid"], we: [1500, 2400], be: [1600, 2300], r: "02", o: [0, 1], d: [3, 14], t: ["300+0", "60+0"], n: [2, 2], e: "10", k: [0, 1] });
  const pack = (m: string) => { const v = mv(m), p = v >> 12; return [(v & 63) | (p & 3) << 6, ((v >> 6) & 63) | (p >> 2) << 6]; };
  return [...le(Buffer.byteLength(h), 4), ...Buffer.from(h), ...["e2e4", "e7e5", "d2d4", "a2a1q"].flatMap(pack), 10, 0x80];
}
function site(opts: { fail?: () => boolean; damage?: string; caches?: unknown; second?: boolean } = {}) {
  const [bucket, fp] = C.hash64(KEY), n = bucket >>> 20, asked: string[] = [], shard = (s: string) => C.hash64(s)[0] >>> 22;
  const pack = (v: string, month: string) => ({ v, month, perFile: 512, library: 2, processed: 2, rejected: 0 });
  const move = (m: string, all: number[], rating: number): Move => ({ move: m, all, strong: [1, 0, 0], rating });
  const files: Record<string, Buffer | string> = { "manifest.json": JSON.stringify({ format: 1, version: "p", puzzles: { total: 0 }, themes: [], chunks: [], evals: { v: "e", exercises: { middlegame: 1, won: 1, drawn: 1 } }, packs: [pack("a", "2026-10"), ...(opts.second ? [pack("b", "2026-11")] : [])], openingLibrary: "o.bin" }),
    [`e/v/${n}.bin`]: gz(evalFile(fp, 44, [["e2e4", 25], ["d2d4", -30003]], [77, 30, "g1f3", 5])), "e/t/w0.bin": gz(JSON.stringify([["8/8/8/8/8/1Q6/8/k1K5 w - -", 30001, mv("b3b1"), 60]])), "o.bin": gz(JSON.stringify({ openings: [["Italian Game", "C50", "e2e4 e7e5"]] })) };
  for (const v of ["a", "b"]) Object.assign(files, { [`${v}/x/${n}.bin`]: gz([...node(1, 9, [], []), ...node(fp, 300, [move("e2e4", [100, 20, 80], v === "a" ? 1500 : 1700), move(v === "a" ? "d2d4" : "c2c4", [50, 10, 40], 1600)], [1])]), [`${v}/g/0.bin`]: gz(gamesFile()),
    [`${v}/games.bin`]: gz(JSON.stringify({ openings: [["Italian Game: Main", "C50", 0, 1], ["Sicilian Defense", "B20", 1, 1]], files: [[1550, 2350]], players: [], sacrifices: [1] })), [`${v}/pl/${shard("ann")}.bin`]: gz(JSON.stringify({ ann: [1500, 0] })), [`${v}/pl/${shard("__proto__")}.bin`]: gz("{}") });
  const fetch = async (url: string) => { const p = url.replace("https://x/", ""); asked.push(p); if (opts.fail?.()) throw new TypeError("offline"); const f = files[p]; if (!f) return new Response("", { status: 404 }); if (opts.damage === p) return new Response(new Uint8Array((f as Buffer).subarray(0, 20))); return new Response(typeof f === "string" ? f : new Uint8Array(f)); };
  return { lib: C.create({ base: "https://x/", fetch, caches: opts.caches }), asked, evalPath: `e/v/${n}.bin`, nodePath: `a/x/${n}.bin` };
}
function memoryCaches() { const m = new Map<string, ArrayBuffer>(); return { m, open: async () => ({ match: async (u: string) => (m.has(u) ? new Response(m.get(u)!.slice(0)) : undefined), put: async (u: string, r: Response) => void m.set(u, await r.arrayBuffer()), delete: async (u: string) => m.delete(u), keys: async () => [...m.keys()] }) }; }

test("evaluations: several moves, single moves, mates and unknown positions", async () => {
  assert.deepEqual(await site().lib.evaluate(START.replace("0 1", "4 7")), { depth: 44, source: "corpus", lines: [{ move: "e2e4", cp: 25, mate: null }, { move: "d2d4", cp: null, mate: -3 }] });
  const f = Uint8Array.from(evalFile(9, 44, [["e2e4", 25]], [77, 30, "g1f3", 5]));
  assert.deepEqual(C.findEval2(f, 77), { depth: 30, source: "corpus", lines: [{ move: "g1f3", cp: 5, mate: null }] }); assert.equal(C.findEval2(f, 78), null); assert.throws(() => C.findEval2(f.subarray(0, f.length - 1), 9), /Damaged/);
});
test("explorer: exact statistics, and months are added together", async () => {
  const one = await site().lib.explore(START); assert.equal(one?.total, 300); assert.deepEqual(one?.moves[0], { move: "e2e4", all: [100, 20, 80], strong: [1, 0, 0], rating: 1500 }); assert.deepEqual(one?.games, ["a:1"]);
  const two = await site({ second: true }).lib.explore(START); assert.equal(two?.total, 600); assert.deepEqual(two?.moves.map((m) => [m.move, m.all, m.rating]), [["e2e4", [200, 40, 160], 1600], ["d2d4", [50, 10, 40], 1600], ["c2c4", [50, 10, 40], 1600]]); assert.deepEqual(two?.games, ["a:1", "b:1"]);
});
test("games: moves, promotion, evaluations and details", async () => {
  const { lib } = site(), g = await lib.game("a:0"); assert.deepEqual(g?.moves, ["e2e4", "e7e5"]); assert.deepEqual(g?.evals, [Math.round(600 * Math.atanh(10 / 126)), null]); assert.equal(g?.date, "2026-10-03"); assert.equal(g?.id, "aaaaaaaa");
  const h = await lib.game("a:1"); assert.deepEqual(h?.moves, ["d2d4", "a2a1q"]); assert.deepEqual(h?.evals, []); assert.equal(await lib.game("zz:0"), null);
});
test("games: every search filter, each game once", async () => {
  const { lib } = site(), ids = async (q: Query) => (await lib.findGames(q))?.map((g) => g.id);
  assert.deepEqual(await ids({ opening: "Italian Game" }), ["aaaaaaaa"]); assert.deepEqual(await ids({ opening: "Ital" }), []); assert.deepEqual(await ids({ min: 2000 }), ["bbbbbbbb"]); assert.deepEqual(await ids({ result: "1-0" }), ["aaaaaaaa"]); assert.deepEqual(await ids({ sacrifice: true }), ["bbbbbbbb"]);
  assert.deepEqual(await ids({ player: " ANN " }), ["aaaaaaaa"]); assert.deepEqual(await ids({ player: "__proto__" }), []); assert.deepEqual(await ids({ fen: START }), ["bbbbbbbb"]); assert.equal((await ids({}))?.length, 2);
});
test("exercises and opening lines", async () => { const { lib } = site(); assert.deepEqual(await lib.exercise("w", () => 0), { fen: "8/8/8/8/8/1Q6/8/k1K5 w - - 0 1", move: "b3b1", cp: null, mate: 1, depth: 60 }); assert.deepEqual((await lib.openingLibrary())?.openings[0], ["Italian Game", "C50", "e2e4 e7e5"]); });
test("damaged files are refused, never shown", async () => { const p = site(); assert.equal(await site({ damage: p.evalPath }).lib.evaluate(START), null); await assert.rejects(site({ damage: p.nodePath }).lib.explore(START)); await assert.rejects(site({ damage: "a/g/0.bin" }).lib.game("a:0")); });
test("visited files keep working offline and are not downloaded twice; a damaged stored copy is replaced", async () => {
  const caches = memoryCaches(); let down = false; const a = site({ caches }); await a.lib.explore(START); await new Promise((r) => setTimeout(r, 20));
  const b = site({ caches, fail: () => down }); await b.lib.explore(START); assert.deepEqual(b.asked, ["manifest.json"]); down = true; assert.equal((await site({ caches, fail: () => down }).lib.explore(START))?.total, 300); down = false;
  caches.m.set("https://x/" + a.nodePath, new ArrayBuffer(5)); assert.equal((await site({ caches }).lib.explore(START))?.total, 300);
});
test("an unreachable library is reported and recovers", async () => { let down = true; const { lib } = site({ fail: () => down }); assert.equal(await lib.findGames({}), null); assert.equal(await lib.explore(START), null); const real = Date.now; try { Date.now = () => real() + 6000; down = false; assert.equal((await lib.explore(START))?.total, 300); } finally { Date.now = real; } });
