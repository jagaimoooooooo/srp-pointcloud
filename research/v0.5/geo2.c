// 位置と色の符号化の比較: 今(3D Morton) と 2D Morton + 高さ予測。入力は dump の rec.bin と、塊ごとの段構成(segs.bin)
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
typedef unsigned char u8;typedef unsigned short u16;typedef unsigned int u32;typedef signed char i8;
#define NC 1300
static double H[NC][64],RAW[8];static int grp[NC];
static int width(u32 v){return v?32-__builtin_clz(v):0;}static int mx2(int a,int b){return a>b?a:b;}static int mn2(int a,int b){return a<b?a:b;}
static int mag(u8 v){int d=(i8)v;if(d<0)d=-d;return d==0?0:d<3?1:d<6?2:d<12?3:d<24?4:d<48?5:6;}
static void hh(int c,int t,int g){H[c][t]++;grp[c]=g;}
static void pt(u32 dl,int c,int g){int w=width(dl),t=w*2+(w>1?dl>>(w-2)&1:0);if(w>2)RAW[g]+=w-2;hh(c,t,g);}
static void st(int s,int c,int g){u32 z=((u32)s<<1)^(u32)(s>>31);if(z<12){hh(c,z,g);return;}int k=width(z)-1;RAW[g]+=k-2;hh(c,12+(k-3)*4+(z>>(k-2)&3),g);}
static int pred(int a,int b,int ch,int*df,int wa,int wb){if(ch){a=(i8)a;b=(i8)b;}int d=a-b;*df=(d>127||d<-127)?6:mag((u8)d);if(wa==wb)return((a+b)>>1)&255;return (int)floor((a*(double)wb+b*(double)wa)/(wa+wb)+.5)&255;}
static u32 sp[1024],s2[1024];
typedef struct{u32 k;int z;u32 c;int j;int x,y;}P;static int cmp(const void*a,const void*b){const P*p=a,*q=b;return p->k<q->k?-1:p->k>q->k?1:p->z!=q->z?p->z-q->z:p->j-q->j;}
typedef struct{int d;}Dm;int MODE,WT,KN,DC;static int gh[1<<16],*gn_;static float KW[8];static int KI[8];static P*pool;static int np_,gs;
static void gput(int i){int x=pool[i].x>>gs,y=pool[i].y>>gs,h=(y*(1024>>gs)+x);gn_[i]=gh[h];gh[h]=i;}
static int knn(int x,int y,int z,int use3,int K){int n=0;int W=1024>>gs,cx=x>>gs,cy=y>>gs;float bd[8];for(int r=0;r<=6;r++){if(n>=K&&bd[K-1]<=(float)((r-1)<<gs)*(float)((r-1)<<gs)&&r>1)break;for(int yy=cy-r;yy<=cy+r;yy++){if(yy<0||yy>=W)continue;for(int xx=cx-r;xx<=cx+r;xx++){if(xx<0||xx>=W)continue;if(abs(yy-cy)!=r&&abs(xx-cx)!=r)continue;for(int j=gh[yy*W+xx];j>=0;j=gn_[j]){float a=pool[j].x-x,b=pool[j].y-y,c=use3?pool[j].z-z:0,d=a*a+b*b+c*c;if(n<K||d<bd[n-1]){int q=n<K?n++:n-1;while(q&&bd[q-1]>d){bd[q]=bd[q-1];KI[q]=KI[q-1];q--;}bd[q]=d;KI[q]=j;}}}}if(n>=K&&r>=1)break;}for(int i=0;i<n;i++)KW[i]=1/(bd[i]+.5f);return n;}
static int spread_(int*v,int n){int a=1<<30,b=-(1<<30);for(int i=0;i<n;i++){if(v[i]<a)a=v[i];if(v[i]>b)b=v[i];}return b-a;}
static int wav(int*v,int n){float s=0,w=0;for(int i=0;i<n;i++){s+=v[i]*KW[i];w+=KW[i];}return(int)floorf(s/w+.5f);}
static void kcol(P*p,int n,int g){int v[3][8];for(int i=0;i<n;i++){u32 c=pool[KI[i]].c;v[0][i]=c&255;v[1][i]=(i8)(c>>8);v[2][i]=(i8)(c>>16);}int B=600,m=0;u32 c=p->c;for(int ch=0;ch<3;ch++){int df=mag((u8)(spread_(v[ch],n)>127?127:spread_(v[ch],n)));int pr=wav(v[ch],n);u8 e=(c>>8*ch)-pr;int x=ch?mx2(m,df):df;st((i8)e,B+ch*7+x,g);if(!ch){m=mag(e);m=m>1?m:df>0?df-1:0;}}}
static void colour(int B,P*a,P*b,P*p,u32 da,u32 db,int g){int df;int wa=1,wb=1;if(WT&&a!=b){int la=width(da)/ (MODE?2:3),lb=width(db)/(MODE?2:3);int d=la-lb;if(d>WT-1){wa=1<<mn2(d,3);}else if(-d>WT-1){wb=1<<mn2(-d,3);}}
 u32 A=a->c,C=b->c,c=p->c;int v=pred(A&255,C&255,0,&df,wa,wb);u8 e=c-v;st((i8)e,B+df,g);int m=mag(e);m=m>1?m:df>0?df-1:0;v=pred(A>>8&255,C>>8&255,1,&df,wa,wb);st((i8)((c>>8)-v),B+7+mx2(m,df),g);v=pred(A>>16&255,C>>16&255,1,&df,wa,wb);st((i8)((c>>16)-v),B+14+mx2(m,df),g);}
static int zc(int d){d=abs(d);return width(d)>8?8:width(d);}
int main(int c,char**v){int RL=atoi(v[2]),RG=atoi(v[3]);MODE=atoi(v[4]);WT=atoi(v[5]);KN=c>6?atoi(v[6]):0;char q[300];sprintf(q,"%s/rec.bin",v[1]);FILE*f=fopen(q,"rb");fseek(f,0,2);long sz=ftell(f);rewind(f);u8*b=malloc(sz);fread(b,1,sz,f);fclose(f);long N=sz/RL;for(int i=0;i<1024;i++)for(int k=0;k<10;k++)if(i>>k&1){sp[i]|=1<<3*k;s2[i]|=1<<2*k;}
 sprintf(q,"%s/segs.bin",v[1]);f=fopen(q,"rb");int hd[8];fread(hd,4,8,f);int nn=hd[0],top=0;for(long i=0;i<N;i+=97)for(int k=1;k<6;k+=2)top|=b[RL*i+RG+k];int hi=top?1:0;int*st_=malloc(4*N);int nodes=0,axes[4]={0};long o=0;double tot=0;
 for(int i=0;i<nn;i++){int h[7];fread(h,4,7,f);int n=h[0],lb=h[1],S=h[2];int m[64];fread(m,4,S,f);u8*sg=malloc(n);fread(sg,1,n,f);/* 段番号(属性順) */
  P*all=malloc(sizeof(P)*(n+1)),*kn=malloc(sizeof(P)*(n+1)),*nw=malloc(sizeof(P)*(n+1)),*T=malloc(sizeof(P)*(n+1));
  int ax=2;if(MODE==2){double sum[3]={0};/* 一番薄い軸: 隣との差の合計 */for(int a=0;a<3;a++){int lo=1024,hi_=0;for(int j=0;j<n;j++){int*x=(int*)(b+RL*(o+j));int w=(x[a]-h[3+a])>>lb;if(w<lo)lo=w;if(w>hi_)hi_=w;}sum[a]=hi_-lo;}ax=sum[2]<=sum[0]*1.2&&sum[2]<=sum[1]*1.2?2:sum[0]<sum[1]?0:1;}axes[ax]++;
  int kq=0;gs=4;{int t=n;gs=t>12000?3:t>3000?4:5;}memset(gh,255,sizeof gh);pool=malloc(sizeof(P)*(n+1));gn_=malloc(4*(n+1));np_=0;for(int s=0;s<S;s++){int w=0;for(int j=0;j<n;j++)if(sg[j]==s){int*x=(int*)(b+RL*(o+j));int g[3];for(int a=0;a<3;a++)g[a]=(x[a]-h[3+a])>>lb;u8*r=b+RL*(o+j)+RG+hi;u32 cc=r[2]|(r[0]-r[2]&255)<<8|(r[4]-r[2]&255)<<16;if(MODE==0){nw[w].k=sp[g[0]]|sp[g[1]]<<1|sp[g[2]]<<2;nw[w].z=0;}else{int a=ax==0?1:0,e=ax==2?1:2;nw[w].k=s2[g[a]]|s2[g[e]]<<1;nw[w].z=g[ax];nw[w].x=g[a];nw[w].y=g[e];}nw[w].c=cc;nw[w].j=j;w++;}
   qsort(nw,w,sizeof(P),cmp);int KB=MODE?20:30;u32 END=(1u<<KB)-1;
   if(!s){u32 pm=0;P pc={0};int w1=12,w2=12,c0=2,c1=2,c2=2,zd=6;for(int j=0;j<w;j++){u32 dl=nw[j].k-pm;pt(dl,(w1+w2+1)>>1,0);w2=w1;w1=width(dl);if(WT>=8&&MODE&&KN&&np_>=KN){int kk=knn(nw[j].x,nw[j].y,0,0,KN);int vz[8];for(int i=0;i<kk;i++)vz[i]=pool[KI[i]].z;st(nw[j].z-wav(vz,kk),760+zc(spread_(vz,kk))*4,1);if(WT!=9)kk=knn(nw[j].x,nw[j].y,nw[j].z,1,KN);kcol(&nw[j],kk,2);pc=nw[j];pm=nw[j].k;pool[np_]=nw[j];gput(np_++);continue;}if(MODE){int d=nw[j].z-pc.z;st(d,40+mn2(zd,8)*4+mn2(w1/4,3),1);zd=(zd+zc(d)+1)>>1;}u32 C=nw[j].c,A=pc.c;u8 e=C-A;st((i8)e,300+c0,2);c0=mag(e);e=(C>>8)-(A>>8);st((i8)e,310+mx2(c0,c1),2);c1=mag(e);e=(C>>16)-(A>>16);st((i8)e,320+mx2(c0,c2),2);c2=mag(e);pc=nw[j];pm=nw[j].k;pool[np_]=nw[j];if(MODE)gput(np_++);}}
   else{int j=0,pv=0;for(int g=0;g<=kq;g++){u32 lo=g?kn[g-1].k:0,hi_=g<kq?kn[g].k:END;P*A=&kn[g?g-1:0],*B=g<kq?&kn[g]:A;int k0=j,k=0;while(j<w&&(g==kq||nw[j].k<hi_)){k++;j++;}hh(400+width(hi_-lo)*3+mn2(pv,2),k<63?k:63,3);pv=k;u32 l=lo;P cur=*A;for(int t=k0;t<j;t++){u32 dl=nw[t].k-l;pt(dl,100+width(hi_-l),0);int kk=0;if(KN&&MODE){kk=knn(nw[t].x,nw[t].y,0,0,KN);int vz[8];for(int i=0;i<kk;i++)vz[i]=pool[KI[i]].z;int zp=wav(vz,kk);st(nw[t].z-zp,700+zc(spread_(vz,kk))*4,1);}else if(MODE){int d=cur.z-B->z,za=width(dl),zb=width(hi_-nw[t].k);int zp=za+2<zb?cur.z:zb+2<za?B->z:(cur.z+B->z)>>1;st(nw[t].z-zp,150+zc(d)*4+mn2(mn2(za,zb)/3,3),1);}if(kk){if(WT!=9)kk=knn(nw[t].x,nw[t].y,nw[t].z,1,KN);else for(int i=0;i<kk;i++){P*q=&pool[KI[i]];float a=q->x-nw[t].x,b=q->y-nw[t].y,c=q->z-nw[t].z;KW[i]=1/(a*a+b*b+c*c+.5f);}kcol(&nw[t],kk,2);pool[np_]=nw[t];gput(np_++);}else colour(500,&cur,B,&nw[t],dl,hi_-nw[t].k,2);l=nw[t].k;cur=nw[t];}}}
   int a=0,d=0,e=0;while(a<kq||d<w)T[e++]=(d>=w||(a<kq&&cmp(&kn[a],&nw[d])<=0))?kn[a++]:nw[d++];memcpy(kn,T,sizeof(P)*e);kq=e;}
  o+=n;free(sg);free(all);free(kn);free(nw);free(T);free(pool);free(gn_);}
 double G[8]={0};for(int i=0;i<8;i++)G[i]=RAW[i];for(int i=0;i<NC;i++){double s=0;for(int k=0;k<64;k++)s+=H[i][k];for(int k=0;k<64;k++)if(H[i][k])G[grp[i]]-=H[i][k]*log2(H[i][k]/s);}
 printf("%s mode %d wt %d knn %d: position %.3f height %.3f gaps %.3f -> geometry %.3f | colour %.3f | core %.3f B/pt | axes %d %d %d\n",v[1],MODE,WT,KN,G[0]/8/N,G[1]/8/N,G[3]/8/N,(G[0]+G[1]+G[3])/8/N,G[2]/8/N,(G[0]+G[1]+G[2]+G[3])/8/N,axes[0],axes[1],axes[2]);}
