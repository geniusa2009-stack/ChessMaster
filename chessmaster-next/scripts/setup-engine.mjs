// Copies the pinned single-threaded Stockfish 16 build (no SharedArrayBuffer / COOP+COEP headers needed) from node_modules.
import fs from "node:fs";
const src = "node_modules/stockfish/src", out = "public/engine";
const files = { "stockfish-nnue-16-single.js": "stockfish.js", "stockfish-nnue-16-single.wasm": "stockfish-nnue-16-single.wasm" };
fs.mkdirSync(out, { recursive: true });
const missing = Object.keys(files).filter((f) => !fs.existsSync(`${src}/${f}`));
if (missing.length) { console.warn(`engine files not found (${missing.join(", ")}); the built-in fallback engine will be used`); }
else { for (const [from, to] of Object.entries(files)) fs.copyFileSync(`${src}/${from}`, `${out}/${to}`); console.log("Stockfish 16 copied to public/engine"); }
