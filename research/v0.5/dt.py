import numpy as np
rec=np.memmap('/tmp/w/az/rec.bin',np.uint8).reshape(-1,34)
t=np.frombuffer(rec[:,20:28].tobytes(),'<i8');t=np.sort(t);d=np.diff(t[:2000000]);print('all points, in time order: raw delta median',np.median(d),'zero %.2f'%(d==0).mean());v,c=np.unique(d[d>0]//1000,return_counts=True);i=np.argsort(-c)[:12];print([(int(v[k]),int(c[k])) for k in i],'ulp s',2.0**-35)
x=d[(d>0)&(d<1e7)];print(np.percentile(x,[1,5,25,50,75,95,99]))
