#!/usr/bin/env python3
"""Finds out which library parts exist and which are missing.
parts.py plan    -> JSON for the workflow: months to build, whether evaluations must be built
parts.py choose  -> the release tags that make up the website
Lichess is the public source; the archived month and evaluation file are pinned by the SHA-256 of the private archive."""
import hashlib, json, os, re, subprocess, sys, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); CFG = json.load(open(HERE + "/sources.json")); REPO = os.environ.get("GITHUB_REPOSITORY", "geniusa2009-stack/ChessMaster"); F = CFG["format"]
def releases():
    out = subprocess.check_output(["gh", "api", "--paginate", "--slurp", f"repos/{REPO}/releases?per_page=100"], text=True)
    rows = [r for page in json.loads(out) for r in page if not r["draft"] and not r["prerelease"]]
    return [r["tag_name"] for r in sorted(rows, key=lambda r: r["published_at"], reverse=True)]
def ask(url, method="GET"): return urllib.request.urlopen(urllib.request.Request(url, method=method, headers={"User-Agent": "corpus-builder"}), timeout=60)
def head(url):
    with ask(url, "HEAD") as r: return {"url": url, "size": int(r.headers["Content-Length"]), "etag": r.headers.get("ETag", "")}
def digest(text, name):
    matches = re.findall(r'^([0-9a-f]{64})[ \t]+\*?' + re.escape(name) + r'[ \t]*$', text, re.M)
    if len(matches) != 1:
        raise ValueError('Missing or ambiguous official SHA-256 for ' + name)
    return matches[0]


def snapshot(kind):
    url = CFG[kind]['url']
    meta = head(url)
    sha = digest(ask(CFG['sums']).read().decode(), url.split('/')[-1])
    limit = 600_000_000 if kind == 'puzzles' else 40_000_000_000
    if not 0 < meta['size'] <= limit or not re.fullmatch(r'"[A-Za-z0-9._:-]+"', meta['etag']):
        raise ValueError('Unexpected size or missing strong ETag')
    return dict(meta, sha256=sha, key=kind+'-'+sha[:16]+'-'+hashlib.sha256(meta['etag'].encode()).hexdigest()[:12])


def months():
    cfg = CFG['games']
    text = ask(cfg['sums']).read().decode()
    start = cfg['archived']['month']
    names = sorted(set(re.findall(r'lichess_db_standard_rated_(\d{4}-\d{2})\.pgn\.zst', text)))
    if not set(cfg['known']).issubset(names):
        raise ValueError('Incomplete monthly checksum list')
    result = []
    for month in names:
        if month < start: continue
        url = cfg['url'].format(month)
        sha = digest(text, url.split('/')[-1])
        tag = f'corpus-games-{month}-{F}'
        if cfg['known'].get(month) != sha: tag += '-' + sha
        result.append(dict(month=month, sha256=sha, tag=tag, url=url))
    return result


def evals(ms):
    e = snapshot('evals')
    a = CFG['evals']['archived']
    if e['sha256'] == a['sha256'] and e['size'] != a['bytes']:
        raise ValueError('Archived checksum with inconsistent length')
    keys = [m['tag'] for m in ms]
    identity = hashlib.sha256(json.dumps([e['sha256'], keys]).encode()).hexdigest()
    tag = 'corpus-evals-'+ms[-1]['month'].replace('-', '')+'-'+F+'-'+identity
    if e['sha256'] == a['sha256'] and keys == ['corpus-games-2026-10-a1','corpus-games-2026-11-a1']:
        tag = 'corpus-evals-20261202-a1-2610-2611'
    return dict(e, tag=tag, keys=keys, v='e'+identity[:16])


def deployed():
    with ask('https://geniusa2009-stack.github.io/ChessMaster/corpus/deployed.json') as res:
        return json.load(res)['tags'].split()


def plan():
    have, ms = releases(), months()
    active = ms[-3:]
    e = evals(active)
    todo = []
    for m in active[::-1]+ms[:-3]:
        if m['tag'] in have: continue
        h = head(m['url'])
        if not h['etag'] or not 0 < h['size'] <= 50_000_000_000:
            raise ValueError('Invalid game source metadata')
        todo.append(dict(m, **h, key='games-'+m['month']+'-'+m['sha256'][:16]))
        if len(todo) == 3: break
    return dict(months=todo, evals=e, build_evals=e['tag'] not in have,
                publish=not set(e['keys']+[e['tag']]).issubset(deployed()),
                active=e['keys'], archive=[m['tag'] for m in ms])


def puzzles(live=None):
    p = snapshot('puzzles')
    tag = 'corpus-site-'+F+'-'+p['sha256']
    if p['sha256'] == CFG['puzzles']['legacy']: tag = 'corpus-site-v27a504ad29'
    return dict(p, tag=tag, build=tag not in releases(),
                publish=tag not in (deployed() if live is None else live))


def choose():
    if CFG['pin']: return CFG['pin']
    have = releases()
    site = next(t for t in have if t.startswith('corpus-site-'))
    # Never pair an incomplete month with an unrelated evaluation index.
    active = months()[-3:]
    tags = [m['tag'] for m in active]+[evals(active)['tag']]
    if set(tags).issubset(have): return [site]+tags
    # A newer month or evaluation file is still being built: keep the set that is online, which was verified together.
    live = [t for t in deployed() if not t.startswith('corpus-site-')]
    games = [t for t in live if t.startswith('corpus-games-')]
    index = [t for t in live if t.startswith('corpus-evals-')]
    if not games or len(index) != 1 or len(live) != len(games)+1 or not set(live).issubset(have):
        raise ValueError('Incomplete release set')
    print('::notice::Still being built: '+' '.join(t for t in tags if t not in have)+'. Keeping the library that is online.', file=sys.stderr)
    return [site]+live


if __name__ == '__main__':
    mode = sys.argv[1]
    if mode == 'choose': print(' '.join(choose()))
    else: print(json.dumps({'plan': plan, 'puzzles': puzzles}[mode]()))
