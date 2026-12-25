import sys;src=open('exp/gps.py').read().split("for name,d,RL")[0];exec(src)
def lz(r,pf): return len(lazrs.compress_points(lazrs.LazVlr.new_for_compression(pf,0,use_variable_size_chunks=False),r.tobytes(),False))-8
srp={'classified':(7.89,1.049),'original':(10.427,3.686),'ellipsoid':(None,4.88)}
for name,d,RL,g0,s0,pf in(('classified','../dump',36,22,20,7),('original','/tmp/w/az',34,20,18,3),('ellipsoid','/tmp/w/el',36,22,20,7)):
    rec,L=load(d,RL,g0,s0);S=[q for q in L if q[2]>3000];rng=np.random.default_rng(2);S=[S[i] for i in rng.choice(len(S),min(60,len(S)),False)];T=G=X=C=N=0
    for dd,o,n in S:
        r=rec[o:o+n];t=np.frombuffer(r[:,g0:g0+8].tobytes(),'<f8');r=r[np.argsort(t,kind='stable')];N+=n;T+=lz(r,pf);a=r.copy();a[:,g0:g0+8]=0;G+=lz(a,pf);z=np.zeros_like(r);z[:,g0:g0+8]=r[:,g0:g0+8];X+=lz(z,pf);b=np.zeros_like(r);b[:,:12]=r[:,:12];C+=lz(b,pf)
    print(name,'COPC all %.2f, without time %.2f -> time costs %.2f; time alone in time order %.2f; xyz alone %.2f | SRP all, time:'%(T/N,G/N,(T-G)/N,X/N,C/N),srp[name],'| new estimate for time: %.2f + 0.94 (order)'%(X/N))
