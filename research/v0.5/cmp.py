import numpy as np, cv2, sys
from PIL import Image, ImageDraw, ImageFont
f=open('/tmp/d0.bin','rb');N,R=np.fromfile(f,'i4',2);X,Y,Z=[np.fromfile(f,'i4',N) for _ in range(3)];c=np.fromfile(f,'u4',N);L=np.fromfile(f,'u1',N);S=np.fromfile(f,'u1',N);sp=np.fromfile(f,'f4',N);par=np.fromfile(f,'f4',N);B=np.fromfile(f,'u1',N)
g=(c&255).astype(int);r=(g+(c>>8&255))&255;b=(g+(c>>16&255))&255;U=.003048;x=(X-X.min())*U;y=(Y-Y.min())*U
def A(t):
    q=sp*U/t;k=np.where(q>.76,2,np.where(q>.62,1,0));return (par*U>t)&((S<=k)|(L==0))
r0=(1<<(R-7))*.84*2**.5*U
def P(k):return B<=k
kk=lambda t:int(round(np.log2(r0/t)*2))
cx,cy=map(float,sys.argv[1:3])
def ren(m,w,px,rad):
    i=np.flatnonzero(m&(abs(x-cx)<w/2+1)&(abs(y-cy)<w/2+1));i=i[np.argsort(Z[i])];im=np.full((px,px,3),(24,20,7),np.uint8)
    for j in i:cv2.circle(im,(int(((x[j]-cx)/w+.5)*px*16),int((.5-(y[j]-cy)/w)*px*16)),int(rad*16),(int(b[j]),int(g[j]),int(r[j])),-1,cv2.LINE_AA,4)
    return im[:,:,::-1],int((m&(abs(x-cx)<w/2)&(abs(y-cy)<w/2)).sum())
if __name__=='__main__':
    F='/tmp/f.ttf';out=[]
    for (ta,tb,w,rad) in ((3.0,1.85,110,5.2),(1.5,.93,56,5.2)):
        for nm,m in(('A',A(ta)),('B',P(kk(tb)))):im,n=ren(m,w,560,rad);out.append((nm,m.sum(),n,w,im));print(nm,m.sum(),n,w)
    W=np.full((1140,1140,3),255,np.uint8)
    for q,(nm,t,n,w,im) in enumerate(out):yy=(q%2)*570;xx=(q//2)*570;W[yy:yy+560,xx:xx+560]=im
    Image.fromarray(W).save('/tmp/cmp0.png')
