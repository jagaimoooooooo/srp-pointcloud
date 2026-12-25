#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <stdint.h>
typedef uint8_t u8;typedef uint32_t u32;
static double cnt[64][64][512];static double raw[64];static const char*nm[64];
#define ADD(t,c,s) cnt[t][c][s]++
static double H(int t){double h=0;for(int c=0;c<64;c++){double n=0;for(int s=0;s<512;s++)n+=cnt[t][c][s];for(int s=0;s<512;s++)if(cnt[t][c][s]>0)h-=cnt[t][c][s]*log2(cnt[t][c][s]/n);}return h/8;}
static int W(u32 v){return v?32-__builtin_clz(v):0;}
static u32 sp(u32 v){u32 r=0;for(int b=0;b<10;b++)if(v>>b&1)r|=1u<<3*b;return r;}
static int mag(int d){d=(signed char)d;d=abs(d);return d==0?0:d<3?1:d<6?2:d<12?3:d<24?4:d<48?5:6;}
int main(){FILE*f=fopen("dump/nodes.txt","r");int K,R,rt[3];fscanf(f,"%d %d %d %d %d",&K,&R,rt,rt+1,rt+2);FILE*b=fopen("dump/rec.bin","rb");double N=0;
 for(int k=0;k<K;k++){int d,x,y,z,n;fscanf(f,"%d %d %d %d %d",&d,&x,&y,&z,&n);if(!n)continue;N+=n;u8*r=malloc(n*36);fread(r,36,n,b);int s=R-d,lb=s>10?s-10:0,o[3]={rt[0]+(x<<s),rt[1]+(y<<s),rt[2]+(z<<s)};u32*m=malloc(4*n);u8*c=malloc(3*n);
  for(int i=0;i<n;i++){int*p=(int*)(r+36*i);m[i]=sp((p[0]-o[0])>>lb)|sp((p[1]-o[1])>>lb)<<1|sp((p[2]-o[2])>>lb)<<2;u8 R_=r[36*i+31],G=r[36*i+33],B=r[36*i+35];c[3*i]=G;c[3*i+1]=R_-G;c[3*i+2]=B-G;}
  // sequences: single; 3 segments
  int st[4][2]={{0,1},{0,4},{2,4},{1,2}};
  for(int q=0;q<4;q++){int T=q?1:0;u32 pm=0;int w1=12,w2=12;u8 pc[3]={0,0,0};int cm[3]={2,2,2};nm[T]=T?"P1 pos 3seg indep":"P0 pos single";nm[10+T]=T?"C1 col 3seg indep":"C0 col single";
   for(int i=st[q][0];i<n;i+=st[q][1]){u32 dl=m[i]-pm;pm=m[i];int w=W(dl);ADD(T,(w1+w2+1)/2,w*2+(w>1?dl>>(w-2)&1:0));raw[T]+=w>2?w-2:0;w2=w1;w1=w;
     int g=0;for(int a=0;a<3;a++){u8 e=c[3*i+a]-pc[a];pc[a]=c[3*i+a];int ctx=a==0?cm[0]:7*a+(g>cm[a]?g:cm[a]);ADD(10+T,ctx,e);cm[a]=mag(e);if(!a)g=cm[0];}}}
  // hierarchical: A = seg0 indep, B between A's, C between (A,B)
  nm[2]="P2 pos hierarchical";nm[12]="C2 col hierarchical avg";nm[13]="C3 col hier nearest-by-morton";
  for(int q=1;q<4;q++){int S=q==1?0:q==2?2:1;u32 pm=0;int w1=12,w2=12;u8 pc[3]={0,0,0};int cm[3]={2,2,2};
   for(int i=st[q][0];i<n;i+=st[q][1]){if(!S){u32 dl=m[i]-pm;pm=m[i];int w=W(dl);ADD(2,(w1+w2+1)/2,w*2+(w>1?dl>>(w-2)&1:0));raw[2]+=w>2?w-2:0;w2=w1;w1=w;int g=0;for(int a=0;a<3;a++){u8 e=c[3*i+a]-pc[a];pc[a]=c[3*i+a];int ctx=a==0?cm[0]:7*a+(g>cm[a]?g:cm[a]);ADD(12,ctx,e);ADD(13,ctx,e);cm[a]=mag(e);if(!a)g=cm[0];}continue;}
     u32 lo=m[i-S],dl=m[i]-lo;int has=i+S<n;u32 hi=has?m[i+S]:(1u<<30)-1;u32 rg=hi-lo;int wr=W(rg);// top differing structure: code width of delta given width of range
     // MSB-first: common prefix with lo and hi known
     int w=W(dl);ADD(2,32+wr,w*2+(w>1?dl>>(w-2)&1:0));raw[2]+=w>2?w-2:0;
     int near=has&&(hi-m[i]<dl);int g=0;for(int a=0;a<3;a++){u8 A=c[3*(i-S)+a],B=has?c[3*(i+S)+a]:A;int sa=a?(signed char)A:A,sb=a?(signed char)B:B;int df=mag((abs(sa-sb)>127)?127:sa-sb);u8 pr=(u8)((sa+sb)>>1);u8 e=c[3*i+a]-pr;int ctx=a==0?21+df:21+7*a+(g>df?g:df);ADD(12,ctx,e);u8 e2=c[3*i+a]-(near?B:A);ADD(13,ctx,e2);if(!a)g=mag(e)>1?mag(e):df>0?df-1:0;}}}
  free(r);free(m);free(c);}
 for(int t=0;t<64;t++)if(nm[t])printf("%-32s %.3f B/pt (raw %.3f)\n",nm[t],(H(t)+raw[t]/8)/N,raw[t]/8/N);}
