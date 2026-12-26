"use client";
// On-demand Stockfish analysis in its own worker (separate from the playing bot, whose Skill Level would weaken it).
import { ChessGame } from "@/features/chess/lib/chessCompat";
import type { Line } from "./api";

export interface Analysis { depth: number; lines: Line[] }
let worker: Worker | null = null, boot: Promise<Worker> | null = null, queue: Promise<unknown> = Promise.resolve();

function start(): Promise<Worker> {
  return (boot ??= new Promise<Worker>((ok, no) => {
    const w = new Worker("/engine/stockfish.js"), fail = (e: Error) => { clearTimeout(h); w.terminate(); boot = null; no(e); };
    const h = setTimeout(() => fail(new Error("Engine start timed out")), 20_000);
    w.onerror = () => fail(new Error("Engine failed to load"));
    w.onmessage = (e) => { if (e.data === "uciok") { w.postMessage("setoption name Use NNUE value false"); w.postMessage("setoption name MultiPV value 3"); w.postMessage("isready"); } else if (e.data === "readyok") { clearTimeout(h); worker = w; ok(w); } };
    w.postMessage("uci");
  }));
}
// Scores are converted to White's point of view to match the stored evaluations.
export function parseInfo(line: string, whiteToMove: boolean) {
  const m = /^info .*?\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+)(?! (?:lower|upper)bound).*? pv (.+)$/.exec(line);
  if (!m || / (?:lower|upper)bound /.test(line)) return null;
  const v = Number(m[4]) * (whiteToMove ? 1 : -1);
  return { depth: Number(m[1]), rank: Number(m[2]), cp: m[3] === "cp" ? v : null, mate: m[3] === "mate" ? v : null, pv: m[5].trim().split(" ") };
}
export function analyse(fen: string, onUpdate: (a: Analysis) => void, signal: AbortSignal, ms = 2500): Promise<Analysis | null> {
  const job = queue.then(async () => {
    if (signal.aborted) return null;
    const w = await start(), white = fen.split(" ")[1] === "w", want = Math.min(3, (new ChessGame(fen).moves() as string[]).length);
    let depth = 0, lines: Line[] = [], best: Analysis | null = null; // `best` is the last depth for which every candidate was scored
    return new Promise<Analysis | null>((ok) => {
      const stop = () => w.postMessage("stop");
      signal.addEventListener("abort", stop, { once: true });
      w.onmessage = (e) => {
        const line = String(e.data), i = parseInfo(line, white);
        if (i) {
          const g = new ChessGame(fen), san: string[] = [];
          for (const u of i.pv.slice(0, 6)) { const m = g.safeMove({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; san.push(m.san!); }
          if (i.rank === 1) { depth = i.depth; lines = []; }
          if (i.depth !== depth || i.rank !== lines.length + 1) return;
          lines.push({ uci: i.pv[0], cp: i.cp, mate: i.mate, san });
          if (lines.length === want) { best = { depth, lines }; if (!signal.aborted) onUpdate(best); }
        } else if (line.startsWith("bestmove")) { signal.removeEventListener("abort", stop); ok(signal.aborted ? null : best); }
      };
      w.postMessage("position fen " + fen); w.postMessage("go movetime " + ms);
    });
  });
  queue = job.catch(() => {});
  return job;
}
