import sys;sys.argv=['x'];src=open('exp/gps.py').read().split("for name,d,RL")[0];exec(src)
for name,d,RL,g0,s0 in(('classified','../dump',36,22,20),('original','/tmp/w/az',34,20,18),('ellipsoid','/tmp/w/el',36,22,20)):
    rec,L=load(d,RL,g0,s0);t=np.frombuffer(rec[:400000,g0:g0+8].tobytes(),'<f8');print(name,[repr(float(v)) for v in t[:3]],'distinct %.0f%%'%(100*len(np.unique(t))/len(t)),{k:'%.3f'%(np.round(t,k)==t).mean() for k in(4,5,6,7,8,9,10)})
    bits=t.view('<i8');z=np.bitwise_or.reduce(bits);tz=0
    while not z>>tz&1:tz+=1
    print('  trailing zero bits',tz)
    rng=np.random.default_rng(1);S=[q for q in L if q[2]>3000];S=[S[i] for i in rng.choice(len(S),min(12,len(S)),False)];a=[];b=[];c=[]
    for dd,o,n in S:
        r=rec[o:o+n];T=np.frombuffer(r[:,g0:g0+8].tobytes(),'<i8')>>tz;s_=np.frombuffer(r[:,s0:s0+2].tobytes(),'<u2');p=r[:,:12].copy().view('<i4').astype(float)
        for s in np.unique(s_):
            m=np.flatnonzero(s_==s);k=len(m)
            if k<20:continue
            so=np.argsort(T[m],kind='stable');rank=np.empty(k,int);rank[so]=np.arange(k);a+=list(np.diff(T[m][so]));_,nb=cKDTree(p[m]).query(p[m],min(12,k));jj=np.where(nb<np.arange(k)[:,None],nb,-1);f=np.argmax(jj>=0,1);pj=jj[np.arange(k),f];pj=np.where(pj<0,np.maximum(np.arange(k)-1,0),pj);b+=list(rank-rank[pj]);c+=list(T[m]-T[m][pj])
    print('  lossless: sorted deltas %.2f bits + rank %.2f bits = %.2f B/pt; direct %.2f B/pt'%(H(a),H(b),(H(a)+H(b))/8,H(c)/8))
