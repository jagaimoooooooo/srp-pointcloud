import numpy as np,json,lazrs,io,sys
from scipy.spatial import cKDTree
def load(d,RL,gpso,srco):
    rec=np.fromfile(d+'/rec.bin',np.uint8).reshape(-1,RL);J=json.load(open(d+'/nodes.json'))['nodes'];o=0;L=[]
    for q in J: L.append((q[1],o,q[5]));o+=q[5]
    return rec,L
def H(v):# 適応的な符号の近似: 長さクラスの経験エントロピー + 仮数ビット
    v=np.asarray(v,np.int64);z=np.where(v<0,-2*v-1,2*v);w=np.zeros(len(z),int);nz=z>0;w[nz]=np.floor(np.log2(z[nz])).astype(int)+1;small=z<32;cls=np.where(small,z,40+w);c=np.bincount(cls);p=c[c>0]/len(z);return float(-(p*np.log2(p)).sum()+np.where(small,0,np.maximum(w-1,0)).mean())
def copc(rec,L,pf,gpso):
    tot=0
    for d,o,n in L:
        r=rec[o:o+n];g=np.frombuffer(r[:,gpso:gpso+8].tobytes(),'<f8');r=r[np.argsort(g,kind='stable')];tot+=len(lazrs.compress_points(lazrs.LazVlr.new_for_compression(pf,0,use_variable_size_chunks=False),r.tobytes(),False))-8
    return tot
for name,d,RL,g0,s0,pf,U in(('autzen classified (demo)','../dump',36,22,20,7,1),('autzen original','/tmp/w/az',34,20,18,3,.003048),('ellipsoid','/tmp/w/el',36,22,20,7,1)):
    rec,L=load(d,RL,g0,s0);N=len(rec);print(name,N,'COPC-like (same tree, sorted by time): %.3f B/pt'%(copc(rec,L,pf,g0)/N))
    rng=np.random.default_rng(1);S=[q for q in L if q[2]>3000];S=[S[i] for i in rng.choice(len(S),min(12,len(S)),False)];a=[];b=[];c=[];tm=0
    for dd,o,n in S:
        r=rec[o:o+n];t=np.frombuffer(r[:,g0:g0+8].tobytes(),'<f8');src=np.frombuffer(r[:,s0:s0+2].tobytes(),'<u2');p=r[:,:12].copy().view('<i4').astype(float)
        us=np.round(t*1e6);ex=np.abs(us/1e6-t).max();tm=max(tm,ex)
        for s in np.unique(src):
            m=np.flatnonzero(src==s);k=len(m)
            if k<20: continue
            tt=us[m].astype(np.int64);so=np.argsort(tt,kind='stable');rank=np.empty(k,int);rank[so]=np.arange(k);a+=list(np.diff(tt[so]))
            dst,nb=cKDTree(p[m]).query(p[m],min(12,k));best=np.zeros(k);bt=np.zeros(k)
            # 復号済み（Morton順で前）の最も近い点から順位と時刻を予測
            jj=np.where(nb<np.arange(k)[:,None],nb,-1);first=np.argmax(jj>=0,1);pj=jj[np.arange(k),first];pj=np.where(pj<0,np.maximum(np.arange(k)-1,0),pj);b+=list(rank-rank[pj]);c+=list(tt-tt[pj])
    print('  time in whole microseconds: max error %.2g s'%tm,'| sorted time deltas %.2f bits'%H(a),'| rank residual %.2f bits'%H(b),'-> %.2f B/pt'%((H(a)+H(b))/8),'| direct dt from nearest %.2f B/pt'%(H(c)/8))
