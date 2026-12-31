"""Confirm both the exact Pages release marker and the served entry point."""
import argparse
import subprocess
import json
from pathlib import Path
import time
from urllib.request import urlopen
from urllib.error import URLError


def check(url, commit, tags, html, attempts=40, delay=6, assets=None):
    root = url.rstrip('/') + '/'
    for i in range(attempts):
        query = '?verify=' + str(time.time_ns())
        try:
            with urlopen(root+'corpus/deployed.json'+query, timeout=12) as r:
                marker = json.load(r)
            if marker.get('commit') != commit or marker.get('tags') != tags:
                raise ValueError('deployment identity mismatch')
            with urlopen(root+query, timeout=12) as r:
                if r.read(len(html)+1) != html:
                    raise ValueError('index.html mismatch')
            for name, expected in (assets or {}).items():
                with urlopen(root+name+query, timeout=12) as r:
                    if r.read(len(expected)+1) != expected:
                        raise ValueError(name+' mismatch')
            print(json.dumps(dict(verified=True, commit=commit, tags=tags, attempts=i+1)))
            return
        except (URLError, OSError, ValueError, AttributeError) as error:
            if i+1 == attempts:
                raise
            print('Waiting for Pages:', error, flush=True)
            time.sleep(delay)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('url')
    parser.add_argument('commit')
    parser.add_argument('tags')
    args = parser.parse_args()
    assets = {}
    # Rollbacks can check out a release predating the offline worker.
    if Path('offline/build.py').exists():
        subprocess.run(['python3','offline/build.py','.'], check=True)
        assets = {key: Path(key).read_bytes() for key in ('sw.js','offline.js','corpus-client.js','og-image.png')}
    check(args.url, args.commit, args.tags, Path('index.html').read_bytes(), assets=assets)
