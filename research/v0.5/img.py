import numpy as np,sys;sys.argv=['x','330','290'];sys.path.insert(0,'exp')
import cmp as O;from PIL import Image
import cv2
P=np.fromfile('/tmp/w/pts.bin','f4').reshape(-1,7);x,y,z=P[:,0],P[:,1],P[:,2];K=P[:,6]
def ren(m,cx,cy,w,px,rad):
    i=np.flatnonzero(m&(abs(x-cx)<w/2+1)&(abs(y-cy)<w/2+1));i=i[np.argsort(z[i])];im=np.full((px,px,3),(24,20,7),np.uint8)
    for j in i:cv2.circle(im,(int(((x[j]-cx)/w+.5)*px*16),int((.5-(y[j]-cy)/w)*px*16)),int(rad*16),(int(P[j,5]),int(P[j,4]),int(P[j,3])),-1,cv2.LINE_AA,4)
    return im[:,:,::-1],int((m&(abs(x-cx)<w/2)&(abs(y-cy)<w/2)).sum())
S='../site/img/'
a,n=O.ren(O.A(1.5),56,720,6.7);Image.fromarray(a).save(S+'ratio.webp',quality=82);print('ratio',n)
b,n=ren(K<=6,330,290,56,720,6.7);Image.fromarray(b).save(S+'even.webp',quality=82);print('even',n)
for i,k in enumerate((4,6,8)):
    im,n=ren(K<=k,330,250,80,560,[7,5,3.6][i]);Image.fromarray(im).save(S+f'step{i+1}.webp',quality=82);print('step',k,n,'spacing m',.84*2**.5*2048*.003048*2**(-k/2))
