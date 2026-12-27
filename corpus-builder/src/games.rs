// One month of Lichess games -> opening statistics from every game, plus a searchable library of the best and the analysed ones.
use crate::common::*;
use cozy_chess::*;
use std::collections::{BTreeMap, HashMap};
use std::fs::{create_dir_all, File as F};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering::Relaxed};
use std::sync::Mutex;

const PLIES: usize = 24;
const PER_FILE: usize = 512;

#[derive(Default, Clone)]
struct Game { id: String, white: String, black: String, we: u16, be: u16, res: u8, day: u8, eco: String, opening: String, tc: String, moves: Vec<u16>, evals: Vec<i8>, key: u16 }
impl Game {
    fn avg(&self) -> u16 { (self.we + self.be) / 2 }
    fn write(&self, o: &mut Vec<u8>) {
        for s in [&self.id, &self.white, &self.black, &self.eco, &self.opening, &self.tc] { o.push(s.len() as u8); o.extend_from_slice(s.as_bytes()); }
        for v in [self.we, self.be, self.key, self.moves.len() as u16, self.evals.len() as u16] { o.extend_from_slice(&v.to_le_bytes()); }
        o.push(self.res); o.push(self.day);
        for m in &self.moves { o.extend_from_slice(&m.to_le_bytes()); }
        o.extend(self.evals.iter().map(|e| *e as u8));
    }
    fn read(r: &mut impl Read) -> Option<Game> {
        let mut one = [0u8; 1]; let mut g = Game::default(); let mut s: Vec<String> = Vec::new();
        for i in 0..6 { if r.read_exact(&mut one).is_err() { assert!(i == 0, "cut record"); return None; } let mut v = vec![0; one[0] as usize]; r.read_exact(&mut v).unwrap(); s.push(String::from_utf8(v).unwrap()); }
        let mut t = s.into_iter(); g.id = t.next()?; g.white = t.next()?; g.black = t.next()?; g.eco = t.next()?; g.opening = t.next()?; g.tc = t.next()?;
        let mut h = [0u8; 12]; r.read_exact(&mut h).unwrap(); let u = |i: usize| u16::from_le_bytes([h[i], h[i + 1]]);
        g.we = u(0); g.be = u(2); g.key = u(4); g.res = h[10]; g.day = h[11];
        let mut m = vec![0u8; u(6) as usize * 2]; r.read_exact(&mut m).unwrap(); g.moves = m.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let mut e = vec![0u8; u(8) as usize]; r.read_exact(&mut e).unwrap(); g.evals = e.into_iter().map(|x| x as i8).collect();
        Some(g)
    }
}

fn split(t: &[u8], p: usize) -> Option<usize> {
    let mut i = p;
    while let Some(k) = memfind(&t[i..], b"[Event \"") { let at = i + k; if at == 0 || t[at - 1] == b'\n' { return Some(at); } i = at + 1; }
    None
}
fn memfind(h: &[u8], n: &[u8]) -> Option<usize> {
    let mut i = 0; let f = n[0];
    while i + n.len() <= h.len() { match h[i..=h.len() - n.len()].iter().position(|c| *c == f) { None => return None, Some(k) => { i += k; if &h[i..i + n.len()] == n { return Some(i); } i += 1; } } }
    None
}

fn sq(f: u8, r: u8) -> Option<Square> { ((b'a'..=b'h').contains(&f) && (b'1'..=b'8').contains(&r)).then(|| Square::index((f - b'a') as usize + 8 * (r - b'1') as usize)) }
/// Standard algebraic notation to a move that has been checked to be legal in this position.
pub fn san(b: &Board, s: &[u8]) -> Option<Move> {
    let us = b.side_to_move(); let mut e = s.len(); while e > 0 && matches!(s[e - 1], b'+' | b'#' | b'!' | b'?') { e -= 1; } let s = &s[..e];
    if s.first()? == &b'O' {
        let k = b.king(us); let r = b.castle_rights(us); let f = if s.len() == 3 { r.short } else { r.long }?;
        let m = Move { from: k, to: Square::new(f, k.rank()), promotion: None }; return b.is_legal(m).then_some(m);
    }
    let (piece, rest) = match s[0] { b'N' => (Piece::Knight, &s[1..]), b'B' => (Piece::Bishop, &s[1..]), b'R' => (Piece::Rook, &s[1..]), b'Q' => (Piece::Queen, &s[1..]), b'K' => (Piece::King, &s[1..]), _ => (Piece::Pawn, s) };
    let (rest, promotion) = match rest.iter().position(|c| *c == b'=') { Some(i) => (&rest[..i], Some(match rest.get(i + 1)? { b'Q' => Piece::Queen, b'R' => Piece::Rook, b'B' => Piece::Bishop, _ => Piece::Knight })), None => (rest, None) };
    if rest.len() < 2 { return None; }
    let to = sq(rest[rest.len() - 2], rest[rest.len() - 1])?; let dis = &rest[..rest.len() - 2];
    if piece == Piece::Pawn {
        let back = if us == Color::White { -1 } else { 1 }; let at = |f: File, n: i8| Square::new(f, Rank::index((to.rank() as i8 + back * n) as usize & 7));
        let from = if dis.contains(&b'x') { at(File::index(dis[0].wrapping_sub(b'a') as usize & 7), 1) } else { let one = at(to.file(), 1); if b.piece_on(one) == Some(Piece::Pawn) { one } else { at(to.file(), 2) } };
        let m = Move { from, to, promotion }; return b.is_legal(m).then_some(m);
    }
    let occ = b.occupied();
    let reach = match piece { Piece::Knight => get_knight_moves(to), Piece::Bishop => get_bishop_moves(to, occ), Piece::Rook => get_rook_moves(to, occ), Piece::Queen => get_bishop_moves(to, occ) | get_rook_moves(to, occ), _ => get_king_moves(to) };
    for from in reach & b.colored_pieces(us, piece) {
        if dis.iter().all(|c| match c { b'a'..=b'h' => from.file() as u8 == c - b'a', b'1'..=b'8' => from.rank() as u8 == c - b'1', _ => true }) {
            let m = Move { from, to, promotion: None }; if b.is_legal(m) { return Some(m); }
        }
    }
    None
}
fn squash(cp: f64) -> i8 { (126.0 * (cp / 600.0).tanh()).round() as i8 }
fn material(b: &Board) -> i32 { let mut v = 0; for (p, w) in [(Piece::Pawn, 1), (Piece::Knight, 3), (Piece::Bishop, 3), (Piece::Rook, 5), (Piece::Queen, 9)] { v += w * (b.colored_pieces(Color::White, p).len() as i32 - b.colored_pieces(Color::Black, p).len() as i32); } v }

/// First ply where the later winner gives up at least two points of material for good while the stored analysis still sees a clear advantage.
fn sacrifice(ev: &[i8], mat: &[i32], res: u8) -> u16 {
    let win = match res { 0 => 0, 2 => 1, _ => return 0 }; let s = if win == 0 { 1 } else { -1 };
    let mut i = win; // moves of the winner: 0-based ply
    while i + 5 < mat.len() && i + 4 < ev.len() {
        if i >= 10 {
            let e = |k: usize| ev[k] as i32 * s; let d0 = mat[i] * s;
            if ev[i] != -128 && ev[i - 1] != -128 && ev[i + 2] != -128 && e(i) >= 31 && e(i - 1) <= 96 && e(i + 2) >= 31 && (1..=4).all(|k| mat[i + k + 1] * s <= d0 - 2 || k < 1) && mat[i + 1] * s <= d0 + 9 { return i as u16 + 1; }
        }
        i += 2;
    }
    0
}

#[derive(Default)]
struct Node { h: u64, total: u32, moves: Vec<(u16, [u32; 6], u64)>, games: Vec<u32> }

pub fn run(work: &str, out: &str) {
    create_dir_all(work).unwrap(); for d in ["g", "pl", "x"] { create_dir_all(Path::new(out).join(d)).unwrap(); }
    let bits = env("SKETCH_BITS", 32); let mask = (1u64 << bits) - 1; let min = env("MIN_GAMES", 60) as u32; let strong_from = env("STRONG", 2000) as u16; let keep_top = env("TOP_FROM", 2200) as u16;
    let sketch: Vec<AtomicU8> = (0..1u64 << bits).map(|_| AtomicU8::new(0)).collect();
    let spill = Mutex::new(BufWriter::with_capacity(1 << 20, F::create(format!("{work}/lines.bin")).unwrap()));
    let cand = Mutex::new(BufWriter::with_capacity(1 << 20, F::create(format!("{work}/cand.bin")).unwrap()));
    let c: Vec<AtomicU64> = (0..8).map(|_| AtomicU64::new(0)).collect(); // games, rejected, analysed, candidates, w, d, b, plies
    let (sha, bytes) = stream(split, |_, text| {
        let (mut lines, mut cands) = (Vec::with_capacity(1 << 20), Vec::with_capacity(1 << 20)); let mut p = 0;
        while p < text.len() { let e = split(text, p + 1).unwrap_or(text.len()); one(&text[p..e], &sketch, mask, strong_from, keep_top, &c, &mut lines, &mut cands); p = e; }
        spill.lock().unwrap().write_all(&lines).unwrap(); cand.lock().unwrap().write_all(&cands).unwrap();
    });
    spill.into_inner().unwrap().flush().unwrap(); cand.into_inner().unwrap().flush().unwrap();
    let n = |i: usize| c[i].load(Relaxed);
    eprintln!("sha256 {sha}  bytes {bytes}  games {} rejected {} analysed {} candidates {}", n(0), n(1), n(2), n(3));
    if let Ok(want) = std::env::var("EXPECT_SHA256") { assert_eq!(sha, want, "the source file is not the archived one"); }

    // Second pass: exact statistics for every position the sketch says is frequent enough.
    let shards: Vec<Mutex<HashMap<u64, Node>>> = (0..512).map(|_| Default::default()).collect();
    { let (tx, rx) = crossbeam_channel::bounded::<Vec<u8>>(threads() * 2);
      std::thread::scope(|s| {
        for _ in 0..threads() { let (rx, sketch, shards) = (rx.clone(), &sketch, &shards); s.spawn(move || { let mut buf = Vec::new(); for b in rx { let mut p = 0; while p < b.len() {
            let k = b[p] as usize; let (res, strong) = ((b[p + 1] & 3) as usize, b[p + 1] >> 2); let avg = u16::from_le_bytes([b[p + 2], b[p + 3]]); let mut g = Board::default();
            for i in 0..k { let v = u16::from_le_bytes([b[p + 4 + 2 * i], b[p + 5 + 2 * i]]); let key = fast_key(&g);
                if (sketch[(key & mask) as usize].load(Relaxed) as u32) < min.min(240) { break; }
                { let mut m = shards[(key >> 55) as usize].lock().unwrap(); let node = m.entry(key).or_insert_with(|| Node { h: board_key(&g, &mut buf), ..Default::default() }); node.total += 1;
                  let j = match node.moves.iter().position(|x| x.0 == v) { Some(j) => j, None => { node.moves.push((v, [0; 6], 0)); node.moves.len() - 1 } };
                  node.moves[j].1[res] += 1; if strong == 1 { node.moves[j].1[3 + res] += 1; } node.moves[j].2 += avg as u64; }
                let m = unpack(&g, v); g.play_unchecked(m); }
            p += 4 + 2 * k; } } }); }
        let mut r = BufReader::with_capacity(1 << 20, F::open(format!("{work}/lines.bin")).unwrap()); let mut b = Vec::with_capacity(1 << 20);
        loop { let mut h = [0u8; 4]; if r.read_exact(&mut h).is_err() { break; } let at = b.len(); b.extend_from_slice(&h); b.resize(at + 4 + 2 * h[0] as usize, 0); r.read_exact(&mut b[at + 4..]).unwrap(); if b.len() > 1 << 20 { tx.send(std::mem::replace(&mut b, Vec::with_capacity(1 << 20))).unwrap(); } }
        tx.send(b).unwrap(); drop(tx); }); }
    drop(sketch);
    let _ = std::fs::remove_file(format!("{work}/lines.bin"));
    // Keep the most visited positions, as many as the size budget allows.
    let mut totals: Vec<u32> = shards.iter().flat_map(|s| s.lock().unwrap().values().map(|n| n.total).collect::<Vec<_>>()).filter(|t| *t >= min).collect();
    totals.sort_unstable_by(|a, b| b.cmp(a)); let max_nodes = env("MAX_NODES", 1_500_000) as usize; let cut = if totals.len() > max_nodes { totals[max_nodes] + 1 } else { min };
    let mut nodes: HashMap<u64, Node> = HashMap::new(); for s in shards { for (k, v) in s.into_inner().unwrap() { if v.total >= cut { nodes.insert(k, v); } } }
    eprintln!("frequent positions {} (at least {min} games), kept {} (at least {cut})", totals.len(), nodes.len()); drop(totals);

    // The library: the highest rated games, then analysed games spread evenly over the rating range.
    let read = |f: &mut dyn FnMut(Game)| { let mut r = BufReader::with_capacity(1 << 20, F::open(format!("{work}/cand.bin")).unwrap()); while let Some(g) = Game::read(&mut r) { f(g); } };
    let (want_top, want_ev) = (env("TOP_GAMES", 550_000), env("ANALYSED_GAMES", 450_000)); let mut hist = vec![0u64; 4001]; let mut band = vec![0u64; 41];
    read(&mut |g| hist[g.avg() as usize] += 1);
    let mut top = 4000usize; let mut sum = 0; while top > keep_top as usize && sum + hist[top] <= want_top { sum += hist[top]; top -= 1; } top += 1;
    read(&mut |g| if (g.avg() as usize) < top && !g.evals.is_empty() { band[g.avg() as usize / 100] += 1; });
    let mut left = want_ev; let mut quota = vec![0u64; 41]; let mut order: Vec<usize> = (0..41).filter(|b| band[*b] > 0).collect(); order.sort_by_key(|b| band[*b]); for (i, b) in order.iter().enumerate() { let q = (left / (order.len() - i) as u64).min(band[*b]); quota[*b] = q; left -= q; }
    let mut lib: Vec<Game> = Vec::new();
    read(&mut |g| { let a = g.avg() as usize; if a >= top || (!g.evals.is_empty() && (key64(g.id.as_bytes()) as f64 / u64::MAX as f64) < quota[a / 100] as f64 / band[a / 100].max(1) as f64) { lib.push(g); } });
    let _ = std::fs::remove_file(format!("{work}/cand.bin"));
    lib.sort_by(|a, b| (&a.opening, a.avg(), &a.id).cmp(&(&b.opening, b.avg(), &b.id))); lib.dedup_by(|a, b| a.id == b.id);
    eprintln!("library {} games, highest rated from {top}", lib.len());

    // Link frequent positions to library games (best rated first) and list all library positions for the evaluation step.
    let mut order: Vec<u32> = (0..lib.len() as u32).collect(); order.sort_by_key(|i| std::cmp::Reverse(lib[*i as usize].avg()));
    let mut keys: Vec<u64> = Vec::new(); let mut buf = Vec::new();
    for i in order { let g = &lib[i as usize]; let mut b = Board::default(); for (k, v) in g.moves.iter().enumerate() {
        if k < PLIES { if let Some(x) = nodes.get_mut(&fast_key(&b)) { if x.games.len() < 6 { x.games.push(i); } } } else if k < 80 { keys.push(board_key(&b, &mut buf)); }
        let m = unpack(&b, *v); b.play_unchecked(m); } }
    keys.sort_unstable(); keys.dedup();
    let save = |name: &str, v: &[u64]| { let mut w = BufWriter::new(F::create(format!("{work}/{name}")).unwrap()); for k in v { w.write_all(&k.to_le_bytes()).unwrap(); } w.flush().unwrap(); };
    save("library.keys", &keys); let mut ex: Vec<u64> = nodes.values().map(|n| n.h).collect(); ex.sort_unstable(); save("explorer.keys", &ex); eprintln!("library positions {}", keys.len()); drop(keys);

    let mut size = 0u64; let mut files: Vec<Vec<&Node>> = (0..4096).map(|_| Vec::new()).collect(); for n in nodes.values() { files[(n.h >> 52) as usize].push(n); }
    for (i, f) in files.iter_mut().enumerate() { f.sort_by_key(|n| n.h as u32); let mut o = Vec::new(); for n in f.iter() {
        o.extend_from_slice(&(n.h as u32).to_le_bytes()); let mut mv: Vec<_> = n.moves.iter().collect(); mv.sort_by_key(|m| (std::cmp::Reverse(m.1[0] + m.1[1] + m.1[2]), m.0)); mv.truncate(14);
        varint(&mut o, n.total as u64); o.push(mv.len() as u8); for m in mv { o.extend_from_slice(&m.0.to_le_bytes()); for x in m.1 { varint(&mut o, x as u64); } let t = (m.1[0] + m.1[1] + m.1[2]).max(1) as u64; varint(&mut o, m.2 / t); }
        o.push(n.games.len() as u8); for g in &n.games { o.extend_from_slice(&g.to_le_bytes()[..3]); } }
        size += write_gz(&Path::new(out).join(format!("x/{i}.bin")), &o).unwrap(); }
    let xsize = size; size = 0;

    // Game files, player index and the directory.
    let mut opn: Vec<(String, String, usize, usize)> = Vec::new(); let mut oi = Vec::with_capacity(lib.len());
    for (i, g) in lib.iter().enumerate() { if opn.last().map_or(true, |o| o.0 != g.opening) { opn.push((g.opening.clone(), g.eco.clone(), i, 0)); } opn.last_mut().unwrap().3 += 1; oi.push(opn.len() - 1); }
    let mut dir = Vec::new();
    for (f, c) in lib.chunks(PER_FILE).enumerate() {
        let j = |x: Vec<String>| x.join(","); let mut o = Vec::new();
        let json = format!("{{\"id\":{},\"w\":[{}],\"b\":[{}],\"we\":[{}],\"be\":[{}],\"r\":\"{}\",\"o\":[{}],\"d\":[{}],\"t\":[{}],\"n\":[{}],\"e\":\"{}\",\"k\":[{}]}}",
            json_str(&c.iter().map(|g| g.id.as_str()).collect::<String>()), j(c.iter().map(|g| json_str(&g.white)).collect()), j(c.iter().map(|g| json_str(&g.black)).collect()), j(c.iter().map(|g| g.we.to_string()).collect()), j(c.iter().map(|g| g.be.to_string()).collect()),
            c.iter().map(|g| (b'0' + g.res) as char).collect::<String>(), j((0..c.len()).map(|i| oi[f * PER_FILE + i].to_string()).collect()), j(c.iter().map(|g| g.day.to_string()).collect()), j(c.iter().map(|g| json_str(&g.tc)).collect()), j(c.iter().map(|g| g.moves.len().to_string()).collect()),
            c.iter().map(|g| if g.evals.is_empty() { '0' } else { '1' }).collect::<String>(), j(c.iter().map(|g| g.key.to_string()).collect()));
        o.extend_from_slice(&(json.len() as u32).to_le_bytes()); o.extend_from_slice(json.as_bytes());
        for g in c { for m in &g.moves { o.push((m & 63) as u8 | ((m >> 12 & 3) as u8) << 6); o.push((m >> 6 & 63) as u8 | ((m >> 14) as u8) << 6); } }
        for g in c { o.extend(g.evals.iter().map(|e| *e as u8)); }
        size += write_gz(&Path::new(out).join(format!("g/{f}.bin")), &o).unwrap();
        dir.push(format!("[{},{}]", c.iter().map(|g| g.avg()).min().unwrap(), c.iter().map(|g| g.avg()).max().unwrap()));
    }
    let gsize = size; size = 0; let mut players: BTreeMap<String, (String, u16, Vec<usize>)> = BTreeMap::new();
    for (i, g) in lib.iter().enumerate() { for (n, e) in [(&g.white, g.we), (&g.black, g.be)] { let p = players.entry(n.to_lowercase()).or_insert_with(|| (n.clone(), 0, Vec::new())); p.1 = p.1.max(e); p.2.push(i); } }
    let mut pf: Vec<Vec<String>> = (0..1024).map(|_| Vec::new()).collect();
    for (k, p) in &players { pf[(hash64(k.as_bytes()).0 >> 22) as usize].push(format!("{}:[{},{}]", json_str(k), p.1, p.2.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","))); }
    for (i, f) in pf.iter().enumerate() { size += write_gz(&Path::new(out).join(format!("pl/{i}.bin")), format!("{{{}}}", f.join(",")).as_bytes()).unwrap(); }
    let mut best: Vec<_> = players.values().filter(|p| p.2.len() >= 5).collect(); best.sort_by_key(|p| (std::cmp::Reverse(p.1), p.0.clone())); best.truncate(300);
    let mut sac: Vec<usize> = (0..lib.len()).filter(|i| lib[*i].key > 0).collect(); let sacs = sac.len(); sac.sort_by_key(|i| (std::cmp::Reverse(lib[*i].avg()), *i)); sac.truncate(6000);
    let meta = format!("{{\"openings\":[{}],\"files\":[{}],\"players\":[{}],\"sacrifices\":[{}]}}",
        opn.iter().map(|o| format!("[{},{},{},{}]", json_str(&o.0), json_str(&o.1), o.2, o.3)).collect::<Vec<_>>().join(","), dir.join(","),
        best.iter().map(|p| format!("[{},{},{}]", json_str(&p.0), p.1, p.2.len())).collect::<Vec<_>>().join(","), sac.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","));
    write_gz(&Path::new(out).join("games.bin"), meta.as_bytes()).unwrap();
    let info = format!("{{\"sourceSha256\":\"{sha}\",\"sourceBytes\":{bytes},\"processed\":{},\"rejected\":{},\"withAnalysis\":{},\"results\":[{},{},{}],\"library\":{},\"libraryAnalysed\":{},\"topFrom\":{top},\"players\":{},\"sacrifices\":{sacs},\"openings\":{},\"files\":{},\"perFile\":{PER_FILE},\"positions\":{},\"positionMinGames\":{cut},\"bytes\":{{\"games\":{gsize},\"players\":{size},\"explorer\":{xsize}}}}}",
        n(0), n(1), n(2), n(4), n(5), n(6), lib.len(), lib.iter().filter(|g| !g.evals.is_empty()).count(), players.len(), opn.len(), dir.len(), nodes.len());
    std::fs::write(Path::new(out).join("games-info.json"), &info).unwrap(); println!("{info}");
}

#[allow(clippy::too_many_arguments)]
fn one(t: &[u8], sketch: &[AtomicU8], mask: u64, strong_from: u16, keep_top: u16, c: &[AtomicU64], lines: &mut Vec<u8>, cands: &mut Vec<u8>) {
    let mut g = Game { res: 3, ..Default::default() }; let (mut speed, mut bot, mut fen) = (String::new(), false, false); let mut p = 0;
    while p < t.len() && (t[p] == b'[' || t[p] == b'\n') {
        let e = t[p..].iter().position(|c| *c == b'\n').map_or(t.len(), |k| p + k); let l = &t[p..e]; p = e + 1;
        if l.is_empty() { continue; }
        let (Some(a), Some(z)) = (l.iter().position(|c| *c == b'"'), l.iter().rposition(|c| *c == b'"')) else { continue }; if z <= a { continue; }
        let v = String::from_utf8_lossy(&l[a + 1..z]).into_owned();
        match &l[1..a.saturating_sub(1)] {
            b"Event" => speed = v.split(' ').nth(1).unwrap_or("").to_string(), b"Site" => g.id = v.rsplit('/').next().unwrap_or("").to_string(), b"White" => g.white = v, b"Black" => g.black = v,
            b"Result" => g.res = match v.as_str() { "1-0" => 0, "1/2-1/2" => 1, "0-1" => 2, _ => 3 }, b"UTCDate" => g.day = v[v.len().saturating_sub(2)..].parse().unwrap_or(0),
            b"WhiteElo" => g.we = v.parse().unwrap_or(0), b"BlackElo" => g.be = v.parse().unwrap_or(0), b"ECO" => g.eco = v, b"Opening" => g.opening = v, b"TimeControl" => g.tc = v,
            b"WhiteTitle" | b"BlackTitle" => bot |= v == "BOT", b"FEN" => fen = true, _ => {}
        }
    }
    if g.id.is_empty() { return; }
    c[0].fetch_add(1, Relaxed); let body = &t[p.min(t.len())..];
    if fen || g.res == 3 { c[1].fetch_add(1, Relaxed); return; }
    let analysed = memfind(&body[..body.len().min(200)], b"[%eval ").is_some(); if analysed { c[2].fetch_add(1, Relaxed); }
    let slow = !matches!(speed.as_str(), "Bullet" | "UltraBullet" | "HyperBullet"); let avg = g.avg();
    let full = slow && !bot && g.id.len() == 8 && g.opening.len() < 250 && g.white.len() < 60 && g.black.len() < 60 && g.we.min(g.be) > 0 && (avg >= keep_top || (analysed && (800..keep_top).contains(&avg)));
    let mut b = Board::default(); let mut mat = Vec::new(); let mut i = 0; let mut bad = false;
    while i < body.len() {
        match body[i] {
            b'{' => { let e = body[i..].iter().position(|c| *c == b'}').map_or(body.len(), |k| i + k);
                if full && analysed { if let Some(k) = memfind(&body[i..e], b"[%eval ") { let s = &body[i + k + 7..e]; let s = &s[..s.iter().position(|c| matches!(c, b']' | b',')).unwrap_or(s.len())]; let s = std::str::from_utf8(s).unwrap_or("");
                    let v = if let Some(m) = s.strip_prefix('#') { if m.starts_with('-') { -127 } else { 127 } } else { s.parse::<f64>().map_or(-128, |x| squash(x * 100.0)) };
                    while g.evals.len() + 1 < g.moves.len() { g.evals.push(-128); } if g.evals.len() < g.moves.len() { g.evals.push(v); } } }
                i = e + 1; }
            b'(' | b')' | b' ' | b'\n' | b'\r' | b'$' => i += 1,
            _ => { let e = body[i..].iter().position(|c| matches!(c, b' ' | b'\n' | b'{')).map_or(body.len(), |k| i + k); let w = &body[i..e]; i = e;
                if w[0].is_ascii_digit() || w[0] == b'*' { continue; }
                if g.moves.len() >= PLIES && !full { break; }
                let Some(m) = san(&b, w) else { bad = true; break }; let k = g.moves.len();
                if k < PLIES { let cell = &sketch[(fast_key(&b) & mask) as usize]; if cell.load(Relaxed) < 240 { cell.fetch_add(1, Relaxed); } }
                if full { mat.push(material(&b)); } g.moves.push(pack(&b, m)); b.play_unchecked(m); }
        }
    }
    if bad { c[1].fetch_add(1, Relaxed); return; }
    c[4 + g.res as usize].fetch_add(1, Relaxed); let k = g.moves.len().min(PLIES); if k == 0 { return; }
    lines.push(k as u8); lines.push(g.res | (avg >= strong_from) as u8 * 4); lines.extend_from_slice(&avg.to_le_bytes()); for m in &g.moves[..k] { lines.extend_from_slice(&m.to_le_bytes()); }
    if full && g.moves.len() >= 16 && g.moves.len() < 600 {
        if !g.evals.is_empty() { while g.evals.len() < g.moves.len() { g.evals.push(-128); } mat.push(material(&b)); g.key = sacrifice(&g.evals, &mat, g.res); }
        c[3].fetch_add(1, Relaxed); g.write(cands);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn play(s: &str) -> (Board, Vec<u16>) { let mut b = Board::default(); let mut v = Vec::new(); for w in s.split(' ') { let m = san(&b, w.as_bytes()).unwrap_or_else(|| panic!("{w}")); v.push(pack(&b, m)); assert_eq!(unpack(&b, *v.last().unwrap()), m); b.play_unchecked(m); } (b, v) }
    #[test] fn san_special_moves() {
        let (b, v) = play("e4 c5 e5 d5 exd6 Nc6 Nf3 Bg4 Bb5 Qxd6 O-O O-O-O h3 Bxf3 Qxf3 Nf6"); assert_eq!(v[10], 4 | 6 << 6); assert_eq!(v[11], 60 | 58 << 6);
        let mut o = Vec::new(); board_fen(&b, &mut o); assert_eq!(String::from_utf8(o).unwrap(), "2kr1b1r/pp2pppp/2nq1n2/1Bp5/8/5Q1P/PPPP1PP1/RNB2RK1 w - -");
        assert!(san(&b, b"Qxf6").is_some() && san(&b, b"Ke3").is_none());
    }
    #[test] fn identity_matches_fen_text() {
        for s in ["e4 c5 e5 d5", "e4 c5 e5 a5", "d4 e5 d5 c5", "Nf3 Nf6 Ng1 Ng8"] { let (b, _) = play(s); let (mut x, mut y) = (Vec::new(), Vec::new()); board_fen(&b, &mut x); assert!(norm_fen(&b.to_string(), &mut y)); assert_eq!(String::from_utf8(x), String::from_utf8(y)); }
        let (a, _) = play("Nf3 Nf6 Ng1 Ng8"); assert_eq!(fast_key(&a), fast_key(&Board::default()));
    }
    #[test] fn records_survive_a_round_trip() { let g = Game { id: "abcdefgh".into(), opening: "Réti".into(), moves: vec![1, 2, 3], evals: vec![-128, 5, 127], key: 2, we: 1500, be: 1501, res: 2, day: 9, ..Default::default() }; let mut o = Vec::new(); g.write(&mut o); let mut r = &o[..]; let h = Game::read(&mut r).unwrap(); assert!(h.moves == g.moves && h.evals == g.evals && h.opening == g.opening && h.key == 2 && h.res == 2); assert!(Game::read(&mut r).is_none()); }
}
