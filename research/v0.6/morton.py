# puts the points of every node of the dump in Morton order, the best order for meshopt and for LAZ chunks with equal GPS times
import numpy as np,json
J=json.load(open('dump/nodes.json'));rec=np.fromfile('dump/rec.bin',np.uint8).reshape(-1,36);o=0
def part(v):
    v=v.astype(np.uint64)
    for s,m in((16,0x30000ff),(8,0x300f00f),(4,0x30c30c3),(2,0x9249249)):v=(v|v<<np.uint64(s))&np.uint64(m)
    return v
for l,d,x,y,z,n,m in J['nodes']:
    if not n: continue
    r=rec[o:o+n];p=r[:,:12].copy().view('<i4').reshape(n,3);S=2**(J['R']-d);lb=max(0,J['R']-d-10);q=(p-np.array(J['root'])-np.array([x,y,z])*S)>>lb;assert q.min()>=0 and q.max()<1024
    rec[o:o+n]=r[np.argsort(part(q[:,0])|part(q[:,1])<<np.uint64(1)|part(q[:,2])<<np.uint64(2),kind='stable')];o+=n
assert o==len(rec);rec.tofile('dump/rec.bin')
