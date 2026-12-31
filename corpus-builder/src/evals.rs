// The whole Lichess evaluation file -> compact lookup files. Order of preference: opening statistics positions, positions the site
// already served, positions of library games, then the deepest searches until the size budget is used.
use crate::common::*;
use std::fs::create_dir_all;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Mutex;

#[derive(Clone, Copy)]
struct Full { h: u64, l: [(u16, i16); 3], depth: u8, n: u8, tier: u8 }
#[derive(Clone, Copy)]
struct One { h: u64, m: u16, s: i16, depth: u8 }
const MATE: i32 = 30000;

fn split(t: &[u8], p: usize) -> Option<usize> { t[p..].iter().position(|c| *c == b'\n').map(|k| p + k + 1).filter(|x| *x < t.len()) }
fn find(h: &[u8], n: &[u8], from: usize) -> Option<usize> { let mut i = from; while i + n.len() <= h.len() { let k = h[i..=h.len() - n.len()].iter().position(|c| *c == n[0])?; i += k; if &h[i..i + n.len()] == n { return Some(i); } i += 1; } None }
fn num(h: &[u8], mut i: usize) -> i64 { let neg = h.get(i) == Some(&b'-'); if neg { i += 1; } let mut v = 0i64; while i < h.len() && h[i].is_ascii_digit() { v = v * 10 + (h[i] - b'0') as i64; i += 1; } if neg { -v } else { v } }

/// One line of the file: the deepest search, or a wider one when it is nearly as deep (same rule as the first import).
fn parse(l: &[u8], fen: &mut Vec<u8>) -> Option<(u8, u8, [(u16, i16); 3])> {
    let a = find(l, b"\"fen\":\"", 0)? + 7; let z = a + l[a..].iter().position(|c| *c == b'"')?;
    if !norm_fen(std::str::from_utf8(&l[a..z]).ok()?, fen) { return None; }
    let mut all: Vec<(i64, usize, [(u16, i16); 3])> = Vec::new(); let mut i = z;
    while let Some(s) = find(l, b"\"pvs\":[", i) {
        let e = find(l, b"]", s)?; let mut n = 0; let mut out = [(0u16, 0i16); 3]; let mut p = s + 7;
        while p < e { let Some(o) = l[p..e].iter().position(|c| *c == b'{') else { break }; let o = p + o; let c = o + l[o..].iter().position(|c| *c == b'}')?; let pv = &l[o..c];
            if let Some(k) = find(pv, b"\"line\":\"", 0) { let mv = std::str::from_utf8(&pv[k + 8..]).ok()?; let mv = mv.split([' ', '"']).next()?; if mv.len() >= 4 { if n < 3 {
                let v = match find(pv, b"\"mate\":", 0) { Some(m) => { let m = num(pv, m + 7).clamp(-2000, 2000) as i32; if m > 0 { MATE + m } else { -MATE + m } } None => find(pv, b"\"cp\":", 0).map_or(0, |c| num(pv, c + 5)).clamp(-29000, 29000) as i32 };
                out[n] = (pack_uci(mv), v as i16); } n += 1; } }
            p = c + 1; }
        let d0 = find(l, b"\"depth\":", e)?; // knodes and depth follow the list
        if n > 0 { all.push((num(l, d0 + 8), n, out)); }
        i = d0;
    }
    all.sort_by_key(|x| std::cmp::Reverse(x.0)); let deep = all.first()?.0; let w = all.iter().find(|x| x.1 >= 3 && x.0 >= deep - 6).unwrap_or(&all[0]);
    Some((w.0.clamp(0, 255) as u8, w.1.min(3) as u8, w.2))
}
/// Castling is stored king-takes-rook by some engines; the site writes the king's two-square move.
fn castle(fen: &[u8], m: u16) -> u16 {
    let (f, t) = (m & 63, m >> 6 & 63); if !((f == 4 && (t == 7 || t == 0)) || (f == 60 && (t == 63 || t == 56))) { return m; }
    let rank = if f == 4 { 7 } else { 0 }; let king = if f == 4 { b'K' } else { b'k' }; let own = if f == 4 { b'w' } else { b'b' };
    let sp = fen.iter().position(|c| *c == b' ').unwrap(); if fen[sp + 1] != own { return m; }
    let row = fen[..sp].split(|c| *c == b'/').nth(rank).unwrap(); let mut x = 0; for c in row { if c.is_ascii_digit() { x += c - b'0'; } else { if x == 4 { return if *c == king { f | (if t > f { f + 2 } else { f - 2 }) << 6 } else { m }; } x += 1; } } m
}
/// Joins the key lists of all months (files NAME, NAME.1, NAME.2 ...).
fn keys(dir: &str, name: &str) -> Vec<u64> {
    let mut v: Vec<u64> = Vec::new();
    for f in std::fs::read_dir(dir).unwrap() { let p = f.unwrap().path(); if p.file_name().unwrap().to_string_lossy().starts_with(name) { v.extend(std::fs::read(p).unwrap().chunks_exact(8).map(|c| u64::from_le_bytes(c.try_into().unwrap()))); } }
    v.sort_unstable(); v.dedup(); v
}

pub fn run(dir: &str, out: &str) {
    create_dir_all(Path::new(out).join("v")).unwrap(); let (ex, lib) = (keys(dir, "explorer.keys"), keys(dir, "library.keys")); eprintln!("wanted: {} opening and {} library positions", ex.len(), lib.len());
    let old = env("FIRST_BYTES", 268_435_456); let min_depth = env("MIN_DEPTH", 24) as u8; let budget = env("SINGLE_BUDGET", 25_000_000) as usize; let old_max = env("OLD_MAX", 2_900_000);
    let full: Vec<Mutex<Vec<Full>>> = (0..256).map(|_| Default::default()).collect(); let ones: Vec<Mutex<Vec<One>>> = (0..256).map(|_| Default::default()).collect();
    let (n, bad, seen_old) = (AtomicU64::new(0), AtomicU64::new(0), AtomicU64::new(0)); let samples: Mutex<Vec<(u64, u8, String)>> = Default::default();
    let ends: Mutex<Vec<(u64, String)>> = Default::default(); let decisive = AtomicU64::new(0);
    let (sha, bytes) = stream(split, |off, text| {
        let mut fen = Vec::new(); let (mut a, mut b): (Vec<Vec<Full>>, Vec<Vec<One>>) = ((0..256).map(|_| Vec::new()).collect(), (0..256).map(|_| Vec::new()).collect()); let (mut sm, mut en) = (Vec::new(), Vec::new());
        for l in text.split(|c| *c == b'\n') { if l.is_empty() { continue; } n.fetch_add(1, Relaxed);
            let Some((depth, k, mut ls)) = parse(l, &mut fen) else { bad.fetch_add(1, Relaxed); continue }; for x in ls.iter_mut() { x.0 = castle(&fen, x.0); }
            let h = key64(&fen); let sh = (h >> 56) as usize;
            let tier = if ex.binary_search(&h).is_ok() { 0 } else if off <= old && seen_old.fetch_add(1, Relaxed) < old_max { 1 } else if lib.binary_search(&h).is_ok() { 2 } else { 3 };
            if tier < 3 { a[sh].push(Full { h, l: ls, depth, n: k, tier }); } else if depth >= min_depth { b[sh].push(One { h, m: ls[0].0, s: ls[0].1, depth }); }
            // Exercises: a fixed pseudo-random share of deep, legal-looking middlegames and of small endgames.
            let r = h.wrapping_mul(0x9E3779B97F4A7C15) >> 32; let pl = fen.iter().take_while(|c| **c != b' ').filter(|c| c.is_ascii_alphabetic()).count(); let cp = ls[0].1 as i32;
            if depth >= 30 && k >= 2 && (14..=30).contains(&pl) && cp.abs() < 900 && r < (1 << 32) / 900 { sm.push((h, pl as u8, format!("[\"{}\",{},{},{}]", std::str::from_utf8(&fen).unwrap(), cp, ls[0].0, depth))); }
            if depth >= 40 && (4..=8).contains(&pl) && r < (1 << 32) / 12 { let won = cp.abs() >= 500; if won || cp == 0 { if won { decisive.fetch_add(1, Relaxed); } en.push((h, format!("[\"{}\",{},{},{}]", std::str::from_utf8(&fen).unwrap(), cp, ls[0].0, depth))); } }
        }
        for i in 0..256 { if !a[i].is_empty() { full[i].lock().unwrap().append(&mut a[i]); } if !b[i].is_empty() { let mut v = ones[i].lock().unwrap(); if v.capacity() - v.len() < b[i].len() { let more = b[i].len().max(v.len() / 8); v.reserve_exact(more); } v.append(&mut b[i]); } }
        samples.lock().unwrap().append(&mut sm); ends.lock().unwrap().append(&mut en);
    });
    eprintln!("sha256 {sha}  bytes {bytes}  positions {}  unreadable {}", n.load(Relaxed), bad.load(Relaxed));
    if let Ok(want) = std::env::var("EXPECT_SHA256") { assert_eq!(sha, want, "the source file is not the archived one"); }
    let mut hist = [0usize; 256]; for s in &ones { for o in s.lock().unwrap().iter() { hist[o.depth as usize] += 1; } }
    eprintln!("depths of the remaining positions: {}", hist.iter().enumerate().filter(|h| *h.1 > 0).map(|h| format!("{}:{}", h.0, h.1)).collect::<Vec<_>>().join(" "));
    let mut cut = 255usize; let mut sum = hist[255]; while cut > min_depth as usize && sum + hist[cut - 1] <= budget { cut -= 1; sum += hist[cut]; }
    let mut size = 0u64; let mut tiers = [0u64; 4]; let mut missing = 0usize;
    // 4096 files; inside a file positions are sorted by the second hash and stored column by column.
    for sh in 0..256usize {
        let mut f = std::mem::take(&mut *full[sh].lock().unwrap()); let mut o = std::mem::take(&mut *ones[sh].lock().unwrap()); o.retain(|x| x.depth as usize >= cut);
        f.sort_by_key(|x| (x.h, std::cmp::Reverse(x.depth))); f.dedup_by_key(|x| x.h); o.sort_by_key(|x| (x.h, std::cmp::Reverse(x.depth))); o.dedup_by_key(|x| x.h);
        for x in &f { tiers[x.tier as usize] += 1; } tiers[3] += o.len() as u64;
        for sub in 0..16u64 { let id = (sh as u64) << 4 | sub; let mut f: Vec<_> = f.iter().filter(|x| x.h >> 52 == id).collect(); let mut o: Vec<_> = o.iter().filter(|x| x.h >> 52 == id).collect(); f.sort_by_key(|x| x.h as u32); o.sort_by_key(|x| x.h as u32);
            let mut w = Vec::new(); for v in [f.len(), o.len()] { w.extend_from_slice(&(v as u32).to_le_bytes()); }
            let mut p = 0u32; for x in &f { varint(&mut w, (x.h as u32 - p) as u64); p = x.h as u32; } p = 0; for x in &o { varint(&mut w, (x.h as u32 - p) as u64); p = x.h as u32; }
            w.extend(f.iter().map(|x| x.n)); w.extend(f.iter().map(|x| x.depth)); w.extend(o.iter().map(|x| x.depth));
            let mv: Vec<u16> = f.iter().flat_map(|x| x.l[..x.n as usize].iter().map(|y| y.0)).chain(o.iter().map(|x| x.m)).collect(); let sc: Vec<u16> = f.iter().flat_map(|x| x.l[..x.n as usize].iter().map(|y| y.1 as u16)).chain(o.iter().map(|x| x.s as u16)).collect();
            for col in [&mv, &sc] { w.extend(col.iter().map(|v| *v as u8)); w.extend(col.iter().map(|v| (*v >> 8) as u8)); }
            let z = write_gz(&Path::new(out).join(format!("v/{id}.bin")), &w).unwrap(); size += z; if f.is_empty() && o.is_empty() { missing += 1; } }
    }
    let mut s = samples.into_inner().unwrap(); s.sort(); s.dedup(); s.truncate(24000); let mut e = ends.into_inner().unwrap(); e.sort(); e.dedup();
    let won: Vec<_> = e.iter().filter(|x| !x.1.contains(",0,")).take(24000).collect(); let drawn: Vec<_> = e.iter().filter(|x| x.1.contains(",0,")).take(12000).collect();
    let list = |v: Vec<&String>| format!("[{}]", v.iter().map(|x| x.as_str()).collect::<Vec<_>>().join(",")); let mut ex_files = 0;
    // Exercise files of 1,000 positions each.
    for (name, v) in [("m", s.iter().map(|x| &x.2).collect::<Vec<_>>()), ("w", won.iter().map(|x| &x.1).collect()), ("d", drawn.iter().map(|x| &x.1).collect())] { create_dir_all(Path::new(out).join("t")).unwrap(); for (i, c) in v.chunks(1000).enumerate() { size += write_gz(&Path::new(out).join(format!("t/{name}{i}.bin")), list(c.to_vec()).as_bytes()).unwrap(); ex_files += 1; } }
    let info = format!("{{\"sourceSha256\":\"{sha}\",\"sourceBytes\":{bytes},\"processed\":{},\"unreadable\":{},\"positions\":{},\"opening\":{},\"earlier\":{},\"library\":{},\"deepest\":{},\"deepestFrom\":{cut},\"exercises\":{{\"middlegame\":{},\"won\":{},\"drawn\":{},\"files\":{ex_files}}},\"emptyFiles\":{missing},\"bytes\":{size}}}",
        n.load(Relaxed), bad.load(Relaxed), tiers.iter().sum::<u64>(), tiers[0], tiers[1], tiers[2], tiers[3], s.len(), won.len(), drawn.len());
    std::fs::write(Path::new(out).join("evals-info.json"), &info).unwrap(); println!("{info}");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn reads_a_line() {
        let l = br#"{"fen":"r3k2r/8/8/8/8/8/8/R3K2R w KQkq -","evals":[{"pvs":[{"cp":31,"line":"e1h1 e8c8"}],"knodes":10,"depth":40},{"pvs":[{"cp":12,"line":"e1a1"},{"mate":-3,"line":"a1a8"},{"cp":-5,"line":"h1h8 e8d7"},{"cp":9,"line":"a1b1"}],"knodes":9,"depth":36}]}"#;
        let mut f = Vec::new(); let (d, n, x) = parse(l, &mut f).unwrap(); assert_eq!((d, n), (36, 3)); assert_eq!((x[0].1, x[1].1, x[2].1), (12, -30003, -5));
        assert_eq!(castle(&f, x[0].0), 4 | 2 << 6); assert_eq!(castle(b"8/8/8/8/8/8/8/R3R2K w - -", x[0].0), 4);
    }
}
