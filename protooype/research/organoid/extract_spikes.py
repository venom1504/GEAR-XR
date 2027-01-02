"""Read one fixed-length window per DANDI 001374 dorsal recording and detect multi-unit spikes.
Original voltage is never altered or stored; output is spike times, electrode index and amplitude."""
import json,re,sys,time,zlib,io,os
from concurrent.futures import ThreadPoolExecutor
from datetime import date,timedelta
import numpy as np,h5py,remfile,requests
from scipy import fft
NCH=8; FS=20000
def parse(path):
    s=re.sub(r'.*obj-(.*)_ecephys.nwb',r'\1',path)
    m=re.match(r'(\d{5})iii(KH2|kh2|E14|C57BL6|C57BL7|C57|c57bl6)iii[dD](\d+)iii0?(\d+)iii0?(\d+)iii2024iiidorsaliiipasca$',s)
    if not m: return None
    chip,line,day,mo,dy=m.groups(); d=date(2024,int(mo),int(dy)); line='C57' if line.lower().startswith('c57') else line.upper()
    return dict(chip=chip,line=line,day=int(day),date=str(d),start=str(d-timedelta(days=int(day))))
def jobs():
    out=[]
    for a in json.load(open('assets_001374.json')):
        p=parse(a['path'])
        if p: out.append(dict(p,asset=a['asset_id'],path=a['path'],id=f"{p['chip']}-{p['line']}-{p['date']}"))
    return sorted(out,key=lambda r:(r['date']>'2024-06-05',r['chip'],r['date']))
S=requests.Session(); S.mount('https://',requests.adapters.HTTPAdapter(pool_maxsize=32,max_retries=4))
def rng(u,a,n):
    for k in range(4):
        r=S.get(u,headers={'Range':f'bytes={a}-{a+n-1}'},timeout=90)
        if r.status_code==206 and len(r.content)==n: return r.content
        time.sleep(1+k)
    raise IOError('range')
def run(j):
    fn=f"spk/{j['id']}.npz"
    if os.path.exists(fn): return 'have'
    t0=time.time()
    meta=S.get(f"https://api.dandiarchive.org/api/assets/{j['asset']}/",timeout=60).json()
    u=[x for x in meta['contentUrl'] if 's3' in x][0]
    f=h5py.File(remfile.File(u),'r'); d=f['acquisition/ElectricalSeries/data']; e=f['general/extracellular_ephys/electrodes']
    x=e['rel_x'][:];y=e['rel_y'][:];nt,nc=d.shape;ct,cc=d.chunks;full=nt//ct
    if full<NCH+1: return f'short {nt/FS}s'
    c0=max(1,full//2-NCH//2); conv=d.attrs['conversion']*1e6
    with ThreadPoolExecutor(12) as ex:
        T=[];I=[];A=[];noise=np.zeros(nc,np.float32);t1=time.time()
        for b in range(0,nc,cc):
            infos=[d.id.get_chunk_info_by_coord(((c0+k)*ct,b)) for k in range(NCH)]
            raw=list(ex.map(lambda i:zlib.decompress(rng(u,i.byte_offset,i.size)),infos))
            v=np.concatenate([np.frombuffer(r,np.uint16).reshape(ct,cc) for r in raw])[:,:min(cc,nc-b)].T.astype(np.float32)
            v-=np.median(v[:,::50],1)[:,None]; w=v.T.copy(order='C'); w.partition([w.shape[1]//2-1,w.shape[1]//2],axis=1); n2=w.shape[1]; v-=((w[:,n2//2-1]+w[:,n2//2])/2 if n2%2==0 else w[:,n2//2])[None]; del w
            F=fft.rfft(v,axis=1,workers=2);q=fft.rfftfreq(v.shape[1],1/FS)
            F*=((q/300)**6/(1+(q/300)**6)/(1+(q/6000)**6)).astype(np.float32); v=fft.irfft(F,n=v.shape[1],axis=1,workers=2)*conv
            sd=np.median(np.abs(v),1)/.6745; noise[b:b+len(sd)]=sd
            th=-5*np.maximum(sd,1e-3)[:,None]; m=(v[:,1:-1]<th)&(v[:,1:-1]<=v[:,:-2])&(v[:,1:-1]<v[:,2:])
            ii,tt=np.nonzero(m); T.append(tt+1);I.append(ii+b);A.append(v[ii,tt+1])
    T=np.concatenate(T);I=np.concatenate(I);A=np.concatenate(A);o=np.argsort(T,kind='stable');T,I,A=T[o],I[o],A[o]; raw_n=len(T)
    # One spike is seen by several neighbouring electrodes: keep the deepest trough within 0.5 ms and 60 um.
    keep=np.ones(len(T),bool);w=int(.0005*FS);j0=0
    for k in range(len(T)):
        while T[k]-T[j0]>w: j0+=1
        if k>j0:
            s=slice(j0,k); near=keep[s]&((x[I[s]]-x[I[k]])**2+(y[I[s]]-y[I[k]])**2<=3600)
            if near.any():
                if A[s][near].min()<=A[k]: keep[k]=False
                else: keep[np.arange(j0,k)[near]]=False
    T,I,A=T[keep],I[keep],A[keep]
    np.savez_compressed(fn,t=T.astype(np.int32),i=I.astype(np.int16),a=A.astype(np.float16),x=x,y=y,noise=noise,start_s=c0*ct/FS,dur_s=NCH*ct/FS,total_s=nt/FS,meta=json.dumps(j))
    return f"{nc}ch raw {raw_n} kept {len(T)} rate/ch {len(T)/nc/(NCH*ct/FS):.2f}Hz noise {np.median(noise):.1f}uV {time.time()-t0:.0f}s"
if __name__=='__main__':
    J=jobs(); k,n=int(sys.argv[1]),int(sys.argv[2])
    if len(sys.argv)>3: J=J[::max(1,len(J)//int(sys.argv[3]))][:int(sys.argv[3])]
    for j in J[k::n]:
        try: print(j['id'],'d%d'%j['day'],run(j),flush=True)
        except Exception as e: print(j['id'],'ERR',repr(e)[:200],flush=True)
