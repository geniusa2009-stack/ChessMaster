#!/usr/bin/env python3
"""Brings a large public file to GitHub in pieces that survive an interruption.
source.py fetch URL SIZE ETAG KEY MINUTES -> saves missing pieces in the draft release "source-KEY"; writes done=true/false to $GITHUB_OUTPUT
source.py cat   KEY SIZE                  -> writes the whole file to stdout, reading one piece ahead
source.py drop  KEY                       -> deletes that temporary draft
The source allows roughly 1 MB/s per visitor, so a month takes longer than one job may run. The official torrent is used when it is fast
enough, otherwise one ordinary connection. The builder checks the SHA-256 of the whole file, so a wrong piece cannot go unnoticed."""
import concurrent.futures, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
REPO, PIECE = os.environ.get("GITHUB_REPOSITORY", ""), int(os.environ.get("PIECE", 10 ** 9)); UA = {"User-Agent": "corpus-builder"}
def log(*a): print(time.strftime("%H:%M:%S"), *a, file=sys.stderr, flush=True)
def gh(*a, tries=5):
    for i in range(tries):
        r = subprocess.run(["gh", *a], capture_output=True, text=True)
        if r.returncode == 0: return r.stdout
        log("gh", a[0], a[1], r.stderr.strip()[:200]); time.sleep(5 * 3 ** i if i + 1 < tries else 0)
    raise SystemExit("GitHub did not accept: gh " + " ".join(a[:3]))
def pieces(size): return {f"piece-{i:03d}": (at, min(PIECE, size - at)) for i, at in enumerate(range(0, size, PIECE))}
def store(key):
    """The draft holding the pieces, or None. Only drafts named by this script are ever touched."""
    for r in json.loads(gh("api", f"repos/{REPO}/releases?per_page=100")):
        if r["tag_name"] == "source-" + key and r["draft"]: return r
def saved(rel):
    out, page = {}, 1
    while True:
        a = json.loads(gh("api", f"repos/{REPO}/releases/{rel['id']}/assets?per_page=100&page={page}")); out.update({x["name"]: x for x in a if x["state"] == "uploaded"}); page += 1
        if len(a) < 100: return out
def missing(size, have): return [n for n, (_, k) in pieces(size).items() if n not in have or have[n]["size"] != k]
def save(key, path): gh("release", "upload", "source-" + key, path, "-R", REPO, "--clobber"); os.remove(path); log("saved", os.path.basename(path))
def download(url, size, etag, at, count, path):
    """One connection; a dropped one continues at the same byte."""
    end, got, fails = at + count - 1, 0, 0
    with open(path, "wb") as f:
        while got < count:
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Range": f"bytes={at + got}-{end}"}), timeout=60) as r:
                    if r.status != 206 or r.headers.get("ETag", "") != etag or r.headers["Content-Range"] != f"bytes {at + got}-{at + count - 1}/{size}": raise SystemExit("The source changed while it was being read")
                    while chunk := r.read(1 << 20): f.write(chunk); got += len(chunk); fails = 0
                if got < count: raise OSError("connection closed early")
            except OSError as e:
                fails += 1
                if fails > 12: raise
                log("resuming at byte", at + got, e); time.sleep(min(60, 2 ** fails))
def torrent(url, size, folder, deadline):
    """The file through the official torrent, or None when it would not arrive in time."""
    if not shutil.which("aria2c"): return None
    path = os.path.join(folder, os.path.basename(url)); t = path + ".torrent"
    try:
        with urllib.request.urlopen(urllib.request.Request(url + ".torrent", headers=UA), timeout=60) as r: open(t, "wb").write(r.read())
    except OSError: return None
    p = subprocess.Popen(["aria2c", "-q", "-d", folder, "--seed-time=0", "--file-allocation=none", "--max-upload-limit=5M", t]); start, trial = time.time(), int(os.environ.get("TRIAL", 900))
    while p.poll() is None:
        time.sleep(5); used = time.time() - start; have = os.stat(path).st_blocks * 512 if os.path.exists(path) else 0
        if int(used) % 600 < 5: log(f"torrent {have / 1e9:.1f} GB")
        if used > trial and (time.time() > deadline or have == 0 or time.time() + (size - have) * used / have > deadline): p.terminate(); p.wait(); log(f"torrent too slow ({have / used / 1e6:.1f} MB/s), using the ordinary download"); [os.remove(os.path.join(folder, x)) for x in os.listdir(folder)]; return None
    return path if p.returncode == 0 and os.path.getsize(path) == size else None
def fetch(url, size, etag, key, minutes):
    deadline = time.time() + minutes * 60; rel = store(key)
    if not rel: gh("release", "create", "source-" + key, "-R", REPO, "--draft", "--latest=false", "--title", "Temporary copy while building " + key, "--notes", f"Pieces of {url} (CC0). Deleted automatically when the build has finished."); time.sleep(5); rel = store(key)
    todo = missing(size, saved(rel)); log(f"{len(todo)} of {len(pieces(size))} pieces missing")
    with tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP")) as d:
        whole = torrent(url, size, d, deadline) if len(todo) > len(pieces(size)) // 3 and os.environ.get("TORRENT") == "1" else None; rate = 0
        for n in todo:
            at, count = pieces(size)[n]; path = os.path.join(d, n); start = time.time()
            if whole:
                with open(whole, "rb") as f, open(path, "wb") as o:
                    f.seek(at); left = count
                    while left: b = f.read(min(left, 1 << 22)); o.write(b); left -= len(b)
            else:
                if start + rate * 1.3 > deadline: break
                download(url, size, etag, at, count, path); rate = max(rate * .5, time.time() - start); log(f"{n} {count / max(1e-9, time.time() - start) / 1e6:.2f} MB/s")
            save(key, path)
    left = missing(size, saved(rel)); log(f"{len(left)} pieces still missing")
    if os.environ.get("GITHUB_OUTPUT"): print("done=" + ("false" if left else "true"), file=open(os.environ["GITHUB_OUTPUT"], "a"))
def cat(key, size):
    rel = store(key); have = saved(rel) if rel else {}
    if missing(size, have): raise SystemExit(f"{len(missing(size, have))} pieces are missing")
    with tempfile.TemporaryDirectory(dir=os.environ.get("RUNNER_TEMP")) as d, concurrent.futures.ThreadPoolExecutor(1) as pool:
        def get(n): gh("release", "download", "source-" + key, "-R", REPO, "-p", n, "-D", d, "--clobber"); p = os.path.join(d, n); assert os.path.getsize(p) == pieces(size)[n][1], n; return p
        names = list(pieces(size)); ahead = pool.submit(get, names[0])
        for i, n in enumerate(names):
            p = ahead.result(); ahead = pool.submit(get, names[i + 1]) if i + 1 < len(names) else None
            with open(p, "rb") as f: shutil.copyfileobj(f, sys.stdout.buffer, 1 << 22)
            os.remove(p)
    sys.stdout.buffer.flush()
def drop(key):
    rel = store(key)
    if rel: gh("api", "-X", "DELETE", f"repos/{REPO}/releases/{rel['id']}"); log("deleted temporary draft", rel["tag_name"])
if __name__ == "__main__":
    c, a = sys.argv[1], sys.argv[2:]
    if c == "fetch": fetch(a[0], int(a[1]), a[2], a[3], float(a[4]))
    elif c == "cat": cat(a[0], int(a[1]))
    elif c == "drop": drop(a[0])
