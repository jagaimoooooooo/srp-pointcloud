import numpy as np,struct,subprocess,sys
LEN=[20,28,26,34,57,63,30,36,38,59,67];rng=np.random.default_rng(5);N=70000
def make(path,pf,extra,seed,n=N,shift=0):
    r=np.random.default_rng(seed);RL=LEN[pf]+extra;x=r.random(n);y=r.random(n);z=20*np.sin(x*9)*np.cos(y*7)+r.normal(0,.05,n);k=r.random(n)<.35;x[k]=.3+.05*r.random(k.sum());y[k]=.6+.05*r.random(k.sum()) # dense corner
    rec=r.integers(0,256,(n,RL),dtype=np.uint8);xyz=np.stack([x*400000+shift,y*400000,z*1000],1).astype('<i4');rec[:,:12]=xyz.view(np.uint8).reshape(n,12);rec[:n//4]=rec[n//4:n//4*2] # exact duplicates
    if n>4000: rec[2000:4000,:12]=rec[2000,:12] # many points in one place
    s=20 if pf>5 else 18; rec[:,s:s+2]=r.integers(1,4,n).astype('<u2').view(np.uint8).reshape(n,2)
    mi=4 if pf>5 else 3 if pf in(4,5) else 2;hs={4:375,3:235,2:227}[mi];H=bytearray(hs);H[0:4]=b'LASF';H[24]=1;H[25]=mi;struct.pack_into('<H',H,94,hs);struct.pack_into('<IIBH',H,96,hs,0,pf,RL)
    struct.pack_into('<I',H,107,0 if pf>5 else n);struct.pack_into('<6d',H,131,.001,.001,.001,0,0,0)
    if pf>5: struct.pack_into('<Q',H,247,n)
    ev=b'';
    if pf in(4,5,9,10):
        w=r.integers(0,256,5000,dtype=np.uint8).tobytes();one=lambda u,i,d:struct.pack('<H16sHQ32s',0,u,i,len(d),b'')+d;ev=(one(b'test',7,b'abc'*50) if mi==4 else b'')+one(b'LASF_Spec',65535,w);st=hs+rec.size;struct.pack_into('<Q',H,227,st+(210 if mi==4 else 0))
        if mi==4:struct.pack_into('<QI',H,235,st,2)
    open(path,'wb').write(bytes(H)+rec.tobytes()+ev);return rec
def body(path):
    b=open(path,'rb').read();off,=struct.unpack_from('<I',b,96);RL,=struct.unpack_from('<H',b,105);n=struct.unpack_from('<Q',b,247)[0] if b[25]==4 else struct.unpack_from('<I',b,107)[0];return np.frombuffer(b,np.uint8,n*RL,off).reshape(n,RL)
srt=lambda a:np.sort(a.copy().view('V%d'%a.shape[1]).ravel())
run=lambda *a:subprocess.run(['node',*a],capture_output=True,text=True)
def same(a,b):return a.shape==b.shape and sorted(map(bytes,a))==sorted(map(bytes,b))
for pf in range(11 if len(sys.argv)<2 else 0):
    ex=[0,5,0,3,0,2,4,0,0,1,0][pf];rec=make('/tmp/w/a.las',pf,ex,pf);c=run('convert.mjs','/tmp/w/a.las','/tmp/w/a.srp','--page=%d'%(9 if pf%2 else 4096));v=run('verify.mjs','/tmp/w/a.srp');q=run('restore.mjs','/tmp/w/a.srp','/tmp/w/b.las');print(pf,ex,v.stdout.strip() or (c.stderr[-300:],v.stderr[-300:]),'restore',same(rec,body('/tmp/w/b.las')),'header+rest',open('/tmp/w/a.las','rb').read()[:227]==open('/tmp/w/b.las','rb').read()[:227],(lambda a,b:a[:len(a)-rec.size-len(a)+rec.size+0]==b[:0] and a[227:]and a[227:375 if pf>5 else 235 if pf in(4,5) else 227]==b[227:375 if pf>5 else 235 if pf in(4,5) else 227] and a[(375 if pf>5 else 235 if pf in(4,5) else 227)+rec.size:]==b[(375 if pf>5 else 235 if pf in(4,5) else 227)+rec.size:])(open('/tmp/w/a.las','rb').read(),open('/tmp/w/b.las','rb').read()),q.stderr[-200:])
A=make('/tmp/w/e1.las',7,0,1);B=make('/tmp/w/e2.las',7,0,2,50000,3000);C=make('/tmp/w/e3.las',7,0,3,900,9000)
run('convert.mjs','2019=/tmp/w/e1.las','2024=/tmp/w/e2.las,/tmp/w/e3.las','/tmp/w/l.srp','--page=12');print('layers',run('verify.mjs','/tmp/w/l.srp').stdout.strip())
for i,R in enumerate((A,B,C)):run('restore.mjs','/tmp/w/l.srp','/tmp/w/b.las',str(i));print(' source',i,same(R,body('/tmp/w/b.las')))
b=bytearray(open('/tmp/w/l.srp','rb').read());o,=struct.unpack_from('<Q',b,120);b[o+777]^=4;open('/tmp/w/x.srp','wb').write(b);print('1 byte flipped:',run('verify.mjs','/tmp/w/x.srp').stdout.strip())
make('/tmp/w/s.las',3,0,9,3);print('3 points',run('convert.mjs','/tmp/w/s.las','/tmp/w/s.srp').stderr[-200:],run('verify.mjs','/tmp/w/s.srp').stdout.strip())

# later surveys appended as parts
open('/tmp/w/ap.srp','wb').write(open('/tmp/w/l.srp','rb').read());D=make('/tmp/w/e4.las',3,2,11,30000,-50000);E=make('/tmp/w/e5.las',7,0,12,5000);before=open('/tmp/w/ap.srp','rb').read()
for f in('/tmp/w/e4.las','/tmp/w/e5.las'):print('append',run('append.mjs','/tmp/w/ap.srp',f).stdout.strip().split(chr(10))[-1])
after=open('/tmp/w/ap.srp','rb').read();print('old bytes kept',before[:216]==after[:216] and before[224:]==after[224:len(before)],run('verify.mjs','/tmp/w/ap.srp').stdout.strip())
for i,R in enumerate((A,B,C,D,E)):q=run('restore.mjs','/tmp/w/ap.srp','/tmp/w/b.las',str(i));print(' source',i,same(R,body('/tmp/w/b.las')),q.stderr[-200:])
open('/tmp/w/cut.srp','wb').write(after[:-9]);print('9 bytes cut off:',run('verify.mjs','/tmp/w/cut.srp').stderr.strip().split(chr(10))[4:5])
