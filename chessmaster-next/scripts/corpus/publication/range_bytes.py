"""Validated, checkpointed byte ranges; no credentials are sent to sources."""
import hashlib
import json
import os
from pathlib import Path
import requests


def atomic_json(path,value):
    path=Path(path);temp=path.with_suffix(path.suffix+'.tmp')
    temp.write_text(json.dumps(value,indent=2))
    with temp.open('rb') as stream:os.fsync(stream.fileno())
    temp.replace(path)
    descriptor=os.open(path.parent,os.O_RDONLY)
    try:os.fsync(descriptor)
    finally:os.close(descriptor)


def fetch_range(url,path,start,end,total,validator,get=requests.get):
    path=Path(path);checkpoint=path.with_suffix('.prefix.json')
    identity={'url':url,'validator':validator,'total':total,'start':start,'end':end}
    digest=hashlib.sha256();prefix=0
    if path.exists():
        if not checkpoint.exists():raise ValueError('Unvalidated temporary prefix; preserve it separately before retry')
        saved=json.loads(checkpoint.read_text())
        if any(saved.get(k)!=v for k,v in identity.items()):raise ValueError('Temporary prefix source identity changed')
        prefix=saved['prefix_size']
        if not 0<=prefix<=end-start+1 or path.stat().st_size<prefix:raise ValueError('Invalid prefix length')
        with path.open('rb') as stream:
            remaining=prefix
            while remaining:
                block=stream.read(min(1024**2,remaining))
                if not block:raise ValueError('Temporary prefix was truncated while hashing')
                digest.update(block);remaining-=len(block)
        if digest.hexdigest()!=saved['prefix_sha256']:raise ValueError('Temporary prefix checksum changed')
        if path.stat().st_size>prefix:
            # Keep bytes beyond the last durable checkpoint before truncating
            # the working copy. These bytes are never treated as verified.
            with path.open('rb') as stream,path.with_suffix('.uncheckpointed').open('wb') as tail:
                stream.seek(prefix)
                while block:=stream.read(1024**2):tail.write(block)
            with path.open('r+b') as stream:stream.truncate(prefix)
    if prefix==end-start+1:return path
    response=get(url,headers={'Range':f'bytes={start+prefix}-{end}','If-Range':validator,'Accept-Encoding':'identity'},stream=True,timeout=(30,120))
    try:
        if response.status_code==429:raise RuntimeError('Source rate limited; Retry-After='+response.headers.get('Retry-After','unspecified'))
        if response.status_code!=206 or response.headers.get('Content-Range')!=f'bytes {start+prefix}-{end}/{total}':raise ValueError('Range response identity/extent mismatch')
        if (response.headers.get('ETag') or response.headers.get('Last-Modified'))!=validator:raise ValueError('Source validator changed')
        if response.headers.get('Content-Encoding','identity').lower()!='identity':raise ValueError('Unexpected HTTP content encoding')
        expected=end-start+1-prefix
        if response.headers.get('Content-Length') is not None and int(response.headers['Content-Length'])!=expected:raise ValueError('Range Content-Length mismatch')
        received=0;last_checkpoint=prefix
        with path.open('ab' if prefix else 'wb') as stream:
            try:
                for block in response.iter_content(1024**2):
                    if not block:continue
                    if received+len(block)>expected:raise ValueError('Range body exceeded expected length')
                    stream.write(block);digest.update(block);received+=len(block)
                    if prefix+received-last_checkpoint>=4*1024**2:
                        stream.flush();os.fsync(stream.fileno())
                        atomic_json(checkpoint,dict(identity,prefix_size=prefix+received,prefix_sha256=digest.hexdigest()))
                        last_checkpoint=prefix+received
            finally:
                stream.flush();os.fsync(stream.fileno())
                atomic_json(checkpoint,dict(identity,prefix_size=prefix+received,prefix_sha256=digest.hexdigest()))
        if received!=expected:raise ValueError('Truncated range body; verified prefix retained')
        return path
    finally:response.close()
