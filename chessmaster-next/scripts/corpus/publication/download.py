#!/usr/bin/env python3
"""Download verified corpus assets; private assets use GH_TOKEN/GITHUB_TOKEN or gh login."""
import argparse,gzip,hashlib,json,os,sqlite3,subprocess,sys
from pathlib import Path
from urllib.parse import urlparse
import requests

def sha(path):
 h=hashlib.sha256()
 with Path(path).open('rb') as f:
  for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
 return h.hexdigest()
def token():
 value=os.environ.get('GH_TOKEN') or os.environ.get('GITHUB_TOKEN')
 if value:return value
 p=subprocess.run(['gh','auth','token','--hostname','github.com'],capture_output=True,text=True)
 if p.returncode:raise RuntimeError('Private assets require gh auth login or GH_TOKEN.')
 return p.stdout.strip()
def download(asset,directory,private=True):
 name=asset['name']
 if Path(name).name!=name or name in ('.','..'):raise ValueError('Unsafe asset filename')
 directory=Path(directory);directory.mkdir(parents=True,exist_ok=True);dest=directory/name
 if dest.exists() and dest.stat().st_size==asset['size'] and sha(dest)==asset['sha256']:return dest
 url=asset['api_url'] if private else asset['download_url'];headers={}
 if private:
  if urlparse(url).hostname!='api.github.com':raise ValueError('Refusing credentials to non-GitHub API host')
  headers={'Authorization':'Bearer '+token(),'Accept':'application/octet-stream'}
 tmp=dest.with_suffix(dest.suffix+'.part');h=hashlib.sha256();size=0
 try:
  with requests.get(url,headers=headers,stream=True,timeout=(30,300)) as r:
   r.raise_for_status()
   with tmp.open('wb') as f:
    for b in r.iter_content(1024*1024):f.write(b);h.update(b);size+=len(b)
  if size!=asset['size'] or h.hexdigest()!=asset['sha256']:raise ValueError('Asset integrity mismatch: '+name)
  tmp.replace(dest)
 except BaseException:
  if tmp.exists():tmp.unlink()
  raise
 return dest

def import_jsonl(path,database,expected=None,namespace=None):
 db=sqlite3.connect(database)
 db.execute('create table if not exists corpus_records(asset text, ordinal integer, canonical_id text, payload text, primary key(asset,ordinal))')
 keyspace=(namespace+'/' if namespace else '')+Path(path).name
 db.execute('create table if not exists corpus_imports(asset text primary key,sha256 text,records integer)')
 digest=sha(path);previous=db.execute('select sha256,records from corpus_imports where asset=?',(keyspace,)).fetchone()
 if previous:
  db.close()
  if previous[0]!=digest:raise ValueError('Previously imported asset changed')
  return previous[1]
 count=0
 try:
  with gzip.open(path,'rt',encoding='utf8') as f:
   for count,line in enumerate(f,1):
    row=json.loads(line);key=row.get('canonical_id',row.get('id'))
    db.execute('insert into corpus_records values(?,?,?,?)',(keyspace,count,key,line))
  if expected is not None and count!=expected:raise ValueError('Imported record count mismatch')
  db.execute('insert into corpus_imports values(?,?,?)',(keyspace,digest,count))
  db.commit()
 except BaseException:db.rollback();raise
 finally:db.close()
 return count

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--catalog',required=True);p.add_argument('--domain');p.add_argument('--shard');p.add_argument('--repository');p.add_argument('--release');p.add_argument('--output',default='corpus-downloads');p.add_argument('--import-sqlite');p.add_argument('--list',action='store_true');a=p.parse_args()
 if a.catalog.startswith('https://'):
  r=requests.get(a.catalog,timeout=60);r.raise_for_status();catalog=r.json()
 else:catalog=json.loads(Path(a.catalog).read_text())
 selected=[]
 for release in catalog['releases']:
  if a.repository and a.repository!=release['repository']:continue
  if a.release and a.release!=release['release_tag']:continue
  for asset in release['assets']:
   if a.domain and a.domain!=asset.get('domain',release.get('domain')):continue
   if a.shard and a.shard!=asset['name']:continue
   selected.append((release,asset))
 if not selected:raise SystemExit('No matching assets.')
 if not (a.domain or a.shard or a.release or a.list):raise SystemExit('Select --domain, --shard, --release, or --list.')
 for release,asset in selected:
  if a.list:print(release['repository'],release['release_tag'],asset['name'],asset['size']);continue
  folder=Path(a.output)/release['repository'].split('/')[-1]/release['release_tag']
  path=download(asset,folder,release['visibility']=='PRIVATE');print(path)
  if a.import_sqlite and asset['name'].endswith('.jsonl.gz'):
   print('Imported',import_jsonl(path,a.import_sqlite,asset.get('records'),release['repository']+'/'+release['release_tag']),'records')
if __name__=='__main__':main()
