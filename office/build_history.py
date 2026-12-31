"""Build the public baseline from the published Git refs and a GitHub Actions runs response."""
import json
import re
import subprocess
import sys
from pathlib import Path

def git(*args):
    return subprocess.check_output(['git', *args],text=True)

def records():
    seen=set()
    for branch in ('main','gear-office','New.readme'):
        for line in git('log','--reverse','--format=%H%x09%ct%x09%an%x09%s','origin/'+branch).splitlines():
            sha,when,author,title=line.split('\t',3)
            if sha in seen:
                continue
            seen.add(sha)
            files=git('diff-tree','-r','--root','--no-commit-id','--name-only','--no-renames','--first-parent','-m',sha).splitlines()
            files=list(dict.fromkeys(files))
            scopes=set()
            for path in files:
                prefix=path.split('/')[0]
                scopes.add({'dist':'Main','protooype':'Prototype','office':'Office','scripts':'Tools','tests':'Tests','.github':'Automation'}.get(prefix,'Repository'))
            files.sort(key=lambda f:(not f.endswith(('.html','.js','.py','.mjs','.css','.md','.yml')),len(f)))
            yield dict(sha=sha,branch=branch,author=author,date=int(when)*1000,
                       title=re.sub(r'\s*\[skip render\]','',title),scope=' + '.join(sorted(scopes)),
                       files=files[:6],count=len(files))

if __name__=='__main__':
    keys=['id','name','head_sha','run_number','conclusion','status','head_branch','created_at','updated_at']
    runs, pushes = [], []
    for path in sys.argv[1:]:
        data = json.loads(Path(path).read_text())
        if isinstance(data, list):
            for e in data:
                if e['type']=='PushEvent' and e['public'] and e['repo']['name'].lower()=='venom1504/gear-xr':
                    pushes.append(dict(id=e['id'],actor=e['actor']['login'],at=e['created_at'],
                                       ref=e['payload']['ref'],sha=e['payload']['head']))
        else:
            runs.extend({k:r[k] for k in keys} for r in data['workflow_runs'])
    if not runs:
        raise ValueError('Supply GitHub workflow pages as JSON files')
    catalog_sha='61f312fe07e301ea20ebc84b6c2da104ac93dc3d'
    catalog=json.loads(git('show',catalog_sha+':office/catalog.json'))
    Path('project-history.json').write_text(json.dumps(dict(commits=list(records()),runs=runs,pushes=pushes,catalog=catalog,catalog_sha=catalog_sha),indent=2,ensure_ascii=False)+'\n')
