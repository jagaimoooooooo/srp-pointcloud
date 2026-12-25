# 精密座標: 近くの点から面を当てて高さの下位ビットを予測したときの節約量（可逆）
import numpy as np;from scipy.spatial import cKDTree;import json
for name,d,RL,R in(('classified','../dump',36,18),('original','/tmp/w/az',34,19)):
    rec=np.fromfile(d+'/rec.bin',np.uint8).reshape(-1,RL);J=json.load(open(d+'/nodes.json'));o=0;rng=np.random.default_rng(3);P=rec[:,:12].copy().view('<i4').reshape(-1,3).astype(np.int64);root=np.array(J['root'][:3] if isinstance(J['root'],list) else J['root']);G=[0,0];zz=[]
    NN=J['nodes'];st=[];
    for q in NN: st.append(o);o+=q[5]
    S=[i for i,q in enumerate(NN) if q[5]>4000];S=[S[i] for i in rng.choice(len(S),14,False)];tot=0;raw=0;hz=0
    for i in S:
        dd=NN[i][1];n=NN[i][5];lb=max(0,J['R']-dd-10);p=P[st[i]:st[i]+n]
        if not lb:continue
        per=rng.permutation(n);known=np.zeros(n,bool);known[per[:n//2]]=True;K=p[known];Q=p[~known];_,nb=cKDTree(K[:,:2]).query(Q[:,:2],6);A=np.concatenate([K[nb][:,:,:2]-Q[:,None,:2],np.ones((len(Q),6,1))],2).astype(float);zk=K[nb][:,:,2].astype(float);base=np.median(zk,1);AtA=np.einsum('nki,nkj->nij',A,A)+np.eye(3)*[1,1,1e-3];sol=np.linalg.solve(AtA,np.einsum('nki,nk->ni',A,zk-base[:,None])[...,None])[...,0];zh=base+sol[:,2];rms=np.sqrt(((np.einsum('nki,ni->nk',A,sol)-(zk-base[:,None]))**2).mean(1))
        sc=np.maximum(rms,1)*1.3;lo=(Q[:,2]-root[2])%(1<<lb);hi=Q[:,2]-lo;c=np.arange(1<<lb);f=lambda z:np.exp(-np.abs(z-zh[:,None])/sc[:,None])+1e-3;den=f(hi[:,None]+c).sum(1);num=f(Q[:,2][:,None])[:,0];tot+=-np.log2(num/den).sum();raw+=lb*len(Q)
    print(name,'z low bits raw %.2f -> modelled %.2f bits/pt: saves %.2f B/pt'%(raw/raw*1 if 0 else raw/max(1,sum(len(range(0,(NN[i][5]+1)//2)) for i in S)),tot/max(1,sum(NN[i][5]//2 for i in S)),(raw-tot)/8/max(1,sum(NN[i][5]//2 for i in S))))
