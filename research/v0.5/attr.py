# 属性: 空間の近い点から予測 / 時刻順 の比較
import numpy as np,json,zlib
from scipy.spatial import cKDTree
def ent(res,ctx):
    z=np.where(res<0,-2*res-1,2*res);k=np.where(z<12,z,0);w=np.zeros(len(z),int);nz=z>=12;w[nz]=np.floor(np.log2(z[nz])).astype(int);k[nz]=12+(w[nz]-3)*4+((z[nz]>>np.maximum(w[nz]-2,0))&3);raw=np.where(nz,np.maximum(w-2,0),0).sum();b=float(raw)
    for c in np.unique(ctx):
        q=np.bincount(k[ctx==c]);q=q[q>0];b-=(q*np.log2(q/q.sum())).sum()
    return b
def df(b): c=zlib.compressobj(9,8,-15,9);return len(c.compress(b)+c.flush())
sets=(('demo','../../dump',36,dict(t=22,src=20,it=12,cls=16,ret=14,flg=15,usr=17,ang=18,a2=1)),('original','/tmp/w/az',34,dict(t=20,src=18,it=12,cls=15,ret=14,flg=None,usr=17,ang=16,a2=0)),('ellipsoid','/tmp/w/el',36,dict(t=22,src=20,it=12,cls=16,ret=14,flg=15,usr=17,ang=18,a2=1)))
for name,d,RL,F in sets:
    rec=np.memmap(d+'/rec.bin',np.uint8).reshape(-1,RL);J=json.load(open(d+'/nodes.json'))['nodes'];o=0;S=[]
    for q in J:S.append((o,q[5]));o+=q[5]
    rng=np.random.default_rng(4);S=[s for s in S if s[1]>3000];S=[S[i] for i in rng.choice(len(S),min(16,len(S)),False)];N=sum(s[1] for s in S);R=[[],[],[],[]];C=[[],[],[],[]];tb={}
    for o,n in S:
        r=np.asarray(rec[o:o+n]);p=r[:,:12].copy().view('<i4').astype(float);I=r[:,F['it']:F['it']+2].copy().view('<u2')[:,0].astype(np.int64);g=np.gcd.reduce(I) if I.any() else 1;I=I//max(1,g);cl=r[:,F['cls']].astype(np.int64);T=r[:,F['t']:F['t']+8].copy().view('<i8')[:,0];ret=r[:,F['ret']].astype(int)
        # 段の代わりに乱数順で「既に分かっている点」を作る: 半分既知
        per=rng.permutation(n);kn=per[:n//2];un=per[n//2:];dst,nb=cKDTree(p[kn]).query(p[un],3);w=1/(dst**2+1);v=I[kn][nb];pr=np.floor((v*w).sum(1)/w.sum(1)+.5).astype(np.int64);sp=v.max(1)-v.min(1);R[0].append(I[un]-pr);C[0].append(np.minimum(np.floor(np.log2(sp+1)).astype(int),9))
        md=np.sort(cl[kn][nb],1)[:,1];same=(cl[kn][nb]==md[:,None]).sum(1);R[1].append(cl[un]-md);C[1].append(same)
        so=np.lexsort((np.arange(n),ret,T));I2=I[so];last={};pv=np.empty(n,np.int64);rr=ret[so]&7
        for j in range(n): pv[j]=last.get(rr[j],I2[j-1] if j else 0);last[rr[j]]=I2[j]
        R[2].append(I2-pv);a=np.abs(np.diff(pv,prepend=0));C[2].append(np.minimum(np.floor(np.log2(a+1)).astype(int),9))
        R[3].append(np.diff(cl[so],prepend=0));C[3].append(np.zeros(n,int))
        for k,q,wd in(('src',F['src'],2),('cls',F['cls'],1),('ret',F['ret'],1),('flg',F['flg'],1),('usr',F['usr'],1),('ang',F['ang'],1+F['a2'])):
            if q is None:continue
            c=r[so][:,q:q+wd].copy().view({1:np.uint8,2:'<u2'}[wd])[:,0];dl=np.diff(c.astype(np.int64),prepend=0);z=np.where(dl<0,-2*dl-1,2*dl);plain=min(df(b''.join(c.view(np.uint8).reshape(n,wd)[:,i].tobytes() for i in range(wd))),df(b''.join(((z>>8*i)&255).astype(np.uint8).tobytes() for i in range(wd))));tb[k]=tb.get(k,0)+plain
    cat=lambda x:np.concatenate(x);m=len(cat(R[0]))
    print(name,'intensity: near points %.3f, time order %.3f B | class: near %.3f, time %.3f B |'%(ent(cat(R[0]),cat(C[0]))/8/m,ent(cat(R[2]),cat(C[2]))/8/N,ent(cat(R[1]),cat(C[1]))/8/m,ent(cat(R[3]),cat(C[3]))/8/N),'time order, deflate:',{k:round(v/N,3) for k,v in tb.items()})
