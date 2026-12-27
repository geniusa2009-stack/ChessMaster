mod common;
mod evals;
mod games;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(|s| s.as_str()) {
        Some("games") if a.len() == 4 => games::run(&a[2], &a[3]),
        Some("evals") if a.len() == 4 => evals::run(&a[2], &a[3]),
        _ => { eprintln!("usage: corpus-builder games WORK OUT < games.pgn.zst | corpus-builder evals PRIORITY OUT < evals.jsonl.zst"); std::process::exit(2) }
    }
}
