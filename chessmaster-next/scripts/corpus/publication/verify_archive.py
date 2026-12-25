"""Verify a chunked Release archive by streaming every part through SHA-256.

Nothing is written to disk. A failed part is retried from a copy of the running
hash, so one network error does not restart the whole pass.
"""
import hashlib
import subprocess
import time


def check_coverage(manifest):
    """Parts must be ordered, contiguous, unique and cover the exact length."""
    offset=0;names=set()
    for order,a in enumerate(manifest['chunks']):
        if a['order']!=order or a['start']!=offset or a['size']<=0 or a['end']!=offset+a['size']-1:
            raise ValueError('Chunk ordering or coverage is wrong at part '+str(order))
        if a['name'] in names:raise ValueError('Duplicate chunk name: '+a['name'])
        names.add(a['name']);offset+=a['size']
    if offset!=manifest['total_original_size'] or len(names)!=manifest['total_chunks']:
        raise ValueError('Chunks do not cover the whole source object')


def github_blocks(asset):
    """Yield one Release asset's bytes through the authenticated CLI."""
    process=subprocess.Popen(['gh','api',asset['api_url'],'-H','Accept: application/octet-stream'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    try:
        while block:=process.stdout.read(4*1024**2):yield block
        if process.wait():raise RuntimeError('GitHub asset download failed: '+asset['name'])
    finally:
        if process.poll() is None:process.kill();process.wait()
        process.stdout.close()


def stream_sha256(manifest,blocks=github_blocks,attempts=5,pause=time.sleep):
    check_coverage(manifest)
    overall=hashlib.sha256()
    for a in manifest['chunks']:
        for attempt in range(attempts):
            trial=overall.copy();part=hashlib.sha256();size=0
            try:
                for block in blocks(a):
                    trial.update(block);part.update(block);size+=len(block)
                if size!=a['size'] or part.hexdigest()!=a['sha256']:
                    raise ValueError('Downloaded chunk failed verification: '+a['name'])
                break
            except (ValueError,RuntimeError,OSError):
                if attempt==attempts-1:raise
                pause(10*(attempt+1))
        overall=trial
        print('stream-verified',a['order']+1,'/',manifest['total_chunks'],flush=True)
    return overall.hexdigest()
