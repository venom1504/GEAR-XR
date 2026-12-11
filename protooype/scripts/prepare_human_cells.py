"""Extract all released MTG annotations and source t-SNE coordinates using HTTP ranges.

Requires numpy and h5py. Does not read the 1.9 GB RNA matrix. No synthetic anatomical
coordinates, mirrored cells, subsampling, or cell-type expression values are produced.
"""
from pathlib import Path
import io, json, hashlib, urllib.request, collections, datetime
import h5py

ROOT=Path(__file__).resolve().parents[1]
URL='https://allen-cell-type-taxonomies.s3.us-west-2.amazonaws.com/Human_MTG_SMART_seq_08082025.h5ad'
PAGE='https://brain-map.org/our-research/cell-type-taxonomies/human-mtg-smart-seq-taxonomy'
class Remote(io.RawIOBase):
    def __init__(self,url):
        self.url=url; self.pos=0; self.cache={}; self.blocks={}
        with urllib.request.urlopen(urllib.request.Request(url,method='HEAD'),timeout=60) as r:
            self.size=int(r.headers['Content-Length']); self.etag=r.headers['ETag']; self.modified=r.headers['Last-Modified']
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self,n,w=0):
        self.pos=n if w==0 else self.pos+n if w==1 else self.size+n
        return self.pos
    def read(self,n=-1):
        if n<0: n=self.size-self.pos
        out=bytearray()
        while n and self.pos<self.size:
            block=self.pos//262144; offset=self.pos%262144
            if block not in self.cache:
                start=block*262144; end=min(start+262143,self.size-1)
                req=urllib.request.Request(self.url,headers={'Range':f'bytes={start}-{end}','If-Match':self.etag})
                with urllib.request.urlopen(req,timeout=60) as r:
                    assert r.status==206
                    data=r.read(); assert len(data)==end-start+1
                self.cache[block]=data
                self.blocks[str(block)]={'offset':start,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
            chunk=self.cache[block][offset:offset+n]
            out+=chunk; self.pos+=len(chunk); n-=len(chunk)
        return bytes(out)
    def readinto(self,b):
        d=self.read(len(b)); b[:len(d)]=d; return len(d)
def text(x): return x.decode() if isinstance(x,bytes) else str(x)
def column(group,name):
    x=group[name]
    if isinstance(x,h5py.Group):
        cats=[text(v) for v in x['categories'][()]]
        return [cats[int(i)] if i>=0 else None for i in x['codes'][()]]
    return [text(v) for v in x[()]]
r=Remote(URL)
with h5py.File(r,'r') as h:
    obs=h['obs']; ids=column(obs,'_index'); clusters=column(obs,'cluster_id')
    assert len(ids)==len(set(ids))
    names=[text(v) for v in obs['cluster_id/categories'][()]]
    donors=[text(v) for v in obs['donor_id/categories'][()]]
    donor=column(obs,'donor_id'); ages=column(obs,'age_days'); sides=column(obs,'brain_hemisphere')
    classes=column(obs,'class'); subclasses=column(obs,'subclass'); diseases=column(obs,'disease')
    emb=h['obsm/X_default_standard']; assert list(emb.attrs['column-order'])==['tsne_1','tsne_2']
    # Explicit ID join; the embedding's source order is not assumed to match obs.
    coords={text(i):(float(x),float(y)) for i,x,y in zip(emb['_index'][()],emb['tsne_1'][()],emb['tsne_2'][()])}
    assert set(coords)==set(ids)
    counts=collections.Counter(clusters); types=[]
    for name in names:
        indices=[i for i,c in enumerate(clusters) if c==name]
        c={classes[i] for i in indices}; sub={subclasses[i] for i in indices}
        assert len(c)==len(sub)==1
        types.append({'name':name,'class':c.pop(),'subclass':sub.pop(),'count':counts[name]})
    cells=[[ident,round(coords[ident][0],6),round(coords[ident][1],6),names.index(clusters[i]),donors.index(donor[i]),int(ages[i]) if ages[i] and ages[i].isdigit() else None,sides[i]] for i,ident in enumerate(ids)]
    assert all(__import__('math').isfinite(v) for row in cells for v in row[1:3])
    result={'schema':1,'dataset':'Allen Human MTG SMART-seq taxonomy (AIT15.3)','source_url':PAGE,'download_url':URL,'citation':'Hodge et al. (2019), Nature, doi:10.1038/s41586-019-1506-7','source_title':text(h['uns/title'][()]),'source_etag':r.etag,'source_last_modified':r.modified,'record_count':len(cells),'published_original_nuclei':15928,'count_note':'All 15,603 obs records in the linked 2025 AIT package are included, without additional filtering. The original study describes 15,928 nuclei; these are different release counts. No reason for the difference is inferred.','embedding':'Source t-SNE (transcriptomic similarity, not anatomical coordinates)','region':'Middle temporal gyrus','disease_labels':sorted(set(diseases)),'cell_columns':['id','tsne_1','tsne_2','type_index','donor_index','age_days','hemisphere'],'types':types,'donors':[{'id':d,'age_days':sorted({int(ages[i]) for i in range(len(ids)) if donor[i]==d and ages[i] and ages[i].isdigit()}),'count':donor.count(d)} for d in donors],'cells':cells,'terms_url':'https://alleninstitute.org/legal/terms-of-use'}
out=ROOT/'dist/assets/human-cells'; out.mkdir(parents=True,exist_ok=True)
blob=(json.dumps(result,separators=(',',':'),allow_nan=False)+'\n').encode(); (out/'cells.json').write_bytes(blob)
raw=ROOT/'research/human-cells';raw.mkdir(parents=True,exist_ok=True)
manifest={'source_url':URL,'documentation_url':PAGE,'etag':r.etag,'source_bytes':r.size,'source_last_modified':r.modified,'extracted_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'included_records':len(cells),'filter':'none; every obs record with its exact ID-joined source t-SNE point','included_fields':result['cell_columns'],'source_paths':['obs','obsm/X_default_standard','uns/title'],'source_bytes_read':sum(x['bytes'] for x in r.blocks.values()),'range_blocks':r.blocks,'output_sha256':hashlib.sha256(blob).hexdigest()}
(raw/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(len(cells),'nuclei,',len(types),'types,',len(donors),'donors; downloaded',manifest['source_bytes_read'],'source bytes',flush=True)
