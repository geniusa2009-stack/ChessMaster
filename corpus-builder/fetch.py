#!/usr/bin/env python3
"""Writes a remote file to stdout. A dropped connection continues at the same byte, so nothing is read twice or lost."""
import sys, time, urllib.request
url = sys.argv[1]
def ask(method="GET", **h): return urllib.request.urlopen(urllib.request.Request(url, method=method, headers={"User-Agent": "corpus-builder", **h}), timeout=60)
with ask("HEAD") as r: size, tag = int(r.headers["Content-Length"]), r.headers.get("ETag") or r.headers.get("Last-Modified")
at = fails = drops = 0
while at < size:
    try:
        with ask(Range=f"bytes={at}-") as r:
            assert r.status == 206 and (r.headers.get("ETag") or r.headers.get("Last-Modified")) == tag, "the source changed while it was being read"
            while chunk := r.read(1 << 20): sys.stdout.buffer.write(chunk); at += len(chunk); fails = 0
        if at < size: raise OSError("connection closed early")
    except OSError as e:
        fails += 1; drops += 1
        if isinstance(e, BrokenPipeError) or fails > 12: raise
        print(f"resuming at byte {at}: {e}", file=sys.stderr); time.sleep(min(60, 2 ** fails))
sys.stdout.buffer.flush(); print(f"{size} bytes, {drops} interruptions", file=sys.stderr)
