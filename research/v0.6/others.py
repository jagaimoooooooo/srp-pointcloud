# same octree, same points -> COPC (lazrs, PDRF 7) and 3D Tiles 1.1 (glb: float32 / meshopt written later by JS)
import numpy as np,json,struct,lazrs,io
J=json.load(open('dump/nodes.json'));rec=np.fromfile('dump/rec.bin',dtype=np.uint8).reshape(-1,36)
src=open('/home/claude/dl/t_autzen-classified.copc.laz','rb').read(1736)
N=len(rec);nodes=[];o=0
for l,d,x,y,z,n,m in J['nodes']: nodes.append((d,x,y,z,n,o));o+=n
assert o==N
vlr=lazrs.LazVlr.new_for_compression(7,0,use_variable_size_chunks=True)
f=open('demo.copc.laz','wb+');f.write(src);f.seek(1736)
c=lazrs.LasZipCompressor(f,vlr);inv=[]
for d,x,y,z,n,o in nodes:
    if n:
        r=rec[o:o+n];g=np.frombuffer(r[:,22:30].tobytes(),'<f8');r=r[np.argsort(g,kind='stable')]
        c.compress_many(r.tobytes());c.finish_current_chunk()
c.done();f.flush()
f.seek(1736);tab=lazrs.read_chunk_table(f,vlr);print('chunks',len(tab))
off=1736+8;ent=[];i=0
for d,x,y,z,n,o in nodes:
    if n: ent.append((d,x,y,z,off,tab[i][1],tab[i][0]));assert tab[i][0]==n;off+=tab[i][1];i+=1
    else: ent.append((d,x,y,z,0,0,0))
f.seek(0,2);end=f.tell();h=b''.join(struct.pack('<iiiiQii',*e) for e in ent)
f.write(struct.pack('<H16sHQ32s',0,b'copc',1000,len(h),b'EPT Hierarchy')+h)
s,of=J['scale'],J['offset'];mn=[J['root'][a]*s[a]+of[a] for a in range(3)];mx=[J['max'][a]*s[a]+of[a] for a in range(3)];half=2**J['R']*s[0]/2
H=bytearray(src);struct.pack_into('<QI',H,235,end,1);struct.pack_into('<Q',H,247,N);struct.pack_into('<15Q',H,255,N,*[0]*14)
struct.pack_into('<6d',H,179,mx[0],mn[0],mx[1],mn[1],mx[2],mn[2])
k=375+54;struct.pack_into('<5d2Q2d',H,k,mn[0]+half,mn[1]+half,mn[2]+half,half,2*half/128,end+60,len(h),0,0)
H[589+54:589+54+46]=bytes(vlr.record_data())
f.seek(0);f.write(H);f.close()
print('COPC B/pt',(off-1744)/N,'N',N,'nodes',len(nodes))
