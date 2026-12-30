"""Confirm both the exact Pages release marker and the served entry point."""
import argparse
import json
from pathlib import Path
import time
from urllib.request import urlopen
from urllib.error import URLError


def check(url, commit, tags, html, attempts=40, delay=6):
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
    check(args.url, args.commit, args.tags, Path('index.html').read_bytes())
