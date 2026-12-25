import numpy as np,json,zlib,lzma,time
try: import brotli
except ImportError: brotli=None
from scipy.spatial import cKDTree
P=np.fromfile('/tmp/w/pts.bin','f4').reshape(-1,7) # x,y,z(m,10bit) rgb step
J=json.load(open('../dump/nodes.json'));rec=np.fromfile('../dump/rec.bin',np.uint8).reshape(-1,36);print(type(J),list(J)[:8] if isinstance(J,dict) else J[0]);N=len(rec)
xyz=rec[:,:12].copy().view('<i4').reshape(-1,3).astype(np.int64)
# --- 平均色との差（遠景のちらつき）
print('--- colour')
xy=P[:,:3];rgb=P[:,3:6];full=cKDTree(xy)
for k in(1,3,5,7):
    m=P[:,6]<=k;idx=np.flatnonzero(m);rng=np.random.default_rng(0);idx=rng.choice(idx,min(4000,len(idx)),False);sp=.84*2**.5*2048*.003048*2**(-k/2)
    e=[];nb=full.query_ball_point(xy[idx],sp*.55)
    for i,q in zip(idx,nb): e.append(np.abs(rgb[q].mean(0)-rgb[i]).mean())
    print('step',k,'spacing %.2fm'%sp,'mean |point colour - local mean| = %.1f/255'%np.mean(e),'over 20: %.0f%%'%(100*np.mean(np.array(e)>20)))
