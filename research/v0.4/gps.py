import numpy as np,json,zlib
J=json.load(open('dump/nodes.json'));r=np.fromfile('dump/rec.bin',np.uint8).reshape(-1,36);o=0;N=len(r);S={}
def Z(b): return len(zlib.compress(b,9,-15) if False else zlib.compress(b,9))
def add(k,v): S[k]=S.get(k,0)+v
for nd in J['nodes']:
    n=nd[5]
    if not n: continue
    a=r[o:o+n];o+=n;g=a[:,22:30].copy().view('<i8')[:,0];src=a[:,20].astype(int)|a[:,21].astype(int)<<8
    x=a[:,22:30].copy();x[1:]^=a[:-1,22:30];add('gps now (xor prev)',Z(x.T.tobytes()))
    # per strip: sort by time inside the node, store sorted deltas + rank (permutation) bits
    order=np.lexsort((g,src));gs=g[order];ss=src[order];d=np.diff(gs,prepend=gs[0]);d[ss!=np.roll(ss,1)]=0;d8=d.view(np.uint8).reshape(-1,8);add('gps sorted deltas',Z(d8.T.tobytes()))
    cnt=np.bincount(ss-ss.min());cnt=cnt[cnt>0];add('  + rank bits',sum(int(np.ceil(c*np.log2(max(c,2))/8)) for c in cnt))
    # delta to previous point of the same strip in Morton order
    st=np.argsort(src,kind='stable');gg=g[st];dd=np.diff(gg,prepend=gg[0]);z=((dd<<1)^(dd>>63)).view(np.uint8).reshape(-1,8);add('gps delta same strip',Z(z.T.tobytes()))
    rest=np.concatenate([a[:,14:16],a[:,17:20],a[:,21:22]],1);y=rest.copy();y[1:]^=rest[:-1];add('other cold now',Z(y.T.tobytes()))
    rs=rest[st];y=rs.copy();y[1:]^=rs[:-1];add('other cold, strip-grouped',Z(y.T.tobytes()))
for k,v in S.items(): print(k.ljust(30),round(v/N,3),'B/pt')
