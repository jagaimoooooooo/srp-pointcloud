import numpy as np,json,struct,subprocess
r=np.memmap('../nodes.raw',np.uint8).reshape(-1,36);J=json.load(open('../nodes.json'));head=open('/home/claude/dl/t_autzen-classified.copc.laz','rb').read(375);sc=struct.unpack_from('<3d',head,131);of=struct.unpack_from('<3d',head,155)
xy=np.frombuffer(np.ascontiguousarray(r[:,:8]).tobytes(),'<i4').reshape(-1,2);x=xy[:,0]*sc[0]+of[0];y=xy[:,1]*sc[1]+of[1];print(x.min(),x.max(),y.min(),y.max(),len(r))
def w(p,rec):
    H=bytearray(head);H[104]=7;struct.pack_into('<IIBH',H,96,375,0,7,36);struct.pack_into('<QI',H,235,0,0);struct.pack_into('<Q',H,247,len(rec));open(p,'wb').write(bytes(H)+rec.tobytes());print(p,len(rec))
k=np.random.default_rng(1).random(len(r))<1/8;w('/tmp/w/old.las',r[k]);w('/tmp/w/new.las',r[(x>636340)&(x<638170)&(y>850760)&(y<852600)])
