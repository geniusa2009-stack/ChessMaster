// Shared pieces: verified parallel reading of Lichess .zst files, position identity, move packing, gzip output.
use cozy_chess::{Board, Color, File, Move, Piece, Rank, Square};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Mutex;

pub fn env(k: &str, d: u64) -> u64 { std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d) }
pub fn threads() -> usize { env("THREADS", 4) as usize }

/// Two independent 32-bit hashes of a string; corpus-client.js has the same function.
pub fn hash64(s: &[u8]) -> (u32, u32) {
    let (mut a, mut b) = (0xdeadbeefu32, 0x41c6ce57u32);
    for &c in s { a = (a ^ c as u32).wrapping_mul(2654435761); b = (b ^ c as u32).wrapping_mul(1597334677); }
    a = (a ^ (a >> 16)).wrapping_mul(2246822507) ^ (b ^ (b >> 13)).wrapping_mul(3266489909);
    b = (b ^ (b >> 16)).wrapping_mul(2246822507) ^ (a ^ (a >> 13)).wrapping_mul(3266489909);
    (a, b)
}
pub fn key64(s: &[u8]) -> u64 { let (a, b) = hash64(s); (a as u64) << 32 | b as u64 }

/// placement, side, castling, capturable en-passant square: the identity used across the corpus.
pub fn norm_fen(fen: &str, out: &mut Vec<u8>) -> bool {
    out.clear();
    let mut f = fen.split_ascii_whitespace();
    let (Some(pl), Some(turn)) = (f.next(), f.next()) else { return false };
    let (cs, ep) = (f.next().unwrap_or("-"), f.next().unwrap_or("-"));
    out.extend_from_slice(pl.as_bytes()); out.push(b' '); out.extend_from_slice(turn.as_bytes()); out.push(b' ');
    let n = out.len();
    for c in b"KQkq" { if cs.as_bytes().contains(c) { out.push(*c); } }
    if out.len() == n { out.push(b'-'); }
    out.push(b' ');
    let mut keep = false;
    if ep.len() == 2 {
        let (row, pawn) = if turn == "w" { (3, b'P') } else { (4, b'p') };
        let mut cells = [b'.'; 10]; let mut x = 1;
        for c in pl.split('/').nth(row).unwrap_or("").bytes() { if c.is_ascii_digit() { x += (c - b'0') as usize; } else if x < 9 { cells[x] = c; x += 1; } }
        let i = (ep.as_bytes()[0].wrapping_sub(b'a')) as usize + 1;
        keep = i < 9 && (cells[i - 1] == pawn || cells[i + 1] == pawn);
    }
    if keep { out.extend_from_slice(ep.as_bytes()); } else { out.push(b'-'); }
    true
}
fn ep_capturable(b: &Board) -> Option<File> {
    let f = b.en_passant()?; let us = b.side_to_move();
    let r = Rank::Fifth.relative_to(us); let pawns = b.colored_pieces(us, Piece::Pawn); let i = f as i32;
    for d in [i - 1, i + 1] { if (0..8).contains(&d) && pawns.has(Square::new(File::index(d as usize), r)) { return Some(f); } }
    None
}
/// Fast identity for counting; board_fen is only needed for positions that are kept.
pub fn fast_key(b: &Board) -> u64 { b.hash_without_ep() ^ ep_capturable(b).map_or(0, |f| 0x9E3779B97F4A7C15u64.wrapping_mul(f as u64 + 1)) }
pub fn board_fen(b: &Board, out: &mut Vec<u8>) {
    out.clear();
    for r in (0..8).rev() {
        let mut gap = 0u8;
        for f in 0..8 {
            let s = Square::new(File::index(f), Rank::index(r));
            match (b.piece_on(s), b.color_on(s)) {
                (Some(p), Some(c)) => { if gap > 0 { out.push(b'0' + gap); gap = 0; } let ch = b"pnbrqk"[p as usize]; out.push(if c == Color::White { ch.to_ascii_uppercase() } else { ch }); }
                _ => gap += 1,
            }
        }
        if gap > 0 { out.push(b'0' + gap); }
        if r > 0 { out.push(b'/'); }
    }
    out.extend_from_slice(if b.side_to_move() == Color::White { b" w " } else { b" b " });
    let n = out.len();
    for (c, s, l) in [(Color::White, b'K', b'Q'), (Color::Black, b'k', b'q')] { let r = b.castle_rights(c); if r.short.is_some() { out.push(s); } if r.long.is_some() { out.push(l); } }
    if out.len() == n { out.push(b'-'); }
    out.push(b' ');
    match ep_capturable(b) { Some(f) => { out.push(b'a' + f as u8); out.push(if b.side_to_move() == Color::White { b'6' } else { b'3' }); } None => out.push(b'-') }
}
pub fn board_key(b: &Board, buf: &mut Vec<u8>) -> u64 { board_fen(b, buf); key64(buf) }

fn promo_bits(p: Option<Piece>) -> u16 { match p { Some(Piece::Knight) => 1, Some(Piece::Bishop) => 2, Some(Piece::Rook) => 3, Some(Piece::Queen) => 4, _ => 0 } }
/// from | to<<6 | promotion<<12, castling written as the king's two-square move
pub fn pack(b: &Board, m: Move) -> u16 {
    let mut to = m.to;
    if b.piece_on(m.from) == Some(Piece::King) && b.color_on(m.to) == Some(b.side_to_move()) { to = Square::new(if m.to.file() > m.from.file() { File::G } else { File::C }, m.from.rank()); }
    m.from as u16 | (to as u16) << 6 | promo_bits(m.promotion) << 12
}
pub fn unpack(b: &Board, v: u16) -> Move {
    let (from, mut to) = (Square::index((v & 63) as usize), Square::index((v >> 6 & 63) as usize));
    if b.piece_on(from) == Some(Piece::King) && (from.file() as i32 - to.file() as i32).abs() == 2 {
        let r = b.castle_rights(b.side_to_move());
        if let Some(f) = if to.file() == File::G { r.short } else { r.long } { to = Square::new(f, from.rank()); }
    }
    let promotion = match v >> 12 { 1 => Some(Piece::Knight), 2 => Some(Piece::Bishop), 3 => Some(Piece::Rook), 4 => Some(Piece::Queen), _ => None };
    Move { from, to, promotion }
}
pub fn pack_uci(s: &str) -> u16 {
    let b = s.as_bytes(); if b.len() < 4 { return 0; }
    let q = |i: usize| (b[i].wrapping_sub(b'a') & 7) as u16 | ((b[i + 1].wrapping_sub(b'1') & 7) as u16) << 3;
    q(0) | q(2) << 6 | match b.get(4) { Some(b'n') => 1, Some(b'b') => 2, Some(b'r') => 3, Some(b'q') => 4, _ => 0u16 } << 12
}

pub fn write_gz(path: &Path, data: &[u8]) -> std::io::Result<u64> {
    let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
    e.write_all(data)?; let v = e.finish()?; std::fs::write(path, &v)?; Ok(v.len() as u64)
}
pub fn varint(out: &mut Vec<u8>, mut v: u64) { while v >= 128 { out.push(v as u8 | 128); v >>= 7; } out.push(v as u8); }
pub fn json_str(s: &str) -> String { let mut o = String::from("\""); for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), c if (c as u32) < 32 => o.push(' '), c => o.push(c) } } o.push('"'); o }

/// Reads a whole .zst from stdin, hashing every compressed byte. Independent frames are decoded on several threads; records cut
/// by a frame border are joined again. `split` returns the start of the first record at or after a position. `work(offset, text)`.
pub fn stream(split: fn(&[u8], usize) -> Option<usize>, work: impl Fn(u64, &[u8]) + Sync) -> (String, u64) {
    let (tx, rx) = crossbeam_channel::bounded::<(usize, u64, Vec<u8>)>(threads());
    let edges: Mutex<std::collections::BTreeMap<usize, (u64, Vec<u8>, Option<Vec<u8>>)>> = Mutex::new(Default::default());
    let mut sha = Sha256::new(); let mut total = 0u64; let mut frames = 0usize;
    std::thread::scope(|s| {
        for _ in 0..threads() {
            let (rx, edges, work) = (rx.clone(), &edges, &work);
            s.spawn(move || for (i, off, z) in rx {
                let text = zstd::stream::decode_all(&z[..]).expect("damaged frame"); drop(z);
                // head = bytes before the first record start, tail = the last (possibly cut) record
                let e = match split(&text, 0) {
                    None => (off, text, None),
                    Some(a) => { let mut last = a; let mut from = text.len().saturating_sub(1 << 16).max(a);
                        loop { let mut p = from; while let Some(q) = split(&text, p) { last = q; p = q + 1; } if last > a || from == a { break; } from = from.saturating_sub(1 << 20).max(a); }
                        if last > a { work(off, &text[a..last]); }
                        (off, text[..a].to_vec(), Some(text[last..].to_vec())) }
                };
                edges.lock().unwrap().insert(i, e);
            });
        }
        let mut inp = std::io::stdin().lock(); let mut head = [0u8; 12];
        loop {
            let mut n = 0; while n < 12 { let k = inp.read(&mut head[n..]).expect("read"); if k == 0 { break; } n += k; }
            if n == 0 { break; }
            assert!(n == 12 && head[..4] == [0x50, 0x2A, 0x4D, 0x18] && head[4..8] == [4, 0, 0, 0], "unexpected file layout at byte {total}");
            sha.update(head); total += 12;
            let len = u32::from_le_bytes(head[8..12].try_into().unwrap()) as usize;
            let mut z = vec![0u8; len]; inp.read_exact(&mut z).expect("file ended early");
            sha.update(&z); total += len as u64; tx.send((frames, total, z)).unwrap(); frames += 1;
            if frames % 200 == 0 { eprintln!("{:.1} GB read", total as f64 / 1e9); }
        }
        drop(tx);
    });
    let mut carry: Vec<u8> = Vec::new(); let mut last = 0;
    for (_, (off, head, tail)) in edges.into_inner().unwrap() { last = off; carry.extend_from_slice(&head); if let Some(t) = tail { if !carry.is_empty() { work(off, &carry); } carry = t; } }
    if !carry.is_empty() { work(last, &carry); }
    (sha.finalize().iter().map(|b| format!("{b:02x}")).collect(), total)
}
