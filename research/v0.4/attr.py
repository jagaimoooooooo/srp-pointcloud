import numpy as np,json,zlib
J=json.load(open('dump/nodes.json'));r=np.fromfile('dump/rec.bin',np.uint8).reshape(-1,36);o=0;N=len(r);S={}
def Z(b):
    c=zlib.compressobj(9,zlib.DEFLATED,-15);return len(c.compress(b)+c.flush())
def add(k,v): S[k]=S.get(k,0)+v
g0=r[:,22:30].copy().view('<f8')[:,0]
for dec in (6,7,8,9,10):
    q=np.round(g0*10**dec);print('gps decimal',dec,'exact',float(np.mean(q/10**dec==g0)))
print('unique ud',np.unique(r[:,17]).size,'intensity low byte zero',float(np.mean(r[:,12]==0)),'rgb low zero',float(np.mean(r[:,30]==0)))
def dz(v): # zigzag delta of int arrays
    d=np.diff(v,prepend=v[:1]*0);return ((d<<1)^(d>>63))
def planes(z,w): return z.astype('<i8').view(np.uint8).reshape(-1,8)[:,:w].T.tobytes()
for nd in J['nodes']:
    n=nd[5]
    if not n: continue
    a=r[o:o+n];o+=n;src=a[:,20].astype(np.int64)|a[:,21].astype(np.int64)<<8;st=np.argsort(src,kind='stable');b=a[st];ss=src[st];new=np.r_[True,ss[1:]!=ss[:-1]]
    f=lambda c,m=a:m[:,c].astype(np.int64)
    # style
    y=np.zeros((n,4),np.uint8);x=a[:,[12,13,16,20]];y[0]=x[0];y[1:]=x[1:]-x[:-1];add('style now',Z(y.T.tobytes()))
    add('src morton raw',Z(np.searchsorted(np.unique(src),src).astype(np.uint8).tobytes()))
    I=f(12)|f(13)<<8;Ib=f(12,b)|f(13,b)<<8
    add('int morton raw planes',Z(a[:,[12,13]].T.tobytes()));add('int strip raw planes',Z(b[:,[12,13]].T.tobytes()));add('int strip delta',Z(planes(dz(Ib),3)))
    add('class morton raw',Z(a[:,16].tobytes()));add('class strip raw',Z(b[:,16].tobytes()))
    # cold
    g=b[:,22:30].copy().view('<f8')[:,0]
    gi=b[:,22:30].copy().view('<i8')[:,0];add('gps strip i64 delta',Z(dz(gi).view(np.uint8).reshape(-1,8).T.tobytes()))
    for dec in(8,):
        q=np.round(g*10**dec).astype(np.int64);add('gps strip decimal delta',Z(dz(q).view(np.uint8).reshape(-1,8).T.tobytes()))
    add('ret strip',Z(b[:,14].tobytes()));add('flags strip',Z(b[:,15].tobytes()));add('ud strip',Z(b[:,17].tobytes()))
    an=b[:,18:20].copy().view('<i2')[:,0].astype(np.int64);add('angle strip raw',Z(b[:,18:20].T.tobytes()));add('angle strip delta',Z(planes(dz(an),2)))
    # user data / angle via lookup of time order: points of one strip sorted by time
    t=np.lexsort((g,ss));add('ud time order',Z(b[t][:,17].tobytes()));add('angle time order',Z(planes(dz(an[t]),2)));add('ret time order',Z(b[t][:,14].tobytes()));
for k,v in S.items(): print(k.ljust(28),round(v/N,3))
print('gps sample',repr(g0[:4]))
