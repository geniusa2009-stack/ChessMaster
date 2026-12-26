// End-to-end checks of the corpus API against a running app + database with real imported data.
//   node scripts/dev/local-supabase.mjs   and   npm run dev   first, then:
//   DATABASE_URL=… APP_URL=http://localhost:3000 npm run test:corpus
// It creates throwaway accounts, so it refuses to run against anything that is not on this machine.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { Chess } from "chess.js";
import pg from "pg";
import { decodeBlock, parseRef } from "../../src/features/corpus/lib/puzzleCodec.ts";

const env = Object.fromEntries(readFileSync(new URL("../../.env.development.local", import.meta.url), "utf8").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]));
const APP = process.env.APP_URL ?? "http://localhost:3000", SB = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY, DB = process.env.DATABASE_URL;
for (const u of [APP, SB, DB]) if (!["localhost", "127.0.0.1"].includes(new URL(u).hostname)) throw new Error("Refusing to run: not a local address");
const db = new pg.Pool({ connectionString: DB, max: 4 });
after(() => db.end());
const one = async (q, v) => (await db.query(q, v)).rows[0];

async function user() {
  const name = "it_" + randomBytes(5).toString("hex"), email = name + "@example.test", password = randomBytes(16).toString("hex"), jar = new Map();
  const c = createServerClient(SB, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (xs) => xs.forEach((x) => jar.set(x.name, x.value)) } });
  assert.equal((await c.auth.signUp({ email, password, options: { data: { username: name } } })).error, null);
  const { data, error } = await c.auth.signInWithPassword({ email, password }); assert.equal(error, null);
  await new Promise((r) => setTimeout(r, 20));
  const cookie = [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ");
  const api = async (path, body) => { const r = await fetch(`${APP}/api/corpus/${path}`, { method: body ? "POST" : "GET", headers: { cookie, "content-type": "application/json" }, body: body && (typeof body === "string" ? body : JSON.stringify(body)) }); return { status: r.status, body: await r.json() }; };
  return { id: data.user.id, api, direct: createClient(SB, ANON, { global: { headers: { Authorization: `Bearer ${data.session.access_token}` } }, auth: { persistSession: false } }) };
}
async function answer(ref) { const a = parseRef(ref); return decodeBlock((await one("select payload from corpus_puzzle_blocks where dataset_id=$1 and shard=$2 and block=$3", [a.slot + 1, a.shard, a.block])).payload)[a.offset]; }
const solverMoves = (p) => p.moves.filter((_, i) => i % 2 === 1);
async function badMove(p) { const g = new Chess(p.fen); g.move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), promotion: p.moves[0][4] }); const m = g.moves({ verbose: true }).find((x) => x.lan !== p.moves[1] && !new Chess(x.after).isCheckmate()); return m.lan; }
const [A, B] = await Promise.all([user(), user()]);

test("every endpoint refuses a visitor without a session", async () => {
  for (const [p, m] of [["status"], ["openings"], ["plan"], ["puzzles/history"], ["eval?fen=x"], ["eval/exercise"], ["library/tree"], ["library/openings"], ["library/games"], ["library/games/1"], ["puzzles/next", "POST"], ["puzzles/attempt", "POST"], ["puzzles/hint", "POST"], ["puzzles/reveal", "POST"], ["runs", "POST"]])
    assert.equal((await fetch(`${APP}/api/corpus/${p}`, { method: m ?? "GET", body: m && "{}" })).status, 401, p);
});
test("solving: solution hidden until settled, legal play, one reward even when submitted many times at once", async () => {
  const n = await A.api("puzzles/next", { mode: "training" }); assert.equal(n.status, 200);
  const p = await answer(n.body.puzzle.ref), wire = JSON.stringify(n.body);
  assert.equal(n.body.solution, undefined); for (const m of p.moves.slice(1)) assert.equal(wire.includes(`"${m}"`), false, "solution move leaked"); assert.equal(wire.includes(p.sourceId), false, "source id reveals the answer");
  const mine = solverMoves(p);
  for (let i = 1; i < mine.length; i++) { const r = await A.api("puzzles/attempt", { ref: n.body.puzzle.ref, playerMoves: mine.slice(0, i) }); assert.equal(r.body.status, "progress"); assert.equal(r.body.reply, p.moves[i * 2]); assert.equal(r.body.solution, undefined); }
  const xp = (await one("select xp from profiles where id=$1", [A.id])).xp;
  const rs = await Promise.all(Array.from({ length: 6 }, () => A.api("puzzles/attempt", { ref: n.body.puzzle.ref, playerMoves: mine })));
  assert.equal(rs.filter((r) => r.body.applied).length, 1); assert.ok(rs.every((r) => r.body.status === "solved"));
  const won = rs.find((r) => r.body.applied).body; assert.equal((await one("select xp from profiles where id=$1", [A.id])).xp, xp + won.xpAwarded); assert.ok(won.ratingDelta > 0);
  assert.equal(Number((await one("select count(*) n from corpus_attempts where user_id=$1", [A.id])).n), 1);
});
test("a wrong move settles the puzzle, lowers the rating and schedules a review", async () => {
  const n = (await A.api("puzzles/next", { mode: "training" })).body.puzzle, p = await answer(n.ref), r = (await A.api("puzzles/attempt", { ref: n.ref, playerMoves: [await badMove(p)] })).body;
  assert.equal(r.status, "failed"); assert.ok(r.ratingDelta < 0); assert.deepEqual(r.solution.moves, p.moves.slice(1));
  assert.ok(await one("select 1 from review_state where user_id=$1 and item_id=$2", [A.id, n.ref]));
  assert.equal((await A.api("puzzles/attempt", { ref: n.ref, playerMoves: solverMoves(p) })).body.applied, false, "cannot be re-solved for points");
  await db.query("update review_state set due_at=now()-interval '1 hour' where user_id=$1", [A.id]);
  const rv = (await A.api("puzzles/next", { mode: "review" })).body; assert.equal(rv.puzzle.ref, n.ref);
  const t = await one("select puzzle_rating r from profiles where id=$1", [A.id]); assert.equal((await A.api("puzzles/attempt", { ref: n.ref, playerMoves: solverMoves(p) })).body.status, "solved"); assert.equal((await one("select puzzle_rating r from profiles where id=$1", [A.id])).r, t.r, "reviews are unrated");
});
test("hints and revealed solutions never earn a full reward", async () => {
  const n = (await B.api("puzzles/next", { mode: "training" })).body.puzzle, p = await answer(n.ref), h = (await B.api("puzzles/hint", { ref: n.ref, playerMoves: [] })).body;
  assert.equal(h.from, p.moves[1].slice(0, 2)); const r = (await B.api("puzzles/attempt", { ref: n.ref, playerMoves: solverMoves(p) })).body; assert.equal(r.status, "solved"); assert.equal(r.ratingDelta, 0);
  const m = (await B.api("puzzles/next", { mode: "training" })).body.puzzle, v = (await B.api("puzzles/reveal", { ref: m.ref })).body; assert.equal(v.status, "failed"); assert.ok(v.solution); assert.equal(v.xpAwarded, 0);
});
test("rating, theme and opening filters return matching puzzles", async () => {
  const tag = (await one("select tag from corpus_opening_tags where tag like 'Sicilian_Defense%' limit 1")).tag;
  for (const f of [{ min: 700, max: 900 }, { min: 2300, max: 2500 }, { band: "expert" }, { theme: "smotheredMate" }, { theme: "enPassant" }, { theme: "underPromotion" }, { theme: "rookEndgame", band: "hard" }, { opening: "Sicilian_Defense" }, { opening: tag }]) {
    const r = await B.api("puzzles/next", { mode: "training", ...f }); assert.equal(r.status, 200, JSON.stringify(f)); const p = await answer(r.body.puzzle.ref);
    if (f.min) assert.ok(p.rating >= f.min && p.rating <= f.max, `${p.rating}`); if (f.theme) assert.ok(p.themes.includes(f.theme)); if (f.band === "expert") assert.ok(p.rating >= 2000);
    if (f.opening) { const t = (await db.query("select tag from corpus_opening_tags where id=any($1)", [p.openings])).rows.map((x) => x.tag); assert.ok(t.some((x) => x.startsWith(f.opening)), t.join()); }
  }
  assert.equal((await B.api("puzzles/next", { mode: "training", opening: "No_Such_Opening" })).status, 404);
});
test("the daily puzzle is the same for everyone", async () => { const [a, b] = await Promise.all([A, B].map((u) => u.api("puzzles/next", { mode: "daily" }))); assert.equal(a.body.puzzle.ref, b.body.puzzle.ref); });
test("challenges: solving scores, a streak ends on the first miss, and an expired clock ends the run", async () => {
  const run = (await A.api("runs", { kind: "streak" })).body, id = (run.run ?? run).id; let n = (await A.api("puzzles/next", { mode: "streak", runId: id })).body;
  assert.equal((await A.api("puzzles/attempt", { ref: n.puzzle.ref, playerMoves: solverMoves(await answer(n.puzzle.ref)) })).body.run.score, 1);
  n = (await A.api("puzzles/next", { mode: "streak", runId: id })).body; assert.equal((await A.api("puzzles/next", { mode: "streak", runId: id })).body.puzzle.ref, n.puzzle.ref, "no skipping");
  assert.equal((await A.api("puzzles/attempt", { ref: n.puzzle.ref, playerMoves: [await badMove(await answer(n.puzzle.ref))] })).body.run.finished, true);
  assert.equal((await B.api("puzzles/next", { mode: "streak", runId: id })).status, 404, "another player's run");
  const t = (await A.api("runs", { kind: "timed3" })).body, tid = (t.run ?? t).id, q = (await A.api("puzzles/next", { mode: "timed3", runId: tid })).body.puzzle;
  await db.query("update corpus_runs set ends_at=now()-interval '10 seconds' where id=$1", [tid]);
  const late = (await A.api("puzzles/attempt", { ref: q.ref, playerMoves: solverMoves(await answer(q.ref)) })).body; assert.equal((await one("select score from corpus_runs where id=$1", [tid])).score, 0, JSON.stringify(late.run)); assert.equal((await A.api("puzzles/next", { mode: "timed3", runId: tid })).body.reason, "run_finished");
});
test("players cannot reach each other's puzzles or records, or the tables behind the API", async () => {
  const n = (await A.api("puzzles/next", { mode: "training" })).body.puzzle;
  for (const [p, b] of [["attempt", { ref: n.ref, playerMoves: ["e2e4"] }], ["hint", { ref: n.ref, playerMoves: [] }], ["reveal", { ref: n.ref }]]) { const r = await B.api("puzzles/" + p, b); assert.equal(r.status, 404, p); assert.equal(r.body.solution, undefined); }
  for (const t of ["corpus_attempts", "corpus_serves", "corpus_runs", "corpus_eval_answers"]) { const { data } = await B.direct.from(t).select("*").eq("user_id", A.id); assert.equal((data ?? []).length, 0, t); }
  assert.ok((await A.direct.from("corpus_attempts").select("outcome")).data.length >= 2, "own records are readable");
  for (const t of ["corpus_puzzle_blocks", "corpus_eval_buckets", "corpus_eval_positions", "corpus_openings", "corpus_games", "corpus_daily"]) { const { data, error } = await A.direct.from(t).select("*").limit(1); assert.ok(error || !data.length, t + " is readable"); }
  assert.ok((await A.direct.from("corpus_attempts").insert({ user_id: A.id, puzzle_ref: 1e8, outcome: "success" })).error); const u = await A.direct.from("corpus_runs").update({ score: 999 }).eq("user_id", A.id).select(); assert.ok(u.error || !u.data.length);
  for (const [f, a] of [["corpus_get_block", { p_dataset: 1, p_shard: 0, p_block: 0 }], ["corpus_coverage", {}], ["corpus_search_games", {}], ["corpus_finish_puzzle", { p_user: A.id, p_ref: n.ref, p_success: true, p_theme: "fork", p_domain: "tactics", p_rating: 3000, p_xp: 9999, p_wrong: null, p_themes: [], p_openings: [] }]]) assert.ok((await A.direct.rpc(f, a)).error, f + " is callable by players");
});
test("datasets waiting for rights review stay closed, and the database refuses to open them", async () => {
  for (const p of ["library/openings?q=sicilian", "library/games?q=a", "library/games/1", "library/tree?moves=e2e4"]) { const r = await B.api(p); assert.equal(r.body.locked, true, p); assert.equal(/"(white|eco)":"/.test(JSON.stringify(r.body)), false); }
  const c = await db.connect(); try { for (const k of ["openings-r2", "games-r2"]) await assert.rejects(c.query("update corpus_datasets set public_enabled=true where key=$1", [k]), /corpus_public_requires_rights/); } finally { c.release(); }
});
test("stored evaluations are found regardless of move counters, and unknown positions say so", async () => {
  const x = await one("select fen, cp, depth, best from corpus_eval_positions order by random() limit 1"), f = x.fen.split(" ").slice(0, 4).join(" ");
  for (const c of [" 0 1", " 7 42"]) { const r = (await A.api("eval?fen=" + encodeURIComponent(f + c))).body; assert.equal(r.stored.depth, x.depth); assert.equal(r.stored.lines[0].cp, x.cp); }
  assert.equal((await A.api("eval?fen=" + encodeURIComponent("8/8/8/4k3/7p/P7/8/K7 w - - 0 1"))).body.stored, null); assert.ok([400, 422].includes((await A.api("eval?fen=" + encodeURIComponent("not a real chess position"))).status));
});
test("the evaluation exercise does not give the answer away and counts each position once", async () => {
  const e = (await A.api("eval/exercise")).body; assert.deepEqual(Object.keys(e.position).sort(), ["fen", "id"]);
  await A.api("eval/exercise", { id: e.position.id, guess: "equal" }); await A.api("eval/exercise", { id: e.position.id, guess: "white_winning" }); assert.equal((await A.api("eval/exercise")).body.answered, 1);
});
test("bad input is refused", async () => {
  for (const b of [{ mode: "nope" }, { mode: "training", theme: "x'; drop table profiles" }, { mode: "training", min: -5 }]) assert.equal((await A.api("puzzles/next", b)).status, 422);
  assert.ok([404, 422].includes((await A.api("puzzles/attempt", { ref: 5, playerMoves: ["e2e4"] })).status)); assert.equal((await A.api("puzzles/attempt", "{")).status, 400); assert.equal((await A.api("puzzles/attempt", " ".repeat(5000))).status, 413);
});
test("progress survives a new request and feeds the plan", async () => {
  const h = (await A.api("puzzles/history")).body; assert.ok(h.stats.attempts >= 4); const p = (await A.api("plan")).body; assert.ok(p.steps.some((s) => s.kind === "review")); assert.equal(p.steps.find((s) => s.kind === "evaluation").done, 1);
});
test("reported coverage equals what is really in the database", async () => {
  const s = JSON.stringify((await A.api("status")).body), n = Number((await one("select sum(n) n from corpus_puzzle_blocks b join corpus_datasets d on d.id=b.dataset_id where d.public_enabled")).n);
  assert.ok(s.includes(String(n)), `status does not report ${n}`);
});
test("random puzzles from across the whole corpus replay legally", async () => {
  const rows = (await db.query("select payload from corpus_puzzle_blocks tablesample bernoulli (0.15) limit 60")).rows; let n = 0;
  for (const r of rows) for (const p of decodeBlock(r.payload).filter((_, i) => i % 16 === 0)) { const g = new Chess(p.fen); for (const m of p.moves) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); if (p.themes.includes("mate")) assert.ok(g.isCheckmate(), p.sourceId); n++; }
  assert.ok(n >= 300, String(n));
});
test("requests stay fast at full volume", async (t) => {
  const ms = []; for (let i = 0; i < 20; i++) { const s = performance.now(); assert.equal((await B.api("puzzles/next", { mode: "training", min: 800 + i * 80, max: 900 + i * 80 })).status, 200); ms.push(performance.now() - s); }
  ms.sort((a, b) => a - b); t.diagnostic(`puzzle request: median ${ms[10].toFixed(0)} ms, 95% ${ms[18].toFixed(0)} ms`); assert.ok(ms[18] < 1500);
});
