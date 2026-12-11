"""Compile verified human autism-study sections; cache one section per experiment.

Remaining section images load directly from Allen on demand. Source ages and donor
conditions are preserved; images are not registered to the BigBrain surface.
"""
from pathlib import Path
import json, hashlib, concurrent.futures, urllib.request, time
ROOT=Path(__file__).resolve().parents[1]; RAW=ROOT/'research/human-ish'; OUT=ROOT/'dist/assets/human-ish';OUT.mkdir(parents=True,exist_ok=True)
r=json.loads((RAW/'autism-series.json').read_text());assert r['success'] and len(r['msg'])==35
experiments=[];tasks=[]
for e in sorted(r['msg'],key=lambda x:x['id']):
    assert any(p['id']==26 for p in e['products'])
    gene=e['genes'][0]['acronym'];assert gene in ['NRXN1','CNTNAP2']
    s=e['specimen'];d=s['donor'];images=sorted((im for im in e['section_images'] if not im['failed']),key=lambda i:(i['section_number'],i['id']));assert images
    default=images[len(images)//2]['id']
    row={'id':e['id'],'gene':gene,'tissue':s['structure']['name'],'specimen':s['name'],'donor':d['name'],'age':d['age']['name'],'age_years':float(d['age']['name'].split()[0]),'condition':d['condition_description'].split(' - ')[-1],'source_url':f"https://human.brain-map.org/ish/experiment/show/{e['id']}",'default_image_id':default,'images':[]}
    for im in images:
        p={'id':im['id'],'section_number':im['section_number'],'stain_url':f"https://api.brain-map.org/api/v2/image_download/{im['id']}?downsample=5&quality=90",'mask_url':f"https://api.brain-map.org/api/v2/image_download/{im['id']}?downsample=5&quality=90&view=expression"}
        if im['id']==default:
            for kind in ['stain','mask']:
                name=f"{im['id']}-{kind}.jpg";p['local_'+kind]=name;tasks.append((p[kind+'_url'],name))
        row['images'].append(p)
    experiments.append(row)
def download(t):
    u,n=t;p=OUT/n
    if not p.exists():
        for attempt in range(3):
            try:
                b=urllib.request.urlopen(u,timeout=90).read();assert b[:2]==b'\xff\xd8';p.write_bytes(b);break
            except Exception:
                if attempt==2:raise
                time.sleep(1)
    b=p.read_bytes();assert b[:2]==b'\xff\xd8'
    return {'url':u,'file':n,'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()}
with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool: files=list(pool.map(download,tasks))
data={'schema':1,'dataset':'Allen Human Brain ISH Autism Study','product_id':26,'source_url':'https://brain-map.org/support/documentation/human-brain-atlas-in-situ-hybridization-ish-data','genes':['NRXN1','CNTNAP2'],'selection':'All 35 NRXN1/CNTNAP2 experiments in the saved Product 26 catalog. All non-failed source section images retained. No tissue images were aligned to the BigBrain surface.','image_view':'Original colorimetric ISH stain, or Allen expression-detection mask; not calibrated cross-donor RNA concentrations.','terms_url':'https://alleninstitute.org/legal/terms-of-use','experiments':experiments}
(OUT/'experiments.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
(RAW/'manifest.json').write_text(json.dumps({'query_url':(RAW/'autism-series-url.txt').read_text().strip(),'source_sha256':hashlib.sha256((RAW/'autism-series.json').read_bytes()).hexdigest(),'experiment_count':len(experiments),'section_count':sum(len(x['images']) for x in experiments),'cached_files':files},indent=2)+'\n')
print(len(experiments),'experiments,',sum(len(x['images']) for x in experiments),'sections,',len(files),'cached images',flush=True)
