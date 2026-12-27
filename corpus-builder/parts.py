#!/usr/bin/env python3
"""Finds out which library parts exist and which are missing.
parts.py plan    -> JSON for the workflow: months to build, whether evaluations must be built
parts.py choose  -> the release tags that make up the website
Lichess is the public source; the archived month and evaluation file are pinned by the SHA-256 of the private archive."""
import hashlib, json, os, re, subprocess, sys, urllib.request, email.utils
HERE = os.path.dirname(os.path.abspath(__file__)); CFG = json.load(open(HERE + "/sources.json")); REPO = os.environ.get("GITHUB_REPOSITORY", "geniusa2009-stack/ChessMaster"); F = CFG["format"]
def releases():
    out = subprocess.run(["gh", "release", "list", "-R", REPO, "--limit", "200", "--json", "tagName,isDraft,createdAt"], check=True, capture_output=True, text=True).stdout
    return [r["tagName"] for r in sorted(json.loads(out), key=lambda r: r["createdAt"], reverse=True) if not r["isDraft"]]  # drafts are unfinished uploads
def ask(url, method="GET"): return urllib.request.urlopen(urllib.request.Request(url, method=method, headers={"User-Agent": "corpus-builder"}), timeout=60)
def head(url):
    with ask(url, "HEAD") as r: return {"url": url, "size": int(r.headers["Content-Length"]), "etag": r.headers.get("ETag", "")}
def months():
    sums = {m.group(2): m.group(1) for m in re.finditer(r"([0-9a-f]{64})\s+lichess_db_standard_rated_(\d{4}-\d{2})\.pgn\.zst", ask(CFG["games"]["sums"]).read().decode())}
    base = CFG["games"]["archived"]
    if sums.get(base["month"]) != base["sha256"]: raise SystemExit("The public checksum of the archived month no longer matches the archive")
    newest = max(sums); return [{"month": m, "sha256": sums[m], "tag": f"corpus-games-{m}-{F}", "url": CFG["games"]["url"].format(m)} for m in dict.fromkeys([base["month"], newest] if CFG["games"]["follow_newest"] else [base["month"]])]
def evals(ms):
    with ask(CFG["evals"]["url"], "HEAD") as r: size, day = int(r.headers["Content-Length"]), email.utils.parsedate_to_datetime(r.headers["Last-Modified"]).strftime("%Y%m%d")
    a = CFG["evals"]["archived"]; return {"tag": f"corpus-evals-{day}-{F}-" + "-".join(m["month"].replace("-", "")[2:] for m in ms), "url": CFG["evals"]["url"], "size": size, "sha256": a["sha256"] if size == a["bytes"] else "", "v": f"e{day[2:]}{F}" + "".join(m["month"][-2:] for m in ms), "keys": [m["tag"] for m in ms]}
def plan():
    have, ms = releases(), months(); e = evals(ms); todo = [{**m, **head(m["url"]), "key": f"games-{m['month']}-{m['sha256'][:8]}"} for m in ms if m["tag"] not in have]; e = {**e, **head(e["url"])}; e["key"] = "evals-" + hashlib.sha256((e["etag"] + str(e["size"])).encode()).hexdigest()[:10]
    return {"months": todo, "evals": e, "build_evals": e["tag"] not in have, "have": [t for t in have if t.startswith("corpus-")]}
def choose():
    have = releases(); pin = CFG["pin"]
    if pin: return pin
    site = next(t for t in have if t.startswith("corpus-site-")); games = sorted((t for t in have if t.startswith("corpus-games-") and t.endswith("-" + F)), reverse=True); base = f"corpus-games-{CFG['games']['archived']['month']}-{F}"
    out = [site] + [t for t in dict.fromkeys(([base] if base in games else []) + games[:1])]; ev = [t for t in have if t.startswith("corpus-evals-") and f"-{F}-" in t]
    return out + sorted(ev, reverse=True)[:1]
if __name__ == "__main__":
    if sys.argv[1] == "plan": print(json.dumps(plan()))
    elif sys.argv[1] == "choose": print(" ".join(choose()))
