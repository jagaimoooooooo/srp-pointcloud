// 比較実験: A = 版0.4 (128^3格子で1点 + Morton順の 1/4,1/2,1)  B = 一定密度 (最小間隔 r_k, r は段ごとに 1/ratio)
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#define EXX
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef unsigned long long u64; typedef signed char i8;
#define NC 512
static double H[2][NC][64]; static double RAW[2]; static int cur,pass2; static double acc_,L2[2][NC][64]; static inline void hh(int c,int t){if(pass2)acc_+=L2[cur][c][t];else H[cur][c][t]++;} static inline void rw(int k){if(pass2)acc_+=k;else RAW[cur]+=k;}
static inline int width(u32 v){return v?32-__builtin_clz(v):0;}
static int mag(u8 v){int d=(i8)v;if(d<0)d=-d;return d==0?0:d<3?1:d<6?2:d<12?3:d<24?4:d<48?5:6;}
static int mx2(int a,int b){return a>b?a:b;}
static int pred(int a,int b,int ch,int*df){if(ch){a=(i8)a;b=(i8)b;}int d=a-b;*df=(d>127||d<-127)?6:mag((u8)d);return((a+b)>>1)&255;}
static void pt(u32 dl,int c){int w=width(dl),t=w*2+(w>1?dl>>(w-2)&1:0);if(w>2)rw(w-2);hh(c,t);}
static void ct(u8 e,int c){int s=(i8)e;u32 z=((u32)(s<<1)^(u32)(s>>31))&255;if(z<12){hh(c,z);return;}int k=width(z)-1;rw(k-2);hh(c,12+(k-3)*4+(z>>(k-2)&3));}
static double bits(int w){double b=RAW[w];for(int c=0;c<NC;c++){double s=0;for(int k=0;k<64;k++)s+=H[w][c][k];for(int k=0;k<64;k++)if(H[w][c][k])b-=H[w][c][k]*log2(H[w][c][k]/s);}return b;}
static void seq0(int m,const u32*M,const u32*C){u32 pm=0,pc=0;int w1=12,w2=12,c0=2,c1=2,c2=2;for(int i=0;i<m;i++){u32 dl=M[i]-pm,c=C[i];pm=M[i];pt(dl,(w1+w2+1)>>1);w2=w1;w1=width(dl);u8 e=c-pc;ct(e,62+c0);c0=mag(e);e=(c>>8)-(pc>>8);ct(e,69+mx2(c0,c1));c1=mag(e);e=(c>>16)-(pc>>16);ct(e,76+mx2(c0,c2));c2=mag(e);pc=c;}}
static void colr(u32 a,u32 b,u32 c){int df;int p=pred(a&255,b&255,0,&df);u8 e=c-p;ct(e,83+df);int g=mag(e);g=g>1?g:df>0?df-1:0;p=pred(a>>8&255,b>>8&255,1,&df);ct((c>>8)-p,90+mx2(g,df));p=pred(a>>16&255,b>>16&255,1,&df);ct((c>>16)-p,97+mx2(g,df));}
// A: stride segment
static void strideSeg(int n,int st0,int st,int S,const u32*M,const u32*C){for(int i=st0;i<n;i+=st){int has=i+S<n;u32 lo=M[i-S],hi=has?M[i+S]:(1u<<30)-1;pt(M[i]-lo,31+width(hi-lo));colr(C[i-S],has?C[i+S]:C[i-S],C[i]);}}
// B: new sorted points P inserted between known sorted points Q
static void insSeg(int q,const u32*Q,const u32*QC,int m,const u32*P,const u32*PC,int late){int j=0,pv=0;for(int i=0;i<=q;i++){u32 lo=i?Q[i-1]:0,hi=i<q?Q[i]:(1u<<30)-1;int k=0,j0=j;while(j<m&&(P[j]<hi||i==q)){k++;j++;}
  int w=width(hi-lo);hh(110+(w*3+(pv>2?2:pv))+late*100,k<63?k:63);pv=k; u32 l=lo,lc=i?QC[i-1]:q?QC[0]:0,hc=i<q?QC[i]:lc;for(int t=j0;t<j;t++){pt(P[t]-l,31+width(hi-l));colr(lc,hc,PC[t]);l=P[t];lc=PC[t];}}}
int N;int*X,*Y,*Z;u32*hs,*col;int R;static int mn[3];
#define GRID 7
int MINS=1000,LEAF=20000,TINY=1000;
static u32 sp[1024];
static u32 mort(int i,int d,u32 x,u32 y,u32 z){int s=R-d,lb=s>10?s-10:0;return sp[((X[i]-mn[0])-(x<<s))>>lb]|sp[((Y[i]-mn[1])-(y<<s))>>lb]<<1|sp[((Z[i]-mn[2])-(z<<s))>>lb]<<2;}
float*Ac,*Bc;int*Aid,*Bid;
u8*Alev,*Aseg;float*Asp,*Apar;int nodesA,maxA,segsA,smallA;double fineA;long hdrA;
typedef struct{u32 m;int i;}MI;static int cmpMI(const void*a,const void*b){const MI*p=a,*q=b;return p->m<q->m?-1:p->m>q->m?1:p->i-q->i;}
static void finA(int d,u32 x,u32 y,u32 z,int*ix,int n){MI*a=malloc(n*sizeof(MI));for(int j=0;j<n;j++){a[j].i=ix[j];a[j].m=mort(ix[j],d,x,y,z);}qsort(a,n,sizeof(MI),cmpMI);u32*M=malloc(4*n+4),*C=malloc(4*n+4);u8*oc=calloc(4096,1);int cells=0,s=R-d;for(int j=0;j<n;j++){int i=a[j].i;M[j]=a[j].m;C[j]=col[i];int c=s>=6?(((X[i]-mn[0])-(x<<s))>>(s-6))|(((Y[i]-mn[1])-(y<<s))>>(s-6))<<6:0;if(!oc[c]){oc[c]=1;cells++;}}
 double sv=sqrt(cells*pow(4,s>6?s-6:0)/n);cur=0;MI*t=a;int m0=(n+3)/4;u32*M2=malloc(4*m0+4),*C2=malloc(4*m0+4);for(int j=0;j<m0;j++){M2[j]=M[4*j];C2[j]=C[4*j];}double cc[3];acc_=0;seq0(m0,M2,C2);cc[0]=acc_;acc_=0;strideSeg(n,2,4,2,M,C);cc[1]=acc_;acc_=0;strideSeg(n,1,2,1,M,C);cc[2]=acc_;int cn[3]={(n+3)/4,(n+1)/4,n/2};free(M2);free(C2);
 for(int j=0;j<n;j++){int i=t[j].i;Alev[i]=d;Aseg[i]=j%4==0?0:j%4==2?1:2;Asp[i]=sv;Aid[i]=segsA+Aseg[i];Ac[i]=(cc[Aseg[i]]/8+21)/cn[Aseg[i]];Apar[i]=d?(float)(1<<(R-d+1-GRID)):1e9f;}nodesA++;if(d+1>maxA)maxA=d+1;if(n<2000)smallA++;segsA+=3;fineA+=3.0*(s>10?s-10:0)*n/8;free(a);free(M);free(C);free(oc);}
static int*pick;static int*stamp;static int tick;
static void buildA(int d,u32 x,u32 y,u32 z,int*ix,int n){if(n<=LEAF||d>=R-GRID){finA(d,x,y,z,ix,n);return;}int s=R-d,cs=s-GRID,m=127;tick++;
#define KEY(i) (((X[i]-mn[0])>>cs&m)|((Y[i]-mn[1])>>cs&m)<<GRID|((Z[i]-mn[2])>>cs&m)<<2*GRID)
 for(int j=0;j<n;j++){int i=ix[j],k=KEY(i);if(stamp[k]!=tick){stamp[k]=tick;pick[k]=i;}else if(hs[i]<hs[pick[k]])pick[k]=i;}
 int*keep=malloc(4*n),nk=0,*ch[8],c[8]={0};u8*o=malloc(n);for(int j=0;j<n;j++){int i=ix[j];if(pick[KEY(i)]==i){keep[nk++]=i;o[j]=9;}else{o[j]=((X[i]-mn[0])>>(s-1)&1)|((Y[i]-mn[1])>>(s-1)&1)<<1|((Z[i]-mn[2])>>(s-1)&1)<<2;c[o[j]]++;}}
 for(int q=0;q<8;q++){ch[q]=malloc(4*c[q]+4);c[q]=0;}for(int j=0;j<n;j++)if(o[j]<8)ch[o[j]][c[o[j]]++]=ix[j];free(o);
 for(int q=0;q<8;q++)if(c[q]){if(c[q]<TINY){memcpy(keep+nk,ch[q],4*c[q]);nk+=c[q];}else buildA(d+1,x*2+(q&1),y*2+(q>>1&1),z*2+(q>>2),ch[q],c[q]);}
 for(int q=0;q<8;q++)free(ch[q]);finA(d,x,y,z,keep,nk);free(keep);}
// ---------- B
u8*Bst;int KS;double r0,ratio;int per;
static u32 hsz;static int*hd,*nx;
static inline u32 hc(int x,int y,int z){u32 h=(u32)x*73856093u^(u32)y*19349663u^(u32)z*83492791u;h^=h>>15;return h&(hsz-1);}
static void insertP(int i,double r){u32 h=hc((X[i]-mn[0])/r,(Y[i]-mn[1])/r,(Z[i]-mn[2])/r);nx[i]=hd[h];hd[h]=i;}
static int hit(int i,double r,double r2){int a=(X[i]-mn[0])/r,b=(Y[i]-mn[1])/r,c=(Z[i]-mn[2])/r;static const int o[3]={0,-1,1};for(int dz=0;dz<3;dz++)for(int dy=0;dy<3;dy++)for(int dx=0;dx<3;dx++){for(int j=hd[hc(a+o[dx],b+o[dy],c+o[dz])];j>=0;j=nx[j]){double x=X[i]-X[j],y=Y[i]-Y[j],z=Z[i]-Z[j];if(x*x+y*y+z*z<r2)return 1;}}return 0;}
static int*ordr;static int cmpH(const void*a,const void*b){u32 p=hs[*(int*)a],q=hs[*(int*)b];return p<q?-1:p>q;}
static void poisson(int mode){hsz=1;while(hsz<(u32)N)hsz<<=1;hsz<<=1;hd=malloc(4L*hsz);nx=malloc(4L*N);int*left=malloc(4L*N),nl=N,*acc=malloc(4L*N),na=0;memcpy(left,ordr,4L*N);memset(Bst,255,N);double r=r0;int k=0;
 for(;k<KS-1&&nl;k++,r/=ratio){if(r<4)break;memset(hd,255,4L*hsz);if(mode==0){for(int j=0;j<na;j++)insertP(acc[j],r);int w=0;for(int j=0;j<nl;j++){int i=left[j];if(hit(i,r,r*r))left[w++]=i;else{insertP(i,r);Bst[i]=k;acc[na++]=i;}}nl=w;}
  else{// 格子: 1マスに累計1点。先祖の点があるマスは飛ばす
   double g=r;for(int j=0;j<na;j++)insertP(acc[j],g);int w=0;for(int j=0;j<nl;j++){int i=left[j],a=(X[i]-mn[0])/g,b=(Y[i]-mn[1])/g,c=(Z[i]-mn[2])/g,f=0;for(int q=hd[hc(a,b,c)];q>=0&&!f;q=nx[q])f=(int)((X[q]-mn[0])/g)==a&&(int)((Y[q]-mn[1])/g)==b&&(int)((Z[q]-mn[2])/g)==c;if(f)left[w++]=i;else{insertP(i,g);Bst[i]=k;acc[na++]=i;}}nl=w;}}
 for(int j=0;j<nl;j++)Bst[left[j]]=k;free(left);free(acc);free(hd);free(nx);}
int nodesB,maxB,segsB,smallB;double fineB;double byStep[64];
typedef struct{u32 m;int i;u8 k;}MK;static int cmpMK(const void*a,const void*b){const MK*p=a,*q=b;return p->k!=q->k?p->k-q->k:p->m<q->m?-1:p->m>q->m?1:p->i-q->i;}
static void finB(int d,u32 x,u32 y,u32 z,int*ix,int n){if(!n)return;MK*a=malloc(n*sizeof(MK));for(int j=0;j<n;j++){a[j].i=ix[j];a[j].m=mort(ix[j],d,x,y,z);a[j].k=Bst[ix[j]];}qsort(a,n,sizeof(MK),cmpMK);u32*Q=malloc(4*n+4),*QC=malloc(4*n+4),*P=malloc(4*n+4),*PC=malloc(4*n+4),*T=malloc(4*n+4),*TC=malloc(4*n+4);int q=0,sg=0;cur=1;
 for(int j=0;j<n;){int e=j;while(e<n&&a[e].k==a[j].k)e++;/* 小さすぎる段は次とまとめる */ while(e<n&&(e-j<MINS||n-e<MINS)){int f=e;while(f<n&&a[f].k==a[e].k)f++;e=f;}int m=e-j;MI*b=malloc(m*sizeof(MI));for(int t=0;t<m;t++){b[t].m=a[j+t].m;b[t].i=a[j+t].i;}qsort(b,m,sizeof(MI),cmpMI);for(int t=0;t<m;t++){P[t]=b[t].m;PC[t]=col[b[t].i];}free(b);
  acc_=0;if(!q)seq0(m,P,PC);else insSeg(q,Q,QC,m,P,PC,0);for(int t=j;t<e;t++){Bc[a[t].i]=(acc_/8+21)/m;Bid[a[t].i]=segsB+sg;Bst[a[t].i]=a[j].k;}int u=0,v=0,w=0;while(u<q||v<m){if(v>=m||(u<q&&Q[u]<=P[v])){T[w]=Q[u];TC[w++]=QC[u++];}else{T[w]=P[v];TC[w++]=PC[v++];}}q=w;u32*s=Q;Q=T;T=s;s=QC;QC=TC;TC=s;sg++;j=e;}
 nodesB++;segsB+=sg;if(d+1>maxB)maxB=d+1;if(n<2000)smallB++;int s=R-d;fineB+=3.0*(s>10?s-10:0)*n/8;free(a);free(Q);free(QC);free(P);free(PC);free(T);free(TC);}
static void buildB(int d,u32 x,u32 y,u32 z,int*ix,int n,int pure){if(n<=(pure?0:LEAF)||d>=R-GRID){finB(d,x,y,z,ix,n);return;}int s=R-d,*keep=malloc(4*n),nk=0,c[8]={0},*ch[8];u8*o=malloc(n);for(int j=0;j<n;j++){int i=ix[j];if(Bst[i]/per<=d){keep[nk++]=i;o[j]=9;}else{o[j]=((X[i]-mn[0])>>(s-1)&1)|((Y[i]-mn[1])>>(s-1)&1)<<1|((Z[i]-mn[2])>>(s-1)&1)<<2;c[o[j]]++;}}
 for(int q=0;q<8;q++){ch[q]=malloc(4*c[q]+4);c[q]=0;}for(int j=0;j<n;j++)if(o[j]<8)ch[o[j]][c[o[j]]++]=ix[j];free(o);for(int q=0;q<8;q++)if(c[q]){if(!pure&&c[q]<TINY){memcpy(keep+nk,ch[q],4*c[q]);nk+=c[q];}else buildB(d+1,x*2+(q&1),y*2+(q>>1&1),z*2+(q>>2),ch[q],c[q],pure);}for(int q=0;q<8;q++)free(ch[q]);finB(d,x,y,z,keep,nk);free(keep);}
// ---------- 品質
static int cmpF(const void*a,const void*b){float p=*(float*)a,q=*(float*)b;return p<q?-1:p>q;}
static float nearest(int i,double g,int self){int a=(X[i]-mn[0])/g,b=(Y[i]-mn[1])/g,c=(Z[i]-mn[2])/g;double best=1e18;for(int rr=0;rr<12;rr++){if(rr&&best<=(rr-1)*g*(rr-1)*g)break;for(int dz=-rr;dz<=rr;dz++)for(int dy=-rr;dy<=rr;dy++)for(int dx=-rr;dx<=rr;dx++){if(abs(dx)!=rr&&abs(dy)!=rr&&abs(dz)!=rr)continue;for(int j=hd[hc(a+dx,b+dy,c+dz)];j>=0;j=nx[j]){if(j==i&&self)continue;double x=X[i]-X[j],y=Y[i]-Y[j],z=Z[i]-Z[j],e=x*x+y*y+z*z;if(e<best)best=e;}}}return sqrt(best);}
static void quality(const char*nm,double t,const u8*in,const float*cost,const int*id){double by=0;int rq=0;{static u8*sn;if(!sn)sn=malloc(1<<22);memset(sn,0,1<<22);for(int i=0;i<N;i++)if(in[i]){by+=cost[i];if(!sn[id[i]]){sn[id[i]]=1;rq++;}}}int n=0;for(int i=0;i<N;i++)n+=in[i];if(n<500)return;hsz=1;while(hsz<(u32)n*2)hsz<<=1;hd=malloc(4L*hsz);nx=malloc(4L*N);memset(hd,255,4L*hsz);for(int i=0;i<N;i++)if(in[i])insertP(i,t);
 int q=0;float*f=malloc(4L*N);double sum=0;for(int j=0;j<N;j+=11){int i=ordr[j];f[q]=in[i]?0:nearest(i,t,0);sum+=f[q++];}qsort(f,q,4,cmpF);double p95=f[(int)(q*.95)],p99=f[(int)(q*.99)];double U=.003048;
 int w=0;double s1=0,s2=0;for(int j=0;j<N&&w<150000;j++){int i=ordr[j];if(in[i]){f[w]=nearest(i,t,1);s1+=f[w];s2+=(double)f[w]*f[w];w++;}}double mean=s1/w;int cl=0;for(int j=0;j<w;j++)cl+=f[j]<mean*.5;
 printf("%s t=%.2fm n=%d gapmean=%.3f p95=%.3f p99=%.3f nnmean=%.3f nncv=%.3f clump=%.1f%% bytes=%.3fMB segs=%d\n",nm,t*U,n,sum/q*U,p95*U,p99*U,mean*U,sqrt(s2/w-mean*mean)/mean,100.0*cl/w,by/1e6,rq);free(f);free(hd);free(nx);}
int main(int c,char**v){const char*path=v[1];int scen=atoi(v[2]);ratio=atof(v[3]);per=atoi(v[4]);int mode=atoi(v[5]);const char*dump=c>6?v[6]:0;FILE*fp=fopen(path,"rb");fseek(fp,0,SEEK_END);long sz=ftell(fp);rewind(fp);u8*b=malloc(sz);if(fread(b,1,sz,fp)!=sz)return 1;N=sz/36;
 for(int i=0;i<1024;i++)for(int k=0;k<10;k++)if(i>>k&1)sp[i]|=1<<3*k;X=malloc(4L*N);Y=malloc(4L*N);Z=malloc(4L*N);hs=malloc(4L*N);col=malloc(4L*N);ordr=malloc(4L*N);int top=0;for(int i=0;i<N;i++)for(int k=1;k<6;k+=2)top|=b[36L*i+30+k];int hi=top?1:0;int mxx[3]={-2147483647,-2147483647,-2147483647};mn[0]=mn[1]=mn[2]=2147483647;int w=0,sx=0,sy=0;
 {int a0=2147483647,a1=-2147483647,b0=a0,b1=a1;for(int i=0;i<N;i++){int*p=(int*)(b+36L*i);if(p[0]<a0)a0=p[0];if(p[0]>a1)a1=p[0];if(p[1]<b0)b0=p[1];if(p[1]>b1)b1=p[1];}sx=(a0+(long)a1)/2;sy=(b0+(long)b1)/2;}
 for(int i=0;i<N;i++){int*p=(int*)(b+36L*i);u32 h=i;h=(h^h>>15)*0x2c1b3c6du;h=(h^h>>12)*0x297a2d39u;h^=h>>15;if(scen==1&&(abs(p[0]-sx)>40000||abs(p[1]-sy)>40000)&&(h&7))continue;X[w]=p[0];Y[w]=p[1];Z[w]=p[2];u32 h2=h*0x9E3779B1u;hs[w]=h2^h2>>16;int r=b[36L*i+30+hi],g=b[36L*i+32+hi],bl=b[36L*i+34+hi];col[w]=g|(r-g&255)<<8|(bl-g&255)<<16;for(int a=0;a<3;a++){if(p[a]<mn[a])mn[a]=p[a];if(p[a]>mxx[a])mxx[a]=p[a];}w++;}N=w;free(b);
 int e=mxx[0]-mn[0];for(int a=1;a<3;a++)if(mxx[a]-mn[a]>e)e=mxx[a]-mn[a];R=32-__builtin_clz(e);for(int i=0;i<N;i++)ordr[i]=i;qsort(ordr,N,4,cmpH);
 Alev=malloc(N);Ac=malloc(4L*N);Bc=malloc(4L*N);Aid=malloc(4L*N);Bid=malloc(4L*N);Aseg=malloc(N);Asp=malloc(4L*N);Apar=malloc(4L*N);Bst=malloc(N);pick=malloc(4L<<21);stamp=calloc(1<<21,4);int*ix=malloc(4L*N);for(int i=0;i<N;i++)ix[i]=i;buildA(0,0,0,0,ix,N);
 KS=60;r0=(double)(1<<(R-GRID))*(mode?1:.84)*pow(ratio,per-1);struct timespec t0,t1;clock_gettime(0,&t0);poisson(mode);clock_gettime(0,&t1);printf("thin %.1fs\n",t1.tv_sec-t0.tv_sec+(t1.tv_nsec-t0.tv_nsec)*1e-9);for(int i=0;i<N;i++)ix[i]=i;int pure=getenv("PURE")!=0;if(getenv("LEAF"))LEAF=atoi(getenv("LEAF"));if(getenv("MINS"))MINS=atoi(getenv("MINS"));buildB(0,0,0,0,ix,N,pure);int hk[64]={0};for(int i=0;i<N;i++)hk[Bst[i]]++;
 printf("N=%d R=%d\nA nodes=%d levels=%d small=%d segs=%d core=%.3f fine=%.3f sum=%.3f B/pt\nB nodes=%d levels=%d small=%d segs=%d core=%.3f fine=%.3f sum=%.3f B/pt\n",N,R,nodesA,maxA,smallA,segsA,(bits(0)/8+segsA*21)/N,fineA/N,(bits(0)/8+segsA*21+fineA)/N,nodesB,maxB,smallB,segsB,(bits(1)/8+segsB*21)/N,fineB/N,(bits(1)/8+segsB*21+fineB)/N);
 printf("steps");for(int k=0;k<64;k++)if(hk[k])printf(" %d:%d",k,hk[k]);puts("");
 for(int w=0;w<2;w++)for(int c=0;c<NC;c++){double t=0;for(int k=0;k<64;k++)t+=H[w][c][k];for(int k=0;k<64;k++)L2[w][c][k]=H[w][c][k]?-log2(H[w][c][k]/t):0;}
 {u8*sv=malloc(N);memcpy(sv,Bst,N);pass2=1;nodesA=maxA=segsA=smallA=nodesB=maxB=segsB=smallB=0;fineA=fineB=0;for(int i=0;i<N;i++)ix[i]=i;buildA(0,0,0,0,ix,N);for(int i=0;i<N;i++)ix[i]=i;memcpy(Bst,sv,N);buildB(0,0,0,0,ix,N,pure);}
 double U=1/.003048;u8*in=malloc(N);if(!getenv("NOQ")){double cell[]={6,4.24,3,2.12,1.5,1.06,.75,.53};for(int a=0;a<8;a++){double t=cell[a]*U;for(int i=0;i<N;i++){double r=Asp[i]/t;int k=r>.76?2:r>.62?1:0;in[i]=(Apar[i]>t)&&(Aseg[i]<=k||Alev[i]==0);}quality("A",t,in,Ac,Aid);
  if(scen==1){double ni=0,no=0,ai=0;for(int i=0;i<N;i++)if(in[i]){if(abs(X[i]-sx)<35000&&abs(Y[i]-sy)<35000)ni++;else if(abs(X[i]-sx)>45000||abs(Y[i]-sy)>45000)no++;}double Ao=(double)(mxx[0]-mn[0])*(mxx[1]-mn[1])-90000.*90000.;printf("   ratio %.2f\n",ni/(70000.*70000.)/(no/Ao));}
  }
  double r=r0;for(int k=0;k<KS&&r>.3*U;k++,r/=ratio){if(r>8*U)continue;for(int i=0;i<N;i++)in[i]=Bst[i]<=k;quality("B",r,in,Bc,Bid);if(scen==1){double ni=0,no=0;for(int i=0;i<N;i++)if(in[i]){if(abs(X[i]-sx)<35000&&abs(Y[i]-sy)<35000)ni++;else if(abs(X[i]-sx)>45000||abs(Y[i]-sy)>45000)no++;}double Ao=(double)(mxx[0]-mn[0])*(mxx[1]-mn[1])-90000.*90000.;printf("   ratio %.2f\n",ni/(70000.*70000.)/(no/Ao));}}}
 if(dump){fp=fopen(dump,"wb");fwrite(&N,4,1,fp);fwrite(&R,4,1,fp);fwrite(X,4,N,fp);fwrite(Y,4,N,fp);fwrite(Z,4,N,fp);fwrite(col,4,N,fp);fwrite(Alev,1,N,fp);fwrite(Aseg,1,N,fp);fwrite(Asp,4,N,fp);fwrite(Apar,4,N,fp);fwrite(Bst,1,N,fp);fwrite(hs,4,N,fp);fclose(fp);}
}
