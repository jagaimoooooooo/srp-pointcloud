import numpy as np
dt=np.dtype([('x','<i4'),('y','<i4'),('z','<i4'),('i','<u2'),('ret','u1'),('flg','u1'),('cls','u1'),('ud','u1'),('ang','<i2'),('src','<u2'),('gps','<f8'),('r','<u2'),('g','<u2'),('b','<u2')])
a=np.fromfile('nodes.raw',dtype=dt);x,y,z=[(a[k].astype(np.int64)-a[k].min()) for k in 'xyz'];si=(a['src']-7326).astype(int)
c3=((x>>9)<<26|(y>>9)<<13|(z>>9));u,inv=np.unique(c3,return_inverse=True);S=9
cnt=np.zeros((len(u),S),np.int32);ang=np.zeros((len(u),S));np.add.at(cnt,(inv,si),1);np.add.at(ang,(inv,si),np.abs(a['ang']))
ok=(cnt>0)&(cnt*2>=cnt.max(1,keepdims=True));m=np.where(ok,ang/np.maximum(cnt,1),1e9);best=m.argmin(1);prim=best[inv]==si
print('overlap pts',(~prim).sum(),(~prim).mean())
def stat(sel):
    c2=((x[sel]>>9)<<13|(y[sel]>>9));uu,iv,n=np.unique(c2,return_inverse=True,return_counts=True);zz=z[sel]*.01*.3048;mean=np.bincount(iv,zz)/n;var=np.bincount(iv,zz*zz)/n-mean**2;return uu,n,np.sqrt(np.maximum(var,0))
for nm,sel in(('all',np.ones(len(a),bool)),('primary',prim)):
    uu,n,sd=stat(sel);g=(n>=4);flat=g&(sd<.3);A=(5.12*.3048)**2
    print(nm,'cells',len(uu),'density mean %.2f sd %.2f cv %.2f /m2'%(n.mean()/A,n.std()/A,n.std()/n.mean()),'flat cells median sd cm %.2f'%(100*np.median(sd[flat])))
c2=((x>>9)<<13|(y>>9));print('cells lost',len(np.unique(c2))-len(np.unique(c2[prim])))
cc=((x>>8)<<27|(y>>8)<<14|(z>>8))
