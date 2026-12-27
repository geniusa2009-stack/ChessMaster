// Joins the published parts into one library folder. argv: folder; the folder holds manifest.json (puzzles) plus g*/ and e*/ parts.
import { readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'; import { gzipSync } from 'node:zlib'; import { createHash } from 'node:crypto';
const dir = process.argv[2], m = JSON.parse(readFileSync(`${dir}/manifest.json`)), json = (p) => JSON.parse(readFileSync(p)), parts = readdirSync(dir);
m.packs = parts.filter((d) => existsSync(`${dir}/${d}/games-info.json`)).map((v) => ({ v, month: `20${v.slice(1, 3)}-${v.slice(3, 5)}`, ...json(`${dir}/${v}/games-info.json`) })).sort((a, b) => (a.month < b.month ? 1 : -1));
const e = parts.filter((d) => existsSync(`${dir}/${d}/evals-info.json`)); if (e.length > 1) throw new Error('More than one evaluation part'); delete m.evals;
if (e.length) { m.evals = { v: e[0], ...json(`${dir}/${e[0]}/evals-info.json`) }; rmSync(`${dir}/${m.version}/e`, { recursive: true, force: true }); delete m.evaluations; }
const op = readFileSync(new URL('./data/openings.json', import.meta.url)), list = JSON.parse(op); m.openingLibrary = `openings-${createHash('sha256').update(op).digest('hex').slice(0, 10)}.bin`; m.openingCount = list.openings.length; m.credits = list.source.credits;
writeFileSync(`${dir}/${m.openingLibrary}`, gzipSync(op, { level: 9 })); writeFileSync(`${dir}/manifest.json`, JSON.stringify(m));
console.log(JSON.stringify({ puzzles: m.puzzles.total, games: m.packs.map((p) => [p.month, p.processed, p.library, p.positions]), evaluations: m.evals?.positions ?? m.evaluations?.positions, openings: m.openingCount }));
