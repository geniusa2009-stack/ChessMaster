"""Seal the exact release files into the worker. No dataset downloads."""
import hashlib
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
site = Path(sys.argv[1])
assets = ['index.html', 'corpus-client.js', 'offline.js', 'og-image.png']
local = {f: hashlib.sha256((site/f).read_bytes()).hexdigest() for f in assets}
html = (site/'index.html').read_text()
cdn = re.findall(r'<(?:script src|link rel="stylesheet" href|link href)="(https://[^"]+)"', html)
cdn.append(re.search(r"const url='(https://[^']+/stockfish.js)'",html)[1])
piece = re.search(r"https://[^' ]+/\{piece\}\.svg",html)[0]
cdn += [piece.replace('{piece}',c+p) for c in 'wb' for p in 'KQRBNP']
src = (HERE/'worker.js').read_text()
config = json.dumps({'local':local, 'cdn':cdn}, sort_keys=True)
version = hashlib.sha256((config+src).encode()).hexdigest()[:24]
(site/'sw.js').write_text(f'const VERSION="{version}", FILES={config};\n'+src)
