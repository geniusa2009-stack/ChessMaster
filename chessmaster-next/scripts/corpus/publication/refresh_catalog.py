"""Recover a verified catalog from immutable GitHub Release manifests."""
import argparse
import datetime
import json
from pathlib import Path
from urllib.parse import urlsplit
from github_release import request,assets,download


def refresh(catalog_path,state_dir,owner):
    state_dir.mkdir(parents=True,exist_ok=True)
    catalog=json.loads(catalog_path.read_text())
    recovered=[];inventory=[]
    for name in ('ChessMaster-Puzzles','ChessMaster-Chess-Library','ChessMaster-Raw-Archives'):
        repo=owner+'/'+name
        releases=[];page=1
        while True:
            batch=request('GET',f'https://api.github.com/repos/{repo}/releases',params={'per_page':100,'page':page}).json();releases+=batch
            if len(batch)<100:break
            page+=1
        for rel in releases:
            remote=assets(rel);candidates=[]
            inventory.append({'repository':repo,'tag':rel['tag_name'],'url':rel['html_url'],'assets':list(remote.values())})
            for asset in remote.values():
                if not (asset['name'].endswith('manifest.json') or asset['name'].endswith('-chunks.json')):continue
                digest=asset.get('digest','') or ''
                if asset.get('state')!='uploaded' or not digest.startswith('sha256:'):continue
                if Path(asset['name']).name!=asset['name']:raise ValueError('Unsafe manifest filename')
                path=state_dir/asset['name']
                download({'api_url':asset['url'],'sha256':digest[7:]},path)
                manifest=json.loads(path.read_text())
                if 'chunks' in manifest and 'assets' not in manifest:
                    bundle=Path(urlsplit(manifest['source']).path).name
                    manifest['assets']=[dict(a,domain='raw-archives',bundle=bundle,bundle_size=manifest['total_original_size'],bundle_sha256=manifest.get('sha256'),total_chunks=manifest['total_chunks']) for a in manifest['chunks']]
                    manifest.setdefault('domain','raw-archives')
                if 'assets' not in manifest:continue
                for a in manifest['assets']:
                    r=remote[a['name']]
                    if r.get('state')!='uploaded' or r['size']!=a['size'] or r.get('digest')!='sha256:'+a['sha256']:
                        raise ValueError('Remote checksum/state mismatch: '+repo+'/'+a['name'])
                manifest.update(repository=repo,release_tag=rel['tag_name'],release_url=rel['html_url'],visibility='PRIVATE')
                manifest.setdefault('domain',manifest['assets'][0].get('domain','supporting-data') if manifest['assets'] else 'supporting-data')
                manifest.setdefault('complete',True)
                candidates.append(manifest)
            if candidates:recovered.append(max(candidates,key=lambda m:(m['complete'],len(m['assets']),m.get('generated_at',''))))
            print(repo,rel['tag_name'],len(remote),'assets',flush=True)
    # Actual visibility is read, never changed. Credentials stay in gh.
    catalog['repositories']=[{'name':owner+'/'+name,'visibility':'PRIVATE' if request('GET',f'https://api.github.com/repos/{owner}/{name}').json()['private'] else 'PUBLIC','url':f'https://github.com/{owner}/{name}'} for name in ('ChessMaster-Puzzles','ChessMaster-Chess-Library','ChessMaster-Raw-Archives')]
    visibility={r['name']:r['visibility'] for r in catalog['repositories']}
    for manifest in recovered:manifest['visibility']=visibility[manifest['repository']]
    catalog['releases']=recovered
    catalog['generated_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
    catalog['pending_releases']=[{'repository':r['repository'],'release_tag':r['tag'],'release_url':r['url'],'assets':len(r['assets']),'status':'partial; no complete manifest','uploaded_assets':[{'name':a['name'],'size':a['size'],'sha256':a['digest'].removeprefix('sha256:'),'api_url':a['url'],'download_url':a['browser_download_url']} for a in r['assets'] if a.get('state')=='uploaded' and a.get('digest')]} for r in inventory if not any(m['repository']==r['repository'] and m['release_tag']==r['tag'] and m['complete'] for m in recovered)]
    (state_dir/'remote-inventory.json').write_text(json.dumps(inventory,indent=2)+'\n')
    temporary=catalog_path.with_suffix('.json.tmp');temporary.write_text(json.dumps(catalog,indent=2)+'\n');temporary.replace(catalog_path)
    print('Recovered',len(recovered),'manifests;',len(catalog['pending_releases']),'pending releases',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalog',type=Path,default=Path(__file__).resolve().parents[3]/'docs/corpus/github-corpus-catalog.json')
    parser.add_argument('--state-dir',type=Path,required=True)
    parser.add_argument('--owner',default='geniusa2009-stack')
    args=parser.parse_args();refresh(args.catalog,args.state_dir,args.owner)
