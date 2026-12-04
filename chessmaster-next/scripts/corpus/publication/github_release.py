import requests,subprocess,time,hashlib,json,os
from pathlib import Path
OWNER='geniusa2009-stack'
TOKEN=subprocess.check_output(['gh','auth','token','--hostname','github.com'],text=True).strip()
HEAD={'Authorization':'Bearer '+TOKEN,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}
def request(method,url,**kw):
 headers=kw.pop('headers',HEAD)
 for attempt in range(7):
  if hasattr(kw.get('data'),'seek'):kw['data'].seek(0)
  r=requests.request(method,url,headers=headers,timeout=(30,600),**kw)
  if r.status_code in (429,502,503,504) or (r.status_code==403 and 'rate limit' in r.text.lower()):
   delay=min(300,int(r.headers.get('Retry-After',60*(attempt+1))));print('API backoff',r.status_code,delay,flush=True);time.sleep(delay);continue
  if r.status_code>=400:raise RuntimeError(f'HTTP {r.status_code} {method} {url.split("?")[0]}')
  return r
 raise RuntimeError('API retries exhausted')
def release(repo,tag):
 base=f'https://api.github.com/repos/{OWNER}/{repo}'
 r=requests.get(base+'/releases/tags/'+tag,headers=HEAD,timeout=30)
 if r.status_code==200:return r.json()
 if r.status_code!=404:raise RuntimeError('Release read HTTP '+str(r.status_code))
 return request('POST',base+'/releases',json={'tag_name':tag,'name':tag,'body':'Existing ChessMaster data. Per-asset SHA-256 and provenance are recorded in the release manifest. Rights unresolved unless explicitly documented. Original artifacts preserved.','draft':False,'prerelease':False}).json()
def assets(rel):
 out=[];page=1
 while True:
  batch=request('GET',rel['assets_url'],params={'per_page':100,'page':page}).json();out+=batch
  if len(batch)<100:return {a['name']:a for a in out}
  page+=1
def sha(path):
 h=hashlib.sha256()
 with open(path,'rb') as f:
  while b:=f.read(4*1024**2):h.update(b)
 return h.hexdigest()
def upload(rel,path,name=None,existing=None):
 path=Path(path);name=name or path.name;digest=sha(path);size=path.stat().st_size
 assert size<2*1024**3
 if existing and name in existing:a=existing[name]
 else:
  url=rel['upload_url'].split('{')[0]
  with path.open('rb') as f:
   a=request('POST',url,params={'name':name},headers={**HEAD,'Content-Type':'application/octet-stream','Content-Length':str(size)},data=f).json()
 assert a['size']==size,(name,'size mismatch')
 if a.get('digest')!='sha256:'+digest:raise RuntimeError(name+': remote checksum missing or mismatched')
 return {'name':name,'size':size,'sha256':digest,'id':a['id'],'api_url':a['url'],'download_url':a['browser_download_url'],'remote_digest':a['digest'],'verified':True}
def download(a,path):
 with requests.get(a['api_url'],headers={**HEAD,'Accept':'application/octet-stream'},stream=True,timeout=(30,600)) as r:
  r.raise_for_status()
  with open(path,'wb') as f:
   for b in r.iter_content(1024**2):f.write(b)
 assert sha(path)==a['sha256'],'Downloaded SHA mismatch'
