"""Audit expected ChessMaster updates, with bounded recovery for missed schedules."""
import hashlib
import json
import os
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import urlopen

REPO = 'geniusa2009-stack/ChessMaster'
ROOT = 'https://geniusa2009-stack.github.io/ChessMaster/'
DATES = {'corpus-site-data.yml': (0, 3, 43), 'corpus-cloud.yml': (2, 5, 23)}
ACTIVATED = datetime(2026, 12, 31, 11, 16, 32, tzinfo=timezone.utc)
REPORT = Path('operations/library-health.json')


def api(path, *args):
    out = subprocess.check_output(['gh', 'api', 'repos/'+REPO+'/'+path, *args])
    return json.loads(out) if out.strip() else {}


def due(now, spec):
    day, hour, minute = spec
    candidate = (now - timedelta(days=(now.weekday()-day) % 7)).replace(
        hour=hour, minute=minute, second=0, microsecond=0)
    if candidate > now:
        candidate -= timedelta(days=7)
    return candidate if candidate > ACTIVATED else None


def inspect(name, now, repair):
    base = 'actions/workflows/'+name
    state = api(base)['state']
    row = {'state': state}
    if state == 'disabled_inactivity' and repair:
        api(base+'/enable', '-X', 'PUT')
        row['state'] = state = api(base)['state']
        row['reenabled'] = True
    if state != 'active':
        return dict(row, result='disabled')
    expected = due(now, DATES[name])
    if expected is None:
        return dict(row, result='first schedule pending')
    row['expectedUTC'] = expected.isoformat()
    runs = api(base+'/runs?branch=main&per_page=100')['workflow_runs']
    eligible = [r for r in runs if r['event'] in ('schedule','workflow_dispatch','push')
                and datetime.fromisoformat(r['created_at'].replace('Z','+00:00')) >= expected]
    if eligible:
        last = max(eligible, key=lambda r: r['created_at'])
        row.update(run=last['html_url'], event=last['event'],
                   scheduledSeen=any(r['event']=='schedule' for r in eligible),
                   result=last['conclusion'] or last['status'])
        # Replay only infrastructure failures once. Run current main so an
        # older build cannot republish a superseded interface. A dispatch
        # never recursively dispatches itself.
        if (repair and last['event'] == 'schedule'
                and last['conclusion'] in ('timed_out', 'startup_failure')
                and last.get('run_attempt') == 1
                and all(r['status'] == 'completed' for r in runs)):
            api(base+'/dispatches', '-X', 'POST', '-f', 'ref=main')
            row['result'] = 'recovery dispatched'
    elif any(r['status'] != 'completed' for r in runs):
        row['result'] = 'busy'
    elif now - expected < timedelta(hours=6):
        row['result'] = 'waiting'
    elif repair:
        # A dispatch is visible in the same workflow history on the next check.
        api(base+'/dispatches', '-X', 'POST', '-f', 'ref=main')
        row['result'] = 'catch-up dispatched'
    else:
        row['result'] = 'missing'
    return row


def live(now):
    def read(path):
        with urlopen(ROOT+path+'?health='+str(int(now.timestamp())), timeout=30) as response:
            return response.read()
    marker = json.loads(read('corpus/deployed.json'))
    coverage = json.loads(read('corpus/coverage.json'))
    manifest = json.loads(read('corpus/manifest.json'))
    packs = manifest['packs']
    observed = dict(statisticsMonths=[p['month'] for p in packs],
                    games=sum(p['processed']-p['rejected'] for p in packs),
                    replayable=sum(p['library'] for p in packs),
                    puzzles=sum(c[2] for c in manifest['chunks']),
                    evaluations=manifest['evals']['positions'], openings=manifest['openingCount'])
    if observed != coverage or observed['puzzles'] != manifest['puzzles']['total']:
        raise ValueError('Coverage does not match the published manifest')
    hashes = {}
    subprocess.run(['python3','offline/build.py','.'], check=True)
    for name in ('index.html','corpus-client.js','og-image.png','offline.js','sw.js'):
        body = read('' if name == 'index.html' else name)
        if body != Path(name).read_bytes():
            raise ValueError('Pages differs from main: '+name)
        hashes[name] = hashlib.sha256(body).hexdigest()
    return dict(deployed=marker, coverage=coverage, sha256=hashes)


def main():
    now = datetime.now(timezone.utc)
    repair = os.environ.get('GITHUB_EVENT_NAME') == 'schedule'
    rows = {name: inspect(name, now, repair) for name in DATES}
    report = dict(checkedUTC=now.isoformat(), auditRun=os.environ['GITHUB_RUN_ID'],
                  workflows=rows, **live(now))
    data = json.dumps(report, indent=2, sort_keys=True)+'\n'
    print(data)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f:
        f.write('### Library health\n\n```json\n'+data+'```\n')
    if any(row['result'] in ('failure','cancelled','timed_out','action_required',
                             'disabled','missing','startup_failure','stale') for row in rows.values()):
        raise SystemExit('Review workflow results. No failed validation was bypassed.')
    previous = json.loads(REPORT.read_text()) if REPORT.exists() else {}
    if previous.get('checkedUTC','')[:7] != now.strftime('%Y-%m'):
        REPORT.parent.mkdir(exist_ok=True)
        REPORT.write_text(data)


if __name__ == '__main__':
    main()
