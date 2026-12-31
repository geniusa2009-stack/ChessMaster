// Input is the checksum-verified Lichess CSV stream. Use the existing legal
// move checker, block codec, database schema and static exporter.
import pg from "pg";
import { validateSnapshotPuzzle } from "./validated-puzzle.ts";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { FastBoard } from "../../../src/features/corpus/lib/fastRules.ts";
import { buildBlocks, type Parsed } from "./transform.ts";

const sha = process.env.SHA ?? "";
if (!/^[a-f0-9]{64}$/.test(sha)) throw Error("Missing snapshot identity");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query(`insert into corpus_datasets
(id,key,domain,title,source_url,repository,release_tag,snapshot,rights_status,attribution,archived_assets)
values (1,$1,'puzzles','Lichess puzzles','https://database.lichess.org/#puzzles','lichess','public',$2,'CC0-1.0','Lichess CC0',1)`, ["lichess-"+sha,sha]);
const tags:Record<string,number> = Object.create(null);
const ids = new Set<string>(), tasks = new Set<string>();
let corrected=0, shard=0, total=0, duplicates=0, tag=0;
const batch:Parsed[]=[];
async function flush(){
  for(const b of buildBlocks(batch,tags)){
    await db.query("insert into corpus_puzzle_blocks values (1,$1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [shard,b.block,b.n,b.min,b.max,b.lo,b.hi,b.openings,Buffer.from(b.payload)]);
  }
  total+=batch.length;
  batch.length=0;
  if(++shard%25===0) console.log({total,duplicates});
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  if(line.startsWith("PuzzleId,") || !line) continue;
  const [id,fen,uci,rating,dev,pop,plays,themes,,openings] = line.split(",");
  if(!/^[A-Za-z0-9]{5,10}$/.test(id) || ids.has(id) || ![rating,dev,pop,plays].every(x=>/^-?\d+$/.test(x))) throw Error("Invalid or repeated row "+id);
  ids.add(id);
  const [setup,...solution]=uci.split(" "), board=new FastBoard(fen);
  if(!board.play(setup)) throw Error("Illegal setup "+id);
  const p=validateSnapshotPuzzle({source_id:id,original_fen:fen,display_fen:board.placement(),setup_move:setup,solution_lines:[solution],
    original_rating:+rating,rating_deviation:+dev,popularity:+pop,themes:themes.split(" "),opening_tags:openings.split(" ").filter(Boolean),
    exact_duplicate:false,original_metadata:{NbPlays:plays}});
  if(!p) throw Error("Rejected puzzle "+id);
  if (p.themes.length !== themes.split(" ").length) {
    if (++corrected > 1000) throw Error("Unexpected number of incorrect mate annotations");
    console.log(JSON.stringify({id, corrected:"removed false mate annotation"}));
  }
  const task=createHash("sha256").update(fen.split(" ").slice(0,4).join(" ")+" "+uci).digest("base64");
  if(tasks.has(task)){duplicates++;continue}
  tasks.add(task);
  for(const name of p.tags) if(!tags[name]){
    tags[name]=++tag;
    await db.query("insert into corpus_opening_tags(id,tag) values ($1,$2)",[tag,name]);
  }
  batch.push(p);
  if(batch.length===16384) await flush();
}
if(batch.length) await flush();
if(total<6163273) throw Error("Puzzle coverage regression");
await db.query("update corpus_datasets set archived_records=$1 where id=1",[total]);
await db.end();
console.log(JSON.stringify({sha,total,duplicates,corrected}));
