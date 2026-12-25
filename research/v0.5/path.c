// 時刻順の並びを「次の点は予測位置から何番目に近いか」で表したときの情報量と、時刻差の符号化
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
typedef unsigned char u8;typedef long long i64;typedef struct{int x,y,z,s,i;i64 t;int ret;}P;static int ct(const void*a,const void*b){const P*p=a,*q=b;return p->s!=q->s?p->s-q->s:p->t<q->t?-1:p->t>q->t?1:p->ret!=q->ret?p->ret-q->ret:p->i-q->i;}static int cg(const void*a,const void*b){const P*p=a,*q=b;return p->t<q->t?-1:p->t>q->t?1:p->ret!=q->ret?p->ret-q->ret:p->i-q->i;}
static double h[8][64][80],raw[8];static int W(unsigned long long v){return v?64-__builtin_clzll(v):0;}
static void put(int g,int c,i64 v){unsigned long long z=v<0?(unsigned long long)(-v)*2-1:(unsigned long long)v*2;int k=z<16?z:16+W(z);if(z>=16)raw[g]+=W(z)-1;h[g][c][k]++;}
static double bits(int g){double b=raw[g];for(int c=0;c<64;c++){double s=0;for(int k=0;k<80;k++)s+=h[g][c][k];for(int k=0;k<80;k++)if(h[g][c][k])b-=h[g][c][k]*log2(h[g][c][k]/s);}return b;}
int main(int c,char**v){int RL=atoi(v[2]),G=atoi(v[3]),S=atoi(v[4]),R=atoi(v[5]);char q[300];sprintf(q,"%s/rec.bin",v[1]);FILE*f=fopen(q,"rb");sprintf(q,"%s/segs.bin",v[1]);FILE*g=fopen(q,"rb");int hd[8];fread(hd,4,8,g);long o=0,N=0;int seen=0;srand(3);
 for(int i=0;i<hd[0];i++){int a[7];fread(a,4,7,g);fseek(g,4*a[2]+a[0],SEEK_CUR);int n=a[0];if(n<3000||rand()%hd[0]>22){o+=n;continue;}u8*b=malloc((long)n*RL);fseek(f,o*RL,SEEK_SET);fread(b,RL,n,f);o+=n;P*p=malloc(n*sizeof(P));for(int j=0;j<n;j++){u8*r=b+(long)j*RL;p[j].x=*(int*)r;p[j].y=*(int*)(r+4);p[j].z=*(int*)(r+8);p[j].s=*(unsigned short*)(r+S);p[j].t=*(i64*)(r+G);p[j].i=j;p[j].ret=r[R]&15;}
  N+=n;seen++;
  for(int bySrc=0;bySrc<2;bySrc++){qsort(p,n,sizeof(P),bySrc?ct:cg);double px=p[0].x,py=p[0].y,pz=p[0].z,vx=0,vy=0;i64 T=0,last=0;double ps=0;int ctx=0;for(int j=0;j<n;j++){int nw=bySrc&&j&&p[j].s!=p[j-1].s;double X=px+vx,Y=py+vy;double d=(p[j].x-X)*(p[j].x-X)+(p[j].y-Y)*(p[j].y-Y);int r=0;for(int k=j+1;k<n;k++){if(bySrc&&p[k].s!=p[j].s)break;double e=(p[k].x-X)*(p[k].x-X)+(p[k].y-Y)*(p[k].y-Y);r+=e<d;}
     if(j&&!nw){put(bySrc,ctx,r);ctx=(r>15?15:r);}
     if(j&&!nw&&bySrc){i64 dt=p[j].t-p[j-1].t;double dist=hypot(p[j].x-px,p[j].y-py);/* LAZ風: 直前の間隔の整数倍+残り */ if(dt==0)h[2][0][0]++;else{if(!T){T=dt;put(3,0,dt);}else{double m=floor((double)dt/T+.5);if(m<1||m>400){h[2][0][2]++;put(3,1,dt);T=T;}else{h[2][0][1]++;int mc=0;if(ps>0){double em=dist/ps;mc=1+(em<1?0:em<2?1:em<3?2:em<5?3:em<8?4:em<14?5:em<30?6:em<80?7:8);}put(4,mc,(i64)m-1);i64 res=dt-(i64)(m*T);put(5,m<2?0:m<4?1:m<10?2:3,res);T=(i64)(dt/m+.5);if(m>0)ps=ps?ps*.9+.1*dist/m:dist/m;}}}}
     if(j&&!nw){vx=p[j].x-px;vy=p[j].y-py;double L=hypot(vx,vy);if(r>40){vx=vy=0;}}else vx=vy=0;px=p[j].x;py=p[j].y;}}
  free(b);free(p);}
 printf("%s nodes %d: order without strip %.2f bits, with strip known %.2f bits | time: flag %.2f new %.2f multiple %.2f rest %.2f -> %.2f B/pt\n",v[1],seen,bits(0)/N,bits(1)/N,bits(2)/N,bits(3)/N,bits(4)/N,bits(5)/N,(bits(2)+bits(3)+bits(4)+bits(5))/8/N);}
